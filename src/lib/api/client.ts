import type { Language } from '@/lib/i18n/language';
import type { FieldError, HttpMethod, ProblemDetails } from './types';

export const CSRF_COOKIE_NAME = 'cc_csrf';
export const CSRF_HEADER = 'X-CSRF-Token';
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const DEFAULT_TIMEOUT_MS = 10_000;
export const ASSISTANT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 2;
/** Hard ceiling so no caller can configure more than two retries. */
export const MAX_RETRIES_CAP = 2;
const BASE_BACKOFF_MS = 200;

const UNSAFE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

export type ApiErrorCode = string;

export interface ApiErrorInit {
  status: number | null;
  code: ApiErrorCode;
  message: string;
  traceId?: string | undefined;
  fieldErrors?: FieldError[] | undefined;
  retryAfterMs?: number | undefined;
  problem?: ProblemDetails | undefined;
}

/** Normalized failure for every API call: HTTP problem details, network failure or timeout. */
export class ApiError extends Error {
  readonly status: number | null;
  readonly code: ApiErrorCode;
  readonly traceId?: string | undefined;
  readonly fieldErrors: FieldError[];
  readonly retryAfterMs?: number | undefined;
  readonly problem?: ProblemDetails | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.traceId = init.traceId;
    this.fieldErrors = init.fieldErrors ?? [];
    this.retryAfterMs = init.retryAfterMs;
    this.problem = init.problem;
  }
}

export interface ApiClientOptions {
  /** Backend origin, for example https://api.example.org. The client adds /v1 paths. */
  baseUrl: string;
  fetchImpl?: typeof fetch;
  /** Current UI language, sent as Accept-Language on every request. */
  getLanguage?: () => Language;
  /** CSRF token for unsafe methods. Defaults to the readable `cc_csrf` double-submit cookie. */
  getCsrfToken?: () => string | null;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable for deterministic jitter in tests. Returns 0..1. */
  random?: () => number;
  /**
   * Called when a request fails with 401. Auth endpoints are filtered by the caller
   * (see `src/lib/api/index.ts`). Used to ask the citizen to sign in again.
   */
  onUnauthorized?: (error: ApiError, path: string) => void;
  timeoutMs?: number;
  assistantTimeoutMs?: number;
  maxRetries?: number;
}

export interface ApiRequestOptions {
  method?: HttpMethod;
  /** JSON-serializable body. FormData is passed through untouched. */
  body?: unknown;
  signal?: AbortSignal;
  /**
   * Reuse the same key when retrying the same logical POST yourself.
   * When omitted, a new key is generated once per call and reused on automatic retries.
   */
  idempotencyKey?: string;
  /** Overrides the default timeout (10 s; 30 s for assistant endpoints). */
  timeoutMs?: number;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | null | undefined>;
  /**
   * Overrides the client-wide retry count for this call. Use 0 for one-time codes, sign-out
   * and other calls where a visible 429 / error is more useful than a silent retry.
   */
  maxRetries?: number;
}

export interface ApiClient {
  request<T>(path: string, options?: ApiRequestOptions): Promise<T>;
  get<T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>): Promise<T>;
  post<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>,
  ): Promise<T>;
  patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>,
  ): Promise<T>;
  delete<T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>): Promise<T>;
}

interface RequestContext {
  baseUrl: string;
  fetchImpl: typeof fetch;
  getLanguage: () => Language;
  getCsrfToken: () => string | null;
  onUnauthorized?: ((error: ApiError, path: string) => void) | undefined;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  timeoutMs: number;
  assistantTimeoutMs: number;
  maxRetries: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function readCookie(name: string, cookieString?: string): string | null {
  const source = cookieString ?? (typeof document !== 'undefined' ? document.cookie : '');
  if (!source) return null;
  for (const part of source.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function readCsrfCookie(): string | null {
  return readCookie(CSRF_COOKIE_NAME);
}

export function generateIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = cryptoObj.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

function createAbortError(reason?: unknown): unknown {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  void reason;
  return error;
}

/** Parses Retry-After as delta-seconds or an HTTP date. */
export function parseRetryAfter(
  headerValue: string | null,
  now: number = Date.now(),
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (trimmed === '') return undefined;
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return undefined;
  return Math.max(0, dateMs - now);
}

function defaultCodeForStatus(status: number): string {
  if (status === 400 || status === 422) return 'VALIDATION_ERROR';
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'INTERNAL';
  return 'UNKNOWN';
}

async function parseProblem(response: Response): Promise<ProblemDetails | null> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return data as ProblemDetails;
    }
    return null;
  } catch {
    return null;
  }
}

async function parseSuccessBody<T>(response: Response): Promise<T> {
  if (response.status === 204 || response.status === 205) {
    return undefined as T;
  }

  const text = await response.text();
  if (text === '') return undefined as T;

  try {
    return JSON.parse(text) as T;
  } catch {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('json')) {
      throw new ApiError({
        status: response.status,
        code: 'UNKNOWN',
        message: 'The server returned a response that was not valid JSON.',
      });
    }
    return text as T;
  }
}

