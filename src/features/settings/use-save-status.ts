import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const SAVED_VISIBLE_MS = 2_600;

/** Small per-section save state: saving -> saved (briefly) or error. */
export function useSaveStatus() {
  const [state, setState] = useState<SaveState>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const begin = useCallback(() => {
    clearTimer();
    setState('saving');
  }, [clearTimer]);

  const succeed = useCallback(() => {
    clearTimer();
    setState('saved');
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setState('idle');
    }, SAVED_VISIBLE_MS);
  }, [clearTimer]);

  const fail = useCallback(() => {
    clearTimer();
    setState('error');
  }, [clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    setState('idle');
  }, [clearTimer]);

  return { state, begin, succeed, fail, reset };
}
