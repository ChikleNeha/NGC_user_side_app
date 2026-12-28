import { CLIENT_ERROR_CODES, PROBLEM_CODES } from './types';

const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set<string>([
  ...PROBLEM_CODES,
  ...CLIENT_ERROR_CODES,
]);

/**
 * Maps an API or client error code to its localization key.
 * Unknown backend codes fall back to a generic localized message.
 */
export function errorMessageKey(code: string | null | undefined): string {
  return code && KNOWN_ERROR_CODES.has(code) ? `errors.codes.${code}` : 'errors.codes.UNKNOWN';
}
