import { readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

import { Elysia } from 'elysia';

import { DAEMON_DEFAULT_HOST, DAEMON_DEFAULT_PORT, PRODUCT_NAME } from '@robotyard/contracts';

/**
 * The gateway: the only HTTP surface a browser talks to.
 *
 * Its compiler options live in `tsconfig.gateway.json`, which excludes the daemon
 * sources, so a gateway file that imports daemon code fails `tsc -b` instead of
 * shipping. It reads no database, holds no identity, and never invents one: the
 * browser's own cookie is the only credential that crosses to the daemon.
 *
 * The relay is bounded on purpose. Every browser route of slice S1 is listed
 * below with its methods; anything else under `/api` is a JSON 404, and a listed
 * path reached with another method is a 405. Host, Origin and fetch metadata are
 * checked here, before any upstream call, so a rebound domain or a cross-site
 * page never reaches the daemon at all.
 */

export type GatewayOptions = {
  /** Origin of the private local daemon, e.g. `http://127.0.0.1:4310`. */
  upstream?: string;
  /** The built SPA to serve; absent means API only (dev serving is Vite's). */
  webRoot?: string | null;
};

type Relayed = { methods: readonly string[]; path: RegExp };

/**
 * The exhaustive browser contract of slice S1 (`## Surface` of the approved
 * family plan). Extending it is a reviewed change, not a route addition.
 */
const RELAYED: readonly Relayed[] = [
  { methods: ['GET'], path: /^\/api\/auth\/me$/ },
  { methods: ['POST'], path: /^\/api\/auth\/setup$/ },
  { methods: ['POST'], path: /^\/api\/auth\/login$/ },
  { methods: ['POST'], path: /^\/api\/auth\/logout$/ },
  { methods: ['PUT'], path: /^\/api\/prefs$/ },
  { methods: ['GET'], path: /^\/api\/capabilities$/ },
  { methods: ['POST'], path: /^\/api\/onboarding$/ },
  { methods: ['POST'], path: /^\/api\/setup$/ },
  { methods: ['GET', 'POST'], path: /^\/api\/setup\/restart$/ },
  { methods: ['GET'], path: /^\/api\/host\/provider-clis$/ },
  { methods: ['POST'], path: /^\/api\/host\/provider-clis\/check$/ },
  { methods: ['GET', 'POST'], path: /^\/api\/backends\/accounts$/ },
  { methods: ['POST', 'GET', 'DELETE'], path: /^\/api\/backends\/accounts\/[^/]+\/login$/ },
  { methods: ['POST'], path: /^\/api\/backends\/accounts\/[^/]+\/login\/code$/ },
  { methods: ['GET'], path: /^\/api\/backends\/catalog$/ },
  { methods: ['GET', 'PUT'], path: /^\/api\/onboarding\/profile$/ },
  { methods: ['GET', 'PUT'], path: /^\/api\/onboarding\/usage-kind$/ },
  { methods: ['GET', 'POST'], path: /^\/api\/setup\/main-agent$/ },
  { methods: ['POST'], path: /^\/api\/setup\/main-agent\/name$/ },
  { methods: ['POST'], path: /^\/api\/setup\/main-agent\/chat$/ },
  { methods: ['POST'], path: /^\/api\/setup\/main-agent\/avatar$/ },
  { methods: ['GET', 'PATCH'], path: /^\/api\/agents\/[^/]+(\/config)?$/ },
  { methods: ['GET'], path: /^\/api\/host\/directories$/ },
  { methods: ['GET'], path: /^\/api\/skills$/ },
  { methods: ['GET'], path: /^\/api\/mcp$/ },
  { methods: ['GET'], path: /^\/api\/missions$/ },
  { methods: ['POST'], path: /^\/api\/missions$/ },
  { methods: ['GET'], path: /^\/api\/missions\/[^/]+$/ },
  { methods: ['GET'], path: /^\/api\/missions\/[^/]+\/stream$/ },
  { methods: ['POST'], path: /^\/api\/agents\/[^/]+\/send$/ },
  { methods: ['GET'], path: /^\/api\/permissions$/ },
  { methods: ['POST'], path: /^\/api\/permissions\/[^/]+\/resolve$/ },
];

/** The document URLs of the SPA: an unlisted path is a 404, not a shell for every URL. */
const DOCUMENT_PATHS: ReadonlySet<string> = new Set([
  '/',
  '/onboarding',
  '/login',
  '/bots',
  '/setup/agent',
]);

/** Headers the browser may send upstream. Everything else is dropped, `authorization` included. */
const FORWARDED = ['accept', 'accept-language', 'content-type', 'cookie', 'origin', 'user-agent'];

/** Upstream headers the browser receives. Everything else stays on the private hop. */
const RETURNED = [
  'allow',
  'cache-control',
  'content-type',
  'retry-after',
  'www-authenticate',
];

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  // The document itself: without it a browser downloads the shell instead of rendering it.
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const MUTATING = (method: string): boolean => method !== 'GET' && method !== 'HEAD';

function json(status: number, code: string, error: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error, code }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

/** The hostname a Host/Origin value names, lowercased, without a port or a trailing dot. */
function hostnameOf(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  const withoutPort = trimmed.startsWith('[')
    ? trimmed.slice(1, trimmed.indexOf(']') === -1 ? undefined : trimmed.indexOf(']'))
    : (trimmed.split(':')[0] ?? '');
  const name = withoutPort.replace(/\.$/, '');
  return name === '' ? null : name;
}

/**
 * Names that can only resolve on this machine: a page on another site cannot
 * make `localhost` or a `127.0.0.1` address point at it from the public DNS, and
 * a rebinding page always keeps its own name in `Host`.
 */
function loopbackName(name: string | null): boolean {
  return name === 'localhost' || name === '127.0.0.1' || name === '::1';
}

/**
 * Host, Origin and fetch-metadata checks. Nothing upstream has been called when
 * this refuses, which is the whole point: the daemon only ever sees a request a
 * same-origin browser on this machine could have made. `null` means it may pass.
 */
function refuse(request: Request, url: URL): Response | null {
  const forbidden = json(403, 'origin_forbidden', 'origin forbidden');
  const host = request.headers.get('host') ?? url.host;
  if (!loopbackName(hostnameOf(host))) return forbidden;
  if (request.headers.get('sec-fetch-site') === 'cross-site') return forbidden;
  const origin = request.headers.get('origin');
  if (origin !== null) {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      return forbidden;
    }
    if (!loopbackName(hostnameOf(parsed.host)) || parsed.host.toLowerCase() !== host.toLowerCase()) {
      return forbidden;
    }
    return null;
  }
  // A browser mutation always carries Origin; a request that hid it is exactly the one to refuse.
  return MUTATING(request.method) ? forbidden : null;
}

