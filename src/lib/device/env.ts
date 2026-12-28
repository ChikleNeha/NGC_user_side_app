export type TtsProvider = 'dev' | 'prod';

export interface ClientEnv {
  apiBaseUrl: string;
  ttsProvider: TtsProvider;
  useMocks: boolean;
  isDev: boolean;
}

type RawEnv = Record<string, string | boolean | undefined>;

/**
 * Parses and validates the build-time environment at runtime as a second line of defence.
 * The build itself already fails on invalid values through scripts/env.mjs.
 */
export function parseClientEnv(raw: RawEnv, isDev: boolean): ClientEnv {
  const problems: string[] = [];

  const baseRaw = typeof raw.VITE_API_BASE_URL === 'string' ? raw.VITE_API_BASE_URL.trim() : '';
  let apiBaseUrl = '';
  if (!baseRaw) {
    problems.push('VITE_API_BASE_URL is required.');
  } else {
    try {
      const url = new URL(baseRaw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        problems.push('VITE_API_BASE_URL must use http or https.');
      } else if (url.pathname !== '/' || url.search || url.hash) {
        problems.push('VITE_API_BASE_URL must be an origin only, without a path, query or hash.');
      } else {
        apiBaseUrl = url.origin;
      }
    } catch {
      problems.push('VITE_API_BASE_URL must be a valid URL.');
    }
  }

  const ttsRaw = typeof raw.VITE_TTS_PROVIDER === 'string' ? raw.VITE_TTS_PROVIDER.trim() : '';
  if (ttsRaw !== 'dev' && ttsRaw !== 'prod') {
    problems.push("VITE_TTS_PROVIDER must be 'dev' or 'prod'.");
  }

  const mocksRaw =
    raw.VITE_USE_MOCKS === true
      ? 'true'
      : raw.VITE_USE_MOCKS === false
        ? 'false'
        : typeof raw.VITE_USE_MOCKS === 'string'
          ? raw.VITE_USE_MOCKS.trim()
          : '';
  if (mocksRaw !== 'true' && mocksRaw !== 'false') {
    problems.push("VITE_USE_MOCKS must be 'true' or 'false'.");
  }

  const useMocks = mocksRaw === 'true';
  if (!isDev && useMocks) {
    problems.push('VITE_USE_MOCKS cannot be enabled outside development.');
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration: ${problems.join(' ')}`);
  }

  return {
    apiBaseUrl,
    ttsProvider: ttsRaw as TtsProvider,
    useMocks,
    isDev,
  };
}

export const env: ClientEnv = parseClientEnv(import.meta.env, import.meta.env.DEV);
