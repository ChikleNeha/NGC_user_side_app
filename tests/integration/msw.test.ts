// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApiClient } from '@/lib/api/client';
import { server } from '@/mocks/server';

// MSW patches global fetch when the server starts, so the client must resolve
// `fetch` at call time rather than capturing it before `server.listen()`.
const client = createApiClient({
  baseUrl: 'http://localhost:8000',
  fetchImpl: (input, init) => fetch(input, init),
  sleep: async () => {},
  maxRetries: 1,
});

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('MSW mock backend through the API client', () => {
  it('decodes the signed-out /v1/auth/me problem details', async () => {
    await expect(client.get('/v1/auth/me')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      traceId: 'mock-trace-auth-me',
    });
  });

  it('answers /healthz', async () => {
    await expect(client.get('/healthz')).resolves.toEqual({ status: 'ok' });
  });
});
