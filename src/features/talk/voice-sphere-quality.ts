import { useEffect, useState } from 'react';
import type { ConversationState } from './conversation-state';

/** The six visual states of the sphere. Conversation states map onto these. */
export type SphereState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'paused' | 'error';

/** Maps the conversation loop onto the six visual states of the sphere. */
export function sphereStateFor(state: ConversationState): SphereState {
  switch (state) {
    case 'idle':
      return 'idle';
    case 'listening':
      return 'listening';
    case 'sending':
    case 'thinking':
      return 'thinking';
    case 'speaking':
      return 'speaking';
    case 'review':
    case 'paused':
      return 'paused';
    case 'error':
      return 'error';
    default:
      return 'idle';
  }
}

/** full: all layers and rings. lite: two layers, one ring, no dropped-frame fallback. */
export type SphereQuality = 'full' | 'lite' | 'still';

export interface SphereDeviceSignals {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
}

export interface SphereQualityInput {
  /** OS-level prefers-reduced-motion: the sphere stays completely still. */
  prefersReducedMotion: boolean;
  /** In-app "Reduce effects" setting: forces the lite tier. */
  reduceEffects: boolean;
  signals?: SphereDeviceSignals;
  droppedFrames?: boolean;
}

/** Frames per second below which the full tier gives way to lite. */
export const DROPPED_FRAME_FPS = 40;
export const DROPPED_FRAME_DELAY_MS = 1200;
export const DROPPED_FRAME_SAMPLE_MS = 1200;

export function resolveSphereQuality({
  prefersReducedMotion,
  reduceEffects,
  signals = {},
  droppedFrames = false,
}: SphereQualityInput): SphereQuality {
  if (prefersReducedMotion) return 'still';
  if (
    reduceEffects ||
    droppedFrames ||
    signals.saveData === true ||
    (typeof signals.deviceMemory === 'number' && signals.deviceMemory <= 4) ||
    (typeof signals.hardwareConcurrency === 'number' && signals.hardwareConcurrency <= 4)
  ) {
    return 'lite';
  }
  return 'full';
}

type NavigatorWithHints = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};

export function readSphereDeviceSignals(
  nav: NavigatorWithHints | undefined = typeof navigator !== 'undefined'
    ? (navigator as NavigatorWithHints)
    : undefined,
): SphereDeviceSignals {
  if (!nav) return {};
  const signals: SphereDeviceSignals = {};
  if (typeof nav.deviceMemory === 'number') signals.deviceMemory = nav.deviceMemory;
  if (typeof nav.hardwareConcurrency === 'number') {
    signals.hardwareConcurrency = nav.hardwareConcurrency;
  }
  if (nav.connection?.saveData === true) signals.saveData = true;
  return signals;
}

/** True when the sample ran long enough and averaged fewer than `DROPPED_FRAME_FPS`. */
export function isDroppedFrameSample(frames: number, elapsedMs: number): boolean {
  if (elapsedMs < 400) return false;
  return (frames / elapsedMs) * 1000 < DROPPED_FRAME_FPS;
}

export interface UseSphereQualityOptions {
  prefersReducedMotion: boolean;
  reduceEffects: boolean;
  /** Test seam. */
  signals?: SphereDeviceSignals;
  /** Test seam; false disables the requestAnimationFrame sample. */
  monitorDroppedFrames?: boolean;
}

/**
 * Picks the sphere tier from the device, the citizen's settings and one short frame-rate
 * sample. The sample runs after first paint so loading work does not count as dropped frames.
 */
export function useSphereQuality({
  prefersReducedMotion,
  reduceEffects,
  signals,
  monitorDroppedFrames = true,
}: UseSphereQualityOptions): SphereQuality {
  const [detected] = useState<SphereDeviceSignals>(() => signals ?? readSphereDeviceSignals());
  const [droppedFrames, setDroppedFrames] = useState(false);

  const baseQuality = resolveSphereQuality({
    prefersReducedMotion,
    reduceEffects,
    signals: detected,
    droppedFrames: false,
  });

  useEffect(() => {
    if (baseQuality !== 'full' || droppedFrames || !monitorDroppedFrames) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }

    let cancelled = false;
    let raf = 0;
    let startTimer: ReturnType<typeof setTimeout> | null = null;

    const sample = () => {
      if (cancelled || document.hidden) return;
      let frames = 0;
      let startedAt = 0;
      const step = (now: number) => {
        if (cancelled) return;
        if (startedAt === 0) startedAt = now;
        frames += 1;
        if (now - startedAt < DROPPED_FRAME_SAMPLE_MS) {
          raf = window.requestAnimationFrame(step);
          return;
        }
        if (isDroppedFrameSample(frames, now - startedAt)) setDroppedFrames(true);
      };
      raf = window.requestAnimationFrame(step);
    };

    startTimer = setTimeout(() => {
      startTimer = null;
      sample();
    }, DROPPED_FRAME_DELAY_MS);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      if (startTimer !== null) clearTimeout(startTimer);
    };
  }, [baseQuality, droppedFrames, monitorDroppedFrames]);

  return resolveSphereQuality({
    prefersReducedMotion,
    reduceEffects,
    signals: detected,
    droppedFrames,
  });
}
