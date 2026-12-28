// Validates the client environment contract. Shared by vite.config.ts (dev and build)
// and by unit tests. Throws EnvValidationError listing every problem at once.

export class EnvValidationError extends Error {
  constructor(problems) {
    super(`Invalid environment configuration:\n- ${problems.join('\n- ')}`);
    this.name = 'EnvValidationError';
    this.problems = problems;
  }
}

/**
 * @param {Record<string, string | undefined>} raw
 * @param {{ command?: 'serve' | 'build' }} [options]
 * @returns {{ apiBaseUrl: string, ttsProvider: 'dev' | 'prod', useMocks: boolean }}
 */
export function validateClientEnv(raw, { command = 'serve' } = {}) {
  const problems = [];

  const baseRaw = (raw.VITE_API_BASE_URL ?? '').trim();
  let apiBaseUrl = '';
  if (!baseRaw) {
    problems.push(
      'VITE_API_BASE_URL is required (backend origin, for example http://localhost:8000).',
    );
  } else {
    try {
      const url = new URL(baseRaw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        problems.push('VITE_API_BASE_URL must use http or https.');
      } else if (url.pathname !== '/' || url.search || url.hash) {
        problems.push(
          'VITE_API_BASE_URL must be an origin only, with no path, query or hash (the app adds /v1 itself).',
        );
      } else {
        apiBaseUrl = url.origin;
      }
    } catch {
      problems.push('VITE_API_BASE_URL must be a valid URL, for example http://localhost:8000.');
    }
  }

  const ttsRaw = (raw.VITE_TTS_PROVIDER ?? '').trim();
  /** @type {'dev' | 'prod'} */
  let ttsProvider = 'dev';
  if (ttsRaw !== 'dev' && ttsRaw !== 'prod') {
    problems.push("VITE_TTS_PROVIDER must be 'dev' or 'prod'.");
  } else {
    ttsProvider = ttsRaw;
  }

  const mocksRaw = (raw.VITE_USE_MOCKS ?? '').trim();
  let useMocks = false;
  if (mocksRaw !== 'true' && mocksRaw !== 'false') {
    problems.push("VITE_USE_MOCKS must be 'true' or 'false'.");
  } else {
    useMocks = mocksRaw === 'true';
  }

  // Server secrets (Sarvam key and friends) must never carry the VITE_ prefix: Vite inlines
  // every VITE_ variable into the client bundle.
  for (const key of Object.keys(raw)) {
    if (key.startsWith('VITE_') && /SARVAM|API_KEY|SECRET/i.test(key)) {
      problems.push(
        `${key} must not use the VITE_ prefix: server secrets stay on the server (see .env.example).`,
      );
    }
  }

  if (command === 'build' && useMocks) {
    problems.push(
      'VITE_USE_MOCKS must be false for builds: the mock backend is for development only and must not ship.',
    );
  }

  if (problems.length > 0) {
    throw new EnvValidationError(problems);
  }

  return { apiBaseUrl, ttsProvider, useMocks };
}
