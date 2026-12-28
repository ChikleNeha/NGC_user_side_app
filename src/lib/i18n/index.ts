import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { ensureDevanagariFont } from './fonts';
import { SUPPORTED_LANGUAGES, type Language } from './language';
import en from './locales/en.json';
import hi from './locales/hi.json';
import mr from './locales/mr.json';

export const i18n = i18next.createInstance();

let initialized = false;

export function applyDocumentLanguage(language: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
  }
}

/** Initializes i18next once with the chosen language and applies <html lang>. */
export async function initI18n(language: Language): Promise<void> {
  if (!initialized) {
    await i18n.use(initReactI18next).init({
      resources: {
        en: { translation: en },
        mr: { translation: mr },
        hi: { translation: hi },
      },
      lng: language,
      fallbackLng: 'en',
      supportedLngs: [...SUPPORTED_LANGUAGES],
      load: 'currentOnly',
      interpolation: { escapeValue: false },
      returnNull: false,
      react: { useSuspense: false },
    });
    initialized = true;
  } else if (i18n.language !== language) {
    await i18n.changeLanguage(language);
  }

  applyDocumentLanguage(language);
  void ensureDevanagariFont(language);
}

/** Switches the active language, updates <html lang> and loads Devanagari faces when needed. */
export async function changeAppLanguage(language: Language): Promise<void> {
  if (i18n.language !== language) {
    await i18n.changeLanguage(language);
  }
  applyDocumentLanguage(language);
  void ensureDevanagariFont(language);
}

/** A translator fixed to one language, used by the first-visit language buttons. */
export function tIn(language: Language) {
  return i18n.getFixedT(language);
}

export {
  formatDate,
  formatDateTime,
  formatRelativeTime,
  DISPLAY_TIME_ZONE,
  INTL_LOCALES,
} from './format';
export {
  SUPPORTED_LANGUAGES,
  LANGUAGE_ENDONYMS,
  LANGUAGE_SWITCH_LABELS,
  LANGUAGE_SWITCH_ORDER,
  isLanguage,
  detectBrowserLanguage,
  readStoredLanguage,
  storeLanguage,
} from './language';
export type { Language } from './language';
