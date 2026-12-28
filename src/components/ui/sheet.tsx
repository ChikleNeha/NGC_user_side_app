import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';
import { DialogOverlay } from './dialog';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetTitle = DialogPrimitive.Title;
export const SheetDescription = DialogPrimitive.Description;

export interface SheetContentProps extends React.ComponentProps<typeof DialogPrimitive.Content> {
  /** Localized accessible name for the close button. */
  closeLabel: string;
  showClose?: boolean;
}

/**
 * Bottom sheet on phones (full width, rounded top, safe-area padding) and a
 * floating bottom panel on larger screens.
 */
export function SheetContent({
  className,
  children,
  closeLabel,
  showClose = true,
  ...props
}: SheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto rounded-t-card border border-b-0 border-line bg-surface px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] text-ink shadow-float focus:outline-none sm:inset-x-auto sm:bottom-6 sm:left-1/2 sm:w-[min(32rem,calc(100%-2rem))] sm:-translate-x-1/2 sm:rounded-card sm:border-b sm:px-6 sm:pb-6',
          className,
        )}
        {...props}
      >
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-chip bg-line sm:hidden" />
        {children}
        {showClose ? (
          <DialogPrimitive.Close
            aria-label={closeLabel}
            className="absolute top-3 right-3 inline-flex size-12 items-center justify-center rounded-chip text-muted transition-colors duration-200 ease-out hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
          >
            <X aria-hidden="true" className="size-5" />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
