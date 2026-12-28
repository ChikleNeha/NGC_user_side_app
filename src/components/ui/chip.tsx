import type * as React from 'react';
import { cn } from '@/lib/utils';

export type ChipTone = 'neutral' | 'outline' | 'coral' | 'lilac' | 'sky';

const chipToneClasses: Record<ChipTone, string> = {
  neutral: 'border-line bg-surface text-ink',
  outline: 'border-line bg-transparent text-muted',
  coral: 'border-coral/60 bg-coral/20 text-ink',
  lilac: 'border-lilac/60 bg-lilac/20 text-ink',
  sky: 'border-sky/70 bg-sky/25 text-ink',
};

export interface ChipProps extends React.ComponentProps<'span'> {
  tone?: ChipTone;
}

/** Small, non-interactive label. Fully round. */
export function Chip({ tone = 'neutral', className, ...props }: ChipProps) {
  return (
    <span
      data-slot="chip"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-chip border px-3 py-1 text-small leading-snug font-medium',
        chipToneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}

export interface ChipButtonProps extends React.ComponentProps<'button'> {
  tone?: ChipTone;
  pressed?: boolean;
}

/** Toggle chip for filters. 48 px tall, pressed state is shown by fill and weight, not colour alone. */
export function ChipButton({
  tone = 'neutral',
  pressed = false,
  className,
  type = 'button',
  ...props
}: ChipButtonProps) {
  return (
    <button
      type={type}
      data-slot="chip-button"
      aria-pressed={pressed}
      className={cn(
        'inline-flex min-h-12 items-center justify-center gap-1.5 rounded-chip border px-4 text-small leading-snug font-medium transition-[background-color,border-color,color] duration-200 ease-out select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:pointer-events-none disabled:opacity-55',
        pressed
          ? 'border-ink bg-ink font-semibold text-white'
          : cn(chipToneClasses[tone], 'hover:border-ink/35'),
        className,
      )}
      {...props}
    />
  );
}
