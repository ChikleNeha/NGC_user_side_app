import { HttpResponse, http } from 'msw';
import {
  assistantHandlers,
  resetAssistantMock,
  seedMockComplaint,
  setMockAuthCheck,
  type SeedComplaintInput,
} from './assistant';

export { seedMockComplaint };
export type { SeedComplaintInput };

/**
 * Development-only mock handlers. Feature phases add handlers here as endpoints are needed.
 * Nothing in this folder may be imported by production code paths; see src/main.tsx.
 *
 * The mock keeps sessions in memory and treats the newest successful verification as the
 * browser's HttpOnly cookie. No token is ever written to app storage. For the demo, any
 * six-digit code is accepted so no SMS provider is needed; the real backend still checks.
 */

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_CHALLENGES_PER_HOUR = 5;
const TRACE = 'mock-trace';

interface MockChallenge {
  id: string;
  phone: string;
  purpose: string;
  consumed: boolean;
  createdAt: number;
  expiresAt: number;
}

interface MockSession {
  id: string;
  created_at: string;
}

const mock = {
  challenges: new Map<string, MockChallenge>(),
  requests: [] as Array<{ phone: string; at: number }>,
  sessions: [] as MockSession[],
  currentSessionId: null as string | null,
  phone: null as string | null,
  language: 'en',
  discreetMessages: true,
  seededOtherSession: false,
  sequence: 0,
  dataRequests: [] as Array<{ id: string; type: string; createdAt: number }>,
};

// Assistant mock handlers check the same in-memory session as the auth handlers below.
setMockAuthCheck(() => mock.currentSessionId !== null);

/** Test helper: clears conversations, sessions and rate-limit history between cases. */
export function resetMockBackend(): void {
  mock.challenges.clear();
  mock.requests = [];
  mock.sessions = [];
  mock.currentSessionId = null;
  mock.phone = null;
  mock.language = 'en';
  mock.discreetMessages = true;
  mock.seededOtherSession = false;
  mock.sequence = 0;
  mock.dataRequests = [];
  resetAssistantMock();
}

function problem(
  status: number,
  code: string,
  title: string,
  detail: string,
  traceId: string,
  extra: Record<string, unknown> = {},
  retryAfterSeconds?: number,
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/problem+json',
    'X-Trace-Id': traceId,
  };
  if (retryAfterSeconds !== undefined) headers['Retry-After'] = String(retryAfterSeconds);
  return HttpResponse.json(
    {
      type: 'about:blank',
      title,
      status,
      detail,
      code,
      trace_id: traceId,
      ...extra,
    },
    { status, headers },
  );
}

function traceId(kind: string): string {
  mock.sequence += 1;
  return `${TRACE}-${kind}-${mock.sequence}`;
}

