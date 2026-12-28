import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * TTS proxy: `POST /api/tts` -> Sarvam `POST https://api.sarvam.ai/text-to-speech`.
 *
 * Plain Node (req, res) handler with no Vite or framework imports. It is mounted by the Vite
 * dev middleware in vite.config.ts and can be served by any Node host (the production host is
 * chosen in Phase 7). Server-only environment:
 *   SARVAM_API_KEY, SARVAM_TTS_MODEL, SARVAM_TTS_SPEAKER, TTS_DAILY_CHAR_CAP,
 *   API_INTERNAL_URL, APP_ORIGIN.
 *
 * The handler never logs text, audio, cookies or the API key.
 */

export type TtsLanguage = 'en' | 'mr' | 'hi';
export const TTS_LANGUAGES: readonly TtsLanguage[] = ['en', 'mr', 'hi'];

export const TTS_PATH = '/api/tts';
export const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
export const MAX_TTS_TEXT_LENGTH = 2500;
export const TTS_PER_MINUTE = 20;
export const DEFAULT_TTS_DAILY_CHAR_CAP = 20_000;
export const DEFAULT_SARVAM_TTS_MODEL = 'bulbul:v3';
export const DEFAULT_SARVAM_TTS_SPEAKER = 'priya';
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;
export const DEFAULT_AUTH_TIMEOUT_MS = 5_000;
export const MAX_TTS_BODY_BYTES = 16 * 1024;

const SARVAM_LANGUAGE_CODE: Record<TtsLanguage, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  hi: 'hi-IN',
};

/** Statuses from Sarvam that make the client stay on the browser voice for 5 minutes. */
const PROPAGATED_UPSTREAM_STATUSES: ReadonlySet<number> = new Set([402, 403, 429]);

export interface TtsEnv {
  SARVAM_API_KEY?: string | undefined;
  SARVAM_TTS_MODEL?: string | undefined;
  SARVAM_TTS_SPEAKER?: string | undefined;
  TTS_DAILY_CHAR_CAP?: string | undefined;
  API_INTERNAL_URL?: string | undefined;
  APP_ORIGIN?: string | undefined;
}

export interface TtsRateDecision {
  allowed: boolean;
  retryAfterSeconds?: number;
  reason?: 'minute' | 'daily';
}

export interface TtsRateStore {
  hit(sessionKey: string, now: number, characters: number): TtsRateDecision;
}

export interface TtsRateStoreOptions {
  perMinuteLimit: number;
  dailyCharCap: number;
  windowMs?: number;
}

