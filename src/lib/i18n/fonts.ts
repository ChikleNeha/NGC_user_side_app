import type { Language } from './language';

/**
 * Devanagari faces are code-split and fetched only when Marathi or Hindi is active.
 * Newsreader (Latin) is loaded eagerly in main.tsx.
 */
let devanagariLoaded = false;
let loading: Promise<void> | null = null;

export function ensureDevanagariFont(language: Language): Promise<void> {
  if (language === 'en' || devanagariLoaded) return Promise.resolve();

  if (!loading) {
    loading = Promise.all([
      import('@fontsource/noto-serif-devanagari/devanagari-400.css'),
      import('@fontsource/noto-serif-devanagari/devanagari-600.css'),
    ])
      .then(() => {
        devanagariLoaded = true;
      })
      .catch((error: unknown) => {
        loading = null;
        console.error('Could not load the Devanagari font files.', error);
      });
  }

  return loading;
}

/** Test helper only. */
export function resetDevanagariFontStateForTests(): void {
  devanagariLoaded = false;
  loading = null;
}
