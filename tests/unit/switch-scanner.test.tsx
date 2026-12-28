import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SwitchScanner } from '@/components/shared/switch-scanner';
import { useAccessibility } from '@/lib/device/accessibility';

const RECT = {
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  right: 120,
  bottom: 48,
  width: 120,
  height: 48,
  toJSON: () => ({}),
} as DOMRect;

describe('switch scanning', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
    useAccessibility.setState({ switchScanning: true, scanIntervalMs: 1700 });
  });

  afterEach(() => {
    act(() => {
      useAccessibility.setState({ switchScanning: false, scanIntervalMs: 1700 });
    });
  });

  it('moves the highlight every 1.7 s, skips disabled buttons, and selects with Space or Enter', () => {
    const onFirst = vi.fn();
    const onSecond = vi.fn();
    const { unmount } = render(
      <>
        <button type="button" onClick={onFirst}>
          First
        </button>
        <button type="button" onClick={onSecond}>
          Second
        </button>
        <button type="button" disabled>
          Disabled
        </button>
        <input aria-label="Name" />
        <SwitchScanner />
      </>,
    );

    const first = screen.getByRole('button', { name: 'First' });
    const second = screen.getByRole('button', { name: 'Second' });
    const input = screen.getByLabelText('Name');
    const ring = document.querySelector('[data-slot="scan-ring"]');
    expect(ring).toBeInTheDocument();
    expect(first).toHaveAttribute('data-scan-active', 'true');

    act(() => {
      vi.advanceTimersByTime(1699);
    });
    expect(first).toHaveAttribute('data-scan-active', 'true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(first).not.toHaveAttribute('data-scan-active');
    expect(second).toHaveAttribute('data-scan-active', 'true');

    // Space selects the highlighted button.
    act(() => {
      fireEvent.keyDown(window, { key: ' ' });
    });
    expect(onSecond).toHaveBeenCalledTimes(1);
    expect(onFirst).not.toHaveBeenCalled();

    // Enter also selects.
    act(() => {
      fireEvent.keyDown(window, { key: 'Enter' });
    });
    expect(onSecond).toHaveBeenCalledTimes(2);

    // Next stop is the text field; the disabled button is skipped.
    act(() => {
      vi.advanceTimersByTime(1700);
    });
    expect(input).toHaveAttribute('data-scan-active', 'true');
    expect(screen.getByRole('button', { name: 'Disabled' })).not.toHaveAttribute(
      'data-scan-active',
    );

    // Selecting a text field focuses it and pauses scanning.
    act(() => {
      fireEvent.keyDown(window, { key: 'Enter' });
    });
    expect(input).toHaveFocus();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(input).toHaveAttribute('data-scan-active', 'true');

    // Escape leaves the field and scanning resumes.
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(input).not.toHaveFocus();
    act(() => {
      vi.advanceTimersByTime(1700);
    });
    expect(first).toHaveAttribute('data-scan-active', 'true');

    unmount();
    expect(document.querySelector('[data-scan-active]')).toBeNull();
    expect(document.querySelector('[data-slot="scan-ring"]')).toBeNull();
  });

  it('marks the active element and rescans when the interval changes', () => {
    render(
      <>
        <button type="button">One</button>
        <button type="button">Two</button>
        <SwitchScanner />
      </>,
    );
    const one = screen.getByRole('button', { name: 'One' });
    const two = screen.getByRole('button', { name: 'Two' });
    expect(one).toHaveAttribute('data-scan-active', 'true');

    act(() => {
      useAccessibility.setState({ scanIntervalMs: 700 });
    });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(two).toHaveAttribute('data-scan-active', 'true');
  });

  it('does nothing when switch scanning is off', () => {
    act(() => {
      useAccessibility.setState({ switchScanning: false });
    });
    const onFirst = vi.fn();
    render(
      <>
        <button type="button" onClick={onFirst}>
          First
        </button>
        <SwitchScanner />
      </>,
    );
    expect(document.querySelector('[data-scan-active]')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5000);
      fireEvent.keyDown(window, { key: ' ' });
    });
    expect(document.querySelector('[data-scan-active]')).toBeNull();
    expect(onFirst).not.toHaveBeenCalled();
  });
});
