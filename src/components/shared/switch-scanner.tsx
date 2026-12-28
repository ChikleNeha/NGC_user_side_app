import { useCallback, useEffect, useRef } from 'react';
import { useAccessibility } from '@/lib/device/accessibility';

const CANDIDATE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(',');

const TEXT_ENTRY_SELECTOR = [
  'textarea',
  'select',
  '[contenteditable="true"]',
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="image"])',
].join(',');

/** Elements inside a closed/hidden dialog layer, or otherwise taken out of the scan order. */
const HIDDEN_LAYER_SELECTOR = '[aria-hidden="true"], [inert], [hidden]';

function isTextEntry(element: Element | EventTarget | null): boolean {
  return element instanceof HTMLElement && element.matches(TEXT_ENTRY_SELECTOR);
}

function isAvailable(element: HTMLElement): boolean {
  if (!element.isConnected || element.matches(':disabled')) return false;
  if (element.closest(HIDDEN_LAYER_SELECTOR)) return false;
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = element.getBoundingClientRect();
  // Skip sr-only elements (1 px) and anything not laid out.
  return rect.width > 1 && rect.height > 1;
}

function candidates(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  return Array.from(document.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR)).filter(isAvailable);
}

/**
 * Switch scanning: one highlight moves through the actions available right now, on screen,
 * every `scanIntervalMs`. Space or Enter selects the highlighted action. Selecting a text
 * field pauses scanning so the citizen can type; Escape leaves the field and resumes.
 *
 * The highlight ring is positioned directly on the active DOM node, so moving it does not
 * re-render the app around it. A DOM observer re-aims the highlight as soon as the available
 * actions change (a new step, a dialog opening or closing) instead of letting it sit on a
 * control the citizen can no longer see.
 */
export function SwitchScanner() {
  const enabled = useAccessibility((state) => state.switchScanning);
  const interval = useAccessibility((state) => state.scanIntervalMs);

  const ringRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLElement | null>(null);
  const indexRef = useRef(0);
  const pausedRef = useRef(false);
  const refreshRef = useRef<() => void>(() => {});

  const hideRing = useCallback(() => {
    const ring = ringRef.current;
    if (ring) ring.style.display = 'none';
  }, []);

  const positionRing = useCallback((element: HTMLElement | null) => {
    const ring = ringRef.current;
    if (!ring) return;
    if (!element || !isAvailable(element)) {
      ring.style.display = 'none';
      return;
    }
    const rect = element.getBoundingClientRect();
    ring.style.display = 'block';
    ring.style.top = `${rect.top - 3}px`;
    ring.style.left = `${rect.left - 3}px`;
    ring.style.width = `${rect.width + 6}px`;
    ring.style.height = `${rect.height + 6}px`;
    ring.style.borderRadius = window.getComputedStyle(element).borderRadius || '8px';
  }, []);

  // Move the highlight and (re)start the timer when the scanner is switched on or its speed changes.
  useEffect(() => {
    if (!enabled) return;

    const clearCurrent = () => {
      currentRef.current?.removeAttribute('data-scan-active');
      currentRef.current = null;
    };

    const activate = (element: HTMLElement, index: number) => {
      if (currentRef.current && currentRef.current !== element) {
        currentRef.current.removeAttribute('data-scan-active');
      }
      currentRef.current = element;
      indexRef.current = index;
      element.setAttribute('data-scan-active', 'true');
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      positionRing(element);
    };

    /** If the highlighted control is gone or covered by a dialog layer, aim at what is there now. */
    const refresh = () => {
      if (pausedRef.current) return;
      const list = candidates();
      const current = currentRef.current;
      if (current && list.includes(current)) {
        positionRing(current);
        return;
      }
      clearCurrent();
      if (list.length === 0) {
        hideRing();
        return;
      }
      indexRef.current = 0;
      activate(list[0] as HTMLElement, 0);
    };
    refreshRef.current = refresh;

    refresh();

    const timer = setInterval(() => {
      if (pausedRef.current) return;
      const list = candidates();
      if (list.length === 0) {
        clearCurrent();
        hideRing();
        return;
      }
      const current = currentRef.current;
      const currentIndex = current ? list.indexOf(current) : -1;
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % list.length : 0;
      activate(list[nextIndex] as HTMLElement, nextIndex);
    }, interval);

    // Watch for new steps, opening/closing dialogs, removed or disabled controls.
    const observer = new MutationObserver(() => refresh());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-hidden', 'inert', 'hidden', 'disabled'],
    });

    return () => {
      clearInterval(timer);
      observer.disconnect();
      refreshRef.current = () => {};
    };
  }, [enabled, hideRing, interval, positionRing]);

  // Remove the highlight when scanning is switched off or the scanner unmounts.
  useEffect(() => {
    if (!enabled) return;
    return () => {
      currentRef.current?.removeAttribute('data-scan-active');
      currentRef.current = null;
      indexRef.current = 0;
      pausedRef.current = false;
      hideRing();
    };
  }, [enabled, hideRing]);

  // Space / Enter select; Escape resumes after typing.
  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      if (pausedRef.current) {
        if (
          event.key === 'Escape' &&
          isTextEntry(document.activeElement) &&
          document.activeElement instanceof HTMLElement
        ) {
          event.preventDefault();
          document.activeElement.blur();
          pausedRef.current = false;
        }
        return;
      }

      if (event.key !== ' ' && event.key !== 'Enter') return;

      let element = currentRef.current;
      if (!element || !isAvailable(element)) {
        // The highlight was stale for a moment (for example a dialog just opened):
        // re-aim first, and never activate a control the citizen cannot see.
        event.preventDefault();
        event.stopPropagation();
        refreshRef.current();
        element = currentRef.current;
        if (!element || !isAvailable(element)) return;
      }

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      if (isTextEntry(element)) {
        pausedRef.current = true;
        element.focus();
        return;
      }
      if ('click' in element && typeof element.click === 'function') element.click();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [enabled]);

  // Typing pauses scanning; leaving the field resumes it and re-aims at what is available now.
  useEffect(() => {
    if (!enabled) return;

    const onFocusIn = (event: FocusEvent) => {
      if (isTextEntry(event.target)) pausedRef.current = true;
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!isTextEntry(event.target)) return;
      setTimeout(() => {
        if (!isTextEntry(document.activeElement)) {
          pausedRef.current = false;
          refreshRef.current();
        }
      }, 0);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [enabled]);

  // Keep the ring aligned when the page scrolls or resizes.
  useEffect(() => {
    if (!enabled) return;
    const reposition = () => positionRing(currentRef.current);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [enabled, positionRing]);

  if (!enabled) return null;

  return (
    <div
      ref={ringRef}
      aria-hidden="true"
      data-slot="scan-ring"
      className="pointer-events-none fixed z-[70] border-[3px] border-link"
      style={{ display: 'none', boxShadow: '0 0 0 2px var(--surface)' }}
    />
  );
}
