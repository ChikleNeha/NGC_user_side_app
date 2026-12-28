import { notifyUnauthorized } from '@/lib/auth/unauthorized';
import { env } from '@/lib/device/env';
import { i18n, isLanguage } from '@/lib/i18n';
import { createApiClient, readCsrfCookie } from './client';

/**
 * Paths that must never open the "sign in again" prompt themselves: starting or verifying
 * a code, checking the current identity, and signing out.
 */
function isQuietAuthPath(path: string): boolean {
  return (
    path.startsWith('/v1/auth/citizen/') || path === '/v1/auth/me' || path === '/v1/auth/logout'
  );
}

/**
 * Shared API client for the app.
 * - Base URL comes from VITE_API_BASE_URL; feature code passes `/v1/...` paths.
 * - `credentials: "include"` is always set.
 * - CSRF token is read from the readable `cc_csrf` cookie (UNVERIFIED against OpenAPI).
 * - Accept-Language follows the active UI language.
 */
export const api = createApiClient({
  baseUrl: env.apiBaseUrl,
  getLanguage: () => (isLanguage(i18n.language) ? i18n.language : 'en'),
  getCsrfToken: readCsrfCookie,
  onUnauthorized: (_error, path) => {
    if (!isQuietAuthPath(path)) notifyUnauthorized();
  },
});

export * from './client';
export * from './error-messages';
export * from './types';
