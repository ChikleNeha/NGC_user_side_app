import { describe, expect, it } from 'vitest';
import en from '@/lib/i18n/locales/en.json';
import hi from '@/lib/i18n/locales/hi.json';
import mr from '@/lib/i18n/locales/mr.json';
import {
  detectBrowserLanguage,
  formatDate,
  formatDateTime,
  formatRelativeTime,
  isLanguage,
  readStoredLanguage,
  storeLanguage,
} from '@/lib/i18n';

type Json = Record<string, unknown>;

function flattenKeys(value: Json, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object' && !Array.isArray(child)) {
      return flattenKeys(child as Json, path);
    }
    return [path];
  });
}

function leafValues(value: Json): string[] {
  return Object.values(value).flatMap((child) => {
    if (child && typeof child === 'object') return leafValues(child as Json);
    return [String(child)];
  });
}

describe('locale files', () => {
  it('have the same keys in English, Marathi and Hindi (except meta)', () => {
    const enKeys = flattenKeys(en)
      .filter((key) => !key.startsWith('meta.'))
      .sort();
    const mrKeys = flattenKeys(mr)
      .filter((key) => !key.startsWith('meta.'))
      .sort();
    const hiKeys = flattenKeys(hi)
      .filter((key) => !key.startsWith('meta.'))
      .sort();
    expect(mrKeys).toEqual(enKeys);
    expect(hiKeys).toEqual(enKeys);
  });

  it('mark Marathi and Hindi for native review', () => {
    expect(en.meta.reviewStatus).toBe('source');
    expect(mr.meta.reviewStatus).toContain('native review');
    expect(hi.meta.reviewStatus).toContain('native review');
  });

  it('actually translate the visible copy into Marathi and Hindi', () => {
    const enValues = leafValues(en).filter((value) => !value.startsWith('needs '));
    const mrValues = new Set(leafValues(mr));
    const hiValues = new Set(leafValues(hi));
    const translated = enValues.filter((value) => mrValues.has(value) && hiValues.has(value));
    // Brand name, "English", codes and punctuation stay the same on purpose; the rest must differ.
    expect(translated.length).toBeLessThan(enValues.length * 0.25);
  });
});

describe('language detection and storage', () => {
  it('maps browser languages to supported languages, defaulting to English', () => {
    expect(detectBrowserLanguage(['mr-IN', 'en-GB'])).toBe('mr');
    expect(detectBrowserLanguage(['hi-IN'])).toBe('hi');
    expect(detectBrowserLanguage(['mr'])).toBe('mr');
    expect(detectBrowserLanguage(['ta-IN', 'en-IN'])).toBe('en');
    expect(detectBrowserLanguage(['en-US'])).toBe('en');
    expect(detectBrowserLanguage([])).toBe('en');
    expect(detectBrowserLanguage(undefined)).toBe('en');
  });

  it('recognizes only supported language codes', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('mr')).toBe(true);
    expect(isLanguage('hi')).toBe(true);
    expect(isLanguage('ta')).toBe(false);
    expect(isLanguage(null)).toBe(false);
  });

  it('stores and reads the language choice', () => {
    expect(readStoredLanguage()).toBeNull();
    storeLanguage('mr');
    expect(window.localStorage.getItem('cc.language')).toBe('mr');
    expect(readStoredLanguage()).toBe('mr');
    window.localStorage.setItem('cc.language', 'ta');
    expect(readStoredLanguage()).toBeNull();
  });

  it('does not throw when storage is unavailable', () => {
    const brokenStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readStoredLanguage(brokenStorage)).toBeNull();
    expect(() => storeLanguage('hi', brokenStorage)).not.toThrow();
  });
});

describe('Intl dates and relative time in Asia/Kolkata', () => {
  const lateUtc = '2026-03-01T20:30:00Z'; // 2 March 2026, 2:00 am IST

  it('formats calendar dates in en, mr and hi', () => {
    const enDate = formatDate(lateUtc, 'en');
    expect(enDate).toMatch(/2/);
    expect(enDate).toMatch(/Mar/);
    expect(enDate).toMatch(/2026/);
    expect(formatDate(lateUtc, 'en', 'short')).toBe('2/3/2026');
    expect(formatDate(lateUtc, 'mr')).not.toBe(enDate);
    expect(formatDate(lateUtc, 'hi')).not.toBe(enDate);
    expect(formatDate(lateUtc, 'en')).toBe('2 Mar 2026');
  });

  it('uses the Asia/Kolkata day boundary, not UTC', () => {
    // 1 March 2026 20:30 UTC is already 2 March in Kolkata.
    expect(formatDate(lateUtc, 'en', 'short').startsWith('2/3/')).toBe(true);
    // 1 March 2026 18:00 UTC is 11:30 pm IST, still 1 March.
    expect(formatDate('2026-03-01T18:00:00Z', 'en', 'short').startsWith('1/3/')).toBe(true);
  });

  it('formats date and time together', () => {
    const formatted = formatDateTime(lateUtc, 'en');
    expect(formatted).toMatch(/2026/);
    expect(formatted).toMatch(/2:00/);
    expect(formatDateTime(lateUtc, 'mr')).not.toBe(formatted);
  });

  it('formats relative time in the past and future', () => {
    const now = Date.UTC(2026, 2, 10, 12, 0, 0);
    const twoHoursAgo = now - 2 * 60 * 60 * 1000;
    const inThreeDays = now + 3 * 24 * 60 * 60 * 1000;
    const yesterday = now - 24 * 60 * 60 * 1000;

    expect(formatRelativeTime(twoHoursAgo, 'en', now)).toBe('2 hours ago');
    expect(formatRelativeTime(inThreeDays, 'en', now)).toBe('in 3 days');
    expect(formatRelativeTime(yesterday, 'en', now)).toBe('yesterday');
    expect(formatRelativeTime(now - 5_000, 'en', now)).toBe('5 seconds ago');

    expect(formatRelativeTime(twoHoursAgo, 'mr', now)).not.toBe('2 hours ago');
    expect(formatRelativeTime(twoHoursAgo, 'hi', now)).not.toBe('2 hours ago');
  });
});
