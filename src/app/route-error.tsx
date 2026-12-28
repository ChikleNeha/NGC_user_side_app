import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouteError } from 'react-router';
import { ErrorState } from '@/components/ui/error-state';

/** Error boundary content for a child route. Rendered inside the app shell in place of the page. */
export function RouteErrorContent() {
  const error = useRouteError();
  const { t } = useTranslation();

  useEffect(() => {
    console.error('Route error boundary caught an error:', error);
  }, [error]);

  return (
    <div
      data-slot="route-error"
      className="mx-auto flex min-h-[60dvh] w-full max-w-3xl items-center px-4 py-12 sm:px-6 md:py-16"
    >
      <ErrorState
        className="w-full"
        error={error}
        title={t('errors.routeTitle')}
        description={t('errors.routeBody')}
        retryLabel={t('errors.retry')}
        onRetry={() => window.location.reload()}
      />
    </div>
  );
}

/** Error boundary content for the root route, when the shell itself cannot render. */
export function RootRouteError() {
  return (
    <main className="flex min-h-dvh items-center bg-paper text-ink">
      <RouteErrorContent />
    </main>
  );
}
