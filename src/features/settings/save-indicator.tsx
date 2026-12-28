import { Check, CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SaveState } from './use-save-status';

/** Reserved-width status slot so the card header does not jump when "Saved" appears. */
export function SaveIndicator({ state }: { state: SaveState }) {
  const { t } = useTranslation();
  return (
    <span
      role="status"
      aria-live="polite"
      data-save-state={state}
      className="inline-flex min-h-6 shrink-0 items-center gap-1.5 text-small"
    >
      {state === 'saved' ? (
        <>
          <Check aria-hidden="true" className="size-4 text-success" strokeWidth={2.25} />
          <span className="font-semibold text-success">{t('settings.saved')}</span>
        </>
      ) : null}
      {state === 'saving' ? <span className="text-muted">{t('settings.saving')}</span> : null}
      {state === 'error' ? (
        <>
          <CircleAlert aria-hidden="true" className="size-4 text-danger" strokeWidth={2.25} />
          <span className="font-semibold text-danger">{t('settings.saveError')}</span>
        </>
      ) : null}
    </span>
  );
}
