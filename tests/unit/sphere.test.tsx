import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceSphere } from '@/features/talk/VoiceSphere';
import {
  DROPPED_FRAME_FPS,
  isDroppedFrameSample,
  resolveSphereQuality,
  sphereStateFor,
  useSphereQuality,
} from '@/features/talk/voice-sphere-quality';
import { createVoiceLevelSignal } from '@/lib/speech/level';
import { isCrisisReply, splitPhrases } from '@/features/talk/reply-reveal';
import {
  AssistantReply,
  ConfirmationSummary,
  TranscriptWords,
} from '@/features/talk/typography-motion';

const STATES = ['idle', 'listening', 'thinking', 'speaking', 'paused', 'error'] as const;
const LABELS: Record<(typeof STATES)[number], string> = {
  idle: 'Tap to speak',
  listening: 'Listening',
  thinking: 'One moment',
  speaking: 'Speaking. Tap to stop',
  paused: 'Paused',
  error: 'Voice stopped. Tap to try again, or type instead.',
};

function VoicePreview() {
  return (
    <>
      {STATES.map((state) => (
        <div key={state} data-slot="preview-card" data-state={state}>
          <VoiceSphere state={state} quality="full" label={LABELS[state]} interactive={false} />
        </div>
      ))}
    </>
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('voice sphere: states, labels and interaction', () => {
  it('renders all six states with their own data-state and visible pill label', () => {
    render(<VoicePreview />);
    for (const state of STATES) {
      const stage = document.querySelector(
        `[data-slot="preview-card"][data-state="${state}"] [data-slot="sphere-stage"]`,
      );
      expect(stage).toBeTruthy();
      expect(stage?.getAttribute('data-state')).toBe(state);
      // Every state has a pill with a tiny wave icon and its own visible label.
      const pill = stage?.querySelector('.voice-sphere-pill');
      expect(pill?.querySelector('svg')).toBeTruthy();
      expect(pill?.textContent).toBe(LABELS[state]);
    }
  });

  it('is a real button with a changing accessible name and a polite live region', async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    const { rerender } = render(
      <VoiceSphere state="idle" quality="full" label="Tap to speak" onPress={onPress} />,
    );
    const sphere = screen.getByRole('button', { name: 'Tap to speak' });
    expect(sphere.tagName).toBe('BUTTON');
    expect(screen.getByRole('status')).toHaveTextContent('Tap to speak');
    await user.click(sphere);
    expect(onPress).toHaveBeenCalledTimes(1);

    rerender(
      <VoiceSphere
        state="listening"
        quality="full"
        label="Listening"
        buttonLabel="Stop listening"
        onPress={onPress}
      />,
    );
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Listening');

    rerender(
      <VoiceSphere
        state="error"
        quality="full"
        label="Voice stopped. Tap to try again, or type instead."
        onPress={onPress}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Voice stopped. Tap to try again, or type instead.' }),
    ).toBeInTheDocument();
  });

  it('becomes a non-interactive placeholder when recognition is unsupported', () => {
    render(<VoiceSphere state="idle" quality="full" label="Tap to speak" interactive={false} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    const placeholder = document.querySelector('[data-slot="sphere-placeholder"]');
    expect(placeholder).toBeTruthy();
    expect(placeholder?.getAttribute('aria-hidden')).toBe('true');
  });

  it('disables the button while busy', () => {
    render(<VoiceSphere state="thinking" quality="full" label="One moment" disabled />);
    expect(screen.getByRole('button', { name: 'One moment' })).toBeDisabled();
  });

  it('scales the core with the explicit level, and never for the still tier', () => {
    const { rerender } = render(
      <VoiceSphere state="speaking" level={0.5} quality="full" label="Speaking" />,
    );
    const core = document.querySelector<HTMLElement>('.voice-sphere__core')!;
    expect(core.style.transform).toBe('scale(1.035)');

    rerender(<VoiceSphere state="speaking" level={1} quality="full" label="Speaking" />);
    expect(core.style.transform).toBe('scale(1.070)');

    rerender(<VoiceSphere state="speaking" level={1} quality="still" label="Speaking" />);
    expect(core.style.transform).toBe('');
  });

  it('follows the shared level signal when no explicit level is given', () => {
    const signal = createVoiceLevelSignal();
    render(<VoiceSphere state="speaking" quality="full" label="Speaking" levelSignal={signal} />);
    const core = document.querySelector<HTMLElement>('.voice-sphere__core')!;
    act(() => signal.set(0.8));
    expect(core.style.transform).toBe('scale(1.056)');
    act(() => signal.reset());
    expect(core.style.transform).toBe('scale(1.000)');
  });

  it('pauses when the tab is hidden and resumes when visible', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    render(<VoiceSphere state="speaking" level={1} quality="full" label="Speaking" />);
    const stage = document.querySelector<HTMLElement>('[data-slot="sphere-stage"]')!;
    const core = document.querySelector<HTMLElement>('.voice-sphere__core')!;
    expect(stage.dataset.paused).toBe('false');
    expect(core.style.transform).toBe('scale(1.070)');

    hidden.mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(stage.dataset.paused).toBe('true');
    expect(core.style.transform).toBe('');

    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(stage.dataset.paused).toBe('false');
    expect(core.style.transform).toBe('scale(1.070)');
  });

  it('pauses when an intersection observer reports the sphere off screen', () => {
    let callback: IntersectionObserverCallback | null = null;
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
      root = null;
      rootMargin = '';
      thresholds = [];
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    render(<VoiceSphere state="listening" quality="full" label="Listening" />);
    const stage = document.querySelector<HTMLElement>('[data-slot="sphere-stage"]')!;
    expect(stage.dataset.paused).toBe('false');
    act(() => {
      callback?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(stage.dataset.paused).toBe('true');
    act(() => {
      callback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(stage.dataset.paused).toBe('false');
    vi.unstubAllGlobals();
  });

  it('exposes the quality tier on the stage for full, lite and still', () => {
    const { rerender } = render(<VoiceSphere state="idle" quality="full" label="Tap to speak" />);
    const stage = document.querySelector('[data-slot="sphere-stage"]')!;
    expect(stage.getAttribute('data-quality')).toBe('full');
    rerender(<VoiceSphere state="idle" quality="lite" label="Tap to speak" />);
    expect(stage.getAttribute('data-quality')).toBe('lite');
    rerender(<VoiceSphere state="idle" quality="still" label="Tap to speak" />);
    expect(stage.getAttribute('data-quality')).toBe('still');
  });
});

describe('sphere quality tiers', () => {
  const base = { prefersReducedMotion: false, reduceEffects: false };

  it('uses full on capable devices', () => {
    expect(
      resolveSphereQuality({ ...base, signals: { deviceMemory: 8, hardwareConcurrency: 8 } }),
    ).toBe('full');
    expect(resolveSphereQuality({ ...base, signals: {} })).toBe('full');
  });

  it('uses lite for low memory, few cores, Save-Data, dropped frames or Reduce effects', () => {
    expect(resolveSphereQuality({ ...base, signals: { deviceMemory: 4 } })).toBe('lite');
    expect(resolveSphereQuality({ ...base, signals: { deviceMemory: 2 } })).toBe('lite');
    expect(resolveSphereQuality({ ...base, signals: { hardwareConcurrency: 4 } })).toBe('lite');
    expect(resolveSphereQuality({ ...base, signals: { saveData: true } })).toBe('lite');
    expect(resolveSphereQuality({ ...base, droppedFrames: true })).toBe('lite');
    expect(resolveSphereQuality({ ...base, reduceEffects: true })).toBe('lite');
  });

  it('uses still for OS reduced motion even when other signals would say full', () => {
    expect(
      resolveSphereQuality({
        prefersReducedMotion: true,
        reduceEffects: false,
        signals: { deviceMemory: 8, hardwareConcurrency: 8 },
      }),
    ).toBe('still');
  });

  it('flags a sample as dropped below 40 fps only after enough time has been measured', () => {
    expect(isDroppedFrameSample(10, 50)).toBe(false);
    expect(isDroppedFrameSample(50, 1000)).toBe(false);
    expect(isDroppedFrameSample(39, 1000)).toBe(true);
    expect(isDroppedFrameSample(DROPPED_FRAME_FPS, 1000)).toBe(false);
    expect(isDroppedFrameSample(47, 1200)).toBe(true);
  });

  it('downgrades to lite after a slow frame sample, then never upgrades back', async () => {
    vi.useFakeTimers();
    let now = 0;
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const { result } = renderHook(() =>
      useSphereQuality({
        prefersReducedMotion: false,
        reduceEffects: false,
        signals: { deviceMemory: 8, hardwareConcurrency: 8 },
      }),
    );
    expect(result.current).toBe('full');

    // Advance past the warm-up delay, then feed 30 fps frames for 1.2 s.
    await act(async () => {
      vi.advanceTimersByTime(1200);
    });
    await act(async () => {
      let guard = 0;
      while (callbacks.length > 0 && guard < 100) {
        guard += 1;
        const cb = callbacks.shift()!;
        const stamp = now;
        now += 1000 / 30;
        cb(stamp);
      }
    });
    expect(result.current).toBe('lite');
  });

  it('does not sample dropped frames when already lite or still', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const lite = renderHook(() =>
      useSphereQuality({ prefersReducedMotion: false, reduceEffects: true }),
    );
    expect(lite.result.current).toBe('lite');
    const still = renderHook(() =>
      useSphereQuality({ prefersReducedMotion: true, reduceEffects: false }),
    );
    expect(still.result.current).toBe('still');
    expect(raf).not.toHaveBeenCalled();
  });
});

describe('sphereStateFor', () => {
  it('maps every conversation state onto one of the six sphere states', () => {
    expect(sphereStateFor('idle')).toBe('idle');
    expect(sphereStateFor('listening')).toBe('listening');
    expect(sphereStateFor('sending')).toBe('thinking');
    expect(sphereStateFor('thinking')).toBe('thinking');
    expect(sphereStateFor('speaking')).toBe('speaking');
    expect(sphereStateFor('review')).toBe('paused');
    expect(sphereStateFor('paused')).toBe('paused');
    expect(sphereStateFor('error')).toBe('error');
  });
});

describe('voice level signal', () => {
  it('pulses, holds, decays and quantizes without spamming listeners', () => {
    vi.useFakeTimers();
    const signal = createVoiceLevelSignal();
    const seen: number[] = [];
    const unsubscribe = signal.subscribe((value) => seen.push(value));
    expect(seen).toEqual([0]);

    signal.pulse(0.8);
    expect(signal.get()).toBe(0.8);
    vi.advanceTimersByTime(129);
    expect(signal.get()).toBe(0.8);
    vi.advanceTimersByTime(1);
    expect(signal.get()).toBe(0.25);
    vi.advanceTimersByTime(209);
    expect(signal.get()).toBe(0.25);
    vi.advanceTimersByTime(1);
    expect(signal.get()).toBe(0);
    expect(seen).toEqual([0, 0.8, 0.25, 0]);

    signal.pulse(0.8);
    vi.advanceTimersByTime(50);
    signal.reset();
    expect(signal.get()).toBe(0);
    vi.advanceTimersByTime(500);
    expect(signal.get()).toBe(0);

    signal.pulse(0.8);
    signal.set(0.3);
    vi.advanceTimersByTime(500);
    expect(signal.get()).toBe(0.3);
    unsubscribe();
  });

  it('clamps and ignores non-finite values', () => {
    const signal = createVoiceLevelSignal();
    signal.set(5);
    expect(signal.get()).toBe(1);
    signal.set(-3);
    expect(signal.get()).toBe(0);
    signal.set(Number.NaN);
    expect(signal.get()).toBe(0);
  });
});

describe('assistant reply reveal and crisis safety', () => {
  it('keeps short replies whole and splits long ones into a few phrases', () => {
    expect(splitPhrases('Please check what I have and confirm if it is right.')).toEqual([
      'Please check what I have and confirm if it is right.',
    ]);
    const long = Array.from(
      { length: 8 },
      (_, index) => `Sentence number ${index + 1} is here.`,
    ).join(' ');
    const phrases = splitPhrases(long);
    expect(phrases.length).toBeGreaterThan(1);
    expect(phrases.length).toBeLessThanOrEqual(6);
    expect(phrases.join('')).toBe(long);
  });

  it('never splits a long single sentence on words that would be lost', () => {
    const long = `${'word '.repeat(39)}word.`;
    const phrases = splitPhrases(long);
    expect(phrases.length).toBeGreaterThan(1);
    // Spaces sit at phrase boundaries; no word is lost or doubled.
    expect(phrases.join('').replace(/\s+/g, ' ').trim()).toBe(long.trim());
  });

  it('detects crisis replies in English, Marathi and Hindi script', () => {
    expect(isCrisisReply('Please call Tele-MANAS on 14416.')).toBe(true);
    expect(isCrisisReply('This is a mental health crisis helpline.')).toBe(true);
    expect(isCrisisReply('कृपया आत्महत्या विचारांसाठी हेल्पलाइनवर कॉल करा.')).toBe(true);
    expect(isCrisisReply('कृपया आत्महत्या के विचारों के लिए हेल्पलाइन पर कॉल करें।')).toBe(true);
    expect(isCrisisReply('Please check what I have and confirm if it is right.')).toBe(false);
  });

  it('reveals phrases within 1.2 s, shows all on tap, and keeps the full text in the DOM', async () => {
    vi.useFakeTimers();
    const text = Array.from(
      { length: 5 },
      (_, index) => `This is sentence number ${index + 1} of a longer reply.`,
    ).join(' ');
    render(
      <p data-slot="assistant-message">
        <AssistantReply text={text} lookupComplaint={() => null} animate />
      </p>,
    );
    const root = document.querySelector<HTMLElement>('[data-slot="assistant-reply"]')!;
    // The full text is present for assistive tech from the first frame.
    expect(root.textContent).toBe(text);
    expect(root.getAttribute('data-revealing')).toBe('true');
    const shown = () => root.querySelectorAll('.phrase[data-shown="true"]').length;
    expect(shown()).toBe(1);

    // Each phrase schedules the next one after React commits, so advance step by step.
    for (let step = 0; step < 8; step += 1) {
      act(() => {
        vi.advanceTimersByTime(160);
      });
    }
    expect(shown()).toBe(5);
    expect(root.getAttribute('data-revealing')).toBe('false');
  });

  it('shows all phrases when the reply is tapped or activated by keyboard', () => {
    const text = Array.from(
      { length: 5 },
      (_, index) => `This is sentence number ${index + 1} of a longer reply.`,
    ).join(' ');
    render(<AssistantReply text={text} lookupComplaint={() => null} animate />);
    const root = document.querySelector<HTMLElement>('[data-slot="assistant-reply"]')!;
    expect(root.querySelectorAll('.phrase[data-shown="true"]')).toHaveLength(1);
    fireEvent.click(root);
    expect(root.querySelectorAll('.phrase[data-shown="true"]')).toHaveLength(5);
    expect(root.getAttribute('data-revealing')).toBe('false');
    expect(root.textContent).toBe(text);
  });

  it('never animates crisis replies or replies when motion is off', () => {
    const crisis = Array.from(
      { length: 5 },
      (_, index) => `Line ${index + 1}: call the helpline on 14416 now.`,
    ).join(' ');
    const { rerender } = render(
      <AssistantReply text={crisis} lookupComplaint={() => null} animate />,
    );
    expect(document.querySelector('[data-slot="assistant-reply"]')).toBeNull();
    expect(screen.getByText(/call the helpline/)).toBeInTheDocument();

    const long = Array.from(
      { length: 5 },
      (_, index) => `This is sentence number ${index + 1} of a longer reply.`,
    ).join(' ');
    rerender(<AssistantReply text={long} lookupComplaint={() => null} animate={false} />);
    expect(document.querySelector('[data-slot="assistant-reply"]')).toBeNull();
    expect(screen.getByText(/This is sentence number 1/).textContent).toBe(long);
  });
});

describe('typography helpers', () => {
  it('keeps confirmation summary text exact, including newlines, in staggered rows', () => {
    const summary = 'Complaint: Water tap dry\nTaluka: Haveli\nLocality: Kondhwa';
    render(
      <p data-slot="confirmation-summary">
        <ConfirmationSummary summary={summary} />
      </p>,
    );
    const p = document.querySelector('[data-slot="confirmation-summary"]')!;
    expect(p.textContent).toBe(summary);
    expect(document.querySelectorAll('[data-slot="confirmation-row"]')).toHaveLength(3);
  });

  it('renders transcript words as real text with spaces and remounts corrected words in place', () => {
    const { rerender } = render(<TranscriptWords text="The water tap" />);
    const first = [...document.querySelectorAll('.transcript-word')];
    expect(first.map((node) => node.textContent)).toEqual(['The', 'water', 'tap']);
    rerender(<TranscriptWords text="The water tab" />);
    const second = [...document.querySelectorAll('.transcript-word')];
    expect(second.map((node) => node.textContent)).toEqual(['The', 'water', 'tab']);
    // Unchanged words are the same DOM nodes; only the corrected word is replaced.
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
    expect(second[2]).not.toBe(first[2]);
    expect(document.querySelector('.transcript-word')?.parentElement?.textContent).toBe(
      'The water tab',
    );
  });
});
