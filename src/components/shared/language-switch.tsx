import { useTranslation } from 'react-i18next';
import { LANGUAGE_ENDONYMS, LANGUAGE_SWITCH_LABELS, LANGUAGE_SWITCH_ORDER } from '@/lib/i18n';
import { usePreferences } from '@/lib/device/preferences';
import { cn } from '@/lib/utils';

/**
 * Compact three-way language switch: मराठी, हिन्दी, EN.
 * Each option is a 48 px touch target; the active option gets a small softly rounded ink
 * rectangle (not a pill) and is marked with aria-pressed.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const { t } = useTranslation();
  const language = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);

  return (
    <div
      role="group"
      aria-label={t('nav.language')}
      data-slot="language-switch"
      className={cn('flex shrink-0 items-center', className)}
    >
      {LANGUAGE_SWITCH_ORDER.map((code) => {
        const active = code === language;
        return (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={active}
            aria-label={LANGUAGE_ENDONYMS[code]}
            onClick={() => setLanguage(code)}
            className="group inline-flex h-12 min-w-12 cursor-pointer items-center justify-center rounded-xl px-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
          >
            <span
              className={cn(
                'inline-flex h-8 min-w-10 items-center justify-center rounded-lg px-2.5 text-small leading-normal transition-colors duration-200 ease-out',
                active
                  ? 'bg-ink font-semibold text-white'
                  : 'text-muted group-hover:bg-surface group-hover:text-ink',
              )}
            >
              {LANGUAGE_SWITCH_LABELS[code]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
