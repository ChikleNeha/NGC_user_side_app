import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge only knows Tailwind's default scales. Register our custom
 * theme tokens so `text-body` is treated as a font size (not a text colour)
 * and `text-white` is never dropped when it is combined with one.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'h1', 'h2', 'lead', 'body', 'small'],
      radius: ['input', 'card', 'chip'],
      shadow: ['float'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