function buildUrl(baseUrl: string, path: string, query: ApiRequestOptions['query']): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${normalizedBase}${normalizedPath}`;
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.append(key, String(value));
  }
  const queryString = params.toString();
  return queryString ? `${url}?${queryString}` : url;
}

function isAssistantPath(path: string): boolean {
  return /^(\/v1)?\/assistant(\/|$)/.test(path);
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== 'undefined' && value instanceof FormData;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const maxRetriesRaw = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const ctx: RequestContext = {
    baseUrl: options.baseUrl.replace(/\/+$/, ''),
    fetchImpl: options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init)),
    getLanguage: options.getLanguage ?? (() => 'en'),
    getCsrfToken: options.getCsrfToken ?? readCsrfCookie,
    onUnauthorized: options.onUnauthorized,
    sleep: options.sleep ?? defaultSleep,
    random: options.random ?? Math.random,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    assistantTimeoutMs: options.assistantTimeoutMs ?? ASSISTANT_TIMEOUT_MS,
    maxRetries: Math.min(MAX_RETRIES_CAP, Math.max(0, Math.floor(maxRetriesRaw))),
  };

  function retryDelay(attempt: number): number {
    // Full jitter: random between 0 and 200 ms * 2^attempt.
    return Math.round(ctx.random() * BASE_BACKOFF_MS * 2 ** attempt);
  }

  async function request<T>(path: string, requestOptions: ApiRequestOptions = {}): Promise<T> {
    const method: HttpMethod = requestOptions.method ?? 'GET';
    const isRead = READ_METHODS.has(method);
    const isUnsafe = UNSAFE_METHODS.has(method);
    const externalSignal = requestOptions.signal;

    if (externalSignal?.aborted) throw createAbortError(externalSignal.reason);

    // One key per logical POST, reused across automatic retries.
    const idempotencyKey =
      method === 'POST' ? (requestOptions.idempotencyKey ?? generateIdempotencyKey()) : undefined;
    const canRetry = isRead || (method === 'POST' && idempotencyKey !== undefined);
    const requestedRetries = requestOptions.maxRetries ?? ctx.maxRetries;
    const allowedRetries = canRetry
      ? Math.min(ctx.maxRetries, Math.max(0, Math.floor(requestedRetries)))
      : 0;

    const timeoutMs =
      requestOptions.timeoutMs ?? (isAssistantPath(path) ? ctx.assistantTimeoutMs : ctx.timeoutMs);

    const url = buildUrl(ctx.baseUrl, path, requestOptions.query);
    const hasJsonBody = requestOptions.body !== undefined && !isFormData(requestOptions.body);

    const headers = new Headers(requestOptions.headers);
    headers.set('Accept', 'application/json');
    headers.set('Accept-Language', ctx.getLanguage());
    if (hasJsonBody) headers.set('Content-Type', 'application/json');
    if (isUnsafe) {
      const csrfToken = ctx.getCsrfToken();
      if (csrfToken) headers.set(CSRF_HEADER, csrfToken);
    }
    if (idempotencyKey) headers.set(IDEMPOTENCY_HEADER, idempotencyKey);

    const body: BodyInit | undefined =
      requestOptions.body === undefined
        ? undefined
        : isFormData(requestOptions.body)
          ? requestOptions.body
          : JSON.stringify(requestOptions.body);

    let lastError: ApiError | null = null;

    for (let attempt = 0; attempt <= allowedRetries; attempt += 1) {
      if (externalSignal?.aborted) throw createAbortError(externalSignal.reason);

      const controller = new AbortController();
      let timedOut = false;
      let externallyAborted = false;

      const onExternalAbort = () => {
        externallyAborted = true;
        controller.abort(externalSignal?.reason);
      };
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      let response: Response;
      try {
        response = await ctx.fetchImpl(url, {
          method,
          headers,
          body,
          credentials: 'include',
          signal: controller.signal,
        });
      } catch (error) {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);

        if (externallyAborted || externalSignal?.aborted) {
          throw createAbortError(externalSignal?.reason);
        }

        const wasTimeout = timedOut;
        lastError = new ApiError({
          status: null,
          code: wasTimeout ? 'TIMEOUT' : 'NETWORK',
          message: wasTimeout
            ? `The request timed out after ${timeoutMs} ms.`
            : error instanceof Error
              ? error.message
              : 'The network request failed.',
        });

        if (attempt < allowedRetries) {
          await ctx.sleep(retryDelay(attempt));
          continue;
        }
        throw lastError;
      } finally {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }

      if (response.ok) {
        return await parseSuccessBody<T>(response);
      }

      const problem = await parseProblem(response);
      const headerTraceId = response.headers.get('X-Trace-Id') ?? undefined;
      const traceId = problem?.trace_id ?? headerTraceId;
      const code =
        typeof problem?.code === 'string' && problem.code.length > 0
          ? problem.code
          : defaultCodeForStatus(response.status);
      const retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'));

      lastError = new ApiError({
        status: response.status,
        code,
        message:
          problem?.detail ?? problem?.title ?? `Request failed with status ${response.status}.`,
        traceId,
        fieldErrors: Array.isArray(problem?.errors) ? problem.errors : undefined,
        retryAfterMs,
        problem: problem ?? undefined,
      });

      const retryableStatus = response.status === 429 || response.status >= 500;
      if (response.status === 401) {
        ctx.onUnauthorized?.(lastError, path);
      }
      if (retryableStatus && attempt < allowedRetries) {
        await ctx.sleep(retryAfterMs ?? retryDelay(attempt));
        continue;
      }

      throw lastError;
    }

    throw (
      lastError ??
      new ApiError({
        status: null,
        code: 'UNKNOWN',
        message: 'The request failed unexpectedly.',
      })
    );
  }

  return {
    request,
    get: (path, requestOptions) => request(path, { ...requestOptions, method: 'GET' }),
    post: (path, body, requestOptions) =>
      request(path, { ...requestOptions, method: 'POST', body }),
    patch: (path, body, requestOptions) =>
      request(path, { ...requestOptions, method: 'PATCH', body }),
    delete: (path, requestOptions) => request(path, { ...requestOptions, method: 'DELETE' }),
  };
}
