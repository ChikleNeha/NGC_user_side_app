import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SpeechRecognizer,
  appendWithOverlap,
  getSpeechRecognitionConstructor,
  mapRecognitionError,
  readRecognitionEvent,
  separateInterim,
  type RecognitionErrorType,
  type RecognitionStopReason,
  type SpeechRecognitionConstructor,
  type SpeechRecognitionErrorEventLike,
  type SpeechRecognitionEventLike,
  type SpeechRecognitionLike,
} from '@/lib/speech/recognizer';

class FakeRecognition implements SpeechRecognitionLike {
  static instances: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;
  starts = 0;
  stops = 0;
  aborts = 0;

  constructor() {
    FakeRecognition.instances.push(this);
  }

  start(): void {
    this.starts += 1;
  }

  stop(): void {
    this.stops += 1;
  }

  abort(): void {
    this.aborts += 1;
  }

  emitResult(entries: Array<[text: string, isFinal: boolean]>, resultIndex = 0): void {
    const results = entries.map(([text, isFinal]) => ({
      isFinal,
      length: 1,
      0: { transcript: text },
    }));
    this.onresult?.({
      resultIndex,
      results: Object.assign(results, { length: results.length }),
    });
  }

  emitError(error: string): void {
    this.onerror?.({ error });
  }

  emitEnd(): void {
    this.onend?.();
  }
}

interface Timer {
  id: number;
  callback: () => void;
  ms: number;
}

