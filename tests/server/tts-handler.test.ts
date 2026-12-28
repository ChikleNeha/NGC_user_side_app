import { readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SARVAM_TTS_MODEL,
  DEFAULT_SARVAM_TTS_SPEAKER,
  MAX_TTS_TEXT_LENGTH,
  SARVAM_TTS_URL,
  TTS_PER_MINUTE,
  createTtsHandler,
  type TtsEnv,
} from '../../server/tts-handler';

const MP3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00]);
const APP_ORIGIN = 'http://localhost:5173';
const COOKIE = 'cc_session=session-value';

const baseEnv: TtsEnv = {
  SARVAM_API_KEY: 'test-sarvam-key',
  SARVAM_TTS_MODEL: 'bulbul:v3',
  SARVAM_TTS_SPEAKER: 'priya',
  TTS_DAILY_CHAR_CAP: '10000',
  API_INTERNAL_URL: 'http://backend.test',
  APP_ORIGIN,
};

function createRes() {
  let status = 200;
  const headers: Record<string, unknown> = {};
  const chunks: Buffer[] = [];
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  let headersSent = false;
  const res = {
    get headersSent() {
      return headersSent;
    },
    writeHead(code: number, extra?: Record<string, unknown>) {
      status = code;
      if (extra) Object.assign(headers, extra);
      headersSent = true;
      return res;
    },
    end(chunk?: unknown) {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      resolveDone();
      return res;
    },
  } as unknown as ServerResponse;
  const body = () => Buffer.concat(chunks);
  return {
    res,
    done,
    result: () => ({
      status,
      headers,
      body: body(),
      json: () => JSON.parse(body().toString('utf8')) as Record<string, unknown>,
      text: () => body().toString('utf8'),
    }),
  };
}

function createReq(options: {
  method?: string;
  url?: string;
  headers?: Record<string, string | undefined>;
  body?: unknown;
}): IncomingMessage {
  const body = options.body === undefined ? { text: 'Hello there', language: 'en' } : options.body;
  const rawBody = typeof body === 'string' ? body : JSON.stringify(body);
  const req = Readable.from(
    rawBody ? [Buffer.from(rawBody, 'utf8')] : [],
  ) as unknown as IncomingMessage;
  req.method = options.method ?? 'POST';
  req.url = options.url ?? '/api/tts';
  req.headers = {
    host: 'localhost:5173',
    origin: APP_ORIGIN,
    'content-type': 'application/json',
    cookie: COOKIE,
    ...(options.headers ?? {}),
  } as IncomingMessage['headers'];
  return req;
}

interface UpstreamOptions {
  role?: string;
  authStatus?: number;
  tts?: (init: RequestInit) => Response | Promise<Response>;
}

