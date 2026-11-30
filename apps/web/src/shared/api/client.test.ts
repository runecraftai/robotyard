import { describe, expect, it, vi } from 'vitest';

import { ApiError, request } from './index.ts';

function respond(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } });
}

describe('the shared client base', () => {
  it('sends the request function path, method, credentials and JSON body', async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return respond(201, '{"user":{"id":"u-1"}}');
    });

    const answer = await request<{ user: { id: string } }>('/api/auth/setup', {
      method: 'POST',
      body: { email: 'owner@example.com' },
    });

    expect(answer.user.id).toBe('u-1');
    expect(seen[0]?.url).toBe('/api/auth/setup');
    expect(seen[0]?.init?.method).toBe('POST');
    expect(seen[0]?.init?.credentials).toBe('include');
    expect(seen[0]?.init?.body).toBe('{"email":"owner@example.com"}');
    vi.unstubAllGlobals();
  });

  it('turns the daemon current error shape into a typed refusal', async () => {
    vi.stubGlobal('fetch', async () => respond(400, '{"error":"email, name and password required","code":"setup_fields_required"}'));

    const failure = await request('/api/auth/setup', { method: 'POST', body: {} }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(400);
    expect((failure as ApiError).code).toBe('setup_fields_required');
    vi.unstubAllGlobals();
  });

  it('normalizes a legacy bare error token without changing the status', async () => {
    vi.stubGlobal('fetch', async () => respond(403, '{"error":"setup_token_required"}'));

    const failure = await request('/api/auth/setup', { method: 'POST', body: {} }).catch((error: unknown) => error);

    expect((failure as ApiError).code).toBe('setup_token_required');
    expect((failure as ApiError).status).toBe(403);
    vi.unstubAllGlobals();
  });

  it('keeps Retry-After for the throttle copy', async () => {
    vi.stubGlobal('fetch', async () => respond(429, '{"error":"too many attempts","code":"throttled"}', { 'retry-after': '9' }));

    const failure = await request('/api/auth/login', { method: 'POST', body: {} }).catch((error: unknown) => error);

    expect((failure as ApiError).retryAfterSeconds).toBe(9);
    vi.unstubAllGlobals();
  });
});
