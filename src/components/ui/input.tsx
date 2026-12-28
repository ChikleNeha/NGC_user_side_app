import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, type = 'text', ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex min-h-12 w-full rounded-input border border-line bg-surface px-4 py-2.5 text-body text-ink transition-[border-color,background-color] duration-150 ease-out placeholder:text-muted/80 hover:border-ink/35 focus-visible:border-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger',
        className,
      )}
      {...props}
    />
  );
}

export interface FieldProps extends React.ComponentProps<'div'> {
  label: React.ReactNode;
  htmlFor: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  hintId?: string;
  errorId?: string;
}

/**
 * Label + control + optional hint and error. The control is passed as children and
 * should reference hintId / errorId through aria-describedby when those are shown.
 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  hintId,
  errorId,
  children,
  className,
  ...props
}: FieldProps) {
  return (
    <div data-slot="field" className={cn('flex flex-col gap-1.5', className)} {...props}>
      <label htmlFor={htmlFor} className="text-small font-semibold text-ink">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={hintId} className="text-small text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-small font-semibold text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
