import { CircleAlert, Copy, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/lib/api/client';
import { errorMessageKey } from '@/lib/api/error-messages';
import { copyText } from '@/lib/device/clipboard';
import { cn } from '@/lib/utils';
import { Button } from './button';

export interface ErrorStateProps {
  /** When this is an ApiError, the message is chosen by its `code` and trace_id becomes the support code. */
  error?: unknown;
  title?: string;
  /** Fallback message for non-API errors (for example a render error caught by a route boundary). */
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

type CopyStatus = 'idle' | 'copied' | 'failed';

export function ErrorState({
  error,
  title,
  description,
  onRetry,
  retryLabel,
  className,
}: ErrorStateProps) {
  const { t } = useTranslation();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');

  const apiError = error instanceof ApiError ? error : null;
  const hasError = error !== undefined && error !== null;
  const traceId = apiError?.traceId;

  const heading = title ?? t('errors.title');
  const message = apiError
    ? t(errorMessageKey(apiError.code))
    : (description ?? (hasError ? t('errors.codes.UNKNOWN') : ''));

  async function handleCopy() {
    if (!traceId) return;
    const copied = await copyText(traceId);
    setCopyStatus(copied ? 'copied' : 'failed');
    // Loaded on demand: the toast library stays out of the initial shell bundle.
    const { toast } = await import('sonner');
    if (copied) {
      toast.success(t('errors.supportCodeCopied'));
    } else {
      toast.error(t('errors.copyFailed'));
    }
  }

  return (
    <div
      role="alert"
      data-slot="error-state"
      className={cn('flex flex-col items-start', className)}
    >
      <span
        aria-hidden="true"
        className="mb-4 inline-flex size-12 items-center justify-center rounded-chip bg-danger-bg text-danger"
      >
        <CircleAlert className="size-6" strokeWidth={1.75} />
      </span>
      <h2 className="text-h2 text-balance text-ink">{heading}</h2>
      {message ? (
        <p className="text-pretty-wrap mt-2 max-w-prose text-body text-muted">{message}</p>
      ) : null}

      {traceId ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-small text-muted">{t('errors.supportCode')}</span>
          <code className="rounded-input border border-line bg-surface px-2 py-1 font-mono text-small break-all text-ink">
            {traceId}
          </code>
        </div>
      ) : null}

      {onRetry || traceId ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {onRetry ? (
            <Button variant="secondary" onClick={onRetry}>
              <RotateCw aria-hidden="true" className="size-[1.125rem]" />
              {retryLabel ?? t('errors.retry')}
            </Button>
          ) : null}
          {traceId ? (
            <Button variant="ghost" onClick={() => void handleCopy()}>
              <Copy aria-hidden="true" className="size-[1.125rem]" />
              {t('errors.copySupportCode')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <p
        role="status"
        aria-live="polite"
        className={cn(
          'mt-2 min-h-6 text-small',
          copyStatus === 'failed' ? 'text-danger' : 'text-ink',
        )}
      >
        {copyStatus === 'copied'
          ? t('errors.supportCodeCopied')
          : copyStatus === 'failed'
            ? t('errors.copyFailed')
            : ''}
      </p>
    </div>
  );
}
