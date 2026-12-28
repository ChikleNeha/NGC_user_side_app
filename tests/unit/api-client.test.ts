import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  CSRF_COOKIE_NAME,
  createApiClient,
  parseRetryAfter,
  readCookie,
  readCsrfCookie,
  type ApiClientOptions,
} from '@/lib/api/client';
import { errorMessageKey } from '@/lib/api/error-messages';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function problemResponse(
  status: number,
  problem: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(problem), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  });
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

interface Harness {
  fetchMock: FetchMock;
  sleep: ReturnType<typeof vi.fn<(ms: number) => Promise<void>>>;
  client: ReturnType<typeof createApiClient>;
  calls: Array<{ url: string; init: RequestInit; headers: Headers }>;
}

function makeClient(overrides: Partial<ApiClientOptions> = {}, responder?: FetchMock): Harness {
  const calls: Harness['calls'] = [];
  const answer =
    responder ?? (vi.fn(async () => jsonResponse({ ok: true })) as unknown as FetchMock);

  const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      init: init ?? {},
      headers: new Headers(init?.headers),
    });
    return answer(input, init);
  }) as unknown as FetchMock;

  const sleep = vi.fn(async (_ms: number) => {});
  const client = createApiClient({
    baseUrl: 'https://api.example.test/',
    fetchImpl: fetchSpy,
    getLanguage: () => 'mr',
    getCsrfToken: () => 'csrf-token-123',
    sleep,
    random: () => 1,
    ...overrides,
  });

  return { fetchMock: fetchSpy, sleep, client, calls };
}

