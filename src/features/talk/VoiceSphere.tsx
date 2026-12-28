import { AudioLines } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { voiceLevel, type VoiceLevelSignal } from '@/lib/speech/level';
import type { SphereQuality, SphereState } from './voice-sphere-quality';

export interface VoiceSphereProps {
  state: SphereState;
  /** 0..1. Omit to follow the live speech signal (recognition pulses and playback level). */
  level?: number;
  quality: SphereQuality;
  /** Visible state pill text (also announced politely when the state changes). */
  label: string;
  /** Accessible button name; defaults to the visible label. */
  buttonLabel?: string;
  onPress?: () => void;
  disabled?: boolean;
  /** 96 px sphere used once a conversation exists or the keyboard is open. */
  compact?: boolean;
  /** False when speech recognition is unavailable: the sphere is then decorative. */
  interactive?: boolean;
  /** Test seam for the live level signal. */
  levelSignal?: VoiceLevelSignal;
}

/**
 * The voice sphere: a real button with an iridescent disc, concentric rings and a state
 * pill. All motion is CSS transforms and opacity; `level` only scales the core directly.
 */
export function VoiceSphere({
  state,
  level,
  quality,
  label,
  buttonLabel,
  onPress,
  disabled = false,
  compact = false,
  interactive = true,
  levelSignal = voiceLevel,
}: VoiceSphereProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const coreRef = useRef<HTMLSpanElement>(null);
  const levelRef = useRef(level ?? 0);

  const applyLevel = useCallback((value: number) => {
    const core = coreRef.current;
    const root = rootRef.current;
    if (!core || !root) return;
    if (root.dataset.paused === 'true' || root.dataset.quality === 'still') {
      core.style.transform = '';
      return;
    }
    const clamped = Math.max(0, Math.min(1, value));
    core.style.transform = `scale(${(1 + clamped * 0.07).toFixed(3)})`;
  }, []);

  const setLevel = useCallback(
    (value: number) => {
      levelRef.current = value;
      applyLevel(value);
    },
    [applyLevel],
  );

  // Explicit level (preview) or the shared signal written by recognition and speech playback.
  useEffect(() => {
    if (level !== undefined) {
      setLevel(level);
      return;
    }
    return levelSignal.subscribe(setLevel);
  }, [level, levelSignal, setLevel]);

  // Stepping down to the still tier drops the level scale even if the level has not moved.
  useEffect(() => {
    applyLevel(levelRef.current);
  }, [applyLevel, quality]);

  // Pause the living sphere when the tab is hidden or the sphere is off screen.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let hidden = typeof document !== 'undefined' && document.hidden;
    let offscreen = false;
    const sync = () => {
      root.dataset.paused = hidden || offscreen ? 'true' : 'false';
      applyLevel(levelRef.current);
    };

    const onVisibility = () => {
      hidden = document.hidden;
      sync();
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          offscreen = entry ? !entry.isIntersecting : false;
          sync();
        },
        { threshold: 0.01 },
      );
      observer.observe(root);
    }

    document.addEventListener('visibilitychange', onVisibility);
    sync();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, [applyLevel]);

  const layers = (
    <span ref={coreRef} className="voice-sphere__core">
      <span className="voice-sphere__disc">
        <span className="voice-sphere__swirl">
          <span className="voice-sphere__layer voice-sphere__layer--sky" />
          <span className="voice-sphere__layer voice-sphere__layer--lilac" />
          <span className="voice-sphere__layer voice-sphere__layer--coral" />
          <span className="voice-sphere__layer voice-sphere__layer--rose" />
        </span>
        <span className="voice-sphere__warmth" />
        <span className="voice-sphere__sheen" />
      </span>
    </span>
  );

  const stageClassName = [
    'voice-sphere-stage',
    'voice-sphere-motion',
    compact ? 'voice-sphere-stage--compact' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={rootRef}
      data-slot="sphere-stage"
      data-state={state}
      data-quality={quality}
      data-paused="false"
      className={stageClassName}
    >
      <span className="voice-sphere__halo" aria-hidden="true" />

      <span className="voice-sphere-rings" aria-hidden="true">
        <span className="voice-sphere-rings__ring" />
        <span className="voice-sphere-rings__ring" />
        <span className="voice-sphere-rings__ring" />
        <span className="voice-sphere-rings__ring" />
      </span>

      {interactive ? (
        <button
          type="button"
          data-slot="sphere"
          data-state={state}
          data-quality={quality}
          aria-label={buttonLabel ?? label}
          onClick={onPress}
          disabled={disabled}
          className="voice-sphere focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-link"
        >
          {layers}
        </button>
      ) : (
        <span
          aria-hidden="true"
          data-slot="sphere-placeholder"
          data-state={state}
          data-quality={quality}
          className="voice-sphere"
        >
          {layers}
        </span>
      )}

      <span className="voice-sphere-pill" aria-hidden="true">
        <AudioLines className="size-3.5 shrink-0" strokeWidth={2} />
        <span className="voice-sphere-pill__text">{label}</span>
      </span>

      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {label}
      </span>
    </div>
  );
}
