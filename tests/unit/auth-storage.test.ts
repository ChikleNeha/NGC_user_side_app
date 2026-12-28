import { describe, expect, it } from 'vitest';
import {
  AUTH_META_STORAGE_KEY,
  clearAuthMeta,
  IDLE_TIMEOUT_MS,
  idleTimeoutFor,
  readAuthMeta,
  REMEMBERED_IDLE_TIMEOUT_MS,
  writeAuthMeta,
} from '@/features/auth/auth-session-storage';
import { DEVICE_ID_STORAGE_KEY, getOrCreateDeviceId } from '@/features/auth/device-id';

function memoryStore(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('session bookkeeping storage', () => {
  it('round-trips only the keep-signed-in flag and last activity', () => {
    const store = memoryStore();
    writeAuthMeta({ keepSignedIn: true, lastActivity: 1_700_000_000_000 }, store);
    expect(readAuthMeta(store)).toEqual({ keepSignedIn: true, lastActivity: 1_700_000_000_000 });
    expect(store.data.get(AUTH_META_STORAGE_KEY)).toBe(
      '{"keepSignedIn":true,"lastActivity":1700000000000}',
    );

    clearAuthMeta(store);
    expect(readAuthMeta(store)).toBeNull();
  });

  it('rejects malformed session meta', () => {
    const store = memoryStore();
    store.setItem(AUTH_META_STORAGE_KEY, '{"keepSignedIn":"yes","lastActivity":1}');
    expect(readAuthMeta(store)).toBeNull();
    store.setItem(AUTH_META_STORAGE_KEY, '{"keepSignedIn":true,"lastActivity":"soon"}');
    expect(readAuthMeta(store)).toBeNull();
    store.setItem(AUTH_META_STORAGE_KEY, 'not json');
    expect(readAuthMeta(store)).toBeNull();
  });

  it('uses a 30 minute idle window, or 14 days when remembered', () => {
    expect(IDLE_TIMEOUT_MS).toBe(1_800_000);
    expect(REMEMBERED_IDLE_TIMEOUT_MS).toBe(1_209_600_000);
    expect(idleTimeoutFor(false)).toBe(IDLE_TIMEOUT_MS);
    expect(idleTimeoutFor(true)).toBe(REMEMBERED_IDLE_TIMEOUT_MS);
  });
});

describe('device id', () => {
  it('creates one random id on first use and reuses it afterwards', () => {
    const store = memoryStore();
    const first = getOrCreateDeviceId(store);
    expect(first.length).toBeGreaterThanOrEqual(16);
    expect(store.data.get(DEVICE_ID_STORAGE_KEY)).toBe(first);
    expect(getOrCreateDeviceId(store)).toBe(first);
  });

  it('still returns an id when storage throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const first = getOrCreateDeviceId(throwing);
    const second = getOrCreateDeviceId(throwing);
    expect(first.length).toBeGreaterThanOrEqual(16);
    expect(second.length).toBeGreaterThanOrEqual(16);
  });
});
