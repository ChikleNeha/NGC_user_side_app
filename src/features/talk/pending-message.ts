/**
 * The one piece of conversation text allowed in sessionStorage: a first message typed while
 * signed out, waiting for sign-in. Cleared as soon as it is sent, dismissed or signed out.
 * Transcripts, replies and phone numbers are never stored.
 */
export const PENDING_MESSAGE_STORAGE_KEY = 'cc.talk.pending';

export const MAX_MESSAGE_LENGTH = 4000;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readPendingMessage(store: Storage | null = storage()): string | null {
  try {
    const raw = store?.getItem(PENDING_MESSAGE_STORAGE_KEY);
    if (!raw) return null;
    const message = raw.trim();
    return message.length > 0 && message.length <= MAX_MESSAGE_LENGTH ? message : null;
  } catch {
    return null;
  }
}

export function writePendingMessage(message: string, store: Storage | null = storage()): void {
  try {
    store?.setItem(PENDING_MESSAGE_STORAGE_KEY, message);
  } catch {
    // Memory still holds the message for this page.
  }
}

export function clearPendingMessage(store: Storage | null = storage()): void {
  try {
    store?.removeItem(PENDING_MESSAGE_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}
