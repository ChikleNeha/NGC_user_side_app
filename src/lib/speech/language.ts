import type { Language } from '@/lib/i18n/language';

/** BCP-47 tags used for speech recognition and browser speech synthesis. */
export const SPEECH_LOCALE: Record<Language, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  hi: 'hi-IN',
};

export function speechLocale(language: Language): string {
  return SPEECH_LOCALE[language];
}
