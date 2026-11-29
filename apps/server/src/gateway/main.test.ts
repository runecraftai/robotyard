import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createGateway } from './main.ts';

/**
 * A real upstream on the loopback, not a mock: the relay's job is to preserve
 * what another HTTP server actually sends — status, headers, each Set-Cookie and
 * the shape of a stream while it is still open.
 */
type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string };
type Handler = (req: IncomingMessage, res: import('node:http').ServerResponse) => void;

let server: Server;
let base: string;
let seen: Seen[];
let handler: Handler;

beforeEach(async () => {
  seen = [];
  handler = (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  };
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      handler(req, res);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((done) => server.close(() => done()));
});

function gateway() {
  return createGateway({ upstream: base });
}

async function relay(path: string, init: RequestInit = {}, host = 'localhost:3000') {
  const headers = new Headers(init.headers);
  if (!headers.has('host')) headers.set('host', host);
  return gateway().handle(new Request(`http://localhost:3000${path}`, { ...init, headers }));
}

describe('the gateway', () => {
  it('answers the infrastructure health probe without touching the daemon', async () => {
    const response = await relay('/api/health');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, product: 'RobotYard' });
    expect(seen).toHaveLength(0);
  });

  it('does not relay an unlisted API path, and says 404 in the browser error shape', async () => {
    const response = await relay('/api/demo/callsigns');

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'not found', code: 'not_found' });
    expect(seen).toHaveLength(0);
  });

  it('refuses a listed path with the wrong method and names the ones it relays', async () => {
    const response = await relay('/api/auth/me', { method: 'DELETE' });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    expect(seen).toHaveLength(0);
  });

  it('refuses a foreign Host before any upstream call', async () => {
    const response = await relay('/api/auth/me', {}, 'rebind.evil.example');

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: 'origin_forbidden' });
    expect(seen).toHaveLength(0);
  });

  it('refuses a cross-site Origin and a cross-site fetch on a read', async () => {
    const foreign = await relay('/api/auth/me', { headers: { origin: 'https://evil.example' } });
    const fetched = await relay('/api/auth/me', { headers: { 'sec-fetch-site': 'cross-site' } });

    expect(foreign.status).toBe(403);
    expect(fetched.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it('refuses a mutation without Origin, and relays the same-origin one with the browser cookie', async () => {
    const bare = await relay('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(bare.status).toBe(403);
    expect(seen).toHaveLength(0);

    const answered = await relay('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'robot_session=abc', origin: 'http://localhost:3000' },
      body: '{"email":"owner@example.com"}',
    });
    expect(answered.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.cookie).toBe('robot_session=abc');
    expect(seen[0]?.headers['x-forwarded-host']).toBe('localhost:3000');
    expect(seen[0]?.body).toBe('{"email":"owner@example.com"}');
  });

  it('never forwards a browser bearer upstream', async () => {
    await relay('/api/auth/me', { headers: { authorization: 'Bearer pasted-token' } });

    expect(seen[0]?.headers.authorization).toBeUndefined();
  });

  it('preserves the status, Retry-After and each distinct Set-Cookie header', async () => {
    handler = (_req, res) => {
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '7',
        'set-cookie': ['robot_session=one; Path=/; HttpOnly; SameSite=Lax', 'robot_prefs=two; Path=/; SameSite=Lax'],
      });
      res.end('{"error":"too many attempts","code":"throttled"}');
    };
    const response = await relay('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', cookie: 'robot_session=old' },
      body: '{}',
    });

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('7');
    expect(response.headers.getSetCookie()).toHaveLength(2);
    await expect(response.json()).resolves.toMatchObject({ code: 'throttled' });
  });

  it('omits a JSON body from the shared cache', async () => {
    const response = await relay('/api/auth/me');

    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('reports an unreachable daemon as 502 without inventing a body', async () => {
    server.closeAllConnections?.();
    await new Promise<void>((done) => server.close(() => done()));

    const response = await relay('/api/auth/me');

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({ code: 'upstream_unavailable' });
  });

  it('streams the first upstream piece while the producer is still open, and releases it on abort', async () => {
    let upstreamClosed = false;
    let releaseProducer: (() => void) | null = null;
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write('event: hello\ndata: {"piece":1}\n\n');
      releaseProducer = () => res.end('event: done\ndata: {"piece":2}\n\n');
      res.on('close', () => {
        upstreamClosed = true;
        releaseProducer = null;
      });
    };

    const response = await relay('/api/missions/m1/stream');
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const first = await reader.read();
    const text = new TextDecoder().decode(first.value);

    // The producer has not ended: this piece is the proof that nothing buffered.
    expect(text).toContain('{"piece":1}');
    expect(releaseProducer).not.toBeNull();

    await reader.cancel();

    for (let i = 0; i < 100 && !upstreamClosed; i += 1) {
      await new Promise((done) => setTimeout(done, 10));
    }
    expect(upstreamClosed).toBe(true);
  });

  it('serves only the approved documents and bundled assets of the build, never a shell for every URL', async () => {
    const root = new URL('../test-fixtures/web-build/', import.meta.url);
    const app = createGateway({ upstream: base, webRoot: root.pathname });

    const document = await app.handle(
      new Request('http://localhost/onboarding', { headers: { host: 'localhost:3000' } }),
    );
    const unlisted = await app.handle(
      new Request('http://localhost/pantheon', { headers: { host: 'localhost:3000' } }),
    );
    const asset = await app.handle(
      new Request('http://localhost/assets/app.js', { headers: { host: 'localhost:3000' } }),
    );

    expect(document.status).toBe(200);
    expect(document.headers.get('content-type')).toBe('text/html; charset=utf-8');
    await expect(document.text()).resolves.toContain('<div id="root">');
    expect(unlisted.status).toBe(404);
    expect(asset.status).toBe(200);
    await expect(asset.text()).resolves.toContain('robotyard');
  });
});
