/**
 * Tiny bridge between the API client (which has no React context) and the auth provider.
 * The API layer calls `notifyUnauthorized` when an authenticated request returns 401.
 */
type UnauthorizedHandler = () => void;

let handler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(next: UnauthorizedHandler | null): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function notifyUnauthorized(): void {
  handler?.();
}
