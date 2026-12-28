import { Circle, CircleAlert, CircleCheck, Clock3, Inbox, type LucideIcon } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export type StatusTone = 'success' | 'warn' | 'info' | 'danger' | 'neutral';

const toneClasses: Record<StatusTone, string> = {
  success: 'border-success/25 bg-success-bg text-success',
  warn: 'border-warn/25 bg-warn-bg text-warn',
  info: 'border-info/25 bg-info-bg text-info',
  danger: 'border-danger/25 bg-danger-bg text-danger',
  neutral: 'border-line bg-paper text-muted',
};

/**
 * Default icons only support the tone; the text label always carries the meaning,
 * so status is never communicated by colour alone.
 */
const toneIcons: Record<StatusTone, LucideIcon> = {
  success: CircleCheck,
  warn: Clock3,
  info: Inbox,
  danger: CircleAlert,
  neutral: Circle,
};

export interface StatusChipProps extends Omit<React.ComponentProps<'span'>, 'children'> {
  tone: StatusTone;
  icon?: LucideIcon;
  children: React.ReactNode;
}

export function StatusChip({ tone, icon, children, className, ...props }: StatusChipProps) {
  const Icon = icon ?? toneIcons[tone];
  return (
    <span
      data-slot="status-chip"
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-chip border px-3 py-1 text-small leading-snug font-semibold',
        toneClasses[tone],
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="size-[1.125rem] shrink-0" strokeWidth={2} />
      <span>{children}</span>
    </span>
  );
}
