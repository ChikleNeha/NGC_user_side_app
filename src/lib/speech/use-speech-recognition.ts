import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  SpeechRecognizer,
  type RecognitionErrorType,
  type RecognitionSnapshot,
  type RecognitionStopReason,
  type RecognizerDeps,
} from './recognizer';

export interface UseSpeechRecognitionOptions {
  /** BCP-47 tag such as `en-IN`, `mr-IN` or `hi-IN`. */
  lang: string;
  onUpdate?: (snapshot: RecognitionSnapshot) => void;
  onResult?: (snapshot: RecognitionSnapshot) => void;
  onStop?: (
    reason: RecognitionStopReason,
    transcript: string,
    error: RecognitionErrorType | null,
  ) => void;
  /** Test seam. */
  deps?: RecognizerDeps;
}

export interface UseSpeechRecognitionResult extends RecognitionSnapshot {
  start: () => void;
  stop: () => void;
  abort: () => void;
  clear: () => void;
  clearError: () => void;
}

/**
 * React binding for `SpeechRecognizer`. The recognizer is created once per mount and
 * torn down on unmount; `lang` is applied before the next start.
 */
export function useSpeechRecognition(
  options: UseSpeechRecognitionOptions,
): UseSpeechRecognitionResult {
  // The recognizer is created once per mount. Its callbacks are refreshed after every
  // render so they always see the latest props without being captured at construction.
  const [recognizer] = useState(() => new SpeechRecognizer(options.lang, {}, options.deps));

  useEffect(() => {
    recognizer.setCallbacks({
      onUpdate: (snapshot) => options.onUpdate?.(snapshot),
      onResult: (snapshot) => options.onResult?.(snapshot),
      onStop: (reason, transcript, error) => options.onStop?.(reason, transcript, error),
    });
  });

  useEffect(() => {
    recognizer.setLang(options.lang);
  }, [recognizer, options.lang]);

  // `reset` (not `destroy`) so StrictMode's cleanup + remount keeps the same recognizer usable.
  useEffect(() => () => recognizer.reset(), [recognizer]);

  const snapshot = useSyncExternalStore(
    recognizer.subscribe,
    recognizer.getSnapshot,
    recognizer.getSnapshot,
  );

  // Arrow wrappers keep the recognizer bound when callers destructure these.
  return {
    ...snapshot,
    start: () => recognizer.start(),
    stop: () => recognizer.stop(),
    abort: () => recognizer.abort(),
    clear: () => recognizer.clear(),
    clearError: () => recognizer.clearError(),
  };
}

/** First-use notice flag. Device-local and not personal data. */
export const VOICE_NOTICE_STORAGE_KEY = 'cc.voice.notice';

export function hasSeenVoiceNotice(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    return store?.getItem(VOICE_NOTICE_STORAGE_KEY) === 'seen';
  } catch {
    return false;
  }
}

export function markVoiceNoticeSeen(storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(VOICE_NOTICE_STORAGE_KEY, 'seen');
  } catch {
    // Storage can be unavailable; the notice shows again next time.
  }
}
