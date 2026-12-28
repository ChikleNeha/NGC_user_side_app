import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { resetTalkQuickActions } from '@/features/talk/quick-actions';
import { resetAccessibilityStore } from '@/lib/device/accessibility';
import { usePreferences } from '@/lib/device/preferences';
import { changeAppLanguage, initI18n } from '@/lib/i18n';

// Lazy route chunks load on demand; under a loaded CI worker or a busy local
// machine the default 1 s wait for findBy*/waitFor is too tight.
configure({ asyncUtilTimeout: 10_000 });

beforeAll(async () => {
  if (typeof window !== 'undefined') {
    if (typeof window.matchMedia !== 'function') {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }

    if (typeof window.ResizeObserver !== 'function') {
      class ResizeObserverMock {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      window.ResizeObserver = ResizeObserverMock;
    }

    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
    }
  }

  await initI18n('en');
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }
  resetAccessibilityStore();
  resetTalkQuickActions();
  usePreferences.setState({ language: 'en', languageChosen: false });
  await changeAppLanguage('en');
});

afterAll(() => {
  vi.restoreAllMocks();
});
