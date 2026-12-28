import { useReducedMotion } from 'motion/react';
import { create } from 'zustand';

/** Device-local accessibility preferences. Never sent to the server. */
export const ACCESSIBILITY_STORAGE_KEY = 'cc.accessibility';

export const DEFAULT_SCAN_INTERVAL_MS = 1_700;
export const MIN_SCAN_INTERVAL_MS = 700;
export const MAX_SCAN_INTERVAL_MS = 3_000;
export const SCAN_INTERVAL_STEP_MS = 200;

export interface AccessibilityPrefs {
  largerText: boolean;
  switchScanning: boolean;
  spokenReplies: boolean;
  reduceEffects: boolean;
  scanIntervalMs: number;
}

export interface AccessibilityState extends AccessibilityPrefs {
  setLargerText: (value: boolean) => void;
  setSwitchScanning: (value: boolean) => void;
  setSpokenReplies: (value: boolean) => void;
  setReduceEffects: (value: boolean) => void;
  setScanIntervalMs: (value: number) => void;
}

export const DEFAULT_ACCESSIBILITY_PREFS: AccessibilityPrefs = {
  largerText: false,
  switchScanning: false,
  spokenReplies: true,
  reduceEffects: false,
  scanIntervalMs: DEFAULT_SCAN_INTERVAL_MS,
};

export function clampScanInterval(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SCAN_INTERVAL_MS;
  return Math.min(MAX_SCAN_INTERVAL_MS, Math.max(MIN_SCAN_INTERVAL_MS, Math.round(value)));
}

function readStoredPrefs(): AccessibilityPrefs {
  try {
    if (typeof window === 'undefined') return DEFAULT_ACCESSIBILITY_PREFS;
    const raw = window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY);
    if (!raw) return DEFAULT_ACCESSIBILITY_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_ACCESSIBILITY_PREFS;
    const candidate = parsed as Partial<AccessibilityPrefs>;
    return {
      largerText: candidate.largerText === true,
      switchScanning: candidate.switchScanning === true,
      // Spoken replies are on by default; only an explicit "off" stored on this device turns
      // them off, so older partial records also get the new default.
      spokenReplies: candidate.spokenReplies !== false,
      reduceEffects: candidate.reduceEffects === true,
      scanIntervalMs: clampScanInterval(
        typeof candidate.scanIntervalMs === 'number'
          ? candidate.scanIntervalMs
          : DEFAULT_SCAN_INTERVAL_MS,
      ),
    };
  } catch {
    return DEFAULT_ACCESSIBILITY_PREFS;
  }
}

function pickPrefs(state: AccessibilityPrefs): AccessibilityPrefs {
  return {
    largerText: state.largerText,
    switchScanning: state.switchScanning,
    spokenReplies: state.spokenReplies,
    reduceEffects: state.reduceEffects,
    scanIntervalMs: state.scanIntervalMs,
  };
}

export function applyDocumentAccessibility(prefs: AccessibilityPrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.largerText = String(prefs.largerText);
  root.dataset.reduceEffects = String(prefs.reduceEffects);
}

function persistPrefs(prefs: AccessibilityPrefs): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Storage may be unavailable; the setting still applies for this visit.
  }
}

export const useAccessibility = create<AccessibilityState>((set) => ({
  ...DEFAULT_ACCESSIBILITY_PREFS,
  setLargerText: (largerText) => set({ largerText }),
  setSwitchScanning: (switchScanning) => set({ switchScanning }),
  setSpokenReplies: (spokenReplies) => set({ spokenReplies }),
  setReduceEffects: (reduceEffects) => set({ reduceEffects }),
  setScanIntervalMs: (value) => set({ scanIntervalMs: clampScanInterval(value) }),
}));

useAccessibility.subscribe((state, previous) => {
  if (
    state.largerText === previous.largerText &&
    state.switchScanning === previous.switchScanning &&
    state.spokenReplies === previous.spokenReplies &&
    state.reduceEffects === previous.reduceEffects &&
    state.scanIntervalMs === previous.scanIntervalMs
  ) {
    return;
  }
  const prefs = pickPrefs(state);
  persistPrefs(prefs);
  applyDocumentAccessibility(prefs);
});

/** Reads device-local accessibility preferences and applies them to <html>. Call before render. */
export function bootstrapAccessibility(): void {
  const prefs = readStoredPrefs();
  useAccessibility.setState(prefs);
  applyDocumentAccessibility(prefs);
}

/** True when the OS asks for reduced motion or the citizen turned on Reduce effects. */
export function useReduceEffects(): boolean {
  const prefersReduced = useReducedMotion();
  const reduceEffects = useAccessibility((state) => state.reduceEffects);
  return Boolean(prefersReduced) || reduceEffects;
}

/** Resets only the store; used by tests between cases. */
export function resetAccessibilityStore(): void {
  useAccessibility.setState(DEFAULT_ACCESSIBILITY_PREFS);
}
