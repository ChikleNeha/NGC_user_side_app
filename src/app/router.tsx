import { lazy, Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RouteObject } from 'react-router';
import { NotFoundPage } from '@/features/complaints/NotFoundPage';
import { features } from '@/lib/features';
import { AppShell } from './app-shell';
import { RootRouteError, RouteErrorContent } from './route-error';

// Tracking, history, sign-in and settings load on demand so the initial shell stays small.
const TalkPage = lazy(() =>
  import('@/features/talk/TalkPage').then((module) => ({ default: module.TalkPage })),
);
const ComplaintsPage = lazy(() =>
  import('@/features/complaints/ComplaintsPage').then((module) => ({
    default: module.ComplaintsPage,
  })),
);
const ComplaintDetailPage = lazy(() =>
  import('@/features/complaints/ComplaintDetailPage').then((module) => ({
    default: module.ComplaintDetailPage,
  })),
);
const HistoryPage = lazy(() =>
  import('@/features/history/HistoryPage').then((module) => ({ default: module.HistoryPage })),
);

// Talk is the index route: its chunk is requested as soon as the shell renders.
const SignInPage = lazy(() =>
  import('@/features/auth/SignInPage').then((module) => ({ default: module.SignInPage })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((module) => ({ default: module.SettingsPage })),
);
// Development-only sphere preview. The conditional is removed from production builds.
const SpherePreviewPage = import.meta.env.DEV
  ? lazy(() => import('@/features/talk/SpherePreviewPage'))
  : null;

function RouteLoading() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <p role="status" className="text-body text-muted">
        {t('states.loading')}
      </p>
    </div>
  );
}

function LazyRoute({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteLoading />}>{children}</Suspense>;
}

/**
 * Route table. Every route has its own error boundary; the root also has one
 * in case the shell itself fails.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RootRouteError />,
    children: [
      {
        index: true,
        element: (
          <LazyRoute>
            <TalkPage />
          </LazyRoute>
        ),
        errorElement: <RouteErrorContent />,
      },
      {
        path: 'signin',
        element: (
          <LazyRoute>
            <SignInPage />
          </LazyRoute>
        ),
        errorElement: <RouteErrorContent />,
      },
      {
        path: 'complaints',
        element: (
          <LazyRoute>
            <ComplaintsPage />
          </LazyRoute>
        ),
        errorElement: <RouteErrorContent />,
      },
      {
        path: 'c/:ref',
        element: (
          <LazyRoute>
            <ComplaintDetailPage />
          </LazyRoute>
        ),
        errorElement: <RouteErrorContent />,
      },
      // The history feature is off until its backend contract is published.
      ...(features.history
        ? [
            {
              path: 'history',
              element: (
                <LazyRoute>
                  <HistoryPage />
                </LazyRoute>
              ),
              errorElement: <RouteErrorContent />,
            },
          ]
        : []),
      {
        path: 'settings',
        element: (
          <LazyRoute>
            <SettingsPage />
          </LazyRoute>
        ),
        errorElement: <RouteErrorContent />,
      },
      ...(import.meta.env.DEV && SpherePreviewPage
        ? [
            {
              path: 'dev/sphere',
              element: (
                <LazyRoute>
                  <SpherePreviewPage />
                </LazyRoute>
              ),
              errorElement: <RouteErrorContent />,
            },
          ]
        : []),
      { path: '*', element: <NotFoundPage />, errorElement: <RouteErrorContent /> },
    ],
  },
];
