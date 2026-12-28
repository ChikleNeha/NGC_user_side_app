/**
 * A complaint URL uses the base64url form of public_id as its :ref segment.
 * It is cosmetic only: every lookup is authorised by the backend against the session owner.
 */
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function encodePublicRef(publicId: string): string {
  const bytes = new TextEncoder().encode(publicId);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns null for anything that is not unpadded base64url of valid UTF-8. */
export function decodePublicRef(ref: string | null | undefined): string | null {
  if (!ref || !BASE64URL.test(ref) || ref.length % 4 === 1) return null;
  const base64 = ref.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}
