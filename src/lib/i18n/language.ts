export const SUPPORTED_LANGUAGES = ['en', 'mr', 'hi'] as const;

export type Language = (typeof SUPPORTED_LANGUAGES)[number];

/** Language choice for the first visit and the header switch. Not restricted data. */
export const LANGUAGE_STORAGE_KEY = 'cc.language';

/** Endonyms: each language's name in itself. */
export const LANGUAGE_ENDONYMS: Record<Language, string> = {
  en: 'English',
  mr: 'मराठी',
  hi: 'हिन्दी',
};

/** Compact labels for the top bar switch, in the order shown. */
export const LANGUAGE_SWITCH_LABELS: Record<Language, string> = {
  mr: 'मराठी',
  hi: 'हिन्दी',
  en: 'EN',
};

/** Order of the language switch: Marathi, Hindi, English. */
export const LANGUAGE_SWITCH_ORDER: readonly Language[] = ['mr', 'hi', 'en'];

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/** Picks the first supported browser language, falling back to English. */
export function detectBrowserLanguage(candidates: readonly string[] | undefined | null): Language {
  for (const tag of candidates ?? []) {
    const primary = tag.toLowerCase().split('-')[0];
    if (isLanguage(primary)) return primary;
  }
  return 'en';
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readStoredLanguage(storage: Pick<Storage, 'getItem'> | null = defaultStorage()) {
  if (!storage) return null;
  try {
    const value = storage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

export function storeLanguage(
  language: Language,
  storage: Pick<Storage, 'setItem'> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage can be unavailable (private mode, full quota). The choice still applies for this visit.
  }
}

export function clearStoredLanguage(
  storage: Pick<Storage, 'removeItem'> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(LANGUAGE_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}
