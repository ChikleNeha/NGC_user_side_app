/**
 * TEMPORARY API TYPES
 *
 * Hand-written from the backend specification:
 * - §5.5 sessions (cookie + CSRF header)
 * - §9.1 framework rules (error codes, shared types)
 * - §12.1 conventions (RFC 9457 problem details, idempotency, headers)
 *
 * No /v1/openapi.json was available when Phase 1 was built. When it is available, generate
 * types from it (see `api/README.md`) and replace these definitions. Shapes not confirmed
 * by the specification are marked UNVERIFIED and must be checked against OpenAPI.
 */

import type { Language } from '@/lib/i18n/language';

export type { Language };

/** `GRV-` followed by 5 to 8 digits (spec §9.1). TypeScript cannot express the digit count. */
export type PublicId = `GRV-${string}`;

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Error codes from spec §9.1. The API may also return its own API codes. */
export const PROBLEM_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'POLICY_BLOCKED',
  'CONFIRMATION_REQUIRED',
  'RATE_LIMITED',
  'TOOL_TIMEOUT',
  'UPSTREAM_UNAVAILABLE',
  'CIRCUIT_OPEN',
  'INTERNAL',
] as const;

export type ProblemCode = (typeof PROBLEM_CODES)[number];

/** Client-side error codes that never come from the backend. */
export const CLIENT_ERROR_CODES = ['NETWORK', 'TIMEOUT', 'UNKNOWN'] as const;

export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[number];

/**
 * Field-level validation errors in a problem response.
 * UNVERIFIED: exact field names are not given in the spec sections read for Phase 1.
 */
export interface FieldError {
  field?: string;
  code?: string;
  message?: string;
}

/**
 * RFC 9457 problem details plus `code`, `trace_id` and optional `errors` (spec §12.1).
 * UNVERIFIED: whether `errors` is always present for VALIDATION_ERROR and its item shape.
 */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  code?: ProblemCode | string;
  trace_id?: string;
  errors?: FieldError[];
}

/** State-changing POST bodies and endpoint-specific shapes are added per feature phase. */
