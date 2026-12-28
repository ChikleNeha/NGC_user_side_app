import { describe, expect, it } from 'vitest';
import { decodePublicRef, encodePublicRef } from '@/features/complaints/ref';
import {
  complaintCapabilities,
  complaintStatusTone,
  isWithinReopenWindow,
} from '@/features/complaints/status';

describe('public id refs', () => {
  it('round-trips a GRV id through unpadded base64url', () => {
    const id = 'GRV-48213';
    const ref = encodePublicRef(id);
    expect(ref).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(ref).not.toContain('=');
    expect(decodePublicRef(ref)).toBe(id);
  });

  it('never shows the raw id inside the ref segment', () => {
    expect(encodePublicRef('GRV-48213')).not.toContain('GRV');
  });

  it('rejects malformed refs without throwing', () => {
    for (const bad of ['', null, undefined, '!!!!', 'a', 'GRV-48213', '=abc', 'ab c']) {
      expect(decodePublicRef(bad)).toBeNull();
    }
  });

  it('decodes non-ascii ids as valid utf-8', () => {
    expect(decodePublicRef(encodePublicRef('GRV-\u0924\u0915'))).toBe('GRV-\u0924\u0915');
  });
});

describe('status tones', () => {
  it('maps every workflow key to its phase table tone', () => {
    expect(complaintStatusTone('submitted')).toBe('info');
    expect(complaintStatusTone('triaged')).toBe('info');
    expect(complaintStatusTone('flagged_for_review')).toBe('info');
    expect(complaintStatusTone('assigned')).toBe('warn');
    expect(complaintStatusTone('in_progress')).toBe('warn');
    expect(complaintStatusTone('reopened')).toBe('warn');
    expect(complaintStatusTone('escalated')).toBe('warn');
    expect(complaintStatusTone('awaiting_info')).toBe('warn');
    expect(complaintStatusTone('resolved_pending_confirmation')).toBe('warn');
    expect(complaintStatusTone('closed')).toBe('success');
    expect(complaintStatusTone('rejected')).toBe('neutral');
    expect(complaintStatusTone('draft')).toBe('neutral');
  });

  it('stays neutral for unknown or missing keys and never throws', () => {
    expect(complaintStatusTone('mystery_status')).toBe('neutral');
    expect(complaintStatusTone(null)).toBe('neutral');
    expect(complaintStatusTone(undefined)).toBe('neutral');
  });
});

describe('citizen capabilities', () => {
  it('offers the confirm flow only where the state machine allows', () => {
    expect(complaintCapabilities('resolved_pending_confirmation').canConfirm).toBe(true);
    expect(complaintCapabilities('awaiting_info').canConfirm).toBe(false);
    expect(complaintCapabilities('closed').canDispute).toBe(true);
    expect(complaintCapabilities('awaiting_info').canAddInfo).toBe(true);
    expect(complaintCapabilities('closed').canAddInfo).toBe(false);
    expect(complaintCapabilities('rejected').canAddInfo).toBe(false);
    expect(complaintCapabilities('draft').canAddInfo).toBe(false);
    expect(complaintCapabilities('flagged_for_review').isReviewing).toBe(true);
  });

  it('offers nothing for draft, rejected or unknown statuses', () => {
    for (const status of ['draft', 'rejected', 'nope', null, undefined]) {
      expect(complaintCapabilities(status)).toEqual({
        canConfirm: false,
        canDispute: false,
        canAddInfo: false,
        isReviewing: false,
      });
    }
  });
});

describe('reopen window', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');

  it('allows reopening within 14 days of the last update', () => {
    expect(isWithinReopenWindow('2026-12-27T12:00:00Z', now)).toBe(true);
    expect(isWithinReopenWindow('2026-12-14T12:00:01Z', now)).toBe(true);
  });

  it('guides against reopening after 14 days', () => {
    expect(isWithinReopenWindow('2026-12-14T11:00:00Z', now)).toBe(false);
  });

  it('shows the action when the date is missing or unreadable; the server stays the judge', () => {
    expect(isWithinReopenWindow(null, now)).toBe(true);
    expect(isWithinReopenWindow('not-a-date', now)).toBe(true);
  });
});
