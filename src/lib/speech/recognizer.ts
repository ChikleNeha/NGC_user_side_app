/**
 * Speech to text: a small wrapper around the browser `SpeechRecognition` API
 * (`webkitSpeechRecognition` on Chrome and Android). Only the final text ever leaves this
 * module, and only to the assistant endpoint. Nothing is stored.
 */

export type RecognitionErrorType =
  | 'unsupported'
  | 'permission-denied'
  | 'no-speech'
  | 'network'
  | 'aborted'
  | 'audio-capture'
  | 'unknown';

export type RecognitionStopReason = 'user' | 'ended' | 'error' | 'limit';

export interface RecognitionSnapshot {
  supported: boolean;
  listening: boolean;
  /** Final text followed by the live interim text. */
  transcript: string;
  interim: string;
  error: RecognitionErrorType | null;
}

export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export const MAX_RESTARTS = 5;
export const RESTART_DELAY_MS = 300;
export const STOP_FALLBACK_MS = 800;

export function getSpeechRecognitionConstructor(
  scope: unknown = typeof window !== 'undefined' ? window : undefined,
): SpeechRecognitionConstructor | null {
  if (!scope || typeof scope !== 'object') return null;
  const candidate = scope as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const ctor = candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionConstructor) : null;
}

export function mapRecognitionError(code: string): RecognitionErrorType {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'permission-denied';
    case 'no-speech':
      return 'no-speech';
    case 'network':
      return 'network';
    case 'aborted':
      return 'aborted';
    case 'audio-capture':
      return 'audio-capture';
    case 'language-not-supported':
      return 'unsupported';
    default:
      return 'unknown';
  }
}

/** Collects the final segments and the live interim text from one result event. */
export function readRecognitionEvent(event: SpeechRecognitionEventLike): {
  finals: string[];
  interim: string;
} {
  const finals: string[] = [];
  let interim = '';
  for (let index = 0; index < event.results.length; index += 1) {
    const result = event.results[index];
    if (!result) continue;
    const text = result[0]?.transcript?.trim() ?? '';
    if (!text) continue;
    if (result.isFinal) {
      finals.push(text);
    } else {
      interim = text;
    }
  }
  return { finals, interim };
}

/**
 * Appends new final segments to the ones already kept, skipping the overlap that Android
 * Chrome produces when it restarts recognition and re-delivers earlier results.
 */
