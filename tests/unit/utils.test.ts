import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';

describe('cn (Tailwind class merge with custom tokens)', () => {
  it('keeps text colour classes when a custom font size is applied', () => {
    expect(cn('text-white', 'text-body')).toBe('text-white text-body');
    expect(cn('text-body', 'text-white')).toBe('text-body text-white');
    expect(cn('px-5 text-body text-white', 'mt-8')).toBe('px-5 text-body text-white mt-8');
    expect(cn('text-ink', 'text-danger')).toBe('text-danger');
  });

  it('merges conflicting custom text sizes, radii and shadows', () => {
    expect(cn('text-h1', 'text-h2')).toBe('text-h2');
    expect(cn('text-body', 'text-small')).toBe('text-small');
    expect(cn('rounded-card', 'rounded-chip')).toBe('rounded-chip');
    expect(cn('shadow-float', 'shadow-none')).toBe('shadow-none');
  });
});
