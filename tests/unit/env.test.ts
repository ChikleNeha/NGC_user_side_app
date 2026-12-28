import { describe, expect, it } from 'vitest';
import { EnvValidationError, validateClientEnv } from '../../scripts/env.mjs';
import { parseClientEnv } from '@/lib/device/env';

const valid = {
  VITE_API_BASE_URL: 'https://api.example.org',
  VITE_TTS_PROVIDER: 'prod',
  VITE_USE_MOCKS: 'false',
};

describe('validateClientEnv (build and dev gate)', () => {
  it('accepts a valid dev configuration and normalizes the origin', () => {
    expect(
      validateClientEnv(
        {
          VITE_API_BASE_URL: 'http://localhost:8000/',
          VITE_TTS_PROVIDER: 'dev',
          VITE_USE_MOCKS: 'true',
        },
        { command: 'serve' },
      ),
    ).toEqual({
      apiBaseUrl: 'http://localhost:8000',
      ttsProvider: 'dev',
      useMocks: true,
    });
  });

  it('accepts a valid production build configuration', () => {
    expect(validateClientEnv(valid, { command: 'build' })).toEqual({
      apiBaseUrl: 'https://api.example.org',
      ttsProvider: 'prod',
      useMocks: false,
    });
  });

  it('rejects missing values', () => {
    expect(() => validateClientEnv({}, { command: 'serve' })).toThrow(EnvValidationError);
    try {
      validateClientEnv({}, { command: 'serve' });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      expect((error as EnvValidationError).problems).toHaveLength(3);
    }
  });

  it('rejects an API base URL with a path or non-http protocol', () => {
    expect(() =>
      validateClientEnv({ ...valid, VITE_API_BASE_URL: 'https://api.example.org/v1' }),
    ).toThrow(/origin only/);
    expect(() =>
      validateClientEnv({ ...valid, VITE_API_BASE_URL: 'ftp://api.example.org' }),
    ).toThrow(/http or https/);
    expect(() => validateClientEnv({ ...valid, VITE_API_BASE_URL: 'not a url' })).toThrow(
      /valid URL/,
    );
  });

  it('rejects an unknown TTS provider or non-boolean mocks flag', () => {
    expect(() => validateClientEnv({ ...valid, VITE_TTS_PROVIDER: 'staging' })).toThrow(
      /VITE_TTS_PROVIDER/,
    );
    expect(() => validateClientEnv({ ...valid, VITE_USE_MOCKS: 'yes' })).toThrow(/VITE_USE_MOCKS/);
  });

  it('rejects server secrets that use the VITE_ prefix', () => {
    for (const key of ['VITE_SARVAM_API_KEY', 'VITE_TTS_API_KEY', 'VITE_APP_SECRET']) {
      expect(() => validateClientEnv({ ...valid, [key]: 'leaked' })).toThrow(
        /must not use the VITE_ prefix/,
      );
    }
    // Server-only names without the prefix are ignored by the client check.
    expect(
      validateClientEnv({
        ...valid,
        SARVAM_API_KEY: 'server-side',
        APP_ORIGIN: 'http://localhost:5173',
      }),
    ).toEqual({ apiBaseUrl: 'https://api.example.org', ttsProvider: 'prod', useMocks: false });
  });

  it('fails any build that enables the mock backend', () => {
    expect(() =>
      validateClientEnv({ ...valid, VITE_USE_MOCKS: 'true' }, { command: 'build' }),
    ).toThrow(/mock backend is for development only/);
  });
});

describe('parseClientEnv (runtime guard)', () => {
  it('parses a valid raw env object', () => {
    expect(
      parseClientEnv(
        {
          VITE_API_BASE_URL: 'https://api.example.org/',
          VITE_TTS_PROVIDER: 'prod',
          VITE_USE_MOCKS: 'false',
        },
        false,
      ),
    ).toEqual({
      apiBaseUrl: 'https://api.example.org',
      ttsProvider: 'prod',
      useMocks: false,
      isDev: false,
    });
  });

  it('rejects mocks outside development and invalid values', () => {
    expect(() => parseClientEnv({ ...valid, VITE_USE_MOCKS: 'true' }, false)).toThrow(
      /cannot be enabled outside development/,
    );
    expect(() => parseClientEnv({ ...valid, VITE_TTS_PROVIDER: 'bogus' }, true)).toThrow(
      /VITE_TTS_PROVIDER/,
    );
  });
});
