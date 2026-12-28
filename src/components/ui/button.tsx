import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-input border font-semibold transition-[background-color,border-color,color,transform,filter] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link active:scale-[0.985] disabled:pointer-events-none disabled:opacity-55 motion-reduce:active:scale-100 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'border-ink bg-ink text-white hover:bg-ink/90',
        secondary: 'border-line bg-surface text-ink hover:border-ink/35 hover:bg-paper',
        ghost: 'border-transparent bg-transparent text-ink hover:bg-ink/5',
        hero: 'hero-surface border-ink/10 hover:brightness-[0.97]',
        danger: 'border-danger bg-danger text-white hover:bg-danger/90',
      },
      size: {
        sm: 'min-h-12 px-4 text-small',
        md: 'min-h-12 px-5 text-body',
        lg: 'min-h-14 px-6 text-body',
        icon: 'size-12 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Render the single child element (for example a router Link) with button styling. */
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : 'button';
  return (
    <Component
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...(asChild ? {} : { type })}
      {...props}
    />
  );
}
