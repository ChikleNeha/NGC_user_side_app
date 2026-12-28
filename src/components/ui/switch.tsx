import type * as React from 'react';
import { cn } from '@/lib/utils';

export interface SwitchProps extends Omit<React.ComponentProps<'button'>, 'onChange' | 'type'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Smaller visual track and knob for dense toolbars; the touch target stays 48 px. */
  compact?: boolean;
}

/**
 * On/off switch. The button is a full 48 px target; the track and knob are visual only.
 * State is carried by aria-checked, knob position and colour.
 */
export function Switch({
  checked,
  onCheckedChange,
  className,
  compact = false,
  ...props
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-slot="switch"
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'inline-flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-chip transition-opacity duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex items-center rounded-chip border transition-colors duration-200 ease-out',
          compact ? 'h-6 w-10' : 'h-7 w-12',
          checked ? 'border-ink bg-ink' : 'border-muted/50 bg-paper',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0.5 rounded-chip bg-surface shadow-sm transition-transform duration-200 ease-out',
            compact ? 'size-4' : 'size-5',
            compact
              ? checked
                ? 'translate-x-4'
                : 'translate-x-0'
              : checked
                ? 'translate-x-5'
                : 'translate-x-0',
          )}
        />
      </span>
    </button>
  );
}
