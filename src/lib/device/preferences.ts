import { create } from 'zustand';
import {
  changeAppLanguage,
  detectBrowserLanguage,
  initI18n,
  readStoredLanguage,
  storeLanguage,
  type Language,
} from '@/lib/i18n';

export interface PreferencesState {
  language: Language;
  /** False only on the very first visit, before a language has been stored. */
  languageChosen: boolean;
  setLanguage: (language: Language) => void;
}

export const usePreferences = create<PreferencesState>((set) => ({
  language: 'en',
  languageChosen: false,
  setLanguage: (language) => {
    storeLanguage(language);
    set({ language, languageChosen: true });
    void changeAppLanguage(language);
  },
}));

/**
 * Reads the stored language (or the browser's preference on a first visit),
 * starts i18next and loads Devanagari faces when needed. Call once before rendering.
 */
export async function bootstrapPreferences(): Promise<void> {
  const stored = readStoredLanguage();
  const browserLanguages =
    typeof navigator !== 'undefined'
      ? (navigator.languages ?? (navigator.language ? [navigator.language] : []))
      : [];
  const language = stored ?? detectBrowserLanguage(browserLanguages);
  usePreferences.setState({ language, languageChosen: stored !== null });
  await initI18n(language);
}
