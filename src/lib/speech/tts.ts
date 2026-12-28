import { env, type TtsProvider } from '@/lib/device/env';
import type { Language } from '@/lib/i18n/language';
import { voiceLevel, type VoiceLevelSignal } from './level';

/**
 * Text to speech.
 *
 * - `VITE_TTS_PROVIDER=dev`: browser `speechSynthesis` only. The proxy is never called.
 * - `prod`: POST /api/tts (Sarvam through our Node proxy) first. Any failure (non 2xx,
 *   network, 6 s timeout, playback failure) silently falls back to the browser voice for the
 *   same text. After 402, 403 or 429 the browser voice is used for 5 minutes.
 * - `sensitive: true` (confirmation summaries, sealed complaints) always uses the browser
 *   voice and never sends text to the proxy.
 */

export const TTS_PROXY_URL = '/api/tts';
export const TTS_PROXY_TIMEOUT_MS = 6_000;
export const BROWSER_ONLY_COOLDOWN_MS = 5 * 60_000;
export const VOICES_TIMEOUT_MS = 1_500;
export const MAX_PROXY_TEXT = 2_500;
export const MAX_BROWSER_CHUNK = 200;
export const COOLDOWN_STATUSES: ReadonlySet<number> = new Set([402, 403, 429]);

export type SpeechSource = 'proxy' | 'browser';
export type SpeechOutcome = 'ended' | 'stopped' | 'unavailable';
export type FallbackReason = 'http' | 'network' | 'timeout' | 'playback' | 'cooldown';

export type SpeechEvent =
  | { type: 'start'; source: SpeechSource }
  | { type: 'fallback'; reason: FallbackReason; status?: number }
  | { type: 'end' }
  | { type: 'stopped' }
  | { type: 'unavailable' };

export interface SpeechVoiceLike {
  voiceURI?: string;
  name: string;
  lang: string;
}

export interface UtteranceLike {
  text: string;
  lang: string;
  voice: SpeechVoiceLike | null;
  onend: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
  /** Fired at word boundaries by browsers that support it; used for sphere pulses. */
  onboundary?: (() => void) | null;
}

/** Reads the loudness of Sarvam audio for the speaking sphere. */
export interface SpeechLevelMeter {
  read: () => number;
  stop: () => void;
}

export interface SynthesisLike {
  getVoices(): SpeechVoiceLike[];
  speak(utterance: UtteranceLike): void;
  cancel(): void;
  addEventListener?(type: 'voiceschanged', listener: () => void): void;
  removeEventListener?(type: 'voiceschanged', listener: () => void): void;
}

export interface AudioLike {
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void> | void;
  pause(): void;
}

type TimerId = ReturnType<typeof setTimeout>;

export interface SpeechDeps {
  provider?: () => TtsProvider;
  fetchImpl?: typeof fetch;
  now?: () => number;
  getSynth?: () => SynthesisLike | undefined;
  createUtterance?: (text: string) => UtteranceLike;
  createAudio?: (url: string) => AudioLike;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  proxyUrl?: string;
  timeoutMs?: number;
  cooldownMs?: number;
  voicesTimeoutMs?: number;
  chunkLength?: number;
  setTimer?: (callback: () => void, ms: number) => TimerId;
  clearTimer?: (timer: TimerId) => void;
  /** Test seam: returns an analyser-backed meter for a playing audio element. */
  createLevelMeter?: (audio: AudioLike) => SpeechLevelMeter | null;
  /** Test seam: where speaking levels are written. */
  level?: VoiceLevelSignal;
  /** Test seam: whether the page is hidden (meter frames then rest at zero). */
  isHidden?: () => boolean;
}

/**
 * Connects a media element to a Web Audio analyser. The analyser is wired through to the
 * destination so the voice stays audible; no second microphone stream is opened.
 */
export function createAudioLevelMeter(audio: HTMLAudioElement): SpeechLevelMeter | null {
  if (typeof window === 'undefined') return null;
  const scope = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  const AudioContextCtor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!AudioContextCtor) return null;

  try {
    const context = new AudioContextCtor();
    const source = context.createMediaElementSource(audio);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    source.connect(analyser);
    analyser.connect(context.destination);
    void context.resume?.().catch(() => {});

    const samples = new Uint8Array(analyser.fftSize);
    let stopped = false;
    return {
      read: () => {
        if (stopped) return 0;
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) {
          const centred = (sample - 128) / 128;
          sum += centred * centred;
        }
        const rms = Math.sqrt(sum / samples.length);
        // Normal speech sits around 0.08–0.3 RMS; map that range onto 0..1.
        return Math.max(0, Math.min(1, (rms - 0.015) / 0.28));
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        try {
          source.disconnect();
          analyser.disconnect();
        } catch {
          // Already disconnected.
        }
        void context.close?.().catch(() => {});
      },
    };
  } catch {
    return null;
  }
}

