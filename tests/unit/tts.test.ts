import { describe, expect, it, vi } from 'vitest';
import {
  BROWSER_ONLY_COOLDOWN_MS,
  MAX_PROXY_TEXT,
  SpeechController,
  selectVoice,
  splitText,
  type AudioLike,
  type SpeechEvent,
  type SpeechVoiceLike,
  type SynthesisLike,
  type UtteranceLike,
} from '@/lib/speech/tts';
import type { TtsProvider } from '@/lib/device/env';

const VOICES: SpeechVoiceLike[] = [
  { name: 'English India', lang: 'en_IN', voiceURI: 'en-in' },
  { name: 'English UK', lang: 'en-GB', voiceURI: 'en-gb' },
  { name: 'Hindi India', lang: 'hi_IN', voiceURI: 'hi-in' },
  { name: 'Marathi India', lang: 'mr_IN', voiceURI: 'mr-in' },
];

interface FakeSynth extends SynthesisLike {
  utterances: UtteranceLike[];
  cancelled: number;
  voiceList: SpeechVoiceLike[];
  listeners: Set<() => void>;
  autoEnd: boolean;
}

function createFakeSynth(
  voices: SpeechVoiceLike[] = VOICES,
  options: { autoEnd?: boolean } = {},
): FakeSynth {
  const synth: FakeSynth = {
    utterances: [],
    cancelled: 0,
    voiceList: [...voices],
    listeners: new Set(),
    autoEnd: options.autoEnd !== false,
    getVoices: () => synth.voiceList,
    speak(utterance) {
      synth.utterances.push(utterance);
      if (synth.autoEnd) queueMicrotask(() => utterance.onend?.());
    },
    cancel() {
      synth.cancelled += 1;
    },
    addEventListener(_type, listener) {
      synth.listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      synth.listeners.delete(listener);
    },
  };
  return synth;
}

interface FakeAudio extends AudioLike {
  url: string;
  paused: boolean;
  played: number;
  ended: boolean;
}

function createAudioFactory(options: { fail?: boolean; manual?: boolean } = {}) {
  const audios: FakeAudio[] = [];
  const createAudio = (url: string): AudioLike => {
    const audio: FakeAudio = {
      url,
      paused: false,
      played: 0,
      ended: false,
      onended: null,
      onerror: null,
      play() {
        audio.played += 1;
        if (options.fail) {
          queueMicrotask(() => audio.onerror?.());
        } else if (!options.manual) {
          audio.ended = true;
          queueMicrotask(() => audio.onended?.());
        }
        return Promise.resolve();
      },
      pause() {
        audio.paused = true;
      },
    };
    audios.push(audio);
    return audio;
  };
  return { audios, createAudio };
}

function audioResponse(): Response {
  return {
    ok: true,
    status: 200,
    blob: async () => new Blob([new Uint8Array([0x49, 0x44, 0x33])], { type: 'audio/mpeg' }),
  } as unknown as Response;
}

function errorResponse(status: number): Response {
  return {
    ok: false,
    status,
    blob: async () => new Blob([]),
  } as unknown as Response;
}

interface HarnessOptions {
  provider?: TtsProvider;
  now?: () => number;
  voices?: SpeechVoiceLike[];
  synth?: FakeSynth | null;
  fetchImpl?: typeof fetch;
  audio?: { fail?: boolean; manual?: boolean };
}

function harness(options: HarnessOptions = {}) {
  const synth =
    options.synth === undefined ? createFakeSynth(options.voices ?? VOICES) : options.synth;
  const audio = createAudioFactory(options.audio);
  const revoked: string[] = [];
  let objectUrl = 0;
  const fetchImpl =
    options.fetchImpl ?? (vi.fn(async () => audioResponse()) as unknown as typeof fetch);
  const controller = new SpeechController({
    provider: () => options.provider ?? 'dev',
    now: options.now ?? (() => 1_000_000),
    fetchImpl,
    getSynth: () => synth ?? undefined,
    createUtterance: (text) =>
      ({
        text,
        lang: '',
        voice: null,
        onend: null,
        onerror: null,
      }) as UtteranceLike,
    createAudio: audio.createAudio,
    createObjectUrl: () => `blob:tts-${(objectUrl += 1)}`,
    revokeObjectUrl: (url) => revoked.push(url),
  });
  const events: SpeechEvent[] = [];
  controller.subscribe((event) => events.push(event));
  return { controller, synth, audio: audio.audios, fetchImpl, events, revoked };
}

