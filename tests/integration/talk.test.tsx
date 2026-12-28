import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { complaintQueryKey, type ComplaintDetail } from '@/features/complaints/complaints-api';
import { PENDING_MESSAGE_STORAGE_KEY } from '@/features/talk/pending-message';
import { formatDate } from '@/lib/i18n';
import { usePreferences } from '@/lib/device/preferences';
import { resetMockBackend } from '@/mocks/handlers';
import { server } from '@/mocks/server';

const PHONE = '9876543210';
const CODE = '123456';
const PROBLEM_TEXT = 'The water tap in our lane has been dry for three days.';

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

type User = ReturnType<typeof userEvent.setup>;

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

async function requestCode(user: User) {
  const phone = await screen.findByLabelText('Mobile number');
  await user.type(phone, PHONE);
  await user.click(screen.getByRole('button', { name: 'Send code' }));
  return screen.findByLabelText('Six-digit code');
}

async function completeSignIn(user: User) {
  const codeInput = await requestCode(user);
  await user.type(codeInput, CODE);
  await user.click(screen.getByRole('button', { name: 'Verify' }));
}

/** Signs in through /signin and lands on the Talk home screen. */
async function renderSignedIn() {
  const user = userEvent.setup();
  const result = renderApp('/signin');
  await completeSignIn(user);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Tell us what happened' }),
  ).toBeInTheDocument();
  return { ...result, user };
}

function composer(): HTMLTextAreaElement {
  return document.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')!;
}

async function sendText(user: User, text: string) {
  const field = composer();
  await user.type(field, text);
  await user.click(screen.getByRole('button', { name: 'Send' }));
}