function findRoute(pathname: string): Relayed | undefined {
  return RELAYED.find((route) => route.path.test(pathname));
}

/** Copy the session cookie and each distinct `Set-Cookie` header, never folding them into one. */
function relayedHeaders(upstream: Response): Headers {
  const headers = new Headers();
  for (const name of RETURNED) {
    const value = upstream.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  for (const cookie of upstream.headers.getSetCookie()) headers.append('set-cookie', cookie);
  const type = upstream.headers.get('content-type') ?? '';
  if (type.startsWith('application/json') && !headers.has('cache-control')) {
    headers.set('cache-control', 'no-store');
  }
  return headers;
}

async function relay(request: Request, url: URL, upstreamBase: string): Promise<Response> {
  const route = findRoute(url.pathname);
  if (route === undefined) {
    return json(404, 'not_found', 'not found');
  }
  if (!route.methods.includes(request.method)) {
    return json(405, 'method_not_allowed', 'method not allowed', { allow: route.methods.join(', ') });
  }
  const refusal = refuse(request, url);
  if (refusal !== null) return refusal;

  const target = `${upstreamBase.replace(/\/+$/, '')}${url.pathname}${url.search}`;
  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // The daemon decides cross-site mutations by comparing Origin with the host
  // the proxy was reached on; the loopback hop's own Host is not the browser's.
  headers.set('x-forwarded-host', request.headers.get('host') ?? url.host);
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

  const body =
    request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer();

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      // Only these two methods carry a body in this contract, and neither is a redirect target.
      redirect: 'manual',
      signal: request.signal,
    });
  } catch {
    return json(502, 'upstream_unavailable', 'upstream unavailable');
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    // No upstream redirect target crosses this boundary.
    return json(502, 'upstream_unavailable', 'upstream unavailable');
  }
  return new Response(upstream.body, { status: upstream.status, headers: relayedHeaders(upstream) });
}

function fileResponse(path: string): Response | null {
  try {
    if (!statSync(path).isFile()) return null;
  } catch {
    return null;
  }
  return new Response(readFileSync(path), {
    headers: {
      'content-type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream',
      'cache-control': path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-store',
    },
  });
}

/** The Vite build: the approved documents get the shell, bundled assets their file, nothing else a page. */
function serveStatic(webRoot: string, pathname: string): Response {
  if (DOCUMENT_PATHS.has(pathname)) {
    return fileResponse(join(webRoot, 'index.html')) ?? json(404, 'not_found', 'not found');
  }
  if (pathname.startsWith('/assets/')) {
    const root = resolve(webRoot);
    const file = resolve(root, `.${pathname}`);
    if (file.startsWith(`${root}${sep}`)) {
      const served = fileResponse(file);
      if (served !== null) return served;
    }
  }
  return json(404, 'not_found', 'not found');
}

export function createGateway(options: GatewayOptions = {}) {
  const upstream = options.upstream ?? `http://${DAEMON_DEFAULT_HOST}:${DAEMON_DEFAULT_PORT}`;
  const webRoot = options.webRoot ?? null;

  return new Elysia()
    /** Infrastructure only: the health probe is never a product route. */
    .get('/api/health', () => ({ ok: true, product: PRODUCT_NAME }))
    // One handler decides the surface: the API relay inside `/api`, the built SPA outside it.
    .all('/*', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return relay(request, url, upstream);
      }
      if (webRoot === null) return json(404, 'not_found', 'not found');
      return serveStatic(webRoot, url.pathname);
    });
}

export const app = createGateway({
  upstream: process.env.ROBOTYARD_DAEMON_URL ?? undefined,
  webRoot: process.env.ROBOTYARD_WEB_ROOT ?? null,
});

if (import.meta.main) {
  app.listen(Number(process.env.PORT ?? 3000));
  console.log(`${PRODUCT_NAME} gateway listening on ${app.server?.port}`);
}
