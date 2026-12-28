import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { App } from '@/app/App';
import { AppShell } from '@/app/app-shell';
import { RouteErrorContent } from '@/app/route-error';
import { routes } from '@/app/router';
import { ApiError } from '@/lib/api/client';
import { usePreferences } from '@/lib/device/preferences';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  usePreferences.setState({ language: 'en', languageChosen: true });
});

describe('app shell', () => {
  it('shows the wordmark, language switch and both navigation landmarks', () => {
    renderAt('/');

    expect(screen.getByRole('link', { name: 'Constellation Civic, go to Talk' })).toBeVisible();
    const languageGroup = screen.getByRole('group', { name: 'Language' });
    expect(within(languageGroup).getAllByRole('button')).toHaveLength(3);
    expect(within(languageGroup).getByRole('button', { name: 'English' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // jsdom does not apply CSS media queries, so both nav landmarks are present here;
    // pick the mobile bar by its slot. Playwright checks which one is visible at each width.
    const bottomNav = within(
      document.querySelector<HTMLElement>('[data-slot="bottom-nav"]') as HTMLElement,
    );
    expect(bottomNav.getByRole('link', { name: 'Talk' })).toHaveAttribute('aria-current', 'page');
    expect(bottomNav.getByRole('link', { name: 'My complaints' })).toBeInTheDocument();
    expect(bottomNav.getByRole('link', { name: 'Settings' })).toBeInTheDocument();

    // Desktop top bar carries My complaints and Settings as well.
    expect(screen.getAllByRole('link', { name: 'My complaints' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Settings' })).toHaveLength(2);
  });

  it.each([
    ['/', 'Tell us what happened'],
    ['/complaints', 'My complaints'],
    ['/c/GRV-12345', 'Complaint'],
    ['/history', 'Page not found'],
    ['/no-such-page', 'Page not found'],
  ] as const)('renders the page at %s', async (path, heading) => {
    renderAt(path);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  it('keeps the history route and Settings link hidden while the feature flag is off', async () => {
    renderAt('/history');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('lazy-loads the sign-in page', async () => {
    renderAt('/signin');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Where should we reach you?' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeInTheDocument();
  });

  it('lazy-loads the settings page', async () => {
    renderAt('/settings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Language' })).toBeInTheDocument();
  });

  it('never prints a GRV reference number on the complaint placeholder', () => {
    renderAt('/c/GRV-987654');
    expect(screen.getByRole('heading', { level: 1, name: 'Complaint' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('GRV-987654');
  });

  it('switches language from the top bar, updates <html lang> and stores the choice', async () => {
    const user = userEvent.setup();
    renderAt('/');

    await user.click(screen.getByRole('button', { name: 'मराठी' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'काय झाले ते सांगा' }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('mr');
    expect(window.localStorage.getItem('cc.language')).toBe('mr');
    expect(usePreferences.getState().language).toBe('mr');
    expect(screen.getByRole('button', { name: 'मराठी' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // The active option draws the small rounded ink rectangle inside the 48 px button.
    const activeFace = screen.getByRole('button', { name: 'मराठी' }).firstElementChild;
    expect(activeFace?.className).toContain('bg-ink');
    expect(activeFace?.className).toContain('rounded-lg');
  });

  it('has a skip link as the first focusable element', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
  });
});

describe('first visit language screen', () => {
  it('shows three large choices with the browser language pre-highlighted, then stores the choice', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/');
    usePreferences.setState({ language: 'hi', languageChosen: false });

    render(<App />);

    expect(document.querySelector('[data-slot="language-welcome"]')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).not.toBeInTheDocument();

    const options = screen.getByRole('group', {
      name: 'Choose the language you read most easily',
    });
    const buttons = within(options).getAllByRole('button');
    expect(buttons).toHaveLength(3);

    const hindi = screen.getByRole('button', { name: /हिन्दी/ });
    const marathi = screen.getByRole('button', { name: /मराठी/ });
    expect(hindi).toHaveTextContent('सुझाव');
    expect(marathi).not.toHaveTextContent('सुचवलेली');
    expect(hindi.className).toContain('min-h-[4.5rem]');

    await user.click(marathi);

    expect(
      await screen.findByRole('link', { name: 'कॉन्स्टेलेशन सिव्हिक, बोला वर जा' }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem('cc.language')).toBe('mr');
    expect(usePreferences.getState()).toMatchObject({ language: 'mr', languageChosen: true });
    expect(document.documentElement.lang).toBe('mr');
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'काय झाले ते सांगा' })).toBeInTheDocument(),
    );
    expect(document.querySelector('[data-slot="language-welcome"]')).not.toBeInTheDocument();
  });
});

describe('route error boundary', () => {
  it('keeps the shell and shows a localized error with support code inside a child route', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <AppShell />,
          children: [
            {
              index: true,
              element: <div>never rendered</div>,
              loader: () => {
                throw new ApiError({
                  status: 500,
                  code: 'INTERNAL',
                  message: 'Internal failure',
                  traceId: 'trace-route-001',
                });
              },
              errorElement: <RouteErrorContent />,
            },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'This page could not be shown' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Something went wrong on our side. Try again in a little while.'),
    ).toBeInTheDocument();
    expect(screen.getByText('trace-route-001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy support code' })).toBeInTheDocument();
    // The shell is still there around the broken page.
    expect(
      screen.getByRole('link', { name: 'Constellation Civic, go to Talk' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('never rendered')).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();
  });
});
