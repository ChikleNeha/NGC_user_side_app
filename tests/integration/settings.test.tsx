import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { AUTH_META_STORAGE_KEY } from '@/features/auth/auth-session-storage';
import { ACCESSIBILITY_STORAGE_KEY, useAccessibility } from '@/lib/device/accessibility';
import { usePreferences } from '@/lib/device/preferences';
import { resetMockBackend } from '@/mocks/handlers';
import { server } from '@/mocks/server';

const PHONE = '9876543210';
const CODE = '123456';

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => {
  resetMockBackend();
  usePreferences.setState({ language: 'en', languageChosen: true });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function renderApp(path = '/settings') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...result, queryClient, router };
}

function settingsPage(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-slot="settings-page"]') as HTMLElement;
}

function cardByHeading(name: string): HTMLElement {
  const heading = within(settingsPage()).getByRole('heading', { level: 2, name });
  return heading.closest<HTMLElement>('[data-slot="settings-card"]') as HTMLElement;
}

function saveStateOf(card: HTMLElement): string | null {
  return card.querySelector('[data-save-state]')?.getAttribute('data-save-state') ?? null;
}

async function signInFromDialog(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole('dialog');
  const phone = await within(dialog).findByLabelText('Mobile number');
  await user.type(phone, PHONE);
  await user.click(within(dialog).getByRole('button', { name: 'Send code' }));
  const code = await within(dialog).findByLabelText('Six-digit code');
  await user.type(code, CODE);
  await user.click(within(dialog).getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('settings while signed out', () => {
  it('shows language and device-local accessibility, hides account data and asks to sign in', async () => {
    const user = userEvent.setup();
    renderApp();

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Account' })).not.toBeInTheDocument();
    expect(screen.getByText('Sign in to see your devices')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    // The history feature is behind VITE_FEATURE_HISTORY (off until the backend
    // contract is published), so Settings must not link to it.
    expect(screen.queryByRole('link', { name: /Conversation history/ })).not.toBeInTheDocument();

    // Larger text is device-local: no API call, saved immediately.
    const accessibility = cardByHeading('Accessibility');
    await user.click(within(accessibility).getByRole('switch', { name: 'Larger text' }));
    expect(document.documentElement).toHaveAttribute('data-larger-text', 'true');
    expect(
      JSON.parse(window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY) ?? '{}'),
    ).toMatchObject({ largerText: true });
    expect(saveStateOf(accessibility)).toBe('saved');

    // Language can be changed in settings without an account.
    const languageCard = cardByHeading('Language');
    await user.click(within(languageCard).getByRole('button', { name: 'मराठी' }));
    expect(
      await within(settingsPage()).findByRole('heading', { level: 1, name: 'सेटिंग्ज' }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('mr');
    expect(usePreferences.getState().language).toBe('mr');
    expect(window.localStorage.getItem('cc.language')).toBe('mr');
  }, 20_000);
});

describe('settings while signed in', () => {
  it('saves each card in place, revokes other devices, requests data with confirmation and signs out', async () => {
    const user = userEvent.setup();
    const { router } = renderApp();

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await signInFromDialog(user);

    // Account phone only appears because /auth/me returned it.
    const account = await screen.findByRole('heading', { level: 2, name: 'Account' });
    expect(account.closest('[data-slot="settings-card"]')).toHaveTextContent('+919876543210');

    // Sessions: current device plus one seeded device that can be revoked.
    const devices = cardByHeading('Signed in devices');
    expect(await within(devices).findByText('This device')).toBeInTheDocument();
    expect(within(devices).getByText('Signed in device')).toBeInTheDocument();
    expect(within(devices).getByText('Current')).toBeInTheDocument();
    const revoke = within(devices).getByRole('button', { name: /Revoke/ });
    await user.click(revoke);
    await waitFor(() =>
      expect(within(devices).queryByRole('button', { name: /Revoke/ })).toBeNull(),
    );
    expect(within(devices).getByText('No other devices are signed in.')).toBeInTheDocument();
    expect(within(devices).getByText('This device')).toBeInTheDocument();
    expect(saveStateOf(devices)).toBe('saved');

    // Message privacy: immediate optimistic switch + Saved, then rollback on failure.
    const messages = cardByHeading('Messages');
    const privacy = within(messages).getByRole('switch', {
      name: 'Keep complaint details out of messages',
    });
    expect(privacy).toHaveAttribute('aria-checked', 'true');
    await user.click(privacy);
    expect(privacy).toHaveAttribute('aria-checked', 'false');
    await waitFor(() => expect(saveStateOf(messages)).toBe('saved'));

    server.use(
      http.patch('*/v1/me/preferences', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Server error',
            status: 500,
            detail: 'Something went wrong.',
            code: 'INTERNAL',
            trace_id: 'mock-pref-fail',
          },
          { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    );
    await user.click(privacy);
    await waitFor(() => expect(saveStateOf(messages)).toBe('error'));
    expect(within(messages).getByText('Could not save. Try again.')).toBeInTheDocument();
    expect(privacy).toHaveAttribute('aria-checked', 'false');

    // Language segmented control updates the whole app and tells the server.
    server.resetHandlers();
    let languageCard = cardByHeading('Language');
    await user.click(within(languageCard).getByRole('button', { name: 'मराठी' }));
    expect(
      await within(settingsPage()).findByRole('heading', { level: 1, name: 'सेटिंग्ज' }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('mr');
    languageCard = cardByHeading('भाषा');
    expect(within(languageCard).getByRole('button', { name: 'मराठी' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() => expect(saveStateOf(languageCard)).toBe('saved'));
    await user.click(within(languageCard).getByRole('button', { name: 'English' }));
    expect(
      await within(settingsPage()).findByRole('heading', { level: 1, name: 'Settings' }),
    ).toBeInTheDocument();

    // Accessibility: switches and scan speed persist on the device only.
    const accessibility = cardByHeading('Accessibility');
    await user.click(within(accessibility).getByRole('switch', { name: 'Larger text' }));
    await user.click(within(accessibility).getByRole('switch', { name: 'Switch scanning' }));
    expect(within(accessibility).getByText('Every 1.7 seconds')).toBeInTheDocument();
    await user.click(within(accessibility).getByRole('button', { name: 'Slower' }));
    expect(within(accessibility).getByText('Every 1.9 seconds')).toBeInTheDocument();
    await user.click(within(accessibility).getByRole('switch', { name: 'Reduce effects' }));
    expect(document.documentElement).toHaveAttribute('data-reduce-effects', 'true');
    expect(document.documentElement).toHaveAttribute('data-larger-text', 'true');
    expect(
      JSON.parse(window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY) ?? '{}'),
    ).toMatchObject({
      largerText: true,
      switchScanning: true,
      reduceEffects: true,
      scanIntervalMs: 1900,
    });
    expect(useAccessibility.getState()).toMatchObject({
      switchScanning: true,
      scanIntervalMs: 1900,
    });
    await user.click(within(accessibility).getByRole('switch', { name: 'Switch scanning' }));
    await user.click(within(accessibility).getByRole('switch', { name: 'Reduce effects' }));

    // Data request: nothing is sent until the confirmation step.
    const createRequest = vi.fn(() =>
      HttpResponse.json(
        {
          id: 'data_request_1',
          type: 'deletion',
          status: 'received',
          created_at: new Date().toISOString(),
        },
        { status: 201 },
      ),
    );
    server.use(http.post('*/v1/me/data_requests', createRequest));

    await user.click(screen.getByRole('button', { name: 'Start a request' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('What would you like to do?')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: /Deletion/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(within(dialog).getByText('Send this request?')).toBeInTheDocument();
    expect(createRequest).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByText('Request received')).toBeInTheDocument();
    expect(createRequest).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Back from confirmation returns to the choices without sending.
    await user.click(screen.getByRole('button', { name: 'Start a request' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    await user.click(within(dialog).getByRole('button', { name: 'Back' }));
    expect(within(dialog).getByText('What would you like to do?')).toBeInTheDocument();
    expect(createRequest).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    // Sign out uses the server, navigates to Talk and clears tab session storage.
    window.sessionStorage.setItem('unsent', 'draft');
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeInTheDocument();
    expect(window.sessionStorage.getItem(AUTH_META_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem('unsent')).toBeNull();

    await act(async () => {
      await router.navigate('/settings');
    });
    expect(await screen.findByText('Sign in to see your devices')).toBeInTheDocument();
    expect(screen.queryByText('+919876543210')).not.toBeInTheDocument();
  }, 30_000);

  it('asks a signed-in citizen to sign in again on a 401, then finishes the save', async () => {
    const user = userEvent.setup();
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await signInFromDialog(user);

    const messages = await waitFor(() => cardByHeading('Messages'));
    const privacy = within(messages).getByRole('switch', {
      name: 'Keep complaint details out of messages',
    });

    let calls = 0;
    server.use(
      http.patch('*/v1/me/preferences', async ({ request }) => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Authentication required',
              status: 401,
              detail: 'No active session. Sign in to continue.',
              code: 'UNAUTHENTICATED',
              trace_id: 'mock-pref-401',
            },
            { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        const body = (await request.json()) as { discreet_messages?: boolean };
        return HttpResponse.json({ discreet_messages: body.discreet_messages });
      }),
    );

    await user.click(privacy);
    // The sign-in dialog opens over Settings; the screen underneath stays as it was.
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(settingsPage()).toBeInTheDocument();
    expect(settingsPage()).toHaveTextContent('Settings');
    expect(privacy).toHaveAttribute('aria-checked', 'false');

    // The mock's 30-second resend cooldown would block an immediate second code; the session
    // was already rejected by the 401 above, so start the mock's challenge history clean.
    resetMockBackend();
    await signInFromDialog(user);

    await waitFor(() => expect(saveStateOf(cardByHeading('Messages'))).toBe('saved'));
    expect(calls).toBe(2);
    expect(privacy).toHaveAttribute('aria-checked', 'false');
    expect(usePreferences.getState().languageChosen).toBe(true);
  }, 30_000);
});