describe('splitText', () => {
  it('splits at sentence ends (. ? ! ।) and line breaks', () => {
    const text = 'First one. Second one? Third one! चौथे वाक्य। Fifth one\nSixth one';
    expect(splitText(text, 12)).toEqual([
      'First one.',
      'Second one?',
      'Third one!',
      'चौथे वाक्य।',
      'Fifth one',
      'Sixth one',
    ]);
  });

  it('packs short sentences together up to the limit', () => {
    expect(splitText('One. Two. Three.', 12)).toEqual(['One. Two.', 'Three.']);
  });

  it('hard-wraps a long sentence at a word boundary', () => {
    const text = 'word '.repeat(10).trim();
    const chunks = splitText(text, 12);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(12);
      expect(chunk.startsWith(' ')).toBe(false);
      expect(chunk.endsWith(' ')).toBe(false);
    }
    expect(chunks.join(' ')).toBe(text);
  });

  it('splits a long run with no spaces', () => {
    const chunks = splitText('a'.repeat(25), 10);
    expect(chunks).toEqual(['aaaaaaaaaa', 'aaaaaaaaaa', 'aaaaa']);
  });

  it('returns nothing for blank text', () => {
    expect(splitText('   \n  ', 100)).toEqual([]);
  });
});

describe('selectVoice', () => {
  it('prefers the exact regional voice', () => {
    expect(selectVoice(VOICES, 'mr')?.lang).toBe('mr_IN');
    expect(selectVoice(VOICES, 'hi')?.lang).toBe('hi_IN');
    expect(selectVoice(VOICES, 'en')?.lang).toBe('en_IN');
  });

  it('falls back from Marathi to Hindi, and from English to any English voice', () => {
    const hiOnly = VOICES.filter((voice) => voice.lang.startsWith('hi'));
    expect(selectVoice(hiOnly, 'mr')?.lang).toBe('hi_IN');
    const enGb = VOICES.filter((voice) => voice.voiceURI === 'en-gb');
    expect(selectVoice(enGb, 'en')?.lang).toBe('en-GB');
  });

  it('returns null when no acceptable voice exists (text-only)', () => {
    const enOnly = VOICES.filter((voice) => voice.lang.startsWith('en'));
    expect(selectVoice(enOnly, 'hi')).toBeNull();
    expect(selectVoice(enOnly, 'mr')).toBeNull();
    expect(selectVoice([], 'en')).toBeNull();
  });
});

