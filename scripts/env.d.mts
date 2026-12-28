export class EnvValidationError extends Error {
  problems: string[];
  constructor(problems: string[]);
}

export function validateClientEnv(
  raw: Record<string, string | undefined>,
  options?: { command?: 'serve' | 'build' },
): {
  apiBaseUrl: string;
  ttsProvider: 'dev' | 'prod';
  useMocks: boolean;
};