function unauthenticated(kind: string) {
  return problem(
    401,
    'UNAUTHENTICATED',
    'Authentication required',
    'No active session. Sign in to continue.',
    traceId(kind),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isIndianPhone(value: unknown): value is string {
  return typeof value === 'string' && /^\+91[6-9]\d{9}$/.test(value);
}

function newId(prefix: string): string {
  mock.sequence += 1;
  return `${prefix}_${mock.sequence}_${Date.now().toString(36)}`;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

export const handlers = [
  // Signed-out baseline: the real backend returns RFC 9457 problem details for no session.
  http.get('*/v1/auth/me', () => {
    if (!mock.currentSessionId) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        'mock-trace-auth-me',
      );
    }
    return HttpResponse.json({
      id: 'citizen-1',
      role: 'citizen',
      phone: mock.phone,
      language: mock.language,
      discreet_messages: mock.discreetMessages,
    });
  }),

  http.post('*/v1/auth/citizen/otp/request', async ({ request }) => {
    const body = await readJson(request);
    if (
      !body ||
      !isIndianPhone(body.phone) ||
      !['signin', 'file', 'track'].includes(String(body.purpose))
    ) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'A valid +91 mobile number and purpose are required.',
        traceId('otp-request-validation'),
      );
    }

    const now = Date.now();
    const phone = body.phone;

    // The response is identical for known and new numbers, so numbers cannot be enumerated.
    const latest = [...mock.challenges.values()]
      .filter((challenge) => challenge.phone === phone)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (latest && now - latest.createdAt < RESEND_COOLDOWN_MS) {
      const wait = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - latest.createdAt)) / 1000));
      return problem(
        429,
        'RATE_LIMITED',
        'Too many requests',
        'Please wait before asking for another code.',
        traceId('otp-cooldown'),
        {},
        wait,
      );
    }

    const recent = mock.requests.filter(
      (entry) => entry.phone === phone && now - entry.at < HOUR_MS,
    );
    if (recent.length >= MAX_CHALLENGES_PER_HOUR) {
      const oldest = recent[0]?.at ?? now;
      const wait = Math.max(1, Math.ceil((HOUR_MS - (now - oldest)) / 1000));
      return problem(
        429,
        'RATE_LIMITED',
        'Too many requests',
        'Too many codes were requested for this number. Try again later.',
        traceId('otp-hourly'),
        {},
        wait,
      );
    }

    const challenge: MockChallenge = {
      id: newId('challenge'),
      phone,
      purpose: String(body.purpose),
      consumed: false,
      createdAt: now,
      expiresAt: now + OTP_TTL_MS,
    };
    mock.challenges.set(challenge.id, challenge);
    mock.requests.push({ phone, at: now });

    return HttpResponse.json({
      challenge_id: challenge.id,
      expires_in_seconds: OTP_TTL_MS / 1000,
      resend_after_seconds: RESEND_COOLDOWN_MS / 1000,
    });
  }),

  http.post('*/v1/auth/citizen/otp/verify', async ({ request }) => {
    const body = await readJson(request);
    if (
      !body ||
      typeof body.challenge_id !== 'string' ||
      typeof body.code !== 'string' ||
      typeof body.keep_signed_in !== 'boolean' ||
      typeof body.device_id !== 'string' ||
      body.device_id.length === 0
    ) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'challenge_id, code, keep_signed_in and device_id are required.',
        traceId('otp-verify-validation'),
      );
    }

    const challenge = mock.challenges.get(body.challenge_id);
    if (!challenge || challenge.consumed) {
      return problem(
        400,
        'OTP_INVALID',
        'Code not accepted',
        'That code is not right. Check it and try again.',
        traceId('otp-unknown'),
      );
    }
    if (Date.now() > challenge.expiresAt) {
      return problem(
        400,
        'OTP_EXPIRED',
        'Code expired',
        'This code has expired. Send a new code.',
        traceId('otp-expired'),
      );
    }
    // Demo convenience: any six-digit code from the form signs in. Production verifies the
    // real code with the backend (which can still reject, expire or lock it).
    if (!/^\d{6}$/.test(body.code)) {
      return problem(
        400,
        'OTP_INVALID',
        'Code not accepted',
        'That code is not right. Check it and try again.',
        traceId('otp-invalid'),
      );
    }

    challenge.consumed = true;
    const now = Date.now();

    if (!mock.seededOtherSession) {
      mock.seededOtherSession = true;
      mock.sessions.push({
        id: 'session_other_device',
        created_at: new Date(now - 26 * HOUR_MS).toISOString(),
      });
    }
    mock.sessions = mock.sessions.filter((session) => session.id !== mock.currentSessionId);
    const session: MockSession = { id: newId('session'), created_at: new Date(now).toISOString() };
    mock.sessions.push(session);
    mock.currentSessionId = session.id;
    mock.phone = challenge.phone;

    return HttpResponse.json({ verified: true });
  }),

  http.post('*/v1/auth/logout', () => {
    if (mock.currentSessionId) {
      mock.sessions = mock.sessions.filter((session) => session.id !== mock.currentSessionId);
      mock.currentSessionId = null;
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('*/v1/auth/sessions', () => {
    if (!mock.currentSessionId) return unauthenticated('sessions-list');
    return HttpResponse.json({
      sessions: mock.sessions.map((session) => ({
        ...session,
        current: session.id === mock.currentSessionId,
      })),
    });
  }),

  http.delete('*/v1/auth/sessions', async ({ request }) => {
    if (!mock.currentSessionId) return unauthenticated('sessions-revoke');
    const body = await readJson(request);
    if (!body || typeof body.session_id !== 'string') {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'session_id is required.',
        traceId('sessions-revoke-validation'),
      );
    }
    mock.sessions = mock.sessions.filter((session) => session.id !== body.session_id);
    if (body.session_id === mock.currentSessionId) mock.currentSessionId = null;
    return new HttpResponse(null, { status: 204 });
  }),

  http.patch('*/v1/me/preferences', async ({ request }) => {
    if (!mock.currentSessionId) return unauthenticated('preferences');
    const body = await readJson(request);
    if (!body || (body.language === undefined && body.discreet_messages === undefined)) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'Send language or discreet_messages.',
        traceId('preferences-validation'),
      );
    }
    if (body.language !== undefined) {
      if (!['en', 'mr', 'hi'].includes(String(body.language))) {
        return problem(
          422,
          'VALIDATION_ERROR',
          'Check the request',
          'language must be en, mr or hi.',
          traceId('preferences-language'),
        );
      }
      mock.language = String(body.language);
    }
    if (body.discreet_messages !== undefined) {
      if (typeof body.discreet_messages !== 'boolean') {
        return problem(
          422,
          'VALIDATION_ERROR',
          'Check the request',
          'discreet_messages must be true or false.',
          traceId('preferences-discreet'),
        );
      }
      mock.discreetMessages = body.discreet_messages;
    }
    return HttpResponse.json({
      language: mock.language,
      discreet_messages: mock.discreetMessages,
    });
  }),

  http.post('*/v1/me/data_requests', async ({ request }) => {
    if (!mock.currentSessionId) return unauthenticated('data-request');
    const body = await readJson(request);
    if (!body || !['access', 'correction', 'deletion'].includes(String(body.type))) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'type must be access, correction or deletion.',
        traceId('data-request-validation'),
      );
    }
    const record = { id: newId('data_request'), type: String(body.type), createdAt: Date.now() };
    mock.dataRequests.push(record);
    return HttpResponse.json(
      {
        id: record.id,
        type: record.type,
        status: 'received',
        created_at: new Date(record.createdAt).toISOString(),
      },
      { status: 201 },
    );
  }),

  ...assistantHandlers,

  // Mock TTS proxy. Only reached when VITE_TTS_PROVIDER=prod with mocks on (dev uses the
  // browser voice instead). The payload is not real audio, so playback fails and the client
  // silently falls back to the browser voice, exactly as it does for a broken proxy response.
  http.post('*/api/tts', async ({ request }) => {
    if (!mock.currentSessionId) return unauthenticated('tts');
    const body = await readJson(request);
    if (
      !body ||
      typeof body.text !== 'string' ||
      body.text.length < 1 ||
      body.text.length > 2500 ||
      !['en', 'mr', 'hi'].includes(String(body.language))
    ) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'Send text (1 to 2500 characters) and language.',
        traceId('tts-validation'),
      );
    }
    return new HttpResponse(new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00]), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
    });
  }),

  http.get('*/healthz', () => HttpResponse.json({ status: 'ok' })),
];
