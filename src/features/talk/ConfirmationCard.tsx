import { CircleAlert, LoaderCircle, Volume2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { PendingConfirmation } from './talk-api';
import { ConfirmationSummary } from './typography-motion';

export interface ConfirmationCardProps {
  confirmation: PendingConfirmation;
  expired: boolean;
  expiresIn: string;
  deciding: 'confirm' | 'cancel' | null;
  errorText: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Reads the summary aloud. Always the browser voice: the summary is sensitive. */
  onReadAloud: () => void;
}

/**
 * Server-held confirmation. The summary is rendered exactly as sent (line breaks preserved,
 * no prefix inside it). Only these buttons call the decision endpoint; typed words never do.
 */
export function ConfirmationCard({
  confirmation,
  expired,
  expiresIn,
  deciding,
  errorText,
  onConfirm,
  onCancel,
  onReadAloud,
}: ConfirmationCardProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const summaryId = useId();
  const busy = deciding !== null;

  return (
    <section
      data-slot="confirmation-card"
      aria-labelledby={headingId}
      className="mt-5 rounded-card border border-line bg-surface px-5 py-5 shadow-float"
    >
      <h3 id={headingId} className="text-h2 text-ink">
        {t('talk.confirmation.title')}
      </h3>

      {expired ? (
        <p
          role="status"
          data-slot="confirmation-expired"
          className="mt-3 rounded-input bg-warn-bg px-3.5 py-3 text-body text-warn"
        >
          {t('talk.confirmation.expired')}
        </p>
      ) : (
        <p data-slot="confirmation-expiry" className="mt-1 text-small text-muted tabular-nums">
          {t('talk.confirmation.expiresIn', { time: expiresIn })}
        </p>
      )}

      <p
        id={summaryId}
        data-slot="confirmation-summary"
        className="text-pretty-wrap mt-4 text-body whitespace-pre-wrap text-ink"
      >
        <ConfirmationSummary summary={confirmation.summary} />
      </p>

      {errorText && !expired ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-input bg-danger-bg px-3.5 py-2.5 text-small text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
          <p>{errorText}</p>
        </div>
      ) : null}

      {!expired ? (
        <div className="mt-5 flex flex-col gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full whitespace-normal"
            onClick={onReadAloud}
            disabled={busy}
            data-slot="confirmation-read"
          >
            <Volume2 aria-hidden="true" className="size-5" strokeWidth={1.75} />
            {t('talk.confirmation.readItToMe')}
          </Button>
          <Button
            type="button"
            size="lg"
            className="w-full whitespace-normal"
            onClick={onConfirm}
            disabled={busy}
          >
            {deciding === 'confirm' ? (
              <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
            ) : null}
            {deciding === 'confirm'
              ? t('talk.confirmation.filing')
              : t('talk.confirmation.confirm')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full whitespace-normal"
            onClick={onCancel}
            disabled={busy}
          >
            {deciding === 'cancel' ? (
              <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
            ) : null}
            {deciding === 'cancel'
              ? t('talk.confirmation.changing')
              : t('talk.confirmation.cancel')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