async function reachConfirmation(user: User) {
  await sendText(user, PROBLEM_TEXT);
  expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
  expect(document.querySelector('[data-slot="draft-panel"]')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Haveli, Kondhwa' }));
  expect(
    await screen.findByText('Please check what I have and confirm if it is right.'),
  ).toBeInTheDocument();
  await screen.findByText('Please check this');
}

function problemResponse(
  status: number,
  code: string,
  detail: string,
  headers: Record<string, string> = {},
) {
  return HttpResponse.json(
    { type: 'about:blank', title: 'Error', status, code, detail, trace_id: 'test-trace' },
    { status, headers: { 'Content-Type': 'application/problem+json', ...headers } },
  );
}

describe('typed conversation and filing', () => {
  it('files a complaint through the assistant, shows the draft and receipt, and never prints a GRV number', async () => {
    const { user } = await renderSignedIn();

    expect(screen.getByPlaceholderText('Type your complaint')).toBeInTheDocument();
    await reachConfirmation(user);

    // The confirmation summary is rendered exactly as the server sent it.
    const summary = document.querySelector('[data-slot="confirmation-summary"]') as HTMLElement;
    expect(summary.textContent).toBe(
      `Complaint: ${PROBLEM_TEXT}\nTaluka: Haveli\nLocality: Kondhwa`,
    );
    // "Read it to me" joined in Phase 4; controls that belong to later phases stay hidden.
    expect(screen.getByRole('button', { name: /read it to me/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add a photo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /attach|camera/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Looks right' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Your complaint is filed' }),
    ).toBeInTheDocument();
    const receipt = document.querySelector<HTMLElement>('[data-slot="receipt"]')!;
    expect(
      await within(receipt).findByText('Your complaint will be assigned to an officer'),
    ).toBeInTheDocument();
    expect(within(receipt).getAllByText('Pending')).toHaveLength(3);
    expect(within(receipt).getAllByText(/^Due /).length).toBeGreaterThan(0);
    expect(
      within(receipt).getByRole('link', { name: 'Track this complaint' }).getAttribute('href'),
    ).toMatch(/^\/c\//);
    expect(receipt.textContent).not.toMatch(/GRV-/);
    expect(document.body.textContent).not.toMatch(/GRV-/);
    expect(document.querySelector('[data-slot="draft-panel"]')).not.toBeInTheDocument();
  });

  it('keeps a signed-out first message through sign-in and sends it automatically', async () => {
    const user = userEvent.setup();
    renderApp('/');

    const field = composer();
    await user.type(field, PROBLEM_TEXT);
    expect(window.sessionStorage.getItem(PENDING_MESSAGE_STORAGE_KEY)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Send' }));

    // The first message waits in sessionStorage, the composer is emptied, and sign-in opens.
    expect(window.sessionStorage.getItem(PENDING_MESSAGE_STORAGE_KEY)).toBe(PROBLEM_TEXT);
    expect(composer().value).toBe('');
    expect(await screen.findByText('Sign in to continue')).toBeInTheDocument();

    await completeSignIn(user);

    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
    const userMessages = document.querySelectorAll('[data-slot="user-message"]');
    expect(userMessages).toHaveLength(1);
    expect(userMessages[0]).toHaveTextContent(PROBLEM_TEXT);
    expect(window.sessionStorage.getItem(PENDING_MESSAGE_STORAGE_KEY)).toBeNull();
    // No transcript, reply or phone number is left in browser storage.
    const sessionDump = JSON.stringify({ ...window.sessionStorage });
    expect(sessionDump).not.toContain(PROBLEM_TEXT);
    expect(sessionDump).not.toContain(PHONE);
    expect(sessionDump).not.toContain('Which taluka');
  });

  it('cancels a confirmation, focuses the composer and asks again after a change', async () => {
    const { user } = await renderSignedIn();
    await reachConfirmation(user);

    await user.click(screen.getByRole('button', { name: 'Change something' }));
    await waitFor(() =>
      expect(document.querySelector('[data-slot="confirmation-card"]')).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('heading', { name: 'Your complaint is filed' }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(composer()).toHaveFocus());

    await user.type(composer(), 'The tap water is also brown.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText('I have updated what we have. Please check it again.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Please check this')).toBeInTheDocument();
    const summary = document.querySelector('[data-slot="confirmation-summary"]') as HTMLElement;
    expect(summary.textContent).toContain('The tap water is also brown.');
  });

  it('never files when the citizen types "yes" at the confirmation card', async () => {
    let decisionCalls = 0;
    server.use(
      http.post('*/v1/assistant/confirmations/:id', () => {
        decisionCalls += 1;
        return HttpResponse.json({
          status: 'confirmed',
          result: { public_id: 'GRV-99999', status: 'submitted' },
        });
      }),
    );
    const { user } = await renderSignedIn();
    await reachConfirmation(user);

    await sendText(user, 'yes');

    expect(
      await screen.findByText(
        'Please use “Looks right” or “Change something” on the card to continue.',
      ),
    ).toBeInTheDocument();
    expect(decisionCalls).toBe(0);
    expect(screen.getByRole('button', { name: 'Looks right' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your complaint is filed' }),
    ).not.toBeInTheDocument();
  });

  it('shows a server-expired confirmation as expired, files nothing and keeps the composer usable', async () => {
    server.use(
      http.post('*/v1/assistant/confirmations/:id', () =>
        problemResponse(409, 'CONFLICT', 'This confirmation has expired and nothing was filed.'),
      ),
    );
    const { user } = await renderSignedIn();
    await reachConfirmation(user);

    await user.click(screen.getByRole('button', { name: 'Looks right' }));

    expect(await screen.findByText(/This confirmation has expired/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Looks right' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your complaint is filed' }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(composer()).toHaveFocus());

    await user.type(composer(), 'Please send the details again.');
    expect(composer().value).toBe('Please send the details again.');
  });

  it('handles 429 with a countdown without losing typed text', async () => {
    const { user } = await renderSignedIn();
    server.use(
      http.post('*/v1/assistant/messages', () =>
        problemResponse(429, 'RATE_LIMITED', 'Too many messages.', { 'Retry-After': '30' }),
      ),
    );

    await sendText(user, PROBLEM_TEXT);

    const alert = await waitFor(() => {
      const node = document.querySelector('[data-slot="composer-error"]');
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    expect(alert).toHaveTextContent(
      /Too many messages\. Your text is still here\. Try again in 0:(29|30)\./,
    );
    expect(composer().value).toBe(PROBLEM_TEXT);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(document.querySelectorAll('[data-slot="user-message"]')).toHaveLength(0);
  });

  it('handles 503 without losing typed text and lets the citizen send again', async () => {
    const { user } = await renderSignedIn();
    server.use(
      http.post('*/v1/assistant/messages', () =>
        problemResponse(503, 'UPSTREAM_UNAVAILABLE', 'The assistant is unavailable.'),
      ),
    );

    await sendText(user, PROBLEM_TEXT);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The service is unavailable right now\. Your text is still here\./,
    );
    expect(document.querySelector('[data-slot="user-message"]')).not.toBeInTheDocument();
    expect(composer().value).toBe(PROBLEM_TEXT);

    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
    expect(composer().value).toBe('');
  });

  it('handles going offline without losing typed text', async () => {
    const { user } = await renderSignedIn();
    const onlineSpy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));

    await user.type(composer(), PROBLEM_TEXT);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /You’re offline\. Your text is still here\./,
    );
    expect(composer().value).toBe(PROBLEM_TEXT);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();

    onlineSpy.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
  });

  it('always offers "Talk to a person" and shows the hand-off notice', async () => {
    const { user } = await renderSignedIn();
    // The call button lives in the shell (bottom bar on mobile, top bar on desktop); both are
    // in the DOM under jsdom, so target the mobile bar.
    const callButton = () =>
      within(document.querySelector<HTMLElement>('[data-slot="bottom-nav"]')!).getByRole('button', {
        name: 'Talk to a person',
      });
    expect(callButton()).toBeInTheDocument();

    await sendText(user, PROBLEM_TEXT);
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();

    await user.click(callButton());
    expect(
      await screen.findByText('I have asked a person from the team to join. They will reply here.'),
    ).toBeInTheDocument();
    const notice = document.querySelector('[data-slot="handoff-notice"]') as HTMLElement;
    expect(notice).toHaveTextContent('A person from the team will reply here.');
  });

  it('replaces GRV references in assistant text with a cached complaint chip or "your complaint"', async () => {
    const { user, queryClient } = await renderSignedIn();
    const cached: ComplaintDetail = {
      public_id: 'GRV-48214',
      status: 'submitted',
      status_label: 'Submitted',
      category_label: 'Water supply',
      department_name: 'Water Department',
      filed_at: '2026-12-20T09:00:00.000Z',
      last_update_at: null,
      sla_due_at: null,
      assigned: false,
      promises: [],
      timeline: [],
      sealed: false,
    };
    queryClient.setQueryData(complaintQueryKey('GRV-48214'), cached);
    server.use(
      http.post('*/v1/assistant/messages', () =>
        HttpResponse.json({
          conversation_id: 'conversation_test',
          reply: 'We filed GRV-48214 and GRV-77777 earlier.',
          state: 'open',
          pending_confirmation: null,
          suggested_replies: [],
          draft: null,
        }),
      ),
    );

    await sendText(user, 'What happened to my old complaints?');

    const reply = await screen.findByText(/We filed/, {
      selector: '[data-slot="assistant-message"]',
    });
    const chips = reply.querySelectorAll('[data-slot="complaint-chip"]');
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent(`Water supply · ${formatDate(cached.filed_at, 'en')}`);
    expect(chips[1]).toHaveTextContent('your complaint');
    expect(reply.textContent).not.toMatch(/GRV-/);
  });

  it.each([
    {
      language: 'mr',
      switchLabel: 'मराठी',
      placeholder: 'तुमची तक्रार लिहा',
      sendLabel: 'पाठवा',
      reply: 'हे कोणत्या तालुक्यातील आणि कोणत्या भागातील आहे?',
      suggestion: 'हवेली, कोंढवा',
      confirm: 'बरोबर आहे',
      receipt: 'तुमची तक्रार दाखल झाली',
      promise: 'तुमची तक्रार अधिकाऱ्याकडे नेमली जाईल',
    },
    {
      language: 'hi',
      switchLabel: 'हिन्दी',
      placeholder: 'अपनी शिकायत लिखें',
      sendLabel: 'भेजें',
      reply: 'यह किस तालुके और किस इलाके का है?',
      suggestion: 'हवेली, कोंढवा',
      confirm: 'यह सही है',
      receipt: 'आपकी शिकायत दर्ज हो गई',
      promise: 'आपकी शिकायत किसी अधिकारी को सौंपी जाएगी',
    },
  ])(
    'files a complaint by typing in $language',
    async ({
      switchLabel,
      placeholder,
      sendLabel,
      reply,
      suggestion,
      confirm,
      receipt,
      promise,
    }) => {
      const { user } = await renderSignedIn();
      await user.click(screen.getByRole('button', { name: switchLabel }));

      const field = composer();
      await waitFor(() => expect(field).toHaveAttribute('placeholder', placeholder));
      await user.type(field, PROBLEM_TEXT);
      await user.click(screen.getByRole('button', { name: sendLabel }));

      expect(await screen.findByText(reply)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: suggestion }));
      await user.click(await screen.findByRole('button', { name: confirm }));

      expect(await screen.findByRole('heading', { level: 2, name: receipt })).toBeInTheDocument();
      expect(await screen.findByText(promise)).toBeInTheDocument();
    },
  );
});
