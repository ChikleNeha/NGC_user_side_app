import { useTranslation } from 'react-i18next';
import { Toaster as SonnerToaster, toast } from 'sonner';

export { toast };

/**
 * App-wide toast viewport. Sits above the mobile bottom bar and clears the
 * home indicator with safe-area padding. Use `toast(...)` from sonner to show one.
 */
export function Toaster() {
  const { t } = useTranslation();
  return (
    <SonnerToaster
      position="bottom-center"
      offset={24}
      mobileOffset={{
        bottom: 'calc(5.5rem + env(safe-area-inset-bottom, 0px))',
        left: 16,
        right: 16,
      }}
      duration={4500}
      closeButton
      toastOptions={{
        closeButtonAriaLabel: t('common.close'),
        style: { fontFamily: 'var(--font-serif-stack)' },
        classNames: {
          toast:
            'cc-toast !rounded-card !border !border-line !bg-surface !px-4 !py-3.5 !text-ink !shadow-float',
          title: '!text-small !font-semibold !text-ink',
          description: '!text-small !text-muted',
          closeButton:
            '!right-1 !top-1 !size-10 !translate-x-0 !translate-y-0 !rounded-chip !border-line !bg-surface !text-muted hover:!bg-paper hover:!text-ink focus-visible:!outline-2 focus-visible:!outline-link',
        },
      }}
    />
  );
}
