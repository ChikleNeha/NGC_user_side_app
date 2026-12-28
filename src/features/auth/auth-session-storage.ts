/**
 * Session bookkeeping for the tab. Contains no token, phone number or complaint text:
 * only the keep-signed-in choice and the last activity time used for the idle timeout.
 */
export const AUTH_META_STORAGE_KEY = 'cc.auth.meta';

export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const REMEMBERED_IDLE_TIMEOUT_MS = 14 * 24 * 60 * 60 * 1000;

export interface AuthMeta {
  keepSignedIn: boolean;
  lastActivity: number;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readAuthMeta(store: Storage | null = storage()): AuthMeta | null {
  try {
    const raw = store?.getItem(AUTH_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const candidate = parsed as Partial<AuthMeta>;
    if (
      typeof candidate.keepSignedIn !== 'boolean' ||
      typeof candidate.lastActivity !== 'number' ||
      !Number.isFinite(candidate.lastActivity)
    ) {
      return null;
    }
    return { keepSignedIn: candidate.keepSignedIn, lastActivity: candidate.lastActivity };
  } catch {
    return null;
  }
}

export function writeAuthMeta(meta: AuthMeta, store: Storage | null = storage()): void {
  try {
    store?.setItem(AUTH_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // The session still works for this page; only the reload hint is lost.
  }
}

export function clearAuthMeta(store: Storage | null = storage()): void {
  try {
    store?.removeItem(AUTH_META_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

export function idleTimeoutFor(keepSignedIn: boolean): number {
  return keepSignedIn ? REMEMBERED_IDLE_TIMEOUT_MS : IDLE_TIMEOUT_MS;
}