describe('SpeakController: dev provider', () => {
  it('uses the browser voice and never calls the proxy', async () => {
    const fetchImpl = vi.fn(() => {
      throw new Error('the proxy must never be called in dev');
    }) as unknown as typeof fetch;
    const { controller, synth, events } = harness({ provider: 'dev', fetchImpl });

    const outcome = await controller.speak('नमस्कार, ही माझी तक्रार आहे.', 'mr');

    expect(outcome).toBe('ended');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(synth?.utterances).toHaveLength(1);
    expect(synth?.utterances[0]?.voice?.lang).toBe('mr_IN');
    expect(synth?.utterances[0]?.lang).toBe('mr_IN');
    expect(events).toEqual([{ type: 'start', source: 'browser' }, { type: 'end' }]);
  });

  it('reports unavailable (text-only) when no matching voice exists', async () => {
    const { controller, events } = harness({
      provider: 'dev',
      voices: [{ name: 'English', lang: 'en-GB' }],
    });
    const outcome = await controller.speak('नमस्कार', 'mr');
    expect(outcome).toBe('unavailable');
    expect(events.at(-1)).toEqual({ type: 'unavailable' });
  });

  it('waits for voiceschanged before giving up', async () => {
    const synth = createFakeSynth([]);
    const { controller } = harness({ provider: 'dev', synth });
    const pending = controller.speak('Hello there.', 'en');
    // A voice arrives asynchronously, as Chrome does on first use.
    queueMicrotask(() => {
      synth.voiceList = [{ name: 'English India', lang: 'en-IN' }];
      for (const listener of [...synth.listeners]) listener();
    });
    const outcome = await pending;
    expect(outcome).toBe('ended');
    expect(synth.utterances[0]?.voice?.lang).toBe('en-IN');
  });

  it('splits long browser text into sequential utterances', async () => {
    const { controller, synth } = harness({ provider: 'dev' });
    const text = Array.from({ length: 30 }, (_, index) => `Sentence number ${index}.`).join(' ');
    const outcome = await controller.speak(text, 'en');
    expect(outcome).toBe('ended');
    expect(synth!.utterances.length).toBeGreaterThan(1);
    expect(synth!.utterances.map((utterance) => utterance.text).join(' ')).toBe(text);
  });

  it('stop() halts browser speech and resolves as stopped', async () => {
    const synth = createFakeSynth(VOICES, { autoEnd: false });
    const { controller, events } = harness({ provider: 'dev', synth });
    const pending = controller.speak('A long reply that keeps going.', 'en');
    await vi.waitFor(() => expect(synth.utterances).toHaveLength(1));
    expect(controller.isSpeaking()).toBe(true);
    controller.stop();
    expect(await pending).toBe('stopped');
    expect(synth.cancelled).toBe(1);
    expect(events.map((event) => event.type)).toEqual(['start', 'stopped']);
  });
});

