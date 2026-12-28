import { CircleCheck, CircleHelp, CircleX, Clock3, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StatusChip, type StatusTone } from '@/components/ui/status-chip';
import { formatDate, isLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ComplaintPromise } from './complaints-api';

interface PromiseStatusView {
  key: string | null;
  tone: StatusTone;
  icon: LucideIcon;
}

const PROMISE_STATUS: Record<string, PromiseStatusView> = {
  pending: { key: 'talk.promises.status.pending', tone: 'warn', icon: Clock3 },
  kept: { key: 'talk.promises.status.kept', tone: 'success', icon: CircleCheck },
  broken: { key: 'talk.promises.status.broken', tone: 'danger', icon: CircleX },
};

export interface PromiseListProps {
  promises: ComplaintPromise[];
  ariaLabel: string;
  /** Shown instead of the list when there are no promises. */
  emptyText?: string;
  className?: string;
}

/** Promise rows shared by the filing receipt and the complaint detail page. */
export function PromiseList({ promises, ariaLabel, emptyText, className }: PromiseListProps) {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : 'en';

  if (promises.length === 0) {
    return emptyText ? <p className="mt-2 text-body text-muted">{emptyText}</p> : null;
  }

  return (
    <ul
      data-slot="promises"
      aria-label={ariaLabel}
      className={cn('divide-y divide-line', className)}
    >
      {promises.map((promise, index) => {
        const status = PROMISE_STATUS[promise.status] ?? {
          key: null,
          tone: 'neutral' as const,
          icon: CircleHelp,
        };
        const due = promise.due_at ? safeDate(promise.due_at, language) : null;
        const label = status.key ? t(status.key) : promise.status.replaceAll('_', ' ');

        return (
          <li
            key={`${promise.kind}-${index}`}
            data-slot="promise"
            className="py-3.5 first:pt-0 last:pb-0"
          >
            <p className="text-pretty-wrap text-body text-ink">{promise.text}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-small text-muted">
                {due ? t('talk.promises.due', { date: due }) : t('talk.promises.noDueDate')}
              </span>
              <StatusChip tone={status.tone} icon={status.icon}>
                {label}
              </StatusChip>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function safeDate(value: string, language: 'en' | 'mr' | 'hi'): string | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : formatDate(date, language);
}