export interface SpeakOptions {
  sensitive?: boolean;
  onEvent?: (event: SpeechEvent) => void;
}

/** Splits text at `. ? ! ।` (and line breaks) into chunks no longer than `maxLength`. */
export function splitText(text: string, maxLength: number): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const limit = Math.max(1, Math.floor(maxLength));
  const sentences = normalized.match(/[^.!?।\n]+[.!?।]*/g) ?? [normalized];
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  for (const raw of sentences) {
    const sentence = raw.replace(/\s+/g, ' ').trim();
    if (!sentence) continue;

    if (sentence.length > limit) {
      flush();
      let rest = sentence;
      while (rest.length > limit) {
        let cut = rest.lastIndexOf(' ', limit);
        if (cut <= 0) cut = limit;
        const piece = rest.slice(0, cut).trim();
        if (piece) chunks.push(piece);
        rest = rest.slice(cut).trim();
      }
      current = rest;
      continue;
    }

    if (current && current.length + 1 + sentence.length > limit) flush();
    current = current ? `${current} ${sentence}` : sentence;
  }

  flush();
  return chunks;
}

function normalizedLang(lang: string): string {
  return lang.trim().replace(/_/g, '-').toLowerCase();
}

/**
 * Voice choice: exact `mr-IN`, `hi-IN`, `en-IN`; Marathi falls back to a `hi-IN` voice;
 * English falls back to any `en` voice; anything else gets no voice (text only).
 */
export function selectVoice(
  voices: readonly SpeechVoiceLike[],
  language: Language,
): SpeechVoiceLike | null {
  const exact = (tag: string) => voices.find((voice) => normalizedLang(voice.lang) === tag) ?? null;
  const anyOf = (primary: string) =>
    voices.find((voice) => normalizedLang(voice.lang).split('-')[0] === primary) ?? null;

  if (language === 'en') return exact('en-in') ?? anyOf('en');
  if (language === 'hi') return exact('hi-in');
  return exact('mr-in') ?? exact('hi-in');
}

class StoppedSignal extends Error {
  constructor() {
    super('stopped');
    this.name = 'StoppedSignal';
  }
}
const STOPPED = new StoppedSignal();

type FetchChunkResult =
  | { ok: true; blob: Blob }
  | { ok: false; kind: 'http' | 'network' | 'timeout' | 'stopped'; status?: number };

type PlayResult = 'ended' | 'failed' | 'stopped';

interface ActiveRun {
  stopped: boolean;
  pendingAbort: (() => void) | null;
  cleanup: Array<() => void>;
  onEvent?: ((event: SpeechEvent) => void) | undefined;
}

interface ResolvedDeps {
  provider: () => TtsProvider;
  fetchImpl?: typeof fetch | undefined;
  now: () => number;
  getSynth: () => SynthesisLike | undefined;
  createUtterance: (text: string) => UtteranceLike;
  createAudio: (url: string) => AudioLike;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  proxyUrl: string;
  timeoutMs: number;
  cooldownMs: number;
  voicesTimeoutMs: number;
  chunkLength: number;
  setTimer: (callback: () => void, ms: number) => TimerId;
  clearTimer: (timer: TimerId) => void;
  createLevelMeter: (audio: AudioLike) => SpeechLevelMeter | null;
  level: VoiceLevelSignal;
  isHidden: () => boolean;
}

function defaultLevelMeter(audio: AudioLike): SpeechLevelMeter | null {
  if (typeof HTMLAudioElement === 'undefined' || !(audio instanceof HTMLAudioElement)) return null;
  return createAudioLevelMeter(audio);
}

function defaultSynth(): SynthesisLike | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.speechSynthesis as unknown as SynthesisLike | undefined;
}

export class SpeechController {
  private readonly deps: ResolvedDeps;
  private readonly listeners = new Set<(event: SpeechEvent) => void>();
  private active: ActiveRun | null = null;
  private browserOnlyUntil = 0;