afterEach(() => {
  document.cookie = `${CSRF_COOKIE_NAME}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
});

describe('API client request basics', () => {
  it('sends credentials include, Accept-Language and the base URL on reads without CSRF', async () => {
    const { client, calls } = makeClient();
    await expect(client.get('/v1/auth/me')).resolves.toEqual({ ok: true });

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe('https://api.example.test/v1/auth/me');
    expect(call.init.credentials).toBe('include');
    expect(call.headers.get('Accept-Language')).toBe('mr');
    expect(call.headers.get('Accept')).toBe('application/json');
    expect(call.headers.get('X-CSRF-Token')).toBeNull();
    expect(call.headers.get('Idempotency-Key')).toBeNull();
  });

  it('appends query parameters and skips empty values', async () => {
    const { client, calls } = makeClient();
    await client.get('/v1/me/complaints', {
      query: { limit: 20, cursor: undefined, open: true, empty: null },
    });
    expect(calls[0]!.url).toBe('https://api.example.test/v1/me/complaints?limit=20&open=true');
  });

  it('sends X-CSRF-Token on every unsafe method and never on GET', async () => {
    const { client, calls } = makeClient();
    await client.get('/v1/auth/me');
    await client.post('/v1/auth/logout');
    await client.patch('/v1/me/preferences', { language: 'mr' });
    await client.delete('/v1/auth/sessions');

    expect(calls.map((call) => call.headers.get('X-CSRF-Token'))).toEqual([
      null,
      'csrf-token-123',
      'csrf-token-123',
      'csrf-token-123',
    ]);
  });

  it('omits X-CSRF-Token when no token is available', async () => {
    const { client, calls } = makeClient({ getCsrfToken: () => null });
    await client.post('/v1/auth/logout');
    expect(calls[0]!.headers.get('X-CSRF-Token')).toBeNull();
  });

  it('serializes JSON bodies and keeps FormData untouched', async () => {
    const { client, calls } = makeClient();
    await client.post('/v1/auth/citizen/otp/request', { phone: '9999999999' });
    expect(calls[0]!.headers.get('Content-Type')).toBe('application/json');
    expect(calls[0]!.init.body).toBe(JSON.stringify({ phone: '9999999999' }));

    const form = new FormData();
    form.append('file', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
    await client.post('/v1/uploads', form);
    expect(calls[1]!.headers.get('Content-Type')).toBeNull();
    expect(calls[1]!.init.body).toBe(form);
  });

  it('returns undefined for 204 responses', async () => {
    const { client } = makeClient(
      {},
      vi.fn(async () => new Response(null, { status: 204 })) as unknown as FetchMock,
    );
    await expect(client.delete('/v1/auth/sessions')).resolves.toBeUndefined();
  });
});

describe('CSRF cookie helper', () => {
  it('reads the readable cc_csrf double-submit cookie', () => {
    document.cookie = `${CSRF_COOKIE_NAME}=abc%2F123; path=/`;
    expect(readCsrfCookie()).toBe('abc/123');
    expect(readCookie('cc_csrf', 'a=1; cc_csrf=xyz; b=2')).toBe('xyz');
    expect(readCookie('missing', 'a=1')).toBeNull();
  });
});

describe('Idempotency-Key handling', () => {
  it('adds a generated key to state-changing POSTs', async () => {
    const { client, calls } = makeClient();
    await client.post('/v1/assistant/messages', { message: 'hello' });
    const key = calls[0]!.headers.get('Idempotency-Key');
    expect(key).toBeTruthy();
    expect(key!.length).toBeGreaterThanOrEqual(16);
  });

  it('reuses the same key across automatic retries of a POST', async () => {
    let attempt = 0;
    const responder = vi.fn(async () => {
      attempt += 1;
      if (attempt < 3) throw new TypeError('Failed to fetch');
      return jsonResponse({ accepted: true }, 201);
    }) as unknown as FetchMock;

    const { client, calls, sleep } = makeClient({}, responder);
    await expect(
      client.post('/v1/assistant/confirmations/abc', { decision: 'confirm' }),
    ).resolves.toEqual({ accepted: true });

    expect(calls).toHaveLength(3);
    const keys = calls.map((call) => call.headers.get('Idempotency-Key'));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    expect(sleep).toHaveBeenNthCalledWith(1, 200);
    expect(sleep).toHaveBeenNthCalledWith(2, 400);
  });

  it('uses the caller-provided key on every manual retry', async () => {
    const { client, calls } = makeClient();
    await client.post('/v1/intake/sessions', undefined, { idempotencyKey: 'retry-key-1' });
    await client.post('/v1/intake/sessions', undefined, { idempotencyKey: 'retry-key-1' });
    expect(calls.map((call) => call.headers.get('Idempotency-Key'))).toEqual([
      'retry-key-1',
      'retry-key-1',
    ]);
  });

  it('does not retry PATCH or DELETE requests', async () => {
    const responder = vi.fn(async () =>
      jsonResponse({ detail: 'down' }, 503),
    ) as unknown as FetchMock;
    const { client, calls } = makeClient({}, responder);
    await expect(client.patch('/v1/me/preferences', { language: 'hi' })).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(client.delete('/v1/auth/sessions')).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(2);
  });
});

describe('Read retries and backoff', () => {
  it('retries reads up to two times on 5xx and succeeds', async () => {
    const responses = [
      problemResponse(503, { code: 'UPSTREAM_UNAVAILABLE', trace_id: 't-1' }),
      problemResponse(502, { code: 'UPSTREAM_UNAVAILABLE', trace_id: 't-2' }),
      jsonResponse({ items: [] }),
    ];
    const responder = vi.fn(async () => responses.shift()!) as unknown as FetchMock;
    const { client, calls, sleep } = makeClient({}, responder);

    await expect(client.get('/v1/me/complaints')).resolves.toEqual({ items: [] });
    expect(calls).toHaveLength(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 200);
    expect(sleep).toHaveBeenNthCalledWith(2, 400);
  });

  it('stops after two retries and throws the last problem', async () => {
    const responder = vi.fn(async () =>
      problemResponse(500, { code: 'INTERNAL', detail: 'Boom', trace_id: 'trace-500' }),
    ) as unknown as FetchMock;
    const { client, calls, sleep } = makeClient({}, responder);

    const error = await client.get('/v1/me/complaints').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 500, code: 'INTERNAL', traceId: 'trace-500' });
    expect(calls).toHaveLength(3);
    expect((error as ApiError).message).toBe('Boom');
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('does not retry reads on 4xx', async () => {
    const responder = vi.fn(async () =>
      problemResponse(404, { code: 'NOT_FOUND', trace_id: 'trace-404' }),
    ) as unknown as FetchMock;
    const { client, calls, sleep } = makeClient({}, responder);

    await expect(client.get('/v1/complaints/GRV-12345')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(calls).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries network failures on reads and then reports NETWORK', async () => {
    const responder = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as FetchMock;
    const { client, calls } = makeClient({}, responder);

    await expect(client.get('/v1/me/complaints')).rejects.toMatchObject({
      status: null,
      code: 'NETWORK',
    });
    expect(calls).toHaveLength(3);
  });

  it('respects Retry-After on 429', async () => {
    const responses = [
      new Response(JSON.stringify({ code: 'RATE_LIMITED', trace_id: 't-429' }), {
        status: 429,
        headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '2' },
      }),
      jsonResponse({ ok: true }),
    ];
    const responder = vi.fn(async () => responses.shift()!) as unknown as FetchMock;
    const { client, sleep } = makeClient({}, responder);

    await expect(client.get('/v1/me/complaints')).resolves.toEqual({ ok: true });
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('parses Retry-After seconds and HTTP dates', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter('')).toBeUndefined();
    expect(parseRetryAfter('not-a-date')).toBeUndefined();
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(5000);
    expect(parseRetryAfter('Wed, 31 Dec 2025 23:59:55 GMT', now)).toBe(0);
  });

  it('never exceeds two retries even when configured higher', async () => {
    const responder = vi.fn(async () => jsonResponse({}, 503)) as unknown as FetchMock;
    const { client, calls } = makeClient({ maxRetries: 10 }, responder);
    await expect(client.get('/v1/me/complaints')).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(3);
  });
});

describe('RFC 9457 error mapping', () => {
  it('preserves code, trace_id, detail and field errors', async () => {
    const responder = vi.fn(async () =>
      problemResponse(400, {
        type: 'https://constellation.example/problems/validation',
        title: 'Invalid request',
        status: 400,
        detail: 'Phone number is not valid.',
        code: 'VALIDATION_ERROR',
        trace_id: 'trace-validation-1',
        errors: [{ field: 'phone', code: 'INVALID', message: 'Enter a 10 digit number.' }],
      }),
    ) as unknown as FetchMock;
    const { client } = makeClient({}, responder);

    const error = await client
      .post('/v1/auth/citizen/otp/request', { phone: '1' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      traceId: 'trace-validation-1',
      message: 'Phone number is not valid.',
    });
    expect((error as ApiError).fieldErrors).toEqual([
      { field: 'phone', code: 'INVALID', message: 'Enter a 10 digit number.' },
    ]);
    expect(errorMessageKey((error as ApiError).code)).toBe('errors.codes.VALIDATION_ERROR');
  });

  it('falls back to the status code and X-Trace-Id header for non-JSON errors', async () => {
    const responder = vi.fn(
      async () =>
        new Response('<html>Bad gateway</html>', {
          status: 403,
          headers: { 'X-Trace-Id': 'header-trace-9' },
        }),
    ) as unknown as FetchMock;
    const { client } = makeClient({}, responder);

    await expect(client.get('/v1/admin/audit')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      traceId: 'header-trace-9',
    });
  });

  it('keeps unknown backend codes so the UI can fall back to a generic message', async () => {
    const responder = vi.fn(async () =>
      problemResponse(418, { code: 'TEAPOT_API_CODE', trace_id: 'trace-x' }),
    ) as unknown as FetchMock;
    const { client } = makeClient({}, responder);

    const error = (await client
      .get('/v1/me/complaints')
      .catch((caught: unknown) => caught)) as ApiError;
    expect(error.code).toBe('TEAPOT_API_CODE');
    expect(errorMessageKey(error.code)).toBe('errors.codes.UNKNOWN');
    expect(errorMessageKey('NOT_FOUND')).toBe('errors.codes.NOT_FOUND');
    expect(errorMessageKey(undefined)).toBe('errors.codes.UNKNOWN');
  });

  it('prefers the problem trace_id over the response header', async () => {
    const responder = vi.fn(async () =>
      problemResponse(
        409,
        { code: 'CONFLICT', trace_id: 'body-trace' },
        { 'X-Trace-Id': 'header-trace' },
      ),
    ) as unknown as FetchMock;
    const { client } = makeClient({}, responder);
    await expect(client.get('/v1/track/GRV-12345')).rejects.toMatchObject({
      code: 'CONFLICT',
      traceId: 'body-trace',
    });
  });
});

describe('Timeouts and aborts', () => {
  function hangingFetch() {
    return vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    }) as unknown as FetchMock;
  }

  it('times out after 10 seconds by default and maps to TIMEOUT', async () => {
    vi.useFakeTimers();
    const { client } = makeClient({ maxRetries: 0 }, hangingFetch());

    const promise = client.get('/v1/me/complaints');
    const assertion = expect(promise).rejects.toMatchObject({ status: null, code: 'TIMEOUT' });

    await vi.advanceTimersByTimeAsync(9_999);
    let settled = false;
    void promise.catch(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await assertion;
  });

  it('allows 30 seconds for assistant endpoints', async () => {
    vi.useFakeTimers();
    const { client } = makeClient({ maxRetries: 0 }, hangingFetch());

    const promise = client.post('/v1/assistant/messages', { message: 'hi' });
    const assertion = expect(promise).rejects.toMatchObject({ code: 'TIMEOUT' });

    await vi.advanceTimersByTimeAsync(29_999);
    let settled = false;
    void promise.catch(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await assertion;
  });

  it('uses a caller timeout override', async () => {
    vi.useFakeTimers();
    const { client } = makeClient({ maxRetries: 0 }, hangingFetch());

    const promise = client.get('/v1/me/complaints', { timeoutMs: 50 });
    const assertion = expect(promise).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(50);
    await assertion;
  });

  it('rejects with AbortError without retrying when the caller aborts', async () => {
    const controller = new AbortController();
    const { client, calls, sleep } = makeClient({}, hangingFetch());

    const promise = client.get('/v1/me/complaints', { signal: controller.signal });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();

    await assertion;
    expect(calls).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