describe('SpeakController: prod provider', () => {
  it('plays the proxy audio when the request succeeds', async () => {
    const fetchImpl = vi.fn(async () => audioResponse()) as unknown as typeof fetch;
    const { controller, synth, audio, events, revoked } = harness({ provider: 'prod', fetchImpl });

    const outcome = await controller.speak('Hello from the proxy.', 'mr');

    expect(outcome).toBe('ended');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/api/tts');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      text: 'Hello from the proxy.',
      language: 'mr',
    });
    expect(audio).toHaveLength(1);
    expect(revoked).toEqual(['blob:tts-1']);
    expect(synth?.utterances).toHaveLength(0);
    expect(events).toEqual([{ type: 'start', source: 'proxy' }, { type: 'end' }]);
  });

  it('splits text over 2500 characters across multiple proxy requests', async () => {
    const fetchImpl = vi.fn(async () => audioResponse()) as unknown as typeof fetch;
    const { controller, audio } = harness({ provider: 'prod', fetchImpl });
    const text = `${'A'.repeat(MAX_PROXY_TEXT - 1)}. ${'B'.repeat(200)}.`;

    const outcome = await controller.speak(text, 'en');

    expect(outcome).toBe('ended');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(audio).toHaveLength(2);
    const bodies = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => JSON.parse(String(((call as unknown[])[1] as RequestInit).body)).text as string,
    );
    for (const body of bodies) expect(body.length).toBeLessThanOrEqual(MAX_PROXY_TEXT);
    expect(bodies.join(' ')).toBe(text);
  });

  it.each([402, 403, 429])(
    'falls back to the browser voice on %i and stays on it for five minutes',
    async (status) => {
      let now = 1_000_000;
      const fetchImpl = vi.fn(async () => errorResponse(status)) as unknown as typeof fetch;
      const { controller, synth, events } = harness({
        provider: 'prod',
        fetchImpl,
        now: () => now,
      });

      const first = await controller.speak('First try.', 'hi');
      expect(first).toBe('ended');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(synth?.utterances).toHaveLength(1);
      expect(events).toEqual([
        { type: 'fallback', reason: 'http', status },
        { type: 'start', source: 'browser' },
        { type: 'end' },
      ]);

      // Within the cooldown the proxy is not called again.
      now += BROWSER_ONLY_COOLDOWN_MS - 1;
      const second = await controller.speak('Second try.', 'hi');
      expect(second).toBe('ended');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(events.slice(3)).toEqual([
        { type: 'fallback', reason: 'cooldown' },
        { type: 'start', source: 'browser' },
        { type: 'end' },
      ]);

      // After five minutes the proxy is tried again.
      (fetchImpl as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () =>
        audioResponse(),
      );
      now += 1;
      const third = await controller.speak('Third try.', 'hi');
      expect(third).toBe('ended');
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(events.at(-1)).toEqual({ type: 'end' });
      expect(events.at(-2)).toEqual({ type: 'start', source: 'proxy' });
    },
  );

  it.each([400, 404, 422, 500, 502, 503])(
    'falls back silently on %i without a cooldown',
    async (status) => {
      const fetchImpl = vi.fn(async () => errorResponse(status)) as unknown as typeof fetch;
      const { controller, synth, events } = harness({ provider: 'prod', fetchImpl });

      const outcome = await controller.speak('Hello.', 'en');
      expect(outcome).toBe('ended');
      expect(synth?.utterances).toHaveLength(1);
      expect(events[0]).toEqual({ type: 'fallback', reason: 'http', status });

      await controller.speak('Again.', 'en');
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    },
  );

  it('falls back on a network error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const { controller, synth, events } = harness({ provider: 'prod', fetchImpl });

    expect(await controller.speak('Hello.', 'en')).toBe('ended');
    expect(synth?.utterances).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'fallback', reason: 'network' });
  });

  it('falls back when the proxy is slower than 6 seconds', async () => {
    const fetchImpl = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    ) as unknown as typeof fetch;
    const synth = createFakeSynth(VOICES);
    const controller = new SpeechController({
      provider: () => 'prod',
      fetchImpl,
      getSynth: () => synth,
      createUtterance: (text) =>
        ({ text, lang: '', voice: null, onend: null, onerror: null }) as UtteranceLike,
      createAudio: createAudioFactory().createAudio,
      timeoutMs: 15,
    });
    const events: SpeechEvent[] = [];
    controller.subscribe((event) => events.push(event));

    expect(await controller.speak('Hello.', 'en')).toBe('ended');
    expect(synth.utterances).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'fallback', reason: 'timeout' });
  });

  it('falls back when audio playback fails', async () => {
    const { controller, synth, events } = harness({
      provider: 'prod',
      audio: { fail: true },
    });

    expect(await controller.speak('Hello.', 'en')).toBe('ended');
    expect(synth?.utterances).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'start', source: 'proxy' });
    expect(events[1]).toEqual({ type: 'fallback', reason: 'playback' });
  });

  it('falls back when the proxy answers 2xx with an empty body', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      blob: async () => new Blob([]),
    })) as unknown as typeof fetch;
    const { controller, synth, events } = harness({ provider: 'prod', fetchImpl });

    expect(await controller.speak('Hello.', 'en')).toBe('ended');
    expect(synth?.utterances).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'fallback', reason: 'network' });
  });

  it('sends sensitive text to the browser voice only, never to the proxy', async () => {
    const fetchImpl = vi.fn(async () => audioResponse()) as unknown as typeof fetch;
    const { controller, synth } = harness({ provider: 'prod', fetchImpl });

    const outcome = await controller.speak(
      'Complaint: the tap is dry. Taluka: Haveli. Locality: Kondhwa.',
      'en',
      { sensitive: true },
    );

    expect(outcome).toBe('ended');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(synth?.utterances.length).toBeGreaterThan(0);
  });

  it('reports unavailable when the proxy failed and no browser voice matches', async () => {
    const fetchImpl = vi.fn(async () => errorResponse(500)) as unknown as typeof fetch;
    const { controller, events } = harness({
      provider: 'prod',
      fetchImpl,
      voices: [{ name: 'English', lang: 'en-IN' }],
    });

    expect(await controller.speak('नमस्कार', 'mr')).toBe('unavailable');
    expect(events.at(-1)).toEqual({ type: 'unavailable' });
  });
});
