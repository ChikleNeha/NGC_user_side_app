import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthProvider';
import {
  AUTH_META_STORAGE_KEY,
  IDLE_TIMEOUT_MS,
  REMEMBERED_IDLE_TIMEOUT_MS,
  idleTimeoutFor,
  readAuthMeta,
} from '@/features/auth/auth-session-storage';
import { DEVICE_ID_STORAGE_KEY } from '@/features/auth/device-id';
import { usePreferences } from '@/lib/device/preferences';
import { resetMockBackend } from '@/mocks/handlers';
import { server } from '@/mocks/server';
import { cleanup } from '@testing-library/react';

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

function renderApp(path = '/signin') {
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

async function requestCode(user: ReturnType<typeof userEvent.setup>) {
  const phone = await screen.findByLabelText('Mobile number');
  await user.type(phone, PHONE);
  await user.click(screen.getByRole('button', { name: 'Send code' }));
  return screen.findByLabelText('Six-digit code');
}

async function completeSignIn(user: ReturnType<typeof userEvent.setup>, code = CODE) {
  const codeInput = await requestCode(user);
  await user.type(codeInput, code);
  await user.click(screen.getByRole('button', { name: 'Verify' }));
}

describe('citizen sign in', () => {
  it('sends a code, verifies it, keeps the citizen signed in and stores no token or phone', async () => {
    const user = userEvent.setup();
    const { router } = renderApp();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Where should we reach you?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No password needed. We’ll send a six-digit code to your phone.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();

    const codeInput = await requestCode(user);
    expect(screen.getByText('Code sent to')).toBeInTheDocument();
    expect(codeInput).toHaveAttribute('autocomplete', 'one-time-code');
    expect(codeInput).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByText(/Code expires in 4:5\d|Code expires in 5:00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend code in 0:(29|30)/ })).toBeDisabled();

    await user.type(codeInput, CODE);
    await user.click(screen.getByRole('checkbox', { name: 'Keep me signed in' }));
    await user.click(screen.getByRole('button', { name: 'Verify' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');

    // Only the random device id lives in local storage; session meta lives in session storage.
    const deviceId = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    expect(deviceId).toMatch(/^[0-9a-f-]{16,}$/i);
    expect(readAuthMeta()).toMatchObject({ keepSignedIn: true });
    const stored = JSON.stringify({
      local: { ...window.localStorage },
      session: { ...window.sessionStorage },
    });
    expect(stored).not.toContain(PHONE);
    expect(stored).not.toContain(CODE);
    expect(stored.toLowerCase()).not.toMatch(/token|bearer|session_id/);
  });

  it('rejects a malformed number before calling the API', async () => {
    const user = userEvent.setup();
    renderApp();
    const phone = await screen.findByLabelText('Mobile number');
    await user.type(phone, '12345');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(
      await screen.findByText('Enter a 10-digit mobile number starting with 6, 7, 8 or 9.'),
    ).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone).toHaveFocus();
  });

  it('shows remaining tries for a wrong code, then locks after three tries', async () => {
    const user = userEvent.setup();
    const { router } = renderApp();
    const codeInput = await requestCode(user);

    // The demo mock accepts any six digits, so this test supplies the real backend's
    // wrong-code and lockout responses to exercise the form's handling of them.
    let verifyCalls = 0;
    server.use(
      http.post('*/v1/auth/citizen/otp/verify', () => {
        verifyCalls += 1;
        if (verifyCalls >= 3) {
          return HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Code locked',
              status: 423,
              detail: 'This code is locked after too many tries. Send a new code to try again.',
              code: 'OTP_LOCKED',
              trace_id: `mock-locked-${verifyCalls}`,
            },
            { status: 423, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        return HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Code not accepted',
            status: 400,
            detail: 'That code is not right. Check it and try again.',
            code: 'OTP_INVALID',
            trace_id: `mock-invalid-${verifyCalls}`,
            attempts_remaining: 3 - verifyCalls,
          },
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }),
    );

    await user.type(codeInput, '111111');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('That code is not right. 2 tries left.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/signin');

    await user.clear(codeInput);
    await user.type(codeInput, '222222');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('That code is not right. 1 try left.')).toBeInTheDocument();

    await user.clear(codeInput);
    await user.type(codeInput, '333333');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(
      await screen.findByText(
        'This code is locked after too many tries. Send a new code to try again.',
      ),
    ).toBeInTheDocument();
    expect(codeInput).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
  }, 30_000);

  it('shows expiry when the server rejects an old code and disables verification', async () => {
    const user = userEvent.setup();
    renderApp();
    const codeInput = await requestCode(user);

    server.use(
      http.post('*/v1/auth/citizen/otp/verify', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Code expired',
            status: 400,
            detail: 'This code has expired. Send a new code.',
            code: 'OTP_EXPIRED',
            trace_id: 'mock-expired',
          },
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    );

    await user.type(codeInput, CODE);
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('This code has expired. Send a new code.')).toBeInTheDocument();
    expect(codeInput).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
    expect(screen.getByText('Code expired')).toBeInTheDocument();
  });

  it('returns to the phone step with Change number and keeps the code step restorable', async () => {
    const user = userEvent.setup();
    renderApp();
    await requestCode(user);
    await user.click(screen.getByRole('button', { name: 'Change number' }));
    expect(await screen.findByLabelText('Mobile number')).toHaveValue(PHONE);
    expect(screen.getByRole('button', { name: 'Send code' })).toBeEnabled();
  });

  it('counts down a 429 and re-enables Send code when the wait is over', async () => {
    const user = userEvent.setup();
    renderApp();
    server.use(
      http.post('*/v1/auth/citizen/otp/request', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Too many requests',
            status: 429,
            detail: 'Please wait before asking for another code.',
            code: 'RATE_LIMITED',
            trace_id: 'mock-rate-limit',
          },
          {
            status: 429,
            headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '1' },
          },
        ),
      ),
    );

    const phone = await screen.findByLabelText('Mobile number');
    await user.type(phone, PHONE);
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByText('Too many tries. Try again in 0:01.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeDisabled();

    await waitFor(
      () => {
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Send code' })).toBeEnabled();
      },
      { timeout: 2500 },
    );

    // The default mock handler takes over again after the override expires.
    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByLabelText('Six-digit code')).toBeInTheDocument();
  });

  it('rejects staff accounts and does not leave them signed in', async () => {
    const user = userEvent.setup();
    renderApp();
    server.use(
      http.get('*/v1/auth/me', () =>
        HttpResponse.json({ id: 'officer-7', role: 'officer', phone: '+919876543210' }),
      ),
    );

    await completeSignIn(user);

    expect(
      await screen.findByText(
        'This app is only for citizen accounts. Staff should use the staff app.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Where should we reach you?' }),
    ).toBeInTheDocument();
    expect(readAuthMeta()).toBeNull();
  });

  it('fills the code from WebOTP when the browser provides one', async () => {
    const get = vi.fn().mockResolvedValue({ code: '12 3456' });
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { get },
    });
    const user = userEvent.setup();
    renderApp();
    try {
      const codeInput = await requestCode(user);
      await waitFor(() => expect(codeInput).toHaveValue('123456'));
      expect(get).toHaveBeenCalledWith(
        expect.objectContaining({ otp: { transport: 'sms' }, signal: expect.any(AbortSignal) }),
      );
    } finally {
      Reflect.deleteProperty(navigator, 'credentials');
    }
  });

  it('signs in from a mid-action prompt without losing the page underneath', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/settings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Sign in to continue' }),
    ).toBeInTheDocument();

    await completeSignIn(user);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe('/settings');
    expect(
      await screen.findByText('Mobile number', { selector: '[data-slot="settings-card"] p' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Revoke/ })).toBeInTheDocument();
  });
});

