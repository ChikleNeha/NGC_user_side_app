import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChipButton } from '@/components/ui/chip';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusChip } from '@/components/ui/status-chip';
import { useAuth } from '@/features/auth/auth-context';
import {
  complaintListQueryKey,
  listMyComplaints,
  type ComplaintListFilter,
  type ComplaintListItem,
} from '@/features/complaints/complaints-api';
import { complaintStatusTone } from '@/features/complaints/status';
import { encodePublicRef } from '@/features/complaints/ref';
import { formatDate, formatRelativeTime, isLanguage } from '@/lib/i18n';

const FILTERS: readonly ComplaintListFilter[] = ['all', 'open', 'closed'];

function ComplaintsLoading() {
  return (
    <div className="mt-6 flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((index) => (
        <Card key={index}>
          <div className="flex items-start justify-between gap-3 px-5 pt-5">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-6 w-20 rounded-chip" />
          </div>
          <div className="px-5 pb-5">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="mt-2 h-4 w-1/3" />
          </div>
        </Card>
      ))}
    </div>
  );
}

function ComplaintCard({ item }: { item: ComplaintListItem }) {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : 'en';
  return (
    <Link
      to={`/c/${encodePublicRef(item.public_id)}`}
      className="block rounded-card focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-link"
      data-slot="complaint-card"
    >
      <Card className="transition-colors duration-150 hover:border-ink/35">
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <h2 className="text-h2 text-balance text-ink">{item.category_label}</h2>
          <StatusChip tone={complaintStatusTone(item.status)}>{item.status_label}</StatusChip>
        </div>
        <div className="px-5 pb-5">
          <p className="text-small text-muted">
            {t('complaints.list.filed', { date: formatDate(item.filed_at, language) })}
          </p>
          {item.last_update_at ? (
            <p className="text-small text-muted">
              {t('complaints.list.updated', {
                when: formatRelativeTime(item.last_update_at, language),
              })}
            </p>
          ) : null}
        </div>
      </Card>
    </Link>
  );
}

export function ComplaintsPage() {
  const { t } = useTranslation();
  const { status, requireAuth } = useAuth();
  const [filter, setFilter] = useState<ComplaintListFilter>('all');
  const [cursor, setCursor] = useState<string | null>(null);

  const query = useQuery({
    queryKey: [...complaintListQueryKey(filter), cursor ?? null],
    queryFn: () => listMyComplaints({ filter, cursor: cursor ?? undefined }),
    enabled: status === 'authenticated',
    retry: false,
  });

  if (status === 'checking') {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 md:py-12">
        <h1 className="text-h1 text-ink">{t('complaints.list.title')}</h1>
        <ComplaintsLoading />
      </div>
    );
  }

  if (status === 'anonymous') {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 md:py-12">
        <h1 className="text-h1 text-ink">{t('complaints.list.title')}</h1>
        <p className="mt-4 text-body text-muted">{t('complaints.signInPrompt')}</p>
        <Button className="mt-5" onClick={() => void requireAuth()}>
          {t('complaints.signIn')}
        </Button>
      </div>
    );
  }

  const items = query.data?.items ?? [];
  const filterLabels: Record<ComplaintListFilter, string> = {
    all: t('complaints.list.filters.all'),
    open: t('complaints.list.filters.open'),
    closed: t('complaints.list.filters.closed'),
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 md:py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-h1 text-balance text-ink">{t('complaints.list.title')}</h1>
        <Button asChild className="sm:whitespace-normal">
          <Link to="/">{t('complaints.list.report')}</Link>
        </Button>
      </div>
      <div
        role="group"
        aria-label={t('complaints.list.title')}
        className="mt-6 flex flex-wrap gap-2"
      >
        {FILTERS.map((key) => (
          <ChipButton
            key={key}
            tone="neutral"
            pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {filterLabels[key]}
          </ChipButton>
        ))}
      </div>

      {query.isPending ? (
        <ComplaintsLoading />
      ) : query.isError ? (
        <div className="mt-6">
          <ErrorState
            error={query.error}
            title={t('complaints.list.error')}
            onRetry={() => void query.refetch()}
            retryLabel={t('complaints.list.retry')}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6">
          <p className="text-body text-muted">{t('complaints.list.empty')}</p>
          <Button asChild className="mt-5">
            <Link to="/">{t('complaints.list.report')}</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-col gap-4">
            {items.map((item) => (
              <ComplaintCard key={item.public_id} item={item} />
            ))}
          </div>
          {query.data?.next_cursor ? (
            <div className="mt-6">
              <Button
                variant="secondary"
                onClick={() => setCursor(query.data?.next_cursor ?? null)}
              >
                {t('complaints.list.loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
