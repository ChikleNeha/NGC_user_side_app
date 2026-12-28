import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { setUnauthorizedHandler } from '@/lib/auth/unauthorized';
import { fetchMe, logout, RoleNotAllowedError, type AuthUser } from './auth-api';
import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-context';
import {
  clearAuthMeta,
  idleTimeoutFor,
  readAuthMeta,
  writeAuthMeta,
  type AuthMeta,
} from './auth-session-storage';

const SignInDialog = lazy(() =>
  import('./SignInDialog').then((module) => ({ default: module.SignInDialog })),
);

/** How often inactivity is written to sessionStorage. The idle check itself runs every activity. */
const ACTIVITY_WRITE_INTERVAL_MS = 15_000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;

interface Deferred {
  promise: Promise<boolean>;
  resolve: (value: boolean) => void;
}

async function loadIdentityAfterVerify(): Promise<AuthUser> {
  try {
    return await fetchMe();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw error;
    // The code is already spent; one more read avoids losing a successful verification.
    return fetchMe();
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);

  const statusRef = useRef<AuthStatus>('checking');
  const metaRef = useRef<AuthMeta | null>(null);
  const promptRef = useRef<Deferred | null>(null);

  // Keep the ref in step inside the state setter so event handlers never read a stale status.
  const applyStatus = useCallback((next: AuthStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const resolvePrompt = useCallback((value: boolean) => {
    const pending = promptRef.current;
    promptRef.current = null;
    setPromptOpen(false);
    pending?.resolve(value);
  }, []);

  // Always opens the prompt, even if React has not yet re-rendered the status after a 401.
  const openPrompt = useCallback((): Promise<boolean> => {
    if (promptRef.current) return promptRef.current.promise;
    let resolve!: (value: boolean) => void;
    const promise = new Promise<boolean>((res) => {
      resolve = res;
    });
    promptRef.current = { promise, resolve };
    setPromptOpen(true);
    return promise;
  }, []);

  const requireAuth = useCallback(async () => {
    if (statusRef.current === 'authenticated') return true;
    return openPrompt();
  }, [openPrompt]);

  // Initial identity check. A 401 simply means the visitor is signed out.
  useEffect(() => {
    let active = true;
    void fetchMe()
      .then((me) => {
        if (!active) return;
        if (me.role !== 'citizen') {
          void logout().catch(() => {});
          applyStatus('anonymous');
          return;
        }
        const existing = readAuthMeta();
        const meta = existing ?? { keepSignedIn: false, lastActivity: Date.now() };
        if (!existing) writeAuthMeta(meta);
        metaRef.current = meta;
        setUser(me);
        applyStatus('authenticated');
      })
      .catch(() => {
        if (active) applyStatus('anonymous');
      });
    return () => {
      active = false;
    };
  }, [applyStatus]);

  const finishSignIn = useCallback(
    async (keepSignedIn: boolean) => {
      const me = await loadIdentityAfterVerify();
      if (me.role !== 'citizen') {
        try {
          await logout();
        } catch {
          // The role rejection below is what matters; the server expires the session anyway.
        }
        throw new RoleNotAllowedError();
      }
      const meta: AuthMeta = { keepSignedIn, lastActivity: Date.now() };
      metaRef.current = meta;
      writeAuthMeta(meta);
      setUser(me);
      applyStatus('authenticated');
      resolvePrompt(true);
      void queryClient.invalidateQueries();
      return me;
    },
    [applyStatus, queryClient, resolvePrompt],
  );

  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch (error) {
      // An already-expired session is fine; a network failure keeps the local session so
      // the citizen can retry instead of being told they signed out when the server still trusts them.
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    metaRef.current = null;
    setUser(null);
    applyStatus('anonymous');
    queryClient.clear();
    try {
      window.sessionStorage.clear();
    } catch {
      // Storage may be unavailable.
    }
    clearAuthMeta();
  }, [applyStatus, queryClient]);

  const cancelPrompt = useCallback(() => {
    resolvePrompt(false);
  }, [resolvePrompt]);

  const withAuthRetry = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T> => {
      const run = async (attempt: number): Promise<T> => {
        try {
          return await operation();
        } catch (error) {
          if (attempt === 0 && error instanceof ApiError && error.status === 401) {
            // A 401 means the session is gone even when the UI still thinks it is signed in.
            const signedIn = await openPrompt();
            if (signedIn) return run(1);
          }
          throw error;
        }
      };
      return run(0);
    },
    [openPrompt],
  );

  // Any 401 from an authenticated data route opens the sign-in prompt over the current screen.
  useEffect(
    () =>
      setUnauthorizedHandler(() => {
        if (typeof window !== 'undefined' && window.location.pathname === '/signin') return;
        if (statusRef.current === 'authenticated') {
          metaRef.current = null;
          setUser(null);
          applyStatus('anonymous');
        }
        void openPrompt();
      }),
    [applyStatus, openPrompt],
  );

  // Idle timeout. The server also enforces it; this keeps the UI honest without storing a token.
  useEffect(() => {
    if (status !== 'authenticated') return;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const expire = () => {
      metaRef.current = null;
      setUser(null);
      applyStatus('anonymous');
      clearAuthMeta();
      resolvePrompt(false);
      queryClient.clear();
    };

    const schedule = () => {
      const meta = metaRef.current;
      if (!meta) return;
      const timeout = idleTimeoutFor(meta.keepSignedIn);
      const remaining = timeout - (Date.now() - meta.lastActivity);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(expire, Math.max(0, remaining));
    };

    const onActivity = () => {
      const meta = metaRef.current;
      if (!meta) return;
      const now = Date.now();
      if (now - meta.lastActivity >= ACTIVITY_WRITE_INTERVAL_MS) {
        const next = { ...meta, lastActivity: now };
        metaRef.current = next;
        writeAuthMeta(next);
      }
      schedule();
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') onActivity();
    };

    schedule();
    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, onActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, onActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [applyStatus, queryClient, resolvePrompt, status]);

  const value: AuthContextValue = {
    status,
    user,
    promptOpen,
    requireAuth,
    withAuthRetry,
    finishSignIn,
    cancelPrompt,
    signOut,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      {promptOpen ? (
        <Suspense fallback={null}>
          <SignInDialog
            open
            onOpenChange={(open) => {
              if (!open) cancelPrompt();
            }}
          />
        </Suspense>
      ) : null}
    </AuthContext.Provider>
  );
}
