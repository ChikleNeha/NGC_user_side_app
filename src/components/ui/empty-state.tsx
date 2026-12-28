import type { LucideIcon } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

/** Calm, left-aligned empty state: what is missing and what to do next. */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div data-slot="empty-state" className={cn('flex flex-col items-start', className)}>
      {Icon ? (
        <span
          aria-hidden="true"
          className="mb-4 inline-flex size-12 items-center justify-center rounded-chip border border-line bg-surface text-muted"
        >
          <Icon className="size-6" strokeWidth={1.75} />
        </span>
      ) : null}
      <h2 className="text-h2 text-balance text-ink">{title}</h2>
      {description ? (
        <p className="text-pretty-wrap mt-2 max-w-prose text-body text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-5 flex flex-wrap items-center gap-3">{action}</div> : null}
    </div>
  );
}