function createManualTimers() {
  let sequence = 0;
  const pending = new Map<number, Timer>();
  const run = (timer: Timer) => {
    if (!pending.delete(timer.id)) return;
    timer.callback();
  };
  const runNext = () => {
    const timer = pending.values().next().value as Timer | undefined;
    if (timer) run(timer);
    return timer;
  };
  return {
    pending,
    setTimer(callback: () => void, ms: number) {
      sequence += 1;
      pending.set(sequence, { id: sequence, callback, ms });
      return sequence as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer(timer: ReturnType<typeof setTimeout>) {
      pending.delete(timer as unknown as number);
    },
    run,
    runNext,
    delays(): number[] {
      return [...pending.values()].map((timer) => timer.ms);
    },
  };
}

function createRecognizer(options: { maxRestarts?: number; supported?: boolean } = {}) {
  const timers = createManualTimers();
  const stops: Array<{
    reason: RecognitionStopReason;
    text: string;
    error: RecognitionErrorType | null;
  }> = [];
  const updates: number[] = [];
  const recognizer = new SpeechRecognizer(
    'mr-IN',
    {
      onStop: (reason, text, error) => stops.push({ reason, text, error }),
      onUpdate: () => updates.push(1),
    },
    {
      getConstructor:
        options.supported === false
          ? () => null
          : () => FakeRecognition as unknown as SpeechRecognitionConstructor,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      maxRestarts: options.maxRestarts ?? 5,
    },
  );
  return { recognizer, timers, stops, updates };
}

beforeEach(() => {
  FakeRecognition.instances = [];
});

describe('recognition helpers', () => {
  it('maps browser error codes to typed errors', () => {
    expect(mapRecognitionError('not-allowed')).toBe('permission-denied');
    expect(mapRecognitionError('service-not-allowed')).toBe('permission-denied');
    expect(mapRecognitionError('no-speech')).toBe('no-speech');
    expect(mapRecognitionError('network')).toBe('network');
    expect(mapRecognitionError('aborted')).toBe('aborted');
    expect(mapRecognitionError('audio-capture')).toBe('audio-capture');
    expect(mapRecognitionError('language-not-supported')).toBe('unsupported');
    expect(mapRecognitionError('something-new')).toBe('unknown');
  });

  it('finds SpeechRecognition or the webkit prefix, and nothing when absent', () => {
    class Ctor {}
    expect(getSpeechRecognitionConstructor({ SpeechRecognition: Ctor })).toBe(Ctor);
    expect(getSpeechRecognitionConstructor({ webkitSpeechRecognition: Ctor })).toBe(Ctor);
    expect(
      getSpeechRecognitionConstructor({
        SpeechRecognition: Ctor,
        webkitSpeechRecognition: () => 1,
      }),
    ).toBe(Ctor);
    expect(getSpeechRecognitionConstructor({})).toBeNull();
    expect(getSpeechRecognitionConstructor(undefined)).toBeNull();
  });

  it('reads final segments and the last interim segment', () => {
    const event = {
      resultIndex: 0,
      results: [
        { isFinal: true, length: 1, 0: { transcript: ' hello ' } },
        { isFinal: false, length: 1, 0: { transcript: 'world' } },
        { isFinal: false, length: 1, 0: { transcript: 'again' } },
      ],
    } as unknown as SpeechRecognitionEventLike;
    expect(readRecognitionEvent(event)).toEqual({ finals: ['hello'], interim: 'again' });
  });

  it('drops repeated final segments when Android re-delivers earlier results', () => {
    expect(appendWithOverlap(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(appendWithOverlap(['a', 'b'], ['a', 'b'])).toEqual(['a', 'b']);
    expect(appendWithOverlap(['a'], ['x', 'y'])).toEqual(['a', 'x', 'y']);
    expect(appendWithOverlap([], ['x'])).toEqual(['x']);
  });

  it('strips the final text that Android repeats in the interim text', () => {
    expect(separateInterim('', 'hello')).toBe('hello');
    expect(separateInterim('hello', 'hello')).toBe('');
    expect(separateInterim('hello', 'hello world')).toBe('world');
    expect(separateInterim('hello', 'something else')).toBe('something else');
  });
});

describe('SpeechRecognizer', () => {
  it('reports unsupported browsers without throwing', () => {
    const { recognizer, stops } = createRecognizer({ supported: false });
    expect(recognizer.getSnapshot().supported).toBe(false);
    recognizer.start();
    expect(recognizer.getSnapshot()).toMatchObject({
      supported: false,
      listening: false,
      error: 'unsupported',
    });
    expect(stops).toHaveLength(0);
  });

  it('starts with the current language, interim results and one alternative', () => {
    const { recognizer } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    expect(instance.lang).toBe('mr-IN');
    expect(instance.continuous).toBe(true);
    expect(instance.interimResults).toBe(true);
    expect(instance.maxAlternatives).toBe(1);
    expect(recognizer.getSnapshot().listening).toBe(true);

    recognizer.setLang('hi-IN');
    recognizer.stop();
    instance.emitEnd();
    recognizer.start();
    expect(FakeRecognition.instances[1]!.lang).toBe('hi-IN');
  });

  it('combines final and interim text without duplicating them', () => {
    const { recognizer, timers } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;

    instance.emitResult([['नमस्कार', false]]);
    expect(recognizer.getSnapshot().transcript).toBe('नमस्कार');

    instance.emitResult([['नमस्कार', true]]);
    expect(recognizer.getSnapshot()).toMatchObject({ transcript: 'नमस्कार', interim: '' });

    instance.emitResult([
      ['नमस्कार', true],
      ['मला पाणी', false],
    ]);
    expect(recognizer.getSnapshot()).toMatchObject({
      transcript: 'नमस्कार मला पाणी',
      interim: 'मला पाणी',
    });
    expect(timers.pending.size).toBe(0);
  });

  it('does not duplicate text after an automatic restart (Android)', () => {
    const { recognizer, timers, stops } = createRecognizer();
    recognizer.start();
    const first = FakeRecognition.instances[0]!;
    first.emitResult([['the tap is dry', true]]);
    first.emitEnd();
    expect(timers.delays()).toEqual([300]);
    timers.runNext();

    const second = FakeRecognition.instances[1]!;
    expect(second).not.toBe(first);
    second.emitResult([
      ['the tap is dry', true],
      ['for three days', false],
    ]);
    expect(recognizer.getSnapshot().transcript).toBe('the tap is dry for three days');

    second.emitResult([
      ['the tap is dry', true],
      ['for three days', true],
    ]);
    expect(recognizer.getSnapshot().transcript).toBe('the tap is dry for three days');
    expect(stops).toHaveLength(0);
  });

  it('stops after the restart limit instead of looping forever', () => {
    const { recognizer, timers, stops } = createRecognizer({ maxRestarts: 2 });
    recognizer.start();
    FakeRecognition.instances[0]!.emitResult([['first part', true]]);
    FakeRecognition.instances[0]!.emitEnd();
    timers.runNext();
    FakeRecognition.instances[1]!.emitEnd();
    timers.runNext();
    FakeRecognition.instances[2]!.emitEnd();

    expect(FakeRecognition.instances).toHaveLength(3);
    expect(timers.pending.size).toBe(0);
    expect(recognizer.getSnapshot().listening).toBe(false);
    expect(stops).toEqual([{ reason: 'limit', text: 'first part', error: null }]);
  });

  it('maps permission denial and stops, without restarting', () => {
    const { recognizer, timers, stops } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    instance.emitError('not-allowed');
    expect(recognizer.getSnapshot().error).toBe('permission-denied');
    expect(timers.delays()).toEqual([800]);
    timers.runNext();

    expect(recognizer.getSnapshot().listening).toBe(false);
    expect(stops).toEqual([{ reason: 'error', text: '', error: 'permission-denied' }]);
    expect(FakeRecognition.instances).toHaveLength(1);
  });

  it('maps no-speech and network errors', () => {
    for (const [code, expected] of [
      ['no-speech', 'no-speech'],
      ['network', 'network'],
      ['audio-capture', 'audio-capture'],
    ] as const) {
      FakeRecognition.instances = [];
      const { recognizer, timers, stops } = createRecognizer();
      recognizer.start();
      FakeRecognition.instances[0]!.emitError(code);
      expect(recognizer.getSnapshot().error).toBe(expected);
      timers.runNext();
      expect(stops).toEqual([{ reason: 'error', text: '', error: expected }]);
    }
  });

  it('user stop keeps what was heard and does not count as an error', () => {
    const { recognizer, timers, stops } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    instance.emitResult([['कोंढवा', true]]);
    recognizer.stop();
    expect(instance.stops).toBe(1);
    instance.emitEnd();

    expect(stops).toEqual([{ reason: 'user', text: 'कोंढवा', error: null }]);
    expect(recognizer.getSnapshot().listening).toBe(false);
    expect(timers.pending.size).toBe(0);
  });

  it('finishes a user stop even when the browser never fires onend', () => {
    const { recognizer, timers, stops } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    instance.emitResult([['hello', true]]);
    recognizer.stop();
    expect(timers.delays()).toEqual([800]);
    timers.runNext();
    expect(stops).toEqual([{ reason: 'user', text: 'hello', error: null }]);
    expect(instance.aborts).toBe(1);
  });

  it('ignores results and errors that arrive after stop()', () => {
    const { recognizer, stops } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    instance.emitResult([['hello', true]]);
    recognizer.stop();
    instance.emitResult([['ignored', true]]);
    instance.emitError('network');
    instance.emitEnd();
    expect(stops).toEqual([{ reason: 'user', text: 'hello', error: null }]);
  });

  it('silently discards the session on abort()', () => {
    const { recognizer, stops } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    instance.emitResult([['discard me', false]]);
    recognizer.abort();
    expect(instance.aborts).toBe(1);
    instance.emitEnd();
    expect(stops).toEqual([{ reason: 'ended', text: 'discard me', error: null }]);
    expect(recognizer.getSnapshot().listening).toBe(false);
  });

  it('clear() forgets text and errors before a new recording', () => {
    const { recognizer } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    instance.emitResult([['old text', true]]);
    instance.emitError('network');
    recognizer.clear();
    expect(recognizer.getSnapshot()).toMatchObject({ transcript: '', interim: '', error: null });
  });

  it('recovers when start() throws (InvalidStateError after a quick restart)', () => {
    const { recognizer, timers } = createRecognizer();
    vi.spyOn(FakeRecognition.prototype, 'start').mockImplementationOnce(() => {
      throw new Error('InvalidStateError');
    });
    recognizer.start();
    expect(timers.delays()).toEqual([300]);
    timers.runNext();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(recognizer.getSnapshot().listening).toBe(true);
  });

  it('destroy() tears everything down and emits nothing more', () => {
    const { recognizer, timers, stops } = createRecognizer();
    recognizer.start();
    const instance = FakeRecognition.instances[0]!;
    recognizer.destroy();
    expect(instance.aborts).toBe(1);
    expect(instance.onresult).toBeNull();
    expect(instance.onerror).toBeNull();
    expect(instance.onend).toBeNull();
    expect(timers.pending.size).toBe(0);
    expect(stops).toHaveLength(0);
    recognizer.start();
    expect(FakeRecognition.instances).toHaveLength(1);
  });

  it('reset() aborts the session silently and keeps the recognizer reusable (StrictMode)', () => {
    const { recognizer, timers, stops } = createRecognizer();
    recognizer.start();
    const first = FakeRecognition.instances[0]!;
    first.emitResult([['old text', true]]);

    recognizer.reset();
    expect(first.aborts).toBe(1);
    expect(first.onresult).toBeNull();
    expect(first.onend).toBeNull();
    expect(timers.pending.size).toBe(0);
    expect(stops).toHaveLength(0);
    expect(recognizer.getSnapshot()).toMatchObject({
      supported: true,
      listening: false,
      transcript: '',
      interim: '',
      error: null,
    });

    recognizer.start();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(recognizer.getSnapshot().listening).toBe(true);
  });

  it('stop() still finishes when the UI is listening but no browser session remains', () => {
    const { recognizer, stops } = createRecognizer();
    vi.spyOn(FakeRecognition.prototype, 'start').mockImplementationOnce(() => {
      throw new Error('InvalidStateError');
    });
    recognizer.start();
    // The first launch threw, so there is no live session but the UI still shows listening.
    expect(recognizer.getSnapshot().listening).toBe(true);
    // A late browser error clears wantListening without clearing the displayed state.
    FakeRecognition.instances[0]!.emitError('network');
    recognizer.stop();
    expect(stops).toEqual([{ reason: 'user', text: '', error: 'network' }]);
    expect(recognizer.getSnapshot().listening).toBe(false);
  });
});
