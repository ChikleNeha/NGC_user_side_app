import type { Language } from './language';

/** All citizen-facing times are shown in Indian Standard Time. */
export const DISPLAY_TIME_ZONE = 'Asia/Kolkata';

export const INTL_LOCALES: Record<Language, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  hi: 'hi-IN',
};

export type DateInput = Date | string | number;

type DateStyleName = 'short' | 'medium' | 'long';

const MONTH_STYLES: Record<DateStyleName, 'numeric' | 'short' | 'long'> = {
  short: 'numeric',
  medium: 'short',
  long: 'long',
};

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value);
}

function cached<T>(cache: Map<string, T>, key: string, create: () => T): T {
  const existing = cache.get(key);
  if (existing !== undefined) return existing;
  const created = create();
  cache.set(key, created);
  return created;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

/** Calendar date in Asia/Kolkata, for example "2 Mar 2026". */
export function formatDate(
  value: DateInput,
  language: Language,
  style: DateStyleName = 'medium',
): string {
  const formatter = cached(
    dateFormatters,
    `${language}:${style}`,
    () =>
      new Intl.DateTimeFormat(INTL_LOCALES[language], {
        timeZone: DISPLAY_TIME_ZONE,
        day: 'numeric',
        month: MONTH_STYLES[style],
        year: 'numeric',
      }),
  );
  return formatter.format(toDate(value));
}

/** Date and time in Asia/Kolkata, for example "2 Mar 2026, 2:00 am". */
export function formatDateTime(value: DateInput, language: Language): string {
  const formatter = cached(
    dateTimeFormatters,
    language,
    () =>
      new Intl.DateTimeFormat(INTL_LOCALES[language], {
        timeZone: DISPLAY_TIME_ZONE,
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }),
  );
  return formatter.format(toDate(value));
}

const RELATIVE_UNITS: ReadonlyArray<{ unit: Intl.RelativeTimeFormatUnit; ms: number }> = [
  { unit: 'year', ms: 365 * 24 * 60 * 60 * 1000 },
  { unit: 'month', ms: 30 * 24 * 60 * 60 * 1000 },
  { unit: 'day', ms: 24 * 60 * 60 * 1000 },
  { unit: 'hour', ms: 60 * 60 * 1000 },
  { unit: 'minute', ms: 60 * 1000 },
];

/**
 * Localized relative time, for example "2 days ago" or "in 3 hours".
 * Uses `numeric: 'auto'`, so "yesterday" and "tomorrow" read naturally.
 */
export function formatRelativeTime(
  value: DateInput,
  language: Language,
  now: DateInput = Date.now(),
): string {
  const formatter = cached(
    relativeFormatters,
    language,
    () => new Intl.RelativeTimeFormat(INTL_LOCALES[language], { numeric: 'auto' }),
  );

  const diffMs = toDate(value).getTime() - toDate(now).getTime();
  const absMs = Math.abs(diffMs);

  for (const { unit, ms } of RELATIVE_UNITS) {
    if (absMs >= ms) {
      return formatter.format(Math.round(diffMs / ms), unit);
    }
  }
  return formatter.format(Math.round(diffMs / 1000), 'second');
}
