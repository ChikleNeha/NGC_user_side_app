import { Check, CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';
import { createDataRequest, type DataRequestType } from './settings-api';

const REQUEST_TYPES: readonly DataRequestType[] = ['access', 'correction', 'deletion'];

type View = 'choose' | 'confirm' | 'sent';

export interface DataRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Choose a data request, confirm it, then send it. Mounted only while open. */
export function DataRequestDialog({ open, onOpenChange }: DataRequestDialogProps) {
  const { t } = useTranslation();
  const { withAuthRetry } = useAuth();
  const [view, setView] = useState<View>('choose');
  const [type, setType] = useState<DataRequestType>('access');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await withAuthRetry(() => createDataRequest(type));
      setView('sent');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setView('confirm');
  }

  const typeLabel = t(`settings.data.${type}`);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        {view === 'choose' ? (
          <>
            <DialogTitle>{t('settings.data.dialogTitle')}</DialogTitle>
            <DialogDescription>{t('settings.data.dialogDescription')}</DialogDescription>
            <form onSubmit={handleSubmit} className="mt-5">
              <fieldset>
                <legend className="mb-3 text-small font-semibold text-ink">
                  {t('settings.data.typeLabel')}
                </legend>
                <div className="flex flex-col gap-2.5">
                  {REQUEST_TYPES.map((option) => {
                    const active = option === type;
                    const inputId = `data-request-${option}`;
                    const descriptionId = `data-request-${option}-description`;
                    return (
                      <div
                        key={option}
                        className={cn(
                          'flex min-h-12 items-start gap-3 rounded-card border-2 px-4 py-3.5 transition-colors duration-150 ease-out focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-link',
                          active
                            ? 'border-ink bg-paper'
                            : 'border-line bg-surface hover:border-ink/35',
                        )}
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name="data-request-type"
                          value={option}
                          checked={active}
                          onChange={() => setType(option)}
                          aria-describedby={descriptionId}
                          className="mt-1.5 size-5 shrink-0 cursor-pointer accent-ink"
                        />
                        <label htmlFor={inputId} className="min-w-0 cursor-pointer">
                          <span className="block text-body font-semibold text-ink">
                            {t(`settings.data.${option}`)}
                          </span>
                          <span id={descriptionId} className="block text-small text-muted">
                            {t(`settings.data.${option}Description`)}
                          </span>
                        </label>
                      </div>
                    );
                  })}
                </div>
              </fieldset>
              <Button type="submit" size="lg" className="mt-6 w-full">
                {t('settings.data.continue')}
              </Button>
            </form>
          </>
        ) : null}

        {view === 'confirm' ? (
          <>
            <DialogTitle>{t('settings.data.confirmTitle')}</DialogTitle>
            <DialogDescription>
              {type === 'deletion'
                ? t('settings.data.confirmBodyDeletion')
                : t('settings.data.confirmBody', { type: typeLabel })}
            </DialogDescription>
            <p className="mt-5 inline-flex rounded-chip border border-line bg-paper px-4 py-2 text-body font-semibold text-ink">
              {typeLabel}
            </p>
            {failed ? (
              <p
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-input bg-danger-bg px-4 py-3 text-body text-danger"
              >
                <CircleAlert aria-hidden="true" className="mt-1 size-5 shrink-0" strokeWidth={2} />
                <span>{t('settings.data.error')}</span>
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setFailed(false);
                  setView('choose');
                }}
                disabled={busy}
              >
                {t('settings.data.back')}
              </Button>
              <Button type="button" onClick={() => void send()} disabled={busy}>
                {busy ? t('settings.data.sending') : t('settings.data.send')}
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {view === 'sent' ? (
          <>
            <span
              aria-hidden="true"
              className="mb-4 inline-flex size-12 items-center justify-center rounded-chip bg-success-bg text-success"
            >
              <Check className="size-6" strokeWidth={2.25} />
            </span>
            <DialogTitle>{t('settings.data.sentTitle')}</DialogTitle>
            <DialogDescription>{t('settings.data.sentBody')}</DialogDescription>
            <DialogFooter>
              <Button type="button" onClick={() => onOpenChange(false)}>
                {t('settings.data.done')}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
