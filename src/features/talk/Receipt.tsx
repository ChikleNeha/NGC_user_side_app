import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import type { ComplaintDetail } from '@/features/complaints/complaints-api';
import { PromiseList } from '@/features/complaints/PromiseList';
import { encodePublicRef } from '@/features/complaints/ref';

export interface ReceiptProps {
  publicId: string;
  detail: ComplaintDetail | undefined;
  loading: boolean;
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}

/**
 * Filing receipt. It intentionally shows no complaint number: promises come from
 * GET /v1/complaints/{public_id}. Uploads are behind VITE_FEATURE_UPLOADS (off until the
 * upload contract is published), so no add-photo control is rendered.
 */
export function Receipt({ publicId, detail, loading, error, retrying, onRetry }: ReceiptProps) {
  const { t } = useTranslation();

  return (
    <section
      data-slot="receipt"
      aria-labelledby="receipt-heading"
      className="mt-6 rounded-card border border-line bg-surface px-5 py-6"
    >
      <span
        aria-hidden="true"
        data-slot="receipt-check"
        className="inline-flex size-12 items-center justify-center rounded-chip bg-success-bg text-success"
      >
        {/* The check path draws first; the heading follows once it is nearly done. */}
        <svg viewBox="0 0 24 24" fill="none" className="size-7" aria-hidden="true">
          <circle
            className="receipt-check-ring"
            cx="12"
            cy="12"
            r="9.5"
            pathLength={1}
            stroke="currentColor"
            strokeWidth="1.6"
            strokeOpacity="0.35"
          />
          <path
            className="receipt-check-path"
            d="M7.4 12.4l3 3.1 6.2-6.7"
            pathLength={1}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <h2 id="receipt-heading" className="receipt-heading mt-3 text-h2 text-ink">
        {t('talk.receipt.title')}
      </h2>

      {loading ? (
        <div role="status" className="mt-5">
          <p className="text-body text-muted">{t('talk.receipt.loading')}</p>
          <div className="mt-4 space-y-3" aria-hidden="true">
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-8 w-1/2 rounded-chip" />
            <Skeleton className="h-5 w-3/5" />
          </div>
        </div>
      ) : error ? (
        <div className="mt-4">
          <ErrorState
            error={error}
            title={t('talk.receipt.loadError')}
            onRetry={onRetry}
            retryLabel={retrying ? t('talk.receipt.retrying') : t('talk.receipt.retry')}
          />
          {retrying ? (
            <LoaderCircle
              aria-hidden="true"
              className="mt-2 size-5 text-muted motion-safe:animate-spin"
            />
          ) : null}
        </div>
      ) : detail ? (
        <>
          <PromiseList
            promises={detail.promises}
            ariaLabel={t('talk.receipt.promisesLabel')}
            emptyText={t('talk.receipt.noPromises')}
            className="mt-4"
          />

          <p className="text-pretty-wrap mt-5 border-t border-line pt-4 text-body text-muted">
            {t('talk.receipt.next')}
          </p>

          <div className="mt-5 flex flex-col gap-2.5">
            <Button asChild size="lg" className="w-full whitespace-normal">
              <Link to={`/c/${encodePublicRef(publicId)}`}>{t('talk.receipt.track')}</Link>
            </Button>
            {/* Uploads (VITE_FEATURE_UPLOADS) stay hidden until the upload contract exists. */}
          </div>
        </>
      ) : null}
    </section>
  );
}
