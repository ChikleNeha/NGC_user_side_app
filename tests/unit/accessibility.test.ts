import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ACCESSIBILITY_STORAGE_KEY,
  bootstrapAccessibility,
  DEFAULT_SCAN_INTERVAL_MS,
  MAX_SCAN_INTERVAL_MS,
  MIN_SCAN_INTERVAL_MS,
  useAccessibility,
} from '@/lib/device/accessibility';

describe('device-local accessibility preferences', () => {
  it('applies stored flags to the store and to <html> on boot', () => {
    window.localStorage.setItem(
      ACCESSIBILITY_STORAGE_KEY,
      JSON.stringify({
        largerText: true,
        switchScanning: true,
        spokenReplies: false,
        reduceEffects: true,
        scanIntervalMs: 60_000,
      }),
    );

    bootstrapAccessibility();

    expect(useAccessibility.getState()).toMatchObject({
      largerText: true,
      switchScanning: true,
      spokenReplies: false,
      reduceEffects: true,
      scanIntervalMs: MAX_SCAN_INTERVAL_MS,
    });
    expect(document.documentElement.dataset.largerText).toBe('true');
    expect(document.documentElement.dataset.reduceEffects).toBe('true');
  });

  it('falls back to safe defaults for missing or broken storage, with spoken replies on', () => {
    window.localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, '{not json');
    bootstrapAccessibility();
    expect(useAccessibility.getState()).toMatchObject({
      largerText: false,
      switchScanning: false,
      spokenReplies: true,
      reduceEffects: false,
      scanIntervalMs: DEFAULT_SCAN_INTERVAL_MS,
    });
    expect(document.documentElement.dataset.largerText).toBe('false');

    // An older record saved without spokenReplies gets the new default (on).
    window.localStorage.setItem(
      ACCESSIBILITY_STORAGE_KEY,
      JSON.stringify({ largerText: true, switchScanning: false, reduceEffects: false }),
    );
    bootstrapAccessibility();
    expect(useAccessibility.getState().spokenReplies).toBe(true);
    expect(useAccessibility.getState().largerText).toBe(true);

    window.localStorage.removeItem(ACCESSIBILITY_STORAGE_KEY);
    bootstrapAccessibility();
    expect(useAccessibility.getState().scanIntervalMs).toBe(1700);
    expect(useAccessibility.getState().spokenReplies).toBe(true);
  });

  it('persists changes and keeps the scan interval inside its bounds', () => {
    act(() => {
      useAccessibility.getState().setLargerText(true);
      useAccessibility.getState().setScanIntervalMs(10);
    });
    expect(useAccessibility.getState().scanIntervalMs).toBe(MIN_SCAN_INTERVAL_MS);
    expect(
      JSON.parse(window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY) ?? '{}'),
    ).toMatchObject({
      largerText: true,
      scanIntervalMs: MIN_SCAN_INTERVAL_MS,
    });
    expect(document.documentElement.dataset.largerText).toBe('true');

    act(() => {
      useAccessibility.getState().setScanIntervalMs(Number.NaN);
    });
    expect(useAccessibility.getState().scanIntervalMs).toBe(DEFAULT_SCAN_INTERVAL_MS);

    act(() => {
      useAccessibility.getState().setLargerText(false);
      useAccessibility.getState().setReduceEffects(true);
    });
    expect(document.documentElement.dataset.largerText).toBe('false');
    expect(document.documentElement.dataset.reduceEffects).toBe('true');
  });
});