export function appendWithOverlap(
  stable: readonly string[],
  incoming: readonly string[],
): string[] {
  const max = Math.min(stable.length, incoming.length);
  for (let overlap = max; overlap > 0; overlap -= 1) {
    let matches = true;
    for (let offset = 0; offset < overlap; offset += 1) {
      if (stable[stable.length - overlap + offset] !== incoming[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) return [...stable, ...incoming.slice(overlap)];
  }
  return [...stable, ...incoming];
}

/** Removes the prefix of the interim text that repeats the final text (Android quirk). */
export function separateInterim(finalText: string, interim: string): string {
  const trimmed = interim.trim();
  if (!trimmed) return '';
  if (!finalText) return trimmed;
  if (trimmed === finalText) return '';
  if (trimmed.startsWith(finalText)) return trimmed.slice(finalText.length).trim();
  const tail = finalText.slice(Math.max(0, finalText.length - 40));
  if (trimmed === tail) return '';
  return trimmed;
}

export interface RecognizerCallbacks {
  onUpdate?: (snapshot: RecognitionSnapshot) => void;
  /** Fires for every recognition result, including repeated interim ones (sphere pulse). */
  onResult?: (snapshot: RecognitionSnapshot) => void;
  onStop?: (
    reason: RecognitionStopReason,
    transcript: string,
    error: RecognitionErrorType | null,
  ) => void;
}

export interface RecognizerDeps {
  getConstructor?: () => SpeechRecognitionConstructor | null;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  maxRestarts?: number;
  restartDelayMs?: number;
  stopFallbackMs?: number;
}

export class SpeechRecognizer {
  private callbacks: RecognizerCallbacks;
  private readonly deps: Required<RecognizerDeps>;
  private readonly listeners = new Set<() => void>();
  private readonly ctor: SpeechRecognitionConstructor | null;

  private snapshot: RecognitionSnapshot;
  private lang: string;
  private recognition: SpeechRecognitionLike | null = null;
  private wantListening = false;
  private manualStop = false;
  private pendingReason: RecognitionStopReason = 'ended';
  private restarts = 0;
  private stableFinals: string[] = [];
  private interim = '';
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(lang: string, callbacks: RecognizerCallbacks = {}, deps: RecognizerDeps = {}) {
    this.lang = lang;
    this.callbacks = callbacks;
    this.deps = {
      getConstructor: deps.getConstructor ?? getSpeechRecognitionConstructor,
      setTimer: deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms)),
      clearTimer: deps.clearTimer ?? ((timer) => clearTimeout(timer)),
      maxRestarts: deps.maxRestarts ?? MAX_RESTARTS,
      restartDelayMs: deps.restartDelayMs ?? RESTART_DELAY_MS,
      stopFallbackMs: deps.stopFallbackMs ?? STOP_FALLBACK_MS,
    };
    this.ctor = this.deps.getConstructor();
    this.snapshot = {
      supported: this.ctor !== null,
      listening: false,
      transcript: '',
      interim: '',
      error: null,
    };
  }

  /** Replaces the callbacks, for React callers that pass fresh closures every render. */
  setCallbacks(callbacks: RecognizerCallbacks): void {
    this.callbacks = callbacks;
  }

  getSnapshot = (): RecognitionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setLang(lang: string): void {
    this.lang = lang;
  }

  start(): void {
    if (this.destroyed) return;
    if (!this.ctor) {
      this.update({ supported: false, error: 'unsupported', listening: false });
      return;
    }
    if (this.wantListening && this.recognition) return;

    this.clearTimers();
    this.wantListening = true;
    this.manualStop = false;
    this.restarts = 0;
    this.stableFinals = [];
    this.interim = '';
    this.update({ listening: true, transcript: '', interim: '', error: null });
    this.launch();
  }

  /** Stops listening and keeps the text collected so far. `onStop('user', text)` follows. */
  stop(): void {
    if (!this.wantListening && !this.recognition) {
      // The UI may still show listening after a failed start; always let the caller finish.
      if (this.snapshot.listening) {
        this.pendingReason = 'user';
        this.finish();
      }
      return;
    }
    this.manualStop = true;
    this.pendingReason = 'user';
    this.endSession();
  }

  /** Stops listening and discards the session without surfacing an error or text. */
  abort(): void {
    if (!this.wantListening && !this.recognition) return;
    this.manualStop = true;
    this.pendingReason = 'ended';
    this.endSession();
  }

  /** Forgets the collected text and error. Call before starting a new recording. */
  clear(): void {
    this.stableFinals = [];
    this.interim = '';
    if (this.snapshot.transcript || this.snapshot.interim || this.snapshot.error) {
      this.update({ transcript: '', interim: '', error: null });
    }
  }

  clearError(): void {
    if (this.snapshot.error) this.update({ error: null });
  }

  /**
   * Releases any active browser session but keeps the instance reusable. React StrictMode
   * runs effect cleanup between two mounts of the same component, so unmount cleanup must
   * not permanently disable the recognizer.
   */
  reset(): void {
    this.wantListening = false;
    this.manualStop = false;
    this.pendingReason = 'ended';
    this.restarts = 0;
    this.stableFinals = [];
    this.interim = '';
    this.clearTimers();
    const recognition = this.recognition;
    this.recognition = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.onstart = null;
      try {
        recognition.abort();
      } catch {
        // Ignore teardown failures.
      }
    }
    // Reset silently: cleanup can run while React is detaching the store subscription.
    this.snapshot = {
      ...this.snapshot,
      listening: false,
      transcript: '',
      interim: '',
      error: null,
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.reset();
    this.listeners.clear();
  }

  private update(partial: Partial<RecognitionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of [...this.listeners]) listener();
    this.callbacks.onUpdate?.(this.snapshot);
  }

  private clearTimers(): void {
    if (this.restartTimer !== null) {
      this.deps.clearTimer(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.stopTimer !== null) {
      this.deps.clearTimer(this.stopTimer);
      this.stopTimer = null;
    }
  }

  private launch(): void {
    if (!this.wantListening || !this.ctor || this.destroyed) return;
    const recognition = new this.ctor();
    recognition.lang = this.lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onstart = null;
    recognition.onresult = (event) => this.handleResult(event);
    recognition.onerror = (event) => this.handleError(event);
    recognition.onend = () => this.handleEnd(recognition);
    this.recognition = recognition;

    try {
      recognition.start();
    } catch {
      // InvalidStateError right after a previous session: let onend/restart logic recover.
      if (this.recognition === recognition) {
        this.recognition = null;
        this.scheduleRestartOrFinish();
      }
    }
  }

  private handleResult(event: SpeechRecognitionEventLike): void {
    if (this.manualStop || this.destroyed) return;
    const { finals, interim } = readRecognitionEvent(event);
    this.stableFinals = appendWithOverlap(this.stableFinals, finals);
    const finalText = this.stableFinals.join(' ').trim();
    this.interim = separateInterim(finalText, interim);
    const transcript = [finalText, this.interim].filter(Boolean).join(' ').trim();
    this.update({ transcript, interim: this.interim, error: null });
    this.callbacks.onResult?.(this.snapshot);
  }

  private handleError(event: SpeechRecognitionErrorEventLike): void {
    if (this.manualStop) return;
    const type = mapRecognitionError(event.error);
    // 'aborted' is a browser cancel (for example a second start); treat it like an end.
    if (type === 'aborted') {
      this.pendingReason = 'ended';
      return;
    }
    if (type === 'no-speech') {
      this.wantListening = false;
      this.pendingReason = 'error';
      this.update({ error: 'no-speech' });
      this.armStopFallback();
      return;
    }
    this.wantListening = false;
    this.pendingReason = 'error';
    this.update({ error: type });
    this.armStopFallback();
  }

  private endSession(): void {
    this.wantListening = false;
    if (this.restartTimer !== null) {
      this.deps.clearTimer(this.restartTimer);
      this.restartTimer = null;
    }
    const recognition = this.recognition;
    if (!recognition) {
      this.finish();
      return;
    }
    this.armStopFallback();
    try {
      if (this.pendingReason === 'user') recognition.stop();
      else recognition.abort();
    } catch {
      // The recognizer may already be finished; the fallback timer or onend will finish.
    }
  }

  private armStopFallback(): void {
    if (this.stopTimer !== null) return;
    this.stopTimer = this.deps.setTimer(() => {
      this.stopTimer = null;
      const recognition = this.recognition;
      this.recognition = null;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try {
          recognition.abort();
        } catch {
          // Ignore.
        }
      }
      this.finish();
    }, this.deps.stopFallbackMs);
  }

  private handleEnd(recognition: SpeechRecognitionLike): void {
    if (this.recognition !== recognition) return;
    this.recognition = null;
    if (this.manualStop || !this.wantListening) {
      this.finish();
      return;
    }
    this.scheduleRestartOrFinish();
  }

  private scheduleRestartOrFinish(): void {
    if (!this.wantListening || this.destroyed) {
      this.finish();
      return;
    }
    if (this.restarts >= this.deps.maxRestarts) {
      this.wantListening = false;
      this.pendingReason = 'limit';
      this.finish();
      return;
    }
    this.restarts += 1;
    this.restartTimer = this.deps.setTimer(() => {
      this.restartTimer = null;
      this.launch();
    }, this.deps.restartDelayMs);
  }

  private finish(): void {
    if (this.stopTimer !== null) {
      this.deps.clearTimer(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.restartTimer !== null) {
      this.deps.clearTimer(this.restartTimer);
      this.restartTimer = null;
    }
    const wasListening = this.wantListening || this.snapshot.listening;
    this.wantListening = false;
    const reason = this.pendingReason;
    this.manualStop = false;
    this.pendingReason = 'ended';
    if (this.snapshot.listening) this.update({ listening: false });
    if (wasListening || reason === 'error') {
      this.callbacks.onStop?.(reason, this.snapshot.transcript, this.snapshot.error);
    }
  }
}
