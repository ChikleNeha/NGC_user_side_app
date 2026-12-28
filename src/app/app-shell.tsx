import { FileText, Settings } from 'lucide-react';
import { LazyMotion, m } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router';
import { BottomNav } from '@/components/shared/bottom-nav';
import { LanguageSwitch } from '@/components/shared/language-switch';
import {
  NavIconLink,
  SpokenRepliesButton,
  TalkToPersonButton,
} from '@/components/shared/nav-controls';
import { SwitchScanner } from '@/components/shared/switch-scanner';
import { Wordmark } from '@/components/shared/wordmark';
import { useReduceEffects } from '@/lib/device/accessibility';

/** Loads the animation features on demand instead of shipping them in the entry chunk. */
const loadMotionFeatures = () => import('@/lib/motion-features').then((mod) => mod.default);

/**
 * App shell.
 * - Mobile: top bar (wordmark, language switch) and an icon-only bottom bar: Talk, Spoken
 *   replies, Talk to a person, My complaints, Settings.
 * - Desktop (md and up): one top bar with wordmark, language switch, then the same icon
 *   controls for Spoken replies, Talk to a person, My complaints and Settings.
 * - Icon names appear in a bubble on hover or keyboard focus.
 * - Page background is plain paper with a hairline under the top bar.
 */
export function AppShell() {
  const { t } = useTranslation();
  const location = useLocation();
  const reduceMotion = useReduceEffects();

  return (
    <div data-slot="app-shell" className="flex min-h-dvh flex-col bg-paper text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-12 focus:items-center focus:rounded-input focus:bg-ink focus:px-4 focus:text-body focus:text-white"
      >
        {t('nav.skipToContent')}
      </a>

      <header
        data-slot="top-bar"
        className="sticky top-0 z-30 border-b border-line bg-paper pt-[env(safe-area-inset-top,0px)]"
      >
        {/* Wraps to a second line only when larger text meets a 320 px screen. */}
        <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1 sm:px-4 md:px-6">
          <Wordmark />
          <div className="ml-auto flex items-center gap-3 md:gap-4">
            <LanguageSwitch />
            <nav aria-label={t('nav.primary')} className="hidden items-center gap-0.5 md:flex">
              <SpokenRepliesButton tooltipPlacement="below" tooltipAlign="end" />
              <TalkToPersonButton tooltipPlacement="below" tooltipAlign="end" />
              <NavIconLink
                to="/complaints"
                icon={FileText}
                label={t('nav.complaints')}
                tooltipPlacement="below"
                tooltipAlign="end"
              />
              <NavIconLink
                to="/settings"
                icon={Settings}
                label={t('nav.settings')}
                tooltipPlacement="below"
                tooltipAlign="end"
              />
            </nav>
          </div>
        </div>
      </header>

      <LazyMotion features={loadMotionFeatures} strict>
        <m.main
          key={location.pathname}
          id="main"
          tabIndex={-1}
          data-slot="page"
          initial={reduceMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="flex-1 pb-28 focus:outline-none md:pb-0"
        >
          <Outlet />
        </m.main>
      </LazyMotion>

      <BottomNav />
      <SwitchScanner />
    </div>
  );
}
