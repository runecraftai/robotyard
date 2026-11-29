/**
 * Slice S1, end to end on the real code: the packaged browser loop from a fresh
 * marked home to the main seat's configured welcome, through the Elysia gateway.
 *
 * The daemon half is the shipped route modules mounted with the shipped
 * authentication middleware and the bundled first-account options; the browser
 * half is the real gateway relay in front of it and the real entry decision of
 * `apps/web`. No identity is synthesised: every session here comes from the
 * daemon's own setup/login answer, and every cookie is the one it set.
 */
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

process.env.TIMON_HOME = mkdtempSync(join(tmpdir(), 'robotyard-s1-loop-'));
process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';
await import('../src/daemon/test-home.js');
await import('./helpers/claude-provider.js');

const { createDaemonAuthMiddleware, authIsRequired } = await import('../src/daemon/plugins-bundled/http/auth.js');
const { BUNDLED_USER_ROUTES, registerRoutes: registerUserRoutes } = await import('../src/daemon/plugins-bundled/users/routes.js');
const { registerRoutes: registerHttpRoutes } = await import('../src/daemon/plugins-bundled/http/routes.js');
const { registerRoutes: registerAgentRoutes } = await import('../src/daemon/plugins-bundled/agents/routes.js');
const { registerRoutes: registerBackendRoutes } = await import('../src/daemon/plugins-bundled/backends/routes.js');
const { registerAccountRoutes } = await import('../src/daemon/plugins-bundled/backends/account-routes.js');
const { registerProviderCliRoutes } = await import('../src/daemon/plugins-bundled/backends/provider-cli-routes.js');
const { db, dbApi } = await import('../src/daemon/db.js');
const { config } = await import('../src/daemon/config/load.js');
const { seedDefaultAgent, getAgent, patchAgentConfig } = await import('../src/daemon/agent.js');
const { mainAgentName } = await import('../src/daemon/main-agent.js');
const { mainAgentStatus } = await import('../src/daemon/onboarding-main-agent.js');
const { SESSION_COOKIE } = await import('../src/daemon/users/session.js');
const { agentDir } = await import('../src/daemon/paths.js');
const { createGateway } = await import('../src/gateway/main.ts');
const { entryRedirect } = await import('../../web/src/pages/session/landing.ts');
const { providerReadiness } = await import('../../web/src/pages/onboarding/ui/provider-step.tsx');

import type { MeResponse, ProviderAccount } from '@robotyard/contracts';

// The seat the daemon seeds on a fresh home. No configuration file exists yet:
// this is a first run, and `/api/setup` is the write that ends it.
seedDefaultAgent();

const upstreamHits: string[] = [];
const daemonApp = express();
daemonApp.use((req, _res, next) => { upstreamHits.push(`${req.method} ${req.path}`); next(); });
// The shipped decision: a loopback daemon with no account lets the first-run walk in.
daemonApp.use(createDaemonAuthMiddleware({ token: 'witness-daemon-token', required: authIsRequired(config()) }));
daemonApp.use(express.json());
registerUserRoutes(daemonApp, BUNDLED_USER_ROUTES);
registerHttpRoutes(daemonApp);
registerAgentRoutes(daemonApp);
registerBackendRoutes(daemonApp);
registerAccountRoutes(daemonApp);
// A test seam for the CLI detection only: no vendor process is started here.
registerProviderCliRoutes(daemonApp, { locate: () => null });
const upstream = daemonApp.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const upstreamBase = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
const gateway = createGateway({ upstream: upstreamBase });
test.after(() => { upstream.close(); });

const HOST = 'localhost:3000';
const ORIGIN = 'http://localhost:3000';

type Answer = { status: number; body: unknown; cookies: string[] };

