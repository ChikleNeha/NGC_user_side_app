import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LANGUAGE_SWITCH_ORDER, tIn } from '@/lib/i18n';
import { usePreferences } from '@/lib/device/preferences';
import { cn } from '@/lib/utils';

/**
 * First visit only. Three large language buttons, with the browser's language pre-highlighted.
 * A single tap chooses the language, stores it and enters the app.
 */
export function LanguageWelcome() {
  const { t } = useTranslation();
  const suggested = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);

  return (
    <main
      data-slot="language-welcome"
      className="flex min-h-dvh flex-col items-center bg-paper px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-ink"
    >
      <p className="wordmark" lang="en">
        {t('app.name')}
      </p>

      <div className="flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <h1 className="text-h1 text-ink">
          <span lang="en" className="block">
            {t('languageWelcome.heading', { lng: 'en' })}
          </span>
          <span lang="mr" className="block">
            {t('languageWelcome.heading', { lng: 'mr' })}
          </span>
          <span lang="hi" className="block">
            {t('languageWelcome.heading', { lng: 'hi' })}
          </span>
        </h1>

        <p id="language-options-label" className="sr-only">
          {t('languageWelcome.optionsLabel')}
        </p>
        <div
          role="group"
          aria-labelledby="language-options-label"
          data-slot="language-options"
          className="mt-8 flex flex-col gap-3"
        >
          {LANGUAGE_SWITCH_ORDER.map((code) => {
            const isSuggested = code === suggested;
            const tLanguage = tIn(code);
            return (
              <button
                key={code}
                type="button"
                lang={code}
                onClick={() => setLanguage(code)}
                className={cn(
                  'flex min-h-[4.5rem] w-full cursor-pointer items-center justify-between gap-4 rounded-card border-2 bg-surface px-5 py-4 text-left transition-[border-color,background-color,transform] duration-200 ease-out hover:border-ink/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link active:scale-[0.99] motion-reduce:active:scale-100',
                  isSuggested ? 'border-ink' : 'border-line',
                )}
              >
                <span className="flex flex-col">
                  <span className="text-h2 font-semibold text-ink">
                    {tLanguage(`languages.options.${code}`)}
                  </span>
                  {code !== 'en' ? (
                    <span lang="en" className="text-small text-muted">
                      {t('languages.englishNames.' + code)}
                    </span>
                  ) : null}
                </span>
                {isSuggested ? (
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-8 items-center justify-center rounded-chip bg-ink text-white"
                    >
                      <Check className="size-5" strokeWidth={2.25} />
                    </span>
                    <span className="text-small font-semibold text-ink">
                      {tLanguage('languageWelcome.suggested')}
                    </span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