describe('idle timeout', () => {
  it('uses 30 minutes by default and 14 days when keep me signed in is chosen', () => {
    expect(idleTimeoutFor(false)).toBe(30 * 60 * 1000);
    expect(idleTimeoutFor(true)).toBe(14 * 24 * 60 * 60 * 1000);
    expect(IDLE_TIMEOUT_MS).not.toBe(REMEMBERED_IDLE_TIMEOUT_MS);
  });

  it('asks a returning citizen to sign in again after 30 idle minutes', async () => {
    const user = userEvent.setup();
    const first = renderApp('/signin');
    await completeSignIn(user);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeInTheDocument();

    const stale = { keepSignedIn: false, lastActivity: Date.now() - IDLE_TIMEOUT_MS - 1000 };
    window.sessionStorage.setItem(AUTH_META_STORAGE_KEY, JSON.stringify(stale));
    first.unmount();

    // The server session is still valid, but this tab has been idle past its timeout.
    renderApp('/settings');
    expect(
      await screen.findByText('Sign in to see your devices', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(readAuthMeta()).toBeNull());
  });

  it('keeps a remembered session past 30 minutes', async () => {
    const user = userEvent.setup();
    const first = renderApp('/signin');
    const codeInput = await requestCode(user);
    await user.type(codeInput, CODE);
    await user.click(screen.getByRole('checkbox', { name: 'Keep me signed in' }));
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeInTheDocument();

    const stale = { keepSignedIn: true, lastActivity: Date.now() - IDLE_TIMEOUT_MS - 1000 };
    window.sessionStorage.setItem(AUTH_META_STORAGE_KEY, JSON.stringify(stale));
    first.unmount();

    const second = renderApp('/');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(second.router.state.location.pathname).toBe('/');
    expect(window.sessionStorage.getItem(AUTH_META_STORAGE_KEY)).not.toBeNull();
  });
});