function createUpstream(options: UpstreamOptions = {}) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === 'http://backend.test/v1/auth/me') {
      return new Response(JSON.stringify({ id: 'citizen-1', role: options.role ?? 'citizen' }), {
        status: options.authStatus ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === SARVAM_TTS_URL) {
      if (options.tts) return options.tts(init ?? {});
      return new Response(
        JSON.stringify({ request_id: 'req-1', audios: [MP3.toString('base64')] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    throw new Error(`unexpected fetch: ${url}`);
  }) as unknown as typeof fetch;
  return {
    fetchImpl,
    calls,
    ttsCalls: () => calls.filter((call) => call.url === SARVAM_TTS_URL),
    authCalls: () => calls.filter((call) => call.url.endsWith('/v1/auth/me')),
  };
}

async function send(
  options: {
    handler?: ReturnType<typeof createTtsHandler>;
    env?: TtsEnv;
    upstream?: ReturnType<typeof createUpstream>;
    now?: () => number;
    upstreamTimeoutMs?: number;
    authTimeoutMs?: number;
    perMinuteLimit?: number;
    dailyCharCap?: number;
  },
  req: IncomingMessage,
) {
  const upstream = options.upstream ?? createUpstream();
  const handler =
    options.handler ??
    createTtsHandler({
      env: options.env ?? baseEnv,
      fetchImpl: upstream.fetchImpl,
      ...(options.now ? { now: options.now } : {}),
      ...(options.upstreamTimeoutMs !== undefined
        ? { upstreamTimeoutMs: options.upstreamTimeoutMs }
        : {}),
      ...(options.authTimeoutMs !== undefined ? { authTimeoutMs: options.authTimeoutMs } : {}),
      ...(options.perMinuteLimit !== undefined ? { perMinuteLimit: options.perMinuteLimit } : {}),
      ...(options.dailyCharCap !== undefined ? { dailyCharCap: options.dailyCharCap } : {}),
    });
  const response = createRes();
  handler(req, response.res);
  await response.done;
  return { ...response.result(), upstream };
}

describe('POST /api/tts handler: request checks', () => {
  it('rejects other methods and paths', async () => {
    const upstream = createUpstream();
    const get = await send({ upstream }, createReq({ method: 'GET', body: undefined }));
    expect(get.status).toBe(405);
    expect(get.headers.Allow).toBe('POST');

    const other = await send({ upstream }, createReq({ url: '/api/other' }));
    expect(other.status).toBe(404);
    expect(upstream.calls).toHaveLength(0);
  });

  it('accepts the same origin and rejects another origin', async () => {
    const ok = await send({}, createReq({}));
    expect(ok.status).toBe(200);

    const evil = await send({}, createReq({ headers: { origin: 'http://evil.test' } }));
    expect(evil.status).toBe(403);
    expect(evil.json().code).toBe('FORBIDDEN');

    const configured = await send(
      { env: { ...baseEnv, APP_ORIGIN: 'https://app.example.org' } },
      createReq({ headers: { origin: 'https://app.example.org', host: 'internal:5173' } }),
    );
    expect(configured.status).toBe(200);
  });

  it('blocks cross-site requests that omit Origin', async () => {
    const crossSite = await send(
      {},
      createReq({ headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } }),
    );
    expect(crossSite.status).toBe(403);

    const sameSite = await send(
      {},
      createReq({ headers: { origin: undefined, 'sec-fetch-site': 'same-origin' } }),
    );
    expect(sameSite.status).toBe(200);
  });

  it('requires JSON and a valid body', async () => {
    const wrongType = await send({}, createReq({ headers: { 'content-type': 'text/plain' } }));
    expect(wrongType.status).toBe(415);

    const malformed = await send({}, createReq({ body: '{not json' }));
    expect(malformed.status).toBe(422);
    expect(malformed.json().code).toBe('VALIDATION_ERROR');

    for (const body of [
      null,
      [],
      {},
      { text: '', language: 'en' },
      { text: '   ', language: 'en' },
      { text: 'x'.repeat(MAX_TTS_TEXT_LENGTH + 1), language: 'en' },
      { text: 'hello', language: 'ta' },
      { text: 5, language: 'en' },
    ]) {
      const result = await send({}, createReq({ body }));
      expect(result.status).toBe(422);
    }
  });

  it('accepts text of exactly 2500 characters', async () => {
    const text = 'x'.repeat(MAX_TTS_TEXT_LENGTH);
    const result = await send(
      { env: { ...baseEnv, TTS_DAILY_CHAR_CAP: '5000' } },
      createReq({ body: { text, language: 'en' } }),
    );
    expect(result.status).toBe(200);
  });

  it('rejects oversized request bodies before parsing', async () => {
    const huge = JSON.stringify({ text: 'x'.repeat(20_000), language: 'en' });
    const result = await send({}, createReq({ body: huge }));
    expect(result.status).toBe(413);
  });
});

describe('POST /api/tts handler: caller checks', () => {
  it('requires a session cookie', async () => {
    const upstream = createUpstream();
    const result = await send({ upstream }, createReq({ headers: { cookie: undefined } }));
    expect(result.status).toBe(401);
    expect(upstream.calls).toHaveLength(0);
  });

  it('forwards the cookie to /v1/auth/me and rejects signed-out callers', async () => {
    const upstream = createUpstream({ authStatus: 401 });
    const result = await send({ upstream }, createReq({}));
    expect(result.status).toBe(401);
    expect(upstream.authCalls()).toHaveLength(1);
    expect(upstream.authCalls()[0]!.init?.headers).toMatchObject({ cookie: COOKIE });
    expect(upstream.ttsCalls()).toHaveLength(0);
  });

  it('rejects non-citizen roles and does not reach Sarvam', async () => {
    for (const role of ['staff', 'admin', 'moderator']) {
      const upstream = createUpstream({ role });
      const result = await send({ upstream }, createReq({}));
      expect(result.status).toBe(403);
      expect(result.json().code).toBe('FORBIDDEN');
      expect(upstream.ttsCalls()).toHaveLength(0);
    }
  });

  it('returns 503 when the sign-in check is unreachable or misconfigured', async () => {
    const noBackend = await send({ env: { ...baseEnv, API_INTERNAL_URL: '' } }, createReq({}));
    expect(noBackend.status).toBe(503);

    const throwing = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const response = createRes();
    createTtsHandler({ env: baseEnv, fetchImpl: throwing })(createReq({}), response.res);
    await response.done;
    expect(response.result().status).toBe(503);
  });

  it('returns 503 when SARVAM_API_KEY is missing', async () => {
    const upstream = createUpstream();
    const result = await send(
      { upstream, env: { ...baseEnv, SARVAM_API_KEY: '  ' } },
      createReq({}),
    );
    expect(result.status).toBe(503);
    expect(result.json().code).toBe('TTS_NOT_CONFIGURED');
    expect(upstream.ttsCalls()).toHaveLength(0);
  });
});

describe('POST /api/tts handler: Sarvam call', () => {
  it('sends the documented Sarvam request and returns decoded mp3', async () => {
    const upstream = createUpstream();
    const result = await send(
      { upstream },
      createReq({ body: { text: 'नमस्कार, ही माझी तक्रार आहे.', language: 'mr' } }),
    );

    expect(result.status).toBe(200);
    expect(result.headers['Content-Type']).toBe('audio/mpeg');
    expect(result.headers['Cache-Control']).toBe('no-store');
    expect(result.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(result.body.equals(MP3)).toBe(true);

    const [call] = upstream.ttsCalls();
    expect(call).toBeDefined();
    const headers = call!.init?.headers as Record<string, string>;
    expect(headers['api-subscription-key']).toBe('test-sarvam-key');
    expect(headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(call!.init?.body))).toEqual({
      text: 'नमस्कार, ही माझी तक्रार आहे.',
      language_code: 'mr-IN',
      model: DEFAULT_SARVAM_TTS_MODEL,
      speaker: DEFAULT_SARVAM_TTS_SPEAKER,
      output_audio_codec: 'mp3',
    });
  });

  it.each([
    ['en', 'en-IN'],
    ['mr', 'mr-IN'],
    ['hi', 'hi-IN'],
  ] as const)('maps language %s to %s', async (language, code) => {
    const upstream = createUpstream();
    const result = await send({ upstream }, createReq({ body: { text: 'Hello', language } }));
    expect(result.status).toBe(200);
    const body = JSON.parse(String(upstream.ttsCalls()[0]!.init?.body)) as Record<string, unknown>;
    expect(body.language_code).toBe(code);
  });

  it('uses SARVAM_TTS_MODEL and SARVAM_TTS_SPEAKER from the environment', async () => {
    const upstream = createUpstream();
    const result = await send(
      {
        upstream,
        env: {
          ...baseEnv,
          SARVAM_TTS_MODEL: 'bulbul:v3',
          SARVAM_TTS_SPEAKER: 'shreya',
        },
      },
      createReq({}),
    );
    expect(result.status).toBe(200);
    const body = JSON.parse(String(upstream.ttsCalls()[0]!.init?.body)) as Record<string, unknown>;
    expect(body.model).toBe('bulbul:v3');
    expect(body.speaker).toBe('shreya');
  });

  it.each([402, 403, 429])('propagates upstream %i so the client can fall back', async (status) => {
    const upstream = createUpstream({
      tts: () => new Response('{"error":"nope"}', { status, headers: { 'retry-after': '7' } }),
    });
    const result = await send({ upstream }, createReq({}));
    expect(result.status).toBe(status);
    expect(result.json().code).toBe(
      status === 402 ? 'TTS_PAYMENT_REQUIRED' : status === 403 ? 'FORBIDDEN' : 'RATE_LIMITED',
    );
    // The upstream body is never relayed.
    expect(result.text()).not.toContain('nope');
    if (status === 429) expect(result.headers['Retry-After']).toBe('7');
    else expect(result.headers['Retry-After']).toBeUndefined();
  });

  it.each([400, 404, 422, 500, 502, 503])('maps upstream %i to 502', async (status) => {
    const upstream = createUpstream({ tts: () => new Response('oops', { status }) });
    const result = await send({ upstream }, createReq({}));
    expect(result.status).toBe(502);
    expect(result.json().code).toBe('TTS_UPSTREAM_ERROR');
  });

  it('maps malformed or empty Sarvam responses to 502', async () => {
    for (const payload of [{}, { audios: [] }, { audios: [''] }, { audios: 'not-a-list' }]) {
      const upstream = createUpstream({
        tts: () => new Response(JSON.stringify(payload), { status: 200 }),
      });
      const result = await send({ upstream }, createReq({}));
      expect(result.status).toBe(502);
    }
    const notJson = createUpstream({ tts: () => new Response('not json', { status: 200 }) });
    expect((await send({ upstream: notJson }, createReq({}))).status).toBe(502);
  });

  it('times out a slow Sarvam call with 504', async () => {
    const upstream = createUpstream({
      tts: (init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    });
    const result = await send({ upstream, upstreamTimeoutMs: 15 }, createReq({}));
    expect(result.status).toBe(504);
    expect(result.json().code).toBe('TTS_TIMEOUT');
  });

  it('maps a network failure talking to Sarvam to 502', async () => {
    const upstream = createUpstream({
      tts: () => {
        throw new TypeError('fetch failed');
      },
    });
    const result = await send({ upstream }, createReq({}));
    expect(result.status).toBe(502);
  });
});

describe('POST /api/tts handler: limits', () => {
  it(`allows ${TTS_PER_MINUTE} requests per minute per session, then answers 429`, async () => {
    const upstream = createUpstream();
    const handler = createTtsHandler({
      env: baseEnv,
      fetchImpl: upstream.fetchImpl,
      now: () => 1_000_000,
    });

    for (let index = 0; index < TTS_PER_MINUTE; index += 1) {
      const result = await send({ handler }, createReq({}));
      expect(result.status).toBe(200);
    }
    const blocked = await send({ handler }, createReq({}));
    expect(blocked.status).toBe(429);
    expect(blocked.json().code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['Retry-After'])).toBeGreaterThanOrEqual(1);
    expect(upstream.ttsCalls()).toHaveLength(TTS_PER_MINUTE);

    // A different session cookie has its own bucket.
    const otherSession = await send(
      { handler },
      createReq({ headers: { cookie: 'cc_session=other' } }),
    );
    expect(otherSession.status).toBe(200);
  });

  it('lets requests through again after the minute window slides', async () => {
    let now = 1_000_000;
    const upstream = createUpstream();
    const handler = createTtsHandler({
      env: baseEnv,
      fetchImpl: upstream.fetchImpl,
      now: () => now,
      perMinuteLimit: 2,
    });

    await send({ handler }, createReq({}));
    await send({ handler }, createReq({}));
    expect((await send({ handler }, createReq({}))).status).toBe(429);

    now += 60_000;
    expect((await send({ handler }, createReq({}))).status).toBe(200);
  });

  it('enforces the daily character cap per session and resets at UTC midnight', async () => {
    let now = Date.UTC(2026, 11, 28, 10, 0, 0);
    const upstream = createUpstream();
    const handler = createTtsHandler({
      env: { ...baseEnv, TTS_DAILY_CHAR_CAP: '10' },
      fetchImpl: upstream.fetchImpl,
      now: () => now,
    });

    const first = await send({ handler }, createReq({ body: { text: '123456', language: 'en' } }));
    expect(first.status).toBe(200);

    const second = await send({ handler }, createReq({ body: { text: '12345', language: 'en' } }));
    expect(second.status).toBe(429);
    expect(second.json().code).toBe('RATE_LIMITED');
    expect(Number(second.headers['Retry-After'])).toBeGreaterThan(0);

    // Exactly fits the remaining budget.
    const fits = await send({ handler }, createReq({ body: { text: '1234', language: 'en' } }));
    expect(fits.status).toBe(200);

    now = Date.UTC(2026, 11, 29, 0, 0, 1);
    const nextDay = await send(
      { handler },
      createReq({ body: { text: '123456', language: 'en' } }),
    );
    expect(nextDay.status).toBe(200);
  });

  it('does not count rejected requests against the limits', async () => {
    const upstream = createUpstream();
    const handler = createTtsHandler({
      env: { ...baseEnv, TTS_DAILY_CHAR_CAP: '4' },
      fetchImpl: upstream.fetchImpl,
      perMinuteLimit: 1,
    });
    // Rejected before the limiter: empty text and an unknown language.
    expect(
      (await send({ handler }, createReq({ body: { text: '', language: 'en' } }))).status,
    ).toBe(422);
    expect(
      (await send({ handler }, createReq({ body: { text: 'Hi', language: 'ta' } }))).status,
    ).toBe(422);
    // The first valid request still fits both the minute bucket and the daily cap.
    expect(
      (await send({ handler }, createReq({ body: { text: 'Hi', language: 'en' } }))).status,
    ).toBe(200);
    expect(
      (await send({ handler }, createReq({ body: { text: 'Hi', language: 'en' } }))).status,
    ).toBe(429);
  });

  it('falls back to the default daily cap when the env value is not a positive integer', async () => {
    const upstream = createUpstream();
    const handler = createTtsHandler({
      env: { ...baseEnv, TTS_DAILY_CHAR_CAP: 'lots' },
      fetchImpl: upstream.fetchImpl,
    });
    expect((await send({ handler }, createReq({}))).status).toBe(200);
  });
});

describe('POST /api/tts handler: privacy', () => {
  it('never logs text, audio, cookies or the API key, on success or failure', async () => {
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'info').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
    ];
    const secretText = 'My private complaint about the tap at home';
    const ok = createUpstream();
    expect(
      (await send({ upstream: ok }, createReq({ body: { text: secretText, language: 'en' } })))
        .status,
    ).toBe(200);

    const failing = createUpstream({ tts: () => new Response('bad', { status: 500 }) });
    expect(
      (await send({ upstream: failing }, createReq({ body: { text: secretText, language: 'en' } })))
        .status,
    ).toBe(502);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('keeps the Sarvam key and endpoint out of client source files', () => {
    const srcRoot = resolve(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|mjs|json|css|html)$/.test(entry)) files.push(full);
      }
    };
    walk(srcRoot);
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((file) =>
      /SARVAM_|api-subscription-key|api\.sarvam\.ai/i.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
