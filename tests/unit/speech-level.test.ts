import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVoiceLevelSignal } from '@/lib/speech/level';
import {
  SpeechController,
  createAudioLevelMeter,
  type AudioLike,
  type SpeechEvent,
  type SpeechLevelMeter,
  type SpeechVoiceLike,
  type UtteranceLike,
} from '@/lib/speech/tts';

const VOICES: SpeechVoiceLike[] = [{ name: 'English India', lang: 'en-IN', voiceURI: 'en-in' }];

function manualSynth() {
  const utterances: UtteranceLike[] = [];
  return {
    utterances,
    getVoices: () => VOICES,
    speak(utterance: UtteranceLike) {
      utterances.push(utterance);
    },
    cancel() {},
  };
}

function audioResponse(): Response {
  return {
    ok: true,
    status: 200,
    blob: async () => new Blob([new Uint8Array([0x49, 0x44, 0x33])], { type: 'audio/mpeg' }),
  } as unknown as Response;
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('speech level while speaking', () => {
  it('pulses on browser speech boundary events and rests at zero when speech ends', async () => {
    const level = createVoiceLevelSignal();
    const synth = manualSynth();
    const controller = new SpeechController({
      provider: () => 'dev',
      getSynth: () => synth,
      createUtterance: (text) =>
        ({ text, lang: '', voice: null, onend: null, onerror: null }) as UtteranceLike,
      level,
    });

    let outcome: string | null = null;
    const run = controller.speak('The water tap is dry.', 'en').then((value) => {
      outcome = value;
      return value;
    });
    await flush();
    expect(synth.utterances).toHaveLength(1);
    const utterance = synth.utterances[0]!;
    expect(level.get()).toBe(0);

    utterance.onboundary?.();
    expect(level.get()).toBe(0.85);
    // The pulse decays on its own when no further boundaries arrive.
    vi.advanceTimersByTime(130);
    expect(level.get()).toBe(0.25);
    vi.advanceTimersByTime(220);
    expect(level.get()).toBe(0);

    utterance.onend?.();
    await run;
    expect(outcome).toBe('ended');
    expect(level.get()).toBe(0);
  });

  it('uses a timed pulse fallback when the browser never fires boundary events', async () => {
    const level = createVoiceLevelSignal();
    const synth = manualSynth();
    const controller = new SpeechController({
      provider: () => 'dev',
      getSynth: () => synth,
      createUtterance: (text) =>
        ({ text, lang: '', voice: null, onend: null, onerror: null }) as UtteranceLike,
      level,
    });

    const run = controller.speak('The water tap is dry.', 'en');
    await flush();
    const utterance = synth.utterances[0]!;
    // No boundary events: the fallback beat lifts the sphere within a quarter second.
    vi.advanceTimersByTime(221);
    expect(level.get()).toBeGreaterThan(0);

    utterance.onend?.();
    await expect(run).resolves.toBe('ended');
    expect(level.get()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(level.get()).toBe(0);
  });

  it('reads the analyser meter for proxy audio, drops to zero in a hidden tab, and cleans up', async () => {
    let hidden = false;
    let meterStopped = 0;
    let readValue = 0.6;
    const meter: SpeechLevelMeter = {
      read: () => readValue,
      stop: () => {
        meterStopped += 1;
      },
    };
    const createdMeters: AudioLike[] = [];
    const audio: AudioLike = {
      onended: null,
      onerror: null,
      play: () => Promise.resolve(),
      pause: () => {},
    };
    const level = createVoiceLevelSignal();
    const controller = new SpeechController({
      provider: () => 'prod',
      fetchImpl: vi.fn(async () => audioResponse()) as unknown as typeof fetch,
      getSynth: () => undefined,
      createUtterance: (text) =>
        ({ text, lang: '', voice: null, onend: null, onerror: null }) as UtteranceLike,
      createAudio: () => {
        createdMeters.push(audio);
        return audio;
      },
      createObjectUrl: () => 'blob:tts-level',
      revokeObjectUrl: () => {},
      createLevelMeter: () => meter,
      level,
      isHidden: () => hidden,
    });

    const run = controller.speak('The water tap is dry.', 'en');
    await flush();
    await flush();
    expect(createdMeters).toHaveLength(1);

    vi.advanceTimersByTime(60);
    expect(level.get()).toBe(0.6);

    readValue = 0.9;
    vi.advanceTimersByTime(60);
    expect(level.get()).toBe(0.9);

    // Hidden tab: the sphere rests even though the audio keeps playing.
    hidden = true;
    readValue = 0.8;
    vi.advanceTimersByTime(60);
    expect(level.get()).toBe(0);

    hidden = false;
    vi.advanceTimersByTime(60);
    expect(level.get()).toBe(0.8);

    audio.onended?.();
    await expect(run).resolves.toBe('ended');
    expect(level.get()).toBe(0);
    expect(meterStopped).toBe(1);
    vi.advanceTimersByTime(500);
    expect(level.get()).toBe(0);
  });

  it('stops the meter and rests at zero when speech is stopped early', async () => {
    const level = createVoiceLevelSignal();
    const meter: SpeechLevelMeter = { read: () => 0.7, stop: vi.fn() };
    const audio: AudioLike = {
      onended: null,
      onerror: null,
      play: () => Promise.resolve(),
      pause: vi.fn(),
    };
    const controller = new SpeechController({
      provider: () => 'prod',
      fetchImpl: vi.fn(async () => audioResponse()) as unknown as typeof fetch,
      getSynth: () => undefined,
      createAudio: () => audio,
      createObjectUrl: () => 'blob:tts-stop',
      revokeObjectUrl: () => {},
      createLevelMeter: () => meter,
      level,
    });

    const run = controller.speak('A long reply.', 'en');
    await flush();
    await flush();
    vi.advanceTimersByTime(60);
    expect(level.get()).toBe(0.7);

    controller.stop();
    await expect(run).resolves.toBe('stopped');
    expect(level.get()).toBe(0);
    expect(meter.stop).toHaveBeenCalled();
    expect(audio.pause).toHaveBeenCalled();
  });

  it('leaves other speech events unchanged when a level signal is attached', async () => {
    const synth = manualSynth();
    const events: SpeechEvent[] = [];
    const controller = new SpeechController({
      provider: () => 'dev',
      getSynth: () => synth,
      createUtterance: (text) =>
        ({ text, lang: '', voice: null, onend: null, onerror: null }) as UtteranceLike,
      level: createVoiceLevelSignal(),
    });
    controller.subscribe((event) => events.push(event));
    const run = controller.speak('Hello.', 'en');
    await flush();
    synth.utterances[0]!.onend?.();
    await run;
    expect(events).toEqual([{ type: 'start', source: 'browser' }, { type: 'end' }]);
  });
});

describe('createAudioLevelMeter', () => {
  it('wires the media element through an analyser to the destination and maps RMS to 0..1', () => {
    let connectedDestination = false;
    let sourceDisconnected = false;
    let analyserDisconnected = false;
    let sampleValue = 153;
    const analyser = {
      fftSize: 0,
      smoothingTimeConstant: 0,
      connect: vi.fn((target: unknown) => {
        if (target === 'destination') connectedDestination = true;
      }),
      disconnect: vi.fn(() => {
        analyserDisconnected = true;
      }),
      getByteTimeDomainData: vi.fn((array: Uint8Array) => array.fill(sampleValue)),
    };
    const source = {
      connect: vi.fn(),
      disconnect: vi.fn(() => {
        sourceDisconnected = true;
      }),
    };
    const context = {
      destination: 'destination',
      createMediaElementSource: vi.fn(() => source),
      createAnalyser: vi.fn(() => analyser),
      resume: vi.fn(() => Promise.resolve()),
    };
    const resumeSpy = vi.fn(() => Promise.resolve());
    vi.stubGlobal('AudioContext', function AudioContextStub() {
      return { ...context, resume: resumeSpy };
    });

    const audio = {} as HTMLAudioElement;
    const meter = createAudioLevelMeter(audio);
    expect(meter).not.toBeNull();
    expect(analyser.fftSize).toBe(256);
    expect(connectedDestination).toBe(true);
    // (153 - 128) / 128 = 0.1953 RMS; (0.1953 - 0.015) / 0.28 ≈ 0.644
    expect(meter!.read()).toBeCloseTo(0.644, 2);

    sampleValue = 128;
    expect(meter!.read()).toBe(0);

    sampleValue = 255;
    expect(meter!.read()).toBe(1);

    meter!.stop();
    expect(meter!.read()).toBe(0);
    expect(sourceDisconnected).toBe(true);
    expect(analyserDisconnected).toBe(true);
    meter!.stop();
    expect(analyser.disconnect).toHaveBeenCalledTimes(1);
  });

  it('returns null when Web Audio is not available, so speech falls back to timed pulses', () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    expect(createAudioLevelMeter({} as HTMLAudioElement)).toBeNull();
  });
});
