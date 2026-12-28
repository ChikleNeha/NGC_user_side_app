import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { RouterProvider, createBrowserRouter } from 'react-router';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { usePreferences } from '@/lib/device/preferences';
import { LanguageWelcome } from './language-welcome';
import { routes } from './router';

// The toast viewport (sonner) is not needed for first paint; it loads after the shell renders.
const Toaster = lazy(() =>
  import('@/components/ui/toast').then((module) => ({ default: module.Toaster })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The API client owns retries (reads only, at most 2).
      retry: false,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const router = createBrowserRouter(routes);

export function App() {
  const languageChosen = usePreferences((state) => state.languageChosen);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {languageChosen ? (
          <>
            <RouterProvider router={router} />
            <Suspense fallback={null}>
              <Toaster />
            </Suspense>
          </>
        ) : (
          <LanguageWelcome />
        )}
      </AuthProvider>
    </QueryClientProvider>
  );
}