export interface TtsHandlerOptions {
  env?: TtsEnv;
  fetchImpl?: typeof fetch;
  now?: () => number;
  upstreamTimeoutMs?: number;
  authTimeoutMs?: number;
  perMinuteLimit?: number;
  dailyCharCap?: number;
  store?: TtsRateStore;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number((raw ?? '').trim());
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function nextUtcMidnight(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

/**
 * In-memory limiter. Per process only: a multi-instance deployment needs a shared store or a
 * host limiter in front of the proxy (noted in progress.md).
 */
export function createMemoryTtsRateStore(options: TtsRateStoreOptions): TtsRateStore {
  const windowMs = options.windowMs ?? 60_000;
  const entries = new Map<string, { hits: number[]; day: string; dayChars: number }>();
  let operations = 0;

  const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

  return {
    hit(sessionKey, now, characters) {
      operations += 1;
      if (operations % 500 === 0) {
        for (const [key, entry] of entries) {
          const fresh = entry.hits.filter((at) => now - at < windowMs && at <= now);
          if (fresh.length === 0 && entry.day !== dayOf(now)) entries.delete(key);
        }
      }

      let entry = entries.get(sessionKey);
      if (!entry) {
        entry = { hits: [], day: dayOf(now), dayChars: 0 };
        entries.set(sessionKey, entry);
      }
      const day = dayOf(now);
      if (entry.day !== day) {
        entry.day = day;
        entry.dayChars = 0;
      }
      entry.hits = entry.hits.filter((at) => now - at < windowMs && at <= now);

      if (entry.hits.length >= options.perMinuteLimit) {
        const oldest = entry.hits[0] ?? now;
        return {
          allowed: false,
          reason: 'minute',
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
        };
      }
      if (entry.dayChars + characters > options.dailyCharCap) {
        return {
          allowed: false,
          reason: 'daily',
          retryAfterSeconds: Math.max(1, Math.ceil((nextUtcMidnight(now) - now) / 1000)),
        };
      }

      entry.hits.push(now);
      entry.dayChars += characters;
      return { allowed: true };
    },
  };
}

function sendProblem(
  res: ServerResponse,
  status: number,
  code: string,
  detail: string,
  extraHeaders: Record<string, string> = {},
): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const payload = JSON.stringify({
    type: 'about:blank',
    title: status >= 500 ? 'Text to speech unavailable' : 'Text to speech request failed',
    status,
    code,
    detail,
  });
  res.writeHead(status, {
    'Content-Type': 'application/problem+json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(Buffer.byteLength(payload)),
    ...extraHeaders,
  });
  res.end(payload);
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (value: Buffer | null) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    req.on('data', (chunk: Buffer | string) => {
      if (done) return;
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += buffer.length;
      if (size > maxBytes) {
        finish(null);
        req.resume();
        return;
      }
      chunks.push(buffer);
    });
    req.on('end', () => finish(Buffer.concat(chunks)));
    req.on('error', () => finish(null));
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Same-origin check: the Origin header must name this host or the configured APP_ORIGIN. */
function isAllowedOrigin(req: IncomingMessage, appOrigin: string): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    const site = req.headers['sec-fetch-site'];
    return site === undefined || site === 'same-origin' || site === 'none';
  }
  if (appOrigin && origin === appOrigin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function sessionKeyFor(cookie: string): string {
  return createHash('sha256').update(cookie).digest('hex');
}

function extractAudio(data: unknown): Buffer | null {
  if (!isRecord(data) || !Array.isArray(data.audios)) return null;
  const first: unknown = data.audios[0];
  if (typeof first !== 'string' || first.length === 0) return null;
  const decoded = Buffer.from(first, 'base64');
  return decoded.length > 0 ? decoded : null;
}

function validateBody(raw: unknown): { text: string; language: TtsLanguage } | null {
  if (!isRecord(raw)) return null;
  const { text, language } = raw;
  if (typeof text !== 'string') return null;
  if (text.length < 1 || text.length > MAX_TTS_TEXT_LENGTH) return null;
  if (text.trim().length === 0) return null;
  if (language !== 'en' && language !== 'mr' && language !== 'hi') return null;
  return { text, language };
}

type CallerCheck = 'ok' | 'unauthenticated' | 'forbidden' | 'unavailable';

export function createTtsHandler(
  options: TtsHandlerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => void {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const apiKey = (env.SARVAM_API_KEY ?? '').trim();
  const model = (env.SARVAM_TTS_MODEL ?? '').trim() || DEFAULT_SARVAM_TTS_MODEL;
  const speaker = (env.SARVAM_TTS_SPEAKER ?? '').trim() || DEFAULT_SARVAM_TTS_SPEAKER;
  const apiInternal = (env.API_INTERNAL_URL ?? '').trim().replace(/\/+$/, '');
  const appOrigin = (env.APP_ORIGIN ?? '').trim().replace(/\/+$/, '');
  const perMinuteLimit = options.perMinuteLimit ?? TTS_PER_MINUTE;
  const dailyCharCap =
    options.dailyCharCap ?? parsePositiveInt(env.TTS_DAILY_CHAR_CAP, DEFAULT_TTS_DAILY_CHAR_CAP);
  const upstreamTimeoutMs = options.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const authTimeoutMs = options.authTimeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS;
  const store = options.store ?? createMemoryTtsRateStore({ perMinuteLimit, dailyCharCap });

  async function checkCaller(cookie: string): Promise<CallerCheck> {
    if (!apiInternal) return 'unavailable';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), authTimeoutMs);
    try {
      const response = await fetchImpl(`${apiInternal}/v1/auth/me`, {
        method: 'GET',
        headers: { cookie, accept: 'application/json' },
        signal: controller.signal,
      });
      if (response.status === 401) return 'unauthenticated';
      if (!response.ok) return 'unavailable';
      const data: unknown = await response.json().catch(() => null);
      if (!isRecord(data)) return 'unavailable';
      if (data.role !== 'citizen') return 'forbidden';
      return 'ok';
    } catch {
      return 'unavailable';
    } finally {
      clearTimeout(timer);
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      sendProblem(res, 405, 'METHOD_NOT_ALLOWED', 'Use POST.', { Allow: 'POST' });
      return;
    }

    const path = (req.url ?? '/').split('?')[0];
    if (path !== '/' && path !== TTS_PATH) {
      sendProblem(res, 404, 'NOT_FOUND', 'Not found.');
      return;
    }

    if (!isAllowedOrigin(req, appOrigin)) {
      sendProblem(res, 403, 'FORBIDDEN', 'Requests must come from the app origin.');
      return;
    }

    const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
    if (!contentType.startsWith('application/json')) {
      sendProblem(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Send application/json.');
      return;
    }

    const bodyBuffer = await readBody(req, MAX_TTS_BODY_BYTES);
    if (!bodyBuffer) {
      sendProblem(res, 413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
      return;
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(bodyBuffer.toString('utf8'));
    } catch {
      parsed = null;
    }
    const input = validateBody(parsed);
    if (!input) {
      sendProblem(res, 422, 'VALIDATION_ERROR', 'Send text (1 to 2500 characters) and language.');
      return;
    }

    const cookie = req.headers.cookie;
    if (typeof cookie !== 'string' || cookie.length === 0) {
      sendProblem(res, 401, 'UNAUTHENTICATED', 'Sign in to use spoken replies.');
      return;
    }

    const caller = await checkCaller(cookie);
    if (caller === 'unauthenticated') {
      sendProblem(res, 401, 'UNAUTHENTICATED', 'Sign in to use spoken replies.');
      return;
    }
    if (caller === 'forbidden') {
      sendProblem(res, 403, 'FORBIDDEN', 'Spoken replies are only available to citizen accounts.');
      return;
    }
    if (caller === 'unavailable') {
      sendProblem(res, 503, 'UPSTREAM_UNAVAILABLE', 'Sign-in check is unavailable right now.');
      return;
    }

    if (!apiKey) {
      sendProblem(res, 503, 'TTS_NOT_CONFIGURED', 'Spoken replies are not configured.');
      return;
    }

    const decision = store.hit(sessionKeyFor(cookie), now(), input.text.length);
    if (!decision.allowed) {
      const headers: Record<string, string> = {};
      if (decision.retryAfterSeconds !== undefined) {
        headers['Retry-After'] = String(decision.retryAfterSeconds);
      }
      sendProblem(
        res,
        429,
        'RATE_LIMITED',
        decision.reason === 'daily'
          ? 'The daily limit for spoken replies has been reached.'
          : 'Too many spoken reply requests. Try again shortly.',
        headers,
      );
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), upstreamTimeoutMs);
    try {
      const upstream = await fetchImpl(SARVAM_TTS_URL, {
        method: 'POST',
        headers: {
          'api-subscription-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          text: input.text,
          language_code: SARVAM_LANGUAGE_CODE[input.language],
          model,
          speaker,
          output_audio_codec: 'mp3',
        }),
        signal: controller.signal,
      });

      if (!upstream.ok) {
        // Propagate only the statuses the client reacts to; never relay upstream bodies.
        const status = PROPAGATED_UPSTREAM_STATUSES.has(upstream.status) ? upstream.status : 502;
        const code =
          status === 402
            ? 'TTS_PAYMENT_REQUIRED'
            : status === 429
              ? 'RATE_LIMITED'
              : status === 502
                ? 'TTS_UPSTREAM_ERROR'
                : 'FORBIDDEN';
        const headers: Record<string, string> = {};
        const retryAfter = upstream.headers.get('retry-after');
        if (status === 429 && retryAfter && /^\d+$/.test(retryAfter.trim())) {
          headers['Retry-After'] = retryAfter.trim();
        }
        sendProblem(res, status, code, 'Spoken replies are unavailable right now.', headers);
        return;
      }

      const data: unknown = await upstream.json().catch(() => null);
      const audio = extractAudio(data);
      if (!audio) {
        sendProblem(res, 502, 'TTS_UPSTREAM_ERROR', 'Spoken replies are unavailable right now.');
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audio.length),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(audio);
    } catch {
      sendProblem(
        res,
        controller.signal.aborted ? 504 : 502,
        controller.signal.aborted ? 'TTS_TIMEOUT' : 'TTS_UPSTREAM_ERROR',
        'Spoken replies are unavailable right now.',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return (req, res) => {
    void handle(req, res).catch(() => {
      sendProblem(res, 500, 'INTERNAL', 'Spoken replies are unavailable right now.');
    });
  };
}
