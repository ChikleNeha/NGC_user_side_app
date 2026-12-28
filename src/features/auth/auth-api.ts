import { api, type Language } from '@/lib/api';

/**
 * Auth and account contracts.
 *
 * No OpenAPI file was available in Phase 2, so every response shape below is an unverified
 * assumption taken from the backend spec (§5.2, §5.5, §12.2) and recorded in progress.md.
 * Keep these shapes here so they can be replaced from the generated schema in one place.
 */

export type UserRole = 'citizen' | 'officer' | 'admin' | string;

export interface AuthUser {
  id: string;
  role: UserRole;
  /** Present only when the backend chooses to return the verified number. */
  phone?: string | null;
  /** UNVERIFIED: preferences may be included in /auth/me; used as the initial message setting. */
  discreet_messages?: boolean;
  language?: Language;
}

export type OtpPurpose = 'signin' | 'file' | 'track';

export interface OtpRequest {
  phone: string;
  purpose: OtpPurpose;
  device_id?: string;
}

export interface OtpRequestResponse {
  challenge_id: string;
  /** Seconds until the code expires. Defaults to 300 when omitted. */
  expires_in_seconds?: number;
  /** Seconds until another code may be requested. Defaults to 30 when omitted. */
  resend_after_seconds?: number;
}

export interface OtpVerifyRequest {
  challenge_id: string;
  code: string;
  keep_signed_in: boolean;
  device_id: string;
}

export type OtpVerifyResponse = Record<string, unknown>;

export interface AuthSession {
  id: string;
  created_at?: string;
  last_used_at?: string | null;
  current?: boolean;
}

export interface AuthSessionsResponse {
  sessions: AuthSession[];
}

const OTP_OPTIONS = { maxRetries: 0 } as const;

export async function requestOtp(body: OtpRequest): Promise<OtpRequestResponse> {
  return api.post<OtpRequestResponse>('/v1/auth/citizen/otp/request', body, OTP_OPTIONS);
}

export async function verifyOtp(body: OtpVerifyRequest): Promise<OtpVerifyResponse> {
  return api.post<OtpVerifyResponse>('/v1/auth/citizen/otp/verify', body, OTP_OPTIONS);
}

export async function fetchMe(): Promise<AuthUser> {
  return api.get<AuthUser>('/v1/auth/me');
}

export async function logout(): Promise<void> {
  await api.post('/v1/auth/logout', undefined, OTP_OPTIONS);
}

export async function listSessions(): Promise<AuthSessionsResponse> {
  return api.get<AuthSessionsResponse>('/v1/auth/sessions');
}

export async function revokeSession(sessionId: string): Promise<void> {
  // UNVERIFIED: DELETE on the collection with the session id in the body.
  await api.request('/v1/auth/sessions', {
    method: 'DELETE',
    body: { session_id: sessionId },
    maxRetries: 0,
  });
}

export class RoleNotAllowedError extends Error {
  constructor() {
    super('Only citizen accounts can use this app.');
    this.name = 'RoleNotAllowedError';
  }
}
