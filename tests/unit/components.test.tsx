import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Inbox } from 'lucide-react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Chip, ChipButton } from '@/components/ui/chip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Field, Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusChip } from '@/components/ui/status-chip';
import { ApiError } from '@/lib/api/client';

describe('Button', () => {
  it('renders a primary button with type button and handles clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Continue</Button>);

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button.className).toContain('bg-ink');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Continue
      </Button>,
    );
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('supports asChild so links look like buttons', () => {
    render(
      <Button asChild variant="secondary">
        <a href="/settings">Settings</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Settings' });
    expect(link).toHaveAttribute('href', '/settings');
    expect(link).toHaveAttribute('data-slot', 'button');
  });

  it('offers a hero variant with ink text on the pastel gradient', () => {
    render(<Button variant="hero">Speak now</Button>);
    const button = screen.getByRole('button', { name: 'Speak now' });
    expect(button.className).toContain('hero-surface');
    expect(button.className).not.toContain('text-white');
  });
});

describe('Input and Field', () => {
  it('associates a label, hint and error with the input', () => {
    render(
      <Field
        label="Mobile number"
        htmlFor="phone"
        hint="10 digits"
        hintId="phone-hint"
        error="Enter a valid number"
        errorId="phone-error"
      >
        <Input
          id="phone"
          aria-describedby="phone-hint phone-error"
          aria-invalid="true"
          placeholder="98765 43210"
        />
      </Field>,
    );

    const input = screen.getByLabelText('Mobile number');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'phone-hint phone-error');
    expect(screen.getByText('10 digits')).toHaveAttribute('id', 'phone-hint');
    expect(screen.getByText('Enter a valid number')).toHaveAttribute('id', 'phone-error');
    expect(input.className).toContain('min-h-12');
    expect(input.className).toContain('aria-invalid:border-danger');
  });
});

describe('Chip, ChipButton and StatusChip', () => {
  it('renders a round chip', () => {
    render(<Chip tone="lilac">Draft</Chip>);
    expect(screen.getByText('Draft').className).toContain('rounded-chip');
  });

  it('toggles a filter chip with aria-pressed', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [pressed, setPressed] = useState(false);
      return (
        <ChipButton pressed={pressed} onClick={() => setPressed((value) => !value)}>
          Open
        </ChipButton>
      );
    }
    render(<Harness />);
    const chip = screen.getByRole('button', { name: 'Open' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await user.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(chip.className).toContain('bg-ink');
    expect(chip.className).toContain('min-h-12');
  });

  it('always shows a text label next to the status icon', () => {
    render(<StatusChip tone="success">Closed</StatusChip>);
    const chip = screen.getByText('Closed').closest('[data-slot="status-chip"]');
    expect(chip).toHaveAttribute('data-tone', 'success');
    expect(chip?.className).toContain('text-success');
    expect(chip?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('Card and Skeleton', () => {
  it('renders card parts in order', () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Street light</CardTitle>
          <CardDescription>Ward 12</CardDescription>
        </CardHeader>
        <CardContent>Not working since Monday.</CardContent>
      </Card>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Street light' })).toBeInTheDocument();
    expect(screen.getByText('Ward 12')).toBeInTheDocument();
    expect(screen.getByText('Not working since Monday.')).toBeInTheDocument();
  });

  it('hides skeletons from assistive technology', () => {
    const { container } = render(<Skeleton className="h-6 w-40" />);
    const skeleton = container.querySelector('[data-slot="skeleton"]');
    expect(skeleton).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('EmptyState', () => {
  it('shows an icon, title, description and action', () => {
    render(
      <EmptyState
        icon={Inbox}
        title="No complaints yet"
        description="Complaints you file will appear here."
        action={<Button>Talk</Button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'No complaints yet' })).toBeInTheDocument();
    expect(screen.getByText('Complaints you file will appear here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Talk' })).toBeInTheDocument();
  });
});

describe('ErrorState', () => {
  it('maps an RFC 9457 code to localized copy and copies the support code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const error = new ApiError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Complaint not found',
      traceId: 'trace-abc-123',
    });

    render(<ErrorState error={error} />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.getByText('We could not find what you were looking for.')).toBeInTheDocument();
    expect(screen.getByText('trace-abc-123')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Copy support code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('trace-abc-123'));
    expect(await screen.findByText('Support code copied.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Support code copied.');
  });

  it('reports a failed copy and keeps the support code visible', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });

    render(
      <ErrorState
        error={new ApiError({ status: 500, code: 'INTERNAL', message: 'x', traceId: 'trace-fail' })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy support code' }));
    expect(
      await screen.findByText('Could not copy the code. Please note it down by hand.'),
    ).toBeInTheDocument();
    expect(screen.getByText('trace-fail')).toBeInTheDocument();
  });

  it('falls back to a generic message for unknown codes and calls onRetry', () => {
    const onRetry = vi.fn();
    render(
      <ErrorState
        error={new ApiError({ status: 418, code: 'BRAND_NEW_API_CODE', message: 'x' })}
        onRetry={onRetry}
      />,
    );

    expect(
      screen.getByText('Something went wrong. Try again, or copy the support code below.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy support code' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('uses the provided description for non-API errors', () => {
    render(
      <ErrorState error={new Error('boom')} description="Custom guidance." title="Page failed" />,
    );
    expect(screen.getByRole('heading', { name: 'Page failed' })).toBeInTheDocument();
    expect(screen.getByText('Custom guidance.')).toBeInTheDocument();
  });
});

describe('Dialog and Sheet', () => {
  it('opens a dialog, exposes its title and closes with Escape', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open dialog</Button>
        </DialogTrigger>
        <DialogContent closeLabel="Close">
          <DialogTitle>Leave this page?</DialogTitle>
          <DialogDescription>Your changes will not be saved.</DialogDescription>
        </DialogContent>
      </Dialog>,
    );

    await user.click(screen.getByRole('button', { name: 'Open dialog' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName('Leave this page?');
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens a sheet and closes it with the labelled close button', async () => {
    const user = userEvent.setup();
    render(
      <Sheet>
        <SheetTrigger asChild>
          <Button>Open sheet</Button>
        </SheetTrigger>
        <SheetContent closeLabel="Close">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow down your complaints.</SheetDescription>
        </SheetContent>
      </Sheet>,
    );

    await user.click(screen.getByRole('button', { name: 'Open sheet' }));
    expect(await screen.findByRole('dialog')).toHaveAccessibleName('Filters');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