  constructor(deps: SpeechDeps = {}) {
    this.deps = {
      provider: deps.provider ?? (() => env.ttsProvider),
      fetchImpl: deps.fetchImpl,
      now: deps.now ?? (() => Date.now()),
      getSynth: deps.getSynth ?? defaultSynth,
      createUtterance:
        deps.createUtterance ??
        ((text) => new SpeechSynthesisUtterance(text) as unknown as UtteranceLike),
      createAudio: deps.createAudio ?? ((url) => new Audio(url) as unknown as AudioLike),
      createObjectUrl: deps.createObjectUrl ?? ((blob) => URL.createObjectURL(blob)),
      revokeObjectUrl: deps.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url)),
      proxyUrl: deps.proxyUrl ?? TTS_PROXY_URL,
      timeoutMs: deps.timeoutMs ?? TTS_PROXY_TIMEOUT_MS,
      cooldownMs: deps.cooldownMs ?? BROWSER_ONLY_COOLDOWN_MS,
      voicesTimeoutMs: deps.voicesTimeoutMs ?? VOICES_TIMEOUT_MS,
      chunkLength: deps.chunkLength ?? MAX_BROWSER_CHUNK,
      setTimer: deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms)),
      clearTimer: deps.clearTimer ?? ((timer) => clearTimeout(timer)),
      createLevelMeter: deps.createLevelMeter ?? defaultLevelMeter,
      level: deps.level ?? voiceLevel,
      isHidden: deps.isHidden ?? (() => typeof document !== 'undefined' && document.hidden),
    };
  }

  subscribe(listener: (event: SpeechEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isSpeaking(): boolean {
    return this.active !== null;
  }

  /** True while the browser voice is forced after a 402, 403 or 429. */
  isBrowserOnly(): boolean {
    return this.deps.now() < this.browserOnlyUntil;
  }

  stop(): void {
    const run = this.active;
    if (!run || run.stopped) return;
    run.stopped = true;
    this.runCleanup(run);
    const pending = run.pendingAbort;
    run.pendingAbort = null;
    pending?.();
    this.emit({ type: 'stopped' }, run);
  }

  async speak(
    text: string,
    language: Language,
    options: SpeakOptions = {},
  ): Promise<SpeechOutcome> {
    const trimmed = text.trim();
    if (!trimmed) return 'ended';
    if (this.active) this.stop();

    const run: ActiveRun = {
      stopped: false,
      pendingAbort: null,
      cleanup: [],
      onEvent: options.onEvent,
    };
    this.active = run;
    try {
      return await this.runSpeech(run, trimmed, language, options.sensitive === true);
    } catch (error) {
      if (error === STOPPED) return 'stopped';
      this.emit({ type: 'unavailable' }, run);
      return 'unavailable';
    } finally {
      this.runCleanup(run);
      if (this.active === run) {
        this.deps.level.set(0);
        this.active = null;
      }
    }
  }

  private emit(event: SpeechEvent, run?: ActiveRun): void {
    for (const listener of [...this.listeners]) listener(event);
    run?.onEvent?.(event);
  }

  private runCleanup(run: ActiveRun): void {
    const tasks = run.cleanup.splice(0);
    for (const task of tasks.reverse()) {
      try {
        task();
      } catch {
        // Cleanup must never throw.
      }
    }
  }

  private async runSpeech(
    run: ActiveRun,
    text: string,
    language: Language,
    sensitive: boolean,
  ): Promise<SpeechOutcome> {
    const emit = (event: SpeechEvent) => {
      if (!run.stopped) this.emit(event, run);
    };

    const provider = this.deps.provider();
    const inCooldown = this.deps.now() < this.browserOnlyUntil;

    if (provider === 'prod' && !sensitive) {
      if (inCooldown) {
        emit({ type: 'fallback', reason: 'cooldown' });
      } else {
        const chunks = splitText(text, MAX_PROXY_TEXT);
        let proxyStarted = false;
        for (let index = 0; index < chunks.length; index += 1) {
          const chunk = chunks[index] ?? '';
          if (!chunk) continue;

          const fetched = await this.fetchChunk(run, chunk, language);
          if (run.stopped) return 'stopped';

          if (fetched.ok) {
            if (!proxyStarted) {
              proxyStarted = true;
              emit({ type: 'start', source: 'proxy' });
            }
            const played = await this.playBlob(run, fetched.blob);
            if (played === 'stopped') return 'stopped';
            if (played === 'ended') continue;
            if (run.stopped) return 'stopped';
            emit({ type: 'fallback', reason: 'playback' });
            return this.fallbackToBrowser(run, chunks.slice(index).join(' '), language, emit);
          }

          if (fetched.kind === 'stopped') return 'stopped';
          if (
            fetched.kind === 'http' &&
            fetched.status !== undefined &&
            COOLDOWN_STATUSES.has(fetched.status)
          ) {
            this.browserOnlyUntil = this.deps.now() + this.deps.cooldownMs;
          }
          emit({
            type: 'fallback',
            reason: fetched.kind,
            ...(fetched.status !== undefined ? { status: fetched.status } : {}),
          });
          return this.fallbackToBrowser(run, chunks.slice(index).join(' '), language, emit);
        }
        emit({ type: 'end' });
        return 'ended';
      }
    }

    return this.fallbackToBrowser(run, text, language, emit);
  }

  private waitFor<T>(run: ActiveRun, start: () => Promise<T> | T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (run.stopped) {
        reject(STOPPED);
        return;
      }
      let settled = false;
      run.pendingAbort = () => {
        if (settled) return;
        settled = true;
        reject(STOPPED);
      };
      Promise.resolve()
        .then(start)
        .then(
          (value) => {
            if (settled) return;
            settled = true;
            run.pendingAbort = null;
            resolve(value);
          },
          (error: unknown) => {
            if (settled) return;
            settled = true;
            run.pendingAbort = null;
            reject(error);
          },
        );
    });
  }

  private fetchChunk(run: ActiveRun, text: string, language: Language): Promise<FetchChunkResult> {
    const fetchImpl = this.deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const controller = new AbortController();
    let timedOut = false;
    let timer: TimerId | null = null;
    run.cleanup.push(() => {
      controller.abort();
      if (timer !== null) this.deps.clearTimer(timer);
    });

    return this.waitFor(run, async (): Promise<FetchChunkResult> => {
      timer = this.deps.setTimer(() => {
        timedOut = true;
        controller.abort();
      }, this.deps.timeoutMs);
      try {
        const response = await fetchImpl(this.deps.proxyUrl, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
          body: JSON.stringify({ text, language }),
          signal: controller.signal,
        });
        if (!response.ok) return { ok: false, kind: 'http', status: response.status };
        const blob = await response.blob();
        if (!blob || blob.size === 0) return { ok: false, kind: 'network' };
        return { ok: true, blob };
      } catch {
        return timedOut ? { ok: false, kind: 'timeout' } : { ok: false, kind: 'network' };
      } finally {
        if (timer !== null) this.deps.clearTimer(timer);
      }
    }).catch((error: unknown): FetchChunkResult => {
      if (error === STOPPED) return { ok: false, kind: 'stopped' };
      return { ok: false, kind: 'network' };
    });
  }

  /** Pulses for browser speech and meter-less audio: boundaries when present, a beat otherwise. */
  private startSpeechPulses(run: ActiveRun): { boundary: () => void; stop: () => void } {
    let stopped = false;
    let lastBoundary = 0;
    let beat = 0;
    let timer: TimerId | null = null;

    const tick = () => {
      timer = null;
      if (stopped || run.stopped) return;
      if (Date.now() - lastBoundary > 380) {
        beat += 1;
        const strength = 0.42 + 0.28 * Math.abs(Math.sin(beat * 1.15));
        this.deps.level.pulse(strength);
      }
      timer = this.deps.setTimer(tick, 220);
    };

    timer = this.deps.setTimer(tick, 220);
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      if (timer !== null) this.deps.clearTimer(timer);
      timer = null;
      this.deps.level.set(0);
    };
    run.cleanup.push(cleanup);
    return {
      boundary: () => {
        if (stopped || run.stopped) return;
        lastBoundary = Date.now();
        this.deps.level.pulse(0.85);
      },
      stop: cleanup,
    };
  }

  private playBlob(run: ActiveRun, blob: Blob): Promise<PlayResult> {
    return this.waitFor(run, () => {
      const url = this.deps.createObjectUrl(blob);
      let audio: AudioLike | null = null;
      let meter: SpeechLevelMeter | null = null;
      let meterTimer: TimerId | null = null;
      let pulseStop: (() => void) | null = null;

      const stopLevel = () => {
        if (meterTimer !== null) {
          this.deps.clearTimer(meterTimer);
          meterTimer = null;
        }
        meter?.stop();
        meter = null;
        pulseStop?.();
        pulseStop = null;
        this.deps.level.set(0);
      };

      run.cleanup.push(() => {
        stopLevel();
        audio?.pause();
        this.deps.revokeObjectUrl(url);
      });

      return new Promise<'ended' | 'failed'>((resolve) => {
        audio = this.deps.createAudio(url);
        const playingAudio = audio;
        let settled = false;
        const done = (value: 'ended' | 'failed') => {
          if (settled) return;
          settled = true;
          stopLevel();
          resolve(value);
        };

        meter = this.deps.createLevelMeter(playingAudio);
        if (meter) {
          const readMeter = () => {
            meterTimer = null;
            if (settled || run.stopped || !meter) return;
            this.deps.level.set(this.deps.isHidden() ? 0 : meter.read());
            meterTimer = this.deps.setTimer(readMeter, 60);
          };
          meterTimer = this.deps.setTimer(readMeter, 60);
        } else {
          pulseStop = this.startSpeechPulses(run).stop;
        }

        playingAudio.onended = () => done('ended');
        playingAudio.onerror = () => done('failed');
        try {
          const playing = playingAudio.play();
          if (playing && typeof playing.catch === 'function') {
            playing.catch(() => done('failed'));
          }
        } catch {
          done('failed');
        }
      });
    }).then(
      (result): PlayResult => result,
      (error: unknown): PlayResult => (error === STOPPED ? 'stopped' : 'failed'),
    );
  }

  private async loadVoice(run: ActiveRun, language: Language): Promise<SpeechVoiceLike | null> {
    const synth = this.deps.getSynth();
    if (!synth) return null;
    const existing = synth.getVoices();
    const direct = selectVoice(existing, language);
    if (direct || existing.length > 0) return direct;

    await this.waitFor(
      run,
      () =>
        new Promise<void>((resolve) => {
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            synth.removeEventListener?.('voiceschanged', finish);
            this.deps.clearTimer(timer);
            resolve();
          };
          const timer = this.deps.setTimer(finish, this.deps.voicesTimeoutMs);
          synth.addEventListener?.('voiceschanged', finish);
        }),
    ).catch((error: unknown) => {
      if (error === STOPPED) throw error;
    });

    if (run.stopped) throw STOPPED;
    return selectVoice(synth.getVoices(), language);
  }

  private speakChunk(
    run: ActiveRun,
    synth: SynthesisLike,
    voice: SpeechVoiceLike,
    text: string,
    onBoundary?: () => void,
  ): Promise<'ended' | 'failed' | 'stopped'> {
    return this.waitFor(
      run,
      () =>
        new Promise<'ended' | 'failed'>((resolve) => {
          const utterance = this.deps.createUtterance(text);
          utterance.lang = voice.lang;
          utterance.voice = voice;
          // Browser speech has no audio stream: word boundaries drive the sphere, with the
          // timed pulses started in fallbackToBrowser as the fallback when they are sparse.
          if (onBoundary) utterance.onboundary = onBoundary;
          let settled = false;
          const done = (value: 'ended' | 'failed') => {
            if (settled) return;
            settled = true;
            resolve(value);
          };
          utterance.onend = () => done('ended');
          utterance.onerror = (event) => {
            const code = (event as { error?: string } | null | undefined)?.error;
            done(code === 'interrupted' || code === 'canceled' ? 'ended' : 'failed');
          };
          run.cleanup.push(() => synth.cancel());
          try {
            synth.speak(utterance);
          } catch {
            done('failed');
          }
        }),
    ).then(
      (result): 'ended' | 'failed' | 'stopped' => result,
      (error: unknown): 'ended' | 'failed' | 'stopped' =>
        error === STOPPED ? 'stopped' : 'failed',
    );
  }

  private async fallbackToBrowser(
    run: ActiveRun,
    text: string,
    language: Language,
    emit: (event: SpeechEvent) => void,
  ): Promise<SpeechOutcome> {
    const synth = this.deps.getSynth();
    if (!synth) {
      emit({ type: 'unavailable' });
      return 'unavailable';
    }

    let voice: SpeechVoiceLike | null;
    try {
      voice = await this.loadVoice(run, language);
    } catch (error) {
      if (error === STOPPED || run.stopped) return 'stopped';
      voice = null;
    }
    if (run.stopped) return 'stopped';
    if (!voice) {
      emit({ type: 'unavailable' });
      return 'unavailable';
    }

    emit({ type: 'start', source: 'browser' });
    const pulses = this.startSpeechPulses(run);
    const chunks = splitText(text, this.deps.chunkLength);
    for (const chunk of chunks) {
      const result = await this.speakChunk(run, synth, voice, chunk, pulses.boundary);
      if (result === 'stopped') return 'stopped';
      if (result === 'failed') {
        if (run.stopped) return 'stopped';
        emit({ type: 'unavailable' });
        return 'unavailable';
      }
    }
    if (run.stopped) return 'stopped';
    emit({ type: 'end' });
    return 'ended';
  }
}

/** App-wide controller. Safe to import anywhere: no browser API is touched until speak(). */
export const speech = new SpeechController();
