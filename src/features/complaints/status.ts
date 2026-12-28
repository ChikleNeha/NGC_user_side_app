import type { StatusTone } from '@/components/ui/status-chip';

/**
 * Status keys come from the workflow state machine in schema.sql. Words always come from the
 * server's status_label; this table only decides colour and which citizen actions are offered.
 */
export const COMPLAINT_STATUS_TONES = {
  submitted: 'info',
  triaged: 'info',
  flagged_for_review: 'info',
  assigned: 'warn',
  in_progress: 'warn',
  reopened: 'warn',
  escalated: 'warn',
  awaiting_info: 'warn',
  resolved_pending_confirmation: 'warn',
  closed: 'success',
  rejected: 'neutral',
  draft: 'neutral',
} as const satisfies Record<string, StatusTone>;

export type KnownComplaintStatus = keyof typeof COMPLAINT_STATUS_TONES;

export const REOPEN_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export function isKnownComplaintStatus(
  status: string | null | undefined,
): status is KnownComplaintStatus {
  return typeof status === 'string' && Object.hasOwn(COMPLAINT_STATUS_TONES, status);
}

/** Unknown, missing or draft statuses get a neutral pill. Never derive a status from its label. */
export function complaintStatusTone(status: string | null | undefined): StatusTone {
  return isKnownComplaintStatus(status) ? COMPLAINT_STATUS_TONES[status] : 'neutral';
}

export interface ComplaintCapabilities {
  canConfirm: boolean;
  canDispute: boolean;
  canAddInfo: boolean;
  isReviewing: boolean;
}

/**
 * Citizen-side capabilities. The backend still guards every call; this only decides what to show.
 * Draft, rejected and unknown statuses offer no actions.
 */
export function complaintCapabilities(status: string | null | undefined): ComplaintCapabilities {
  if (!isKnownComplaintStatus(status)) {
    return { canConfirm: false, canDispute: false, canAddInfo: false, isReviewing: false };
  }
  return {
    canConfirm: status === 'resolved_pending_confirmation',
    canDispute: status === 'closed',
    canAddInfo: !['closed', 'rejected', 'draft'].includes(status),
    isReviewing: status === 'flagged_for_review',
  };
}

/**
 * The close date is not returned. A closed complaint is offered for reopening only when its
 * last update is known to be inside the 14-day window; with no usable date the button is shown
 * and the server's CONFLICT answer remains the final word.
 */
export function isWithinReopenWindow(
  lastUpdateAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!lastUpdateAt) return true;
  const updated = Date.parse(lastUpdateAt);
  if (Number.isNaN(updated)) return true;
  return now - updated <= REOPEN_WINDOW_MS;
}
