import { createContext, useContext } from 'react';
import type { AuthUser } from './auth-api';

export type AuthStatus = 'checking' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  promptOpen: boolean;
  /** Resolves true after a citizen signs in, false if the prompt was dismissed. */
  requireAuth: () => Promise<boolean>;
  /** Runs an API operation; on 401 asks the citizen to sign in, then retries it once. */
  withAuthRetry: <T>(operation: () => Promise<T>) => Promise<T>;
  /** After OTP verification: loads the identity, rejects non-citizens and stores session meta. */
  finishSignIn: (keepSignedIn: boolean) => Promise<AuthUser>;
  cancelPrompt: () => void;
  signOut: () => Promise<void>;
}

/**
 * Signed-out fallback so isolated component tests (and any screen rendered outside the
 * provider) keep working. The real app always wraps routes in AuthProvider.
 */
const fallbackContext: AuthContextValue = {
  status: 'anonymous',
  user: null,
  promptOpen: false,
  requireAuth: async () => false,
  withAuthRetry: async (operation) => operation(),
  finishSignIn: async () => {
    throw new Error('AuthProvider is missing.');
  },
  cancelPrompt: () => {},
  signOut: async () => {},
};

export const AuthContext = createContext<AuthContextValue>(fallbackContext);

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
