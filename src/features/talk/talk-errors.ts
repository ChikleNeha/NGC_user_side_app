import { ApiError } from '@/lib/api';

export interface TalkError {
  key: string;
  countdown?: boolean;
}

/** Maps a send failure to copy that makes clear the typed text is still in the composer. */
export function sendErrorFor(error: unknown): TalkError {
  if (!(error instanceof ApiError)) return { key: 'talk.errors.network' };
  if (error.status === 429) return { key: 'talk.errors.rateLimited', countdown: true };
  if (error.code === 'NETWORK') return { key: 'talk.errors.network' };
  if (error.code === 'TIMEOUT' || error.code === 'TOOL_TIMEOUT') {
    return { key: 'talk.errors.timeout' };
  }
  if (
    error.status === 503 ||
    error.status === 502 ||
    error.status === 504 ||
    error.status === 500 ||
    error.code === 'UPSTREAM_UNAVAILABLE' ||
    error.code === 'CIRCUIT_OPEN' ||
    error.code === 'INTERNAL'
  ) {
    return { key: 'talk.errors.unavailable' };
  }
  return { key: 'errors.codes.' + error.code };
}

/** True when the decision endpoint reports that the server-held confirmation is no longer usable. */
export function isExpiredConfirmationError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  const code = error.code.toUpperCase();
  if (code === 'CONFIRMATION_EXPIRED' || code === 'EXPIRED' || error.status === 410) return true;
  return error.status === 409 && /expir/i.test(error.message);
}

export function isRateLimitError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 429;
}
