/** Local-only random device identifier sent with OTP verification (spec §5.2, §5.5). */
export const DEVICE_ID_STORAGE_KEY = 'cc.device_id';

function randomId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = cryptoObj.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Returns the stored random device id, creating and storing one on first use. */
export function getOrCreateDeviceId(
  store: Pick<Storage, 'getItem' | 'setItem'> | null = storage(),
) {
  try {
    const existing = store?.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing) return existing;
    const created = randomId();
    store?.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return randomId();
  }
}
