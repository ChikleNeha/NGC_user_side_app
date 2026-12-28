/**
 * Live voice level for the sphere, 0 to 1. Kept outside React so meter updates never
 * re-render the conversation: the sphere subscribes and writes transforms to its own DOM.
 */
export interface VoiceLevelSignal {
  get: () => number;
  subscribe: (listener: (level: number) => void) => () => void;
  /** Sets the level directly (audio analyser frames). Cancels any pulse decay. */
  set: (level: number) => void;
  /** One short pulse that decays on its own (recognition result, speech boundary). */
  pulse: (strength?: number) => void;
  reset: () => void;
}

export const LEVEL_STEP = 0.05;
export const PULSE_HOLD_MS = 130;
export const PULSE_DECAY_MS = 340;

function quantize(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(Math.round(clamped / LEVEL_STEP) * LEVEL_STEP * 100) / 100;
}

export function createVoiceLevelSignal(): VoiceLevelSignal {
  let level = 0;
  let emitted = 0;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<(level: number) => void>();

  const clearPulseTimers = () => {
    if (holdTimer !== null) clearTimeout(holdTimer);
    if (restTimer !== null) clearTimeout(restTimer);
    holdTimer = null;
    restTimer = null;
  };

  const emit = (next: number) => {
    const q = quantize(next);
    if (q === emitted) return;
    emitted = q;
    level = q;
    for (const listener of [...listeners]) listener(q);
  };

  return {
    get: () => level,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(level);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next) => {
      clearPulseTimers();
      emit(next);
    },
    pulse: (strength = 0.85) => {
      clearPulseTimers();
      const peak = quantize(strength);
      emit(peak);
      holdTimer = setTimeout(() => {
        holdTimer = null;
        emit(peak * 0.32);
      }, PULSE_HOLD_MS);
      restTimer = setTimeout(() => {
        restTimer = null;
        emit(0);
      }, PULSE_DECAY_MS);
    },
    reset: () => {
      clearPulseTimers();
      emit(0);
    },
  };
}

/** App-wide signal shared by speech recognition, speech playback and the sphere. */
export const voiceLevel = createVoiceLevelSignal();