/** One browser request: same-origin, cookie included, Origin present on writes. */
async function browser(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; origin?: string | null; headers?: Record<string, string> } = {},
): Promise<Answer> {
  const method = init.method ?? 'GET';
  const headers = new Headers({ host: HOST, ...(init.headers ?? {}) });
  if (init.cookie !== undefined && init.cookie !== '') headers.set('cookie', init.cookie);
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  const origin = init.origin === undefined ? (method === 'GET' ? null : ORIGIN) : init.origin;
  if (origin !== null) headers.set('origin', origin);
  const response = await gateway.handle(new Request(`http://${HOST}${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }));
  const text = await response.text();
  let body: unknown = null;
  if (text !== '') {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
  }
  return { status: response.status, body, cookies: response.headers.getSetCookie() };
}

function sessionCookie(answer: Answer): string {
  const line = answer.cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(line, 'the daemon issued a session cookie');
  return line.split(';')[0]!;
}

const EMAIL = 'owner@example.com';
const PASSWORD = 'local-password';
let cookie = '';

test('a fresh home lands on the onboarding, with no email code asked for', async () => {
  const me = await browser('/api/auth/me');

  assert.equal(me.status, 200);
  const body = me.body as MeResponse;
  assert.equal(body.user, null);
  assert.equal(body.needsSetup, true);
  assert.equal(body.setupRequiresEmailCode, false);
  assert.equal(entryRedirect(body, '/'), '/onboarding');
  assert.equal(me.cookies.length, 0, 'a signed-out read sets no session');
});

test('the machine is asked about its service, and nothing is installed here', async () => {
  const status = await browser('/api/onboarding', {
    method: 'POST',
    body: { action: 'service-status' },
  });

  assert.equal(status.status, 200);
  const answer = status.body as { ok: boolean; sessionModeSupported: boolean; sessionMode: unknown };
  assert.equal(typeof answer.ok, 'boolean');
  assert.equal(typeof answer.sessionModeSupported, 'boolean');
  assert.equal(answer.sessionMode === null || answer.sessionMode === 'session' || answer.sessionMode === 'always', true);
});

test('an invalid account field stays on the account step and writes no user', async () => {
  const short = await browser('/api/auth/setup', {
    method: 'POST',
    body: { email: EMAIL, name: 'Owner', password: 'seven77' },
  });

  assert.equal(short.status, 400);
  assert.equal((short.body as { code?: string }).code, 'setup_fields_required');
  assert.equal(short.cookies.length, 0);
  assert.equal(dbApi.countUsers(), 0);
});

test('the first owner creates the local account through the relay, signed in at once', async () => {
  const created = await browser('/api/auth/setup', {
    method: 'POST',
    body: { email: EMAIL, name: 'Owner', password: PASSWORD },
  });

  assert.equal(created.status, 201);
  const user = (created.body as { user: { email: string; is_superadmin: boolean } }).user;
  assert.equal(user.email, EMAIL);
  assert.equal(user.is_superadmin, true);
  assert.equal(created.cookies.length, 1);
  const line = created.cookies[0]!;
  assert.match(line, /Path=\//);
  assert.match(line, /HttpOnly/);
  assert.match(line, /SameSite=Lax/);
  assert.doesNotMatch(line, /Domain=/i);
  cookie = sessionCookie(created);
  assert.equal(dbApi.countUsers(), 1);

  const me = await browser('/api/auth/me', { cookie });
  const body = me.body as MeResponse;
  assert.equal(body.user?.email, EMAIL);
  assert.equal(entryRedirect(body, '/'), '/bots');
});

test('a second tab shares the same session and finds the same account', async () => {
  const [first, second] = await Promise.all([
    browser('/api/auth/me', { cookie }),
    browser('/api/auth/me', { cookie }),
  ]);

  const firstUser = (first.body as MeResponse).user;
  const secondUser = (second.body as MeResponse).user;
  assert.equal(firstUser?.id, secondUser?.id);
  assert.equal(dbApi.countUsers(), 1);
});

test('the gateway refuses a foreign host, a cross-site source and a mutation without Origin before any upstream call', async () => {
  const before = upstreamHits.length;
  const foreignHost = await gateway.handle(new Request(`http://${HOST}/api/auth/me`, { headers: { host: 'rebind.evil.example' } }));
  const crossSite = await browser('/api/auth/me', { headers: { 'sec-fetch-site': 'cross-site' } });
  const foreignOrigin = await browser('/api/auth/me', { headers: { origin: 'https://evil.example' } });
  const bareWrite = await browser('/api/auth/logout', { method: 'POST', body: {}, origin: null });

  for (const answer of [foreignHost.status, crossSite.status, foreignOrigin.status, bareWrite.status]) {
    assert.equal(answer, 403);
  }
  assert.equal(upstreamHits.length, before, 'the daemon was never reached');
});

test('the gateway refuses an unlisted API path and a wrong method on a listed one', async () => {
  const before = upstreamHits.length;
  const unlisted = await browser('/api/ui/missions');
  const wrongMethod = await browser('/api/auth/me', { method: 'POST', body: {} });

  assert.equal(unlisted.status, 404);
  assert.equal((unlisted.body as { code: string }).code, 'not_found');
  assert.equal(wrongMethod.status, 405);
  assert.equal(upstreamHits.length, before);
});

test('the provider card is not ready without a RobotYard account, whatever the machine offers', async () => {
  const accounts = await browser('/api/backends/accounts', { cookie });
  const catalog = await browser('/api/backends/catalog', { cookie });

  assert.equal(accounts.status, 200);
  const listed = accounts.body as { accounts: ProviderAccount[] };
  assert.deepEqual(listed.accounts, []);
  const models = (catalog.body as { backends: { models: unknown[] }[] }).backends;
  assert.equal(
    providerReadiness({ accounts: listed.accounts, catalog: models.map((entry, index) => ({ id: `b${index}`, defaultModel: null, models: entry.models as { id: string }[] })) }).kind,
    'no-account',
  );
});

test('the configuration write lands on the fresh home, and the seat is not configured yet', async () => {
  // The provider is pinned to the executable the test already runs on: the same
  // value the wizard writes when it pins a binary, and no host install assumed.
  const written = await browser('/api/setup', {
    method: 'POST',
    body: {
      edition: 'expert',
      profile: 'linux-desktop',
      supervisor: 'systemd-user',
      appEnabled: false,
      binaries: { claude: process.execPath },
    },
    cookie,
  });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal((written.body as { firstSetup: boolean }).firstSetup, true);

  const status = await browser('/api/setup/main-agent', { cookie });
  assert.equal(status.status, 200);
  assert.equal((status.body as { configured: boolean }).configured, false);
});

test('renaming succeeds, and the welcome refuses to open before the sheet is saved', async () => {
  const renamed = await browser('/api/setup/main-agent/name', { method: 'POST', body: { name: 'Nova' }, cookie });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
  assert.equal((renamed.body as { name: string }).name, 'Nova');

  const status = await browser('/api/setup/main-agent', { cookie });
  const body = status.body as { named: boolean; configured: boolean; name: string };
  assert.equal(body.named, true);
  assert.equal(body.configured, false);
  assert.equal(body.name, 'Nova');

  const refused = await browser('/api/setup/main-agent/chat', { method: 'POST', body: { locale: 'en' }, cookie });
  assert.equal(refused.status, 409);
  assert.equal((refused.body as { error: string }).error, 'config_not_saved');
  const missions = db.prepare('SELECT COUNT(*) AS n FROM missions').get() as { n: number };
  assert.equal(missions.n, 0, 'no welcome mission was started');
});

test('a failed config write leaves the same named seat open, unconfigured', async () => {
  // The daemon refuses an unknown agent: the seat keeps its name and no second
  // agent is created.
  const failed = await browser('/api/agents/Nova/config', {
    method: 'PATCH',
    body: { memory_scope: 'NOT_A_SCOPE' },
    cookie,
  });
  assert.equal(failed.status, 400);
  assert.equal((failed.body as { code: string }).code, 'memory_scope_invalid');

  const status = await browser('/api/setup/main-agent', { cookie });
  const body = status.body as { named: boolean; configured: boolean; name: string };
  assert.equal(body.name, 'Nova');
  assert.equal(body.named, true);
  assert.equal(body.configured, false);
  assert.equal(getAgent('Nova')?.name, 'Nova');
  assert.equal(mainAgentName(), 'Nova');
});

test('the saved sheet marks the same seat configured, and only then', async () => {
  const seat = mainAgentName();
  const saved = await browser(`/api/agents/${encodeURIComponent(seat)}/config`, {
    method: 'PATCH',
    body: { backend: 'claude', model: 'opus' },
    cookie,
  });
  assert.equal(saved.status, 200);
  assert.equal((saved.body as { role: string }).role, 'orchestrator', 'the main seat keeps its role');

  const status = await browser('/api/setup/main-agent', { cookie });
  const body = status.body as { configured: boolean; name: string; available: boolean };
  assert.equal(body.configured, true);
  assert.equal(mainAgentStatus().configured, true);
  assert.equal(body.name, 'Nova');
  assert.equal(body.available, true);
  // No second seat: the same name addresses the one agent, and the seed name is gone.
  assert.equal(getAgent('Nova')?.name, 'Nova');
  assert.equal(existsSync(agentDir('_main')), false);
});

test('signing out expires the cookie; a wrong password and an unknown address read the same', async () => {
  const out = await browser('/api/auth/logout', { method: 'POST', body: {}, cookie });
  assert.equal(out.status, 200);
  const expired = out.cookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(expired, 'the daemon expires the session cookie');

  const after = await browser('/api/auth/me', { cookie });
  assert.equal((after.body as MeResponse).user, null);
  assert.equal(entryRedirect(after.body as MeResponse, '/bots'), '/login');

  const wrong = await browser('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: 'wrong-password' } });
  const unknown = await browser('/api/auth/login', { method: 'POST', body: { email: 'nobody@example.com', password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(wrong.body, unknown.body);

  const back = await browser('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
  assert.equal(back.status, 200);
  const renewed = sessionCookie(back);
  const me = await browser('/api/auth/me', { cookie: renewed });
  assert.equal((me.body as MeResponse).user?.email, EMAIL);
});

test('a protected read without the session is the documented 401, with no data', async () => {
  const anonymous = await browser('/api/setup/main-agent');

  assert.equal(anonymous.status, 401);
  assert.equal((anonymous.body as { error: string }).error, 'unauthorized');
});
