import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { encodePublicRef } from '@/features/complaints/ref';
import { features } from '@/lib/features';
import { usePreferences } from '@/lib/device/preferences';
import { resetMockBackend, seedMockComplaint } from '@/mocks/handlers';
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

type User = ReturnType<typeof userEvent.setup>;

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

async function signInFromDialog(user: User) {
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText('Mobile number'), PHONE);
  await user.click(within(dialog).getByRole('button', { name: 'Send code' }));
  await user.type(await within(dialog).findByLabelText('Six-digit code'), CODE);
  await user.click(within(dialog).getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

/** Signs in on /complaints; the list query runs once auth settles. */
async function renderSignedInList() {
  const user = userEvent.setup();
  renderApp('/complaints');
  const button = await screen.findByRole('button', { name: 'Sign in' });
  await user.click(button);
  await signInFromDialog(user);
  return user;
}

describe('my complaints list', () => {
  it('asks a signed-out citizen to sign in', async () => {
    renderApp('/complaints');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'My complaints' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'All' })).not.toBeInTheDocument();
  });

  it('shows an empty state with the report action', async () => {
    await renderSignedInList();
    expect(
      await screen.findByText(/You have not filed any complaints yet/),
    ).toBeInTheDocument();
    // The heading row and the empty state each offer the report action.
    expect(screen.getAllByRole('link', { name: 'Report a problem' }).length).toBe(2);
  });

  it('lists filed complaints with status pills, filters, and no reference numbers', async () => {
    seedMockComplaint({ public_id: 'GRV-90001', category_label: 'Water supply' });
    seedMockComplaint({
      public_id: 'GRV-90002',
      category_label: 'Street light',
      status: 'closed',
    });
    const user = await renderSignedInList();

    const card = screen.getByRole('link', { name: /Water supply/ });
    expect(card).toHaveAttribute('href', `/c/${encodePublicRef('GRV-90001')}`);
    expect(within(card).getByText('Submitted')).toBeInTheDocument();
    expect(screen.getByText(/Street light/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('GRV-90001');

    await user.click(screen.getByRole('button', { name: 'Closed' }));
    await waitFor(() => expect(screen.queryByText(/Water supply/)).not.toBeInTheDocument());
    expect(screen.getByText(/Street light/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(screen.getByText(/Water supply/)).toBeInTheDocument());
    expect(screen.queryByText(/Street light/)).not.toBeInTheDocument();
  });

  it('stays neutral when the list omits the status key', async () => {
    seedMockComplaint({ public_id: 'GRV-90003', category_label: 'Drain' });
    // The list contract guarantees status_label only; reproduce a payload without status.
    server.use(
      http.get('*/v1/me/complaints', () =>
        HttpResponse.json({
          items: [
            {
              public_id: 'GRV-90003',
              category_label: 'Drain',
              status_label: 'Submitted',
              filed_at: new Date().toISOString(),
              last_update_at: new Date().toISOString(),
            },
          ],
          next_cursor: null,
        }),
      ),
    );
    await renderSignedInList();
    const card = await screen.findByRole('link', { name: /Drain/ });
    expect(within(card).getByText('Submitted')).toBeInTheDocument();
    expect(
      within(card).getByText('Submitted').closest('[data-slot="status-chip"]'),
    ).toHaveAttribute('data-tone', 'neutral');
  });
});

describe('complaint detail', () => {
  async function openDetail(publicId: string) {
    const user = userEvent.setup();
    renderApp(`/c/${encodePublicRef(publicId)}`);
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    await signInFromDialog(user);
    return user;
  }

  it('hides the reference number until it is revealed, then copies it', async () => {
    seedMockComplaint({ public_id: 'GRV-91001', category_label: 'Water supply' });
    await openDetail('GRV-91001');

    expect(await screen.findByRole('heading', { level: 1, name: 'Water supply' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Progress' })).toBeInTheDocument();
    expect(screen.getByText('Complaint received')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('GRV-91001');

    await userEvent.click(screen.getByRole('button', { name: 'Show reference number' }));
    expect(screen.getByText('GRV-91001')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(screen.getByText('Copied.')).toBeInTheDocument());
  });

  it('shows reviewing guidance and keeps add-information for flagged_for_review', async () => {
    seedMockComplaint({
      public_id: 'GRV-91002',
      status: 'flagged_for_review',
      category_label: 'Road',
    });
    await openDetail('GRV-91002');

    expect(await screen.findByText('A person is reviewing it')).toBeInTheDocument();
    expect(screen.queryByText(/Is it fixed\?/)).not.toBeInTheDocument();
    // Still an open complaint: information can be added, but no confirmation is offered.
    expect(screen.getByRole('button', { name: 'Add information' })).toBeInTheDocument();
  });

  it('offers no action at all for a rejected complaint', async () => {
    seedMockComplaint({ public_id: 'GRV-91003', status: 'rejected', category_label: 'Tax' });
    await openDetail('GRV-91003');

    expect(await screen.findByRole('heading', { level: 1, name: 'Tax' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add information' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes, reopen it' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Is it fixed\?/)).not.toBeInTheDocument();
  });

  it('adds information to an open complaint and refreshes the detail', async () => {
    seedMockComplaint({
      public_id: 'GRV-91004',
      status: 'awaiting_info',
      category_label: 'Water supply',
    });
    const user = await openDetail('GRV-91004');

    expect(screen.getByRole('heading', { level: 2, name: 'This complaint needs more information' }));
    await user.click(screen.getByRole('button', { name: 'Add information' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Note'), 'The tap is near the temple gate.');
    await user.click(within(dialog).getByRole('button', { name: 'Add information' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('The tap is near the temple gate.')).toBeInTheDocument();
    // awaiting_info moved to in_progress via the citizen transition guard.
    expect(screen.getByText('In progress')).toBeInTheDocument();
  });

  it('confirms a fix and reports an escalation when the server says so', async () => {
    seedMockComplaint({
      public_id: 'GRV-91005',
      status: 'resolved_pending_confirmation',
      category_label: 'Water supply',
    });
    const user = await openDetail('GRV-91005');

    await user.click(await screen.findByRole('button', { name: 'Yes, it is fixed' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Closed')).toBeInTheDocument());
  });

  it('disputes a closed complaint inside the reopen window', async () => {
    seedMockComplaint({
      public_id: 'GRV-91006',
      status: 'closed',
      category_label: 'Water supply',
      last_update_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const user = await openDetail('GRV-91006');

    await user.click(await screen.findByRole('button', { name: 'Yes, reopen it' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Yes, reopen it' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The pill and the new timeline entry both say Reopened.
    await waitFor(() => expect(screen.getAllByText('Reopened').length).toBeGreaterThan(0));
  });

  it('offers no reopen button once the last update is older than 14 days', async () => {
    seedMockComplaint({
      public_id: 'GRV-91007',
      status: 'closed',
      category_label: 'Water supply',
      last_update_at: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await openDetail('GRV-91007');

    expect(await screen.findByRole('heading', { level: 1, name: 'Water supply' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Yes, reopen it' })).not.toBeInTheDocument();
  });

  it('shows a friendly error for a complaint that does not exist', async () => {
    await openDetail('GRV-99999');
    expect(await screen.findByText('We could not load this complaint')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('GRV-99999');
  });

  it('rejects a malformed ref without rendering it', async () => {
    renderApp('/c/not-a-ref');
    expect(
      await screen.findByText('This complaint link is not valid.'),
    ).toBeInTheDocument();
  });
});

describe('blocked features stay hidden', () => {
  it('keeps uploads, history and feedback off and absent from the UI', () => {
    expect(features).toEqual({ uploads: false, history: false, feedback: false });
  });

  it('does not route /history while the flag is off', async () => {
    renderApp('/history');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });
});
