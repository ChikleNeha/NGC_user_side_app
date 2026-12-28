/**
 * Build-time feature flags. Every flag defaults to off: a flag may only be turned on once the
 * backend contract for that feature is published (see progress.md).
 */
function flag(value: string | undefined): boolean {
  return value === 'true';
}

export const features = Object.freeze({
  /** POST /v1/uploads and the attachment parts of add_complaint_info. Contract not published. */
  uploads: flag(import.meta.env.VITE_FEATURE_UPLOADS),
  /** GET/DELETE /v1/assistant/conversations. Contract not published. */
  history: flag(import.meta.env.VITE_FEATURE_HISTORY),
  /** POST /v1/assistant/feedback. Contract not published. */
  feedback: flag(import.meta.env.VITE_FEATURE_FEEDBACK),
});

export type FeatureFlags = typeof features;
