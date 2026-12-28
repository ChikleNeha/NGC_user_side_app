import { FileText, Mic, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavIconLink, SpokenRepliesButton, TalkToPersonButton } from './nav-controls';

/**
 * Mobile only: icon-only bar. Talk, Spoken replies, Talk to a person, My complaints, Settings.
 * Names appear on hover or keyboard focus; the active page has an ink indicator bar.
 */
export function BottomNav() {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t('nav.primary')}
      data-slot="bottom-nav"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper md:hidden"
    >
      <ul className="mx-auto grid h-12 max-w-xl grid-cols-5 items-center">
        <li className="flex justify-center">
          <NavIconLink to="/" end icon={Mic} label={t('nav.talk')} />
        </li>
        <li className="flex justify-center">
          <SpokenRepliesButton />
        </li>
        <li className="flex justify-center">
          <TalkToPersonButton />
        </li>
        <li className="flex justify-center">
          <NavIconLink to="/complaints" icon={FileText} label={t('nav.complaints')} />
        </li>
        <li className="flex justify-center">
          <NavIconLink
            to="/settings"
            icon={Settings}
            label={t('nav.settings')}
            tooltipAlign="end"
          />
        </li>
      </ul>
    </nav>
  );
}
