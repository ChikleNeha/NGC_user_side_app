import { PhoneCall, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useTalkQuickActions } from '@/features/talk/quick-actions';
import { useAccessibility } from '@/lib/device/accessibility';
import { cn } from '@/lib/utils';

/** Tooltip placement: above a control in the bottom bar, below one in the top bar. */
type TooltipPlacement = 'above' | 'below';
/** Tooltip alignment keeps the bubble inside the viewport at the bar edges. */
type TooltipAlign = 'start' | 'center' | 'end';

const TOOLTIP_PLACEMENT: Record<TooltipPlacement, string> = {
  above: 'bottom-full mb-2',
  below: 'top-full mt-2',
};

const TOOLTIP_ALIGN: Record<TooltipAlign, string> = {
  start: 'left-0',
  center: 'left-1/2 -translate-x-1/2',
  end: 'right-0',
};

interface NavTooltipProps {
  label: string;
  placement: TooltipPlacement;
  align: TooltipAlign;
}

/** Name bubble shown on hover and keyboard focus. The control's aria-label carries the name. */
function NavTooltip({ label, placement, align }: NavTooltipProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="nav-tooltip"
      className={cn(
        'pointer-events-none invisible absolute z-40 rounded-input bg-ink px-2.5 py-1 text-small leading-tight font-normal whitespace-nowrap text-white opacity-0',
        'group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100',
        TOOLTIP_PLACEMENT[placement],
        TOOLTIP_ALIGN[align],
      )}
    >
      {label}
    </span>
  );
}

interface NavControlStyle {
  tooltipPlacement?: TooltipPlacement;
  tooltipAlign?: TooltipAlign;
}

const CONTROL_BASE =
  'group relative inline-flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-link disabled:cursor-not-allowed disabled:opacity-40';

export interface NavIconLinkProps extends NavControlStyle {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

/** Icon-only navigation link with a hover/focus name bubble and an active indicator bar. */
export function NavIconLink({
  to,
  label,
  icon: Icon,
  end,
  tooltipPlacement = 'above',
  tooltipAlign = 'center',
}: NavIconLinkProps) {
  return (
    <NavLink
      to={to}
      end={end}
      aria-label={label}
      className={({ isActive }) =>
        cn(CONTROL_BASE, isActive ? 'text-ink' : 'text-muted hover:bg-surface hover:text-ink')
      }
    >
      {({ isActive }) => (
        <>
          <Icon aria-hidden="true" className="size-5" strokeWidth={isActive ? 2.25 : 1.75} />
          <span
            aria-hidden="true"
            className={cn(
              'absolute bottom-1 h-0.5 w-4 rounded-chip bg-ink transition-opacity duration-200 ease-out motion-reduce:transition-none',
              isActive ? 'opacity-100' : 'opacity-0',
            )}
          />
          <NavTooltip label={label} placement={tooltipPlacement} align={tooltipAlign} />
        </>
      )}
    </NavLink>
  );
}

interface NavIconButtonProps extends NavControlStyle {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  /** Present for toggle buttons; adds aria-pressed and the ink fill when on. */
  pressed?: boolean;
  disabled?: boolean;
  slot?: string;
}

/** Icon-only toolbar/nav action with a hover/focus name bubble. */
export function NavIconButton({
  label,
  icon: Icon,
  onClick,
  pressed,
  disabled = false,
  slot,
  tooltipPlacement = 'above',
  tooltipAlign = 'center',
}: NavIconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      data-slot={slot}
      className={cn(
        CONTROL_BASE,
        pressed === true
          ? 'bg-ink text-white hover:bg-ink/90'
          : 'text-muted hover:bg-surface hover:text-ink',
      )}
    >
      <Icon aria-hidden="true" className="size-5" strokeWidth={pressed === true ? 2.1 : 1.75} />
      <NavTooltip label={label} placement={tooltipPlacement} align={tooltipAlign} />
    </button>
  );
}

/** Speaker toggle: reads assistant replies aloud by default; off shows a muted speaker. */
export function SpokenRepliesButton(props: NavControlStyle) {
  const { t } = useTranslation();
  const spokenReplies = useAccessibility((state) => state.spokenReplies);
  const setSpokenReplies = useAccessibility((state) => state.setSpokenReplies);

  return (
    <NavIconButton
      slot="spoken-replies-toggle"
      label={t('talk.voice.spokenReplies')}
      icon={spokenReplies ? Volume2 : VolumeX}
      pressed={spokenReplies}
      onClick={() => setSpokenReplies(!spokenReplies)}
      {...props}
    />
  );
}

/** Call icon: queues a "talk to a person" message and opens the Talk screen if needed. */
export function TalkToPersonButton(props: NavControlStyle) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const humanDisabled = useTalkQuickActions((state) => state.humanDisabled);
  const requestHuman = useTalkQuickActions((state) => state.requestHuman);

  return (
    <NavIconButton
      slot="talk-to-person"
      label={t('talk.talkToPerson')}
      icon={PhoneCall}
      disabled={humanDisabled}
      onClick={() => {
        requestHuman();
        if (location.pathname !== '/') navigate('/');
      }}
      {...props}
    />
  );
}
