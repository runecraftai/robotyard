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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

process.env.TIMON_HOME = mkdtempSync(join(tmpdir(), 'robotyard-s1-loop-'));
process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';
// The one lane has to be able to run on this machine for `/api/setup` to end the
// first run: a witness `codex` on PATH is the provider the test's own home uses,
// never the owner's install, and the browser never sends an executable path.
const PROVIDER_BIN = mkdtempSync(join(tmpdir(), 'robotyard-s1-provider-'));
const CODEX_STUB = join(PROVIDER_BIN, 'codex');
/**
 * A sign-in the CLI would write: the daemon reads who it is from the id token,
 * so the witness hands it the same shape a real login lands in `CODEX_HOME`.
 */
function witnessAuthJson(email: string): string {
  const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  return JSON.stringify({
    tokens: {
      id_token: `${part({ alg: 'none' })}.${part({
        email,
        sub: `sub-${email}`,
        'https://api.openai.com/auth': { chatgpt_account_id: `acct-${email}`, chatgpt_user_id: `user-${email}` },
      })}.sig`,
    },
  });
}
const CODEX_AUTH_JSON = witnessAuthJson('owner@example.com');
writeFileSync(CODEX_STUB, [
  '#!/bin/sh',
  'case "$1" in',
  '  --version) echo "codex-cli 0.159.0"; exit 0 ;;',
  '  login)',
  '    # The account signs in through RobotYard: the CLI keeps the credential in',
  '    # `CODEX_HOME`, the daemon staging folder under its 0700 account root.',
  '    mkdir -p "$CODEX_HOME"',
  `    printf '%s' '${CODEX_AUTH_JSON}' > "$CODEX_HOME/auth.json"`,
  '    echo "https://auth.openai.com/codex/device"',
  '    echo "ABCD-12345"',
  '    exit 0 ;;',
  'esac',
  'echo \'{"type":"thread.started","thread_id":"stub-thread"}\'',
  'echo \'{"type":"turn.started"}\'',
  'echo \'{"type":"item.completed","item":{"type":"agent_message","id":"m1","text":"Hello owner. This is your welcome."}}\'',
  'echo \'{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1,"cached_input_tokens":0}}\'',
  'exit 0',
  '',
].join('\n'));
chmodSync(CODEX_STUB, 0o755);
process.env.PATH = `${PROVIDER_BIN}${delimiter}${process.env.PATH ?? ''}`;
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
const { seedDefaultAgent, getAgent } = await import('../src/daemon/agent.js');
const { mainAgentName } = await import('../src/daemon/main-agent.js');
const { mainAgentStatus } = await import('../src/daemon/onboarding-main-agent.js');
const { SESSION_COOKIE } = await import('../src/daemon/users/session.js');
const { unitPath } = await import('../src/daemon/host/service-install.js');
const { agentDir } = await import('../src/daemon/paths.js');
const { createGateway } = await import('../src/gateway/main.ts');
const { entryRedirect, signedInLanding } = await import('../../web/src/pages/session/landing.ts');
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

/** Exists, size and mtime: an install that wrote or rewrote the unit changes one of them. */
function unitState(file: string): string {
  try {
    const seen = statSync(file);
    return `${seen.size}:${seen.mtimeMs}`;
  } catch {
    return 'absent';
  }
}

/**
 * `systemctl` and `loginctl` stand in for this machine's, as the narrow
 * verifier's harness did: a daemon with no unit registered (`LoadState=not-found`)
 * and a user manager that answers. If an install ever reaches a host command
 * again, it reaches these — it writes into this account's `homedir()` only, and
 * it says what it ran. Nothing real is ever touched.
 */
function hostStandIns(): { dir: string; log: string } {
  const log = join(mkdtempSync(join(tmpdir(), 'robotyard-s1-hostcmd-')), 'calls.log');
  const dir = dirname(log);
  writeFileSync(join(dir, 'systemctl'), [
    '#!/bin/sh',
    `printf 'systemctl %s\\n' "$*" >> '${log}'`,
    'case "$*" in',
    '  *is-system-running*) printf \'running\\n\'; exit 0 ;;',
    // A first run: nothing is registered, so an install writes the unit.
    '  *LoadState*) printf \'LoadState=not-found\\nActiveState=inactive\\nUnitFileState=disabled\\n\'; exit 0 ;;',
    'esac',
    'exit 0',
    '',
  ].join('\n'));
  writeFileSync(join(dir, 'loginctl'), [
    '#!/bin/sh',
    `printf 'loginctl %s\\n' "$*" >> '${log}'`,
    // No lingering: the install has nothing to change about this account's
    // other services. The stand-in never lets a regression disable any.
    `printf 'no\\n'`,
    'exit 0',
    '',
  ].join('\n'));
  chmodSync(join(dir, 'systemctl'), 0o755);
  chmodSync(join(dir, 'loginctl'), 0o755);
  return { dir, log };
}

/** One install click with the cookie it carries, and what it did to the host.
 *  Both doors are asked: the shipped relay, and the daemon's own, so each of the
 *  fix's two halves is observed on its own. */
async function clickInstall(sent: string) {
  const unit = unitPath(homedir());
  const unitBefore = unitState(unit);
  const stand = hostStandIns();
  const path = process.env.PATH ?? '';
  const body = { action: 'install-service', mode: 'session' };
  const headers = { 'content-type': 'application/json', cookie: sent };
  process.env.PATH = `${stand.dir}${delimiter}${path}`;
  let answer: Answer;
  let direct: number;
  try {
    answer = await browser('/api/onboarding', { method: 'POST', body, cookie: sent });
    const daemon = await fetch(`${upstreamBase}/api/onboarding`, { method: 'POST', headers, body: JSON.stringify(body) });
    direct = daemon.status;
    await daemon.text();
  } finally {
    process.env.PATH = path;
  }
  return {
    answer,
    direct,
    hostCalls: existsSync(stand.log) ? readFileSync(stand.log, 'utf8').trim() : '',
    unitBefore,
    unitAfter: unitState(unit),
  };
}

/**
 * B1 of the narrow verifier (`robotyard-slice1-s1-verify-f`, §3): the install
 * used to run for a cookie whose NAME was right. The gateway relayed on
 * `hasSessionCookie`, and with zero users the daemon checked no session at all —
 * so `Cookie: timon_session=forged` on a fresh home wrote the unit and ran
 * `systemctl --user enable --now`. Executed there against the real daemon; here
 * it is refused before any host command.
 */
test('a forged session cookie on a home with no account installs nothing (B1)', async () => {
  assert.equal(dbApi.countUsers(), 0, 'this is the fresh home: no account, so no session can exist');
  const forged = await clickInstall(`${SESSION_COOKIE}=forged`);

  // The host first, because that is the harm: nothing was written, nothing ran.
  assert.equal(forged.hostCalls, '', 'no systemctl or loginctl call ran');
  assert.equal(forged.unitAfter, forged.unitBefore, 'no unit was written');
  assert.equal(forged.answer.status, 401);
  assert.equal((forged.answer.body as { code?: string }).code, 'unauthorized');
  // The daemon refuses the same request on its own port, without the relay in
  // front of it: no session exists on this home to authorise anything.
  assert.equal(forged.direct, 401);

  // The anonymous first-run read is untouched by the refusal.
  const status = await browser('/api/onboarding', { method: 'POST', body: { action: 'service-status' } });
  assert.equal(status.status, 200);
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
  // Signed in at once, and the root is no longer a bare `/bots`: the seat-aware
  // landing decides between the welcome and the recommended Sheet from `firstRun`
  // and the seat's own marker (criterion 32), so this door answers nothing and
  // the page above it reads those two facts.
  assert.equal(entryRedirect(body, '/'), null);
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

test('a signed-in owner whose first run is unfinished lands on the onboarding, not the welcome', async () => {
  // The amended order (Commander D1=O1, 2026-11-29) keeps the signed-in owner in
  // the onboarding until the run is finished: the service step, which the old
  // order put before the account, is still open on this home.
  const capabilities = await browser('/api/capabilities', { cookie });
  assert.equal(capabilities.status, 200);
  assert.equal((capabilities.body as { firstRun: boolean }).firstRun, true);
  assert.equal(signedInLanding(true), '/onboarding');
  const status = await browser('/api/onboarding', { method: 'POST', body: { action: 'service-status' }, cookie });
  assert.equal(status.status, 200);
  assert.equal((status.body as { installed: boolean }).installed, false);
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
  const inventory = await browser('/api/host/provider-clis', { cookie });

  assert.equal(accounts.status, 200);
  const listed = accounts.body as { accounts: ProviderAccount[] };
  assert.deepEqual(listed.accounts, []);
  const models = (catalog.body as { backends: { models: unknown[] }[] }).backends;
  // The projected catalogue and the projected inventory the browser reads, passed
  // straight to the card: no account means no readiness, whatever the machine has
  // installed and whichever tool the daemon resolves on its own PATH.
  const tools = inventory.body as Parameters<typeof providerReadiness>[0]['inventory'];
  assert.equal(providerReadiness({ accounts: listed.accounts, catalog: models, inventory: tools }).kind, 'no-account');
});

test('the configuration write lands on the fresh home, and the seat is not configured yet', async () => {
  // The documented four fields only: no `force`, no browser-supplied executable path.
  const written = await browser('/api/setup', {
    method: 'POST',
    body: {
      edition: 'expert',
      profile: 'linux-desktop',
      supervisor: 'systemd-user',
      appEnabled: false,
    },
    cookie,
  });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal((written.body as { firstSetup: boolean }).firstSetup, true);

  const status = await browser('/api/setup/main-agent', { cookie });
  assert.equal(status.status, 200);
  assert.equal((status.body as { configured: boolean }).configured, false);
});

/**
 * The same door with an account present: the forged cookie is refused, and the
 * real superadmin session is the one the gateway relays. The daemon's own
 * answer is what comes back (the first run is over above), so this proves the
 * relay follows the SESSION, not the cookie's name — in both directions.
 */
test('with an account, a forged cookie is refused and a real superadmin session is relayed', async () => {
  assert.equal(dbApi.countUsers(), 1);
  const forged = await clickInstall(`${SESSION_COOKIE}=forged`);
  assert.equal(forged.hostCalls, '');
  assert.equal(forged.unitAfter, forged.unitBefore);
  assert.equal(forged.answer.status, 401);
  assert.equal((forged.answer.body as { code?: string }).code, 'unauthorized');
  assert.equal(forged.direct, 401);

  const real = await clickInstall(cookie);
  assert.equal(real.answer.status, 409);
  assert.equal((real.answer.body as { code?: string }).code, 'onboarding_over');
  assert.equal(real.direct, 409);
  assert.equal(real.hostCalls, '', 'nothing ran on the host');
  assert.equal(real.unitAfter, real.unitBefore);

  // The CLI's own credential is still a session's equal: the refusal it meets is
  // the first run's, not the session gate's, so `timon service install` keeps
  // working on a machine whose account already exists. Its stand-ins are in
  // place too: no host command may run here either.
  const stand = hostStandIns();
  const path = process.env.PATH ?? '';
  process.env.PATH = `${stand.dir}${delimiter}${path}`;
  let cli: number;
  try {
    const answer = await fetch(`${upstreamBase}/api/onboarding`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer witness-daemon-token' },
      body: JSON.stringify({ action: 'install-service', mode: 'session' }),
    });
    cli = answer.status;
    await answer.text();
  } finally {
    process.env.PATH = path;
  }
  assert.equal(cli, 409);
  assert.equal(existsSync(stand.log), false, 'no host command ran');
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
  assert.equal((refused.body as { code: string }).code, 'config_not_saved');
  const missions = db.prepare('SELECT COUNT(*) AS n FROM missions').get() as { n: number };
  assert.equal(missions.n, 0, 'no welcome mission was started');
});

test('an empty PATCH writes nothing and never marks the seat configured', async () => {
  const empty = await browser('/api/agents/Nova/config', { method: 'PATCH', body: {}, cookie });
  assert.equal(empty.status, 200, JSON.stringify(empty.body));

  const status = await browser('/api/setup/main-agent', { cookie });
  assert.equal((status.body as { configured: boolean }).configured, false);
  assert.equal(mainAgentStatus().configured, false);
  const refused = await browser('/api/setup/main-agent/chat', { method: 'POST', body: { locale: 'en' }, cookie });
  assert.equal(refused.status, 409);
});

test('a failed config write leaves the same named seat open, unconfigured', async () => {
  // The refused write names another provider: it is not the approved lane, so
  // the seat keeps its name, its saved state, and no second agent is made.
  const failed = await browser('/api/agents/Nova/config', {
    method: 'PATCH',
    body: { backend: 'claude' },
    cookie,
  });
  assert.equal(failed.status, 400);
  assert.equal((failed.body as { code: string }).code, 'agent_update_refused');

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
  // The sheet's backend is the account RobotYard holds, never the bare lane id:
  // a bare `codex` seat would launch on the host's own CLI login (door 4), so the
  // gateway refuses it and nothing is marked configured.
  const bare = await browser(`/api/agents/${encodeURIComponent(seat)}/config`, {
    method: 'PATCH',
    body: { backend: 'codex', model: 'gpt-5.5' },
    cookie,
  });
  assert.equal(bare.status, 400);
  assert.equal((bare.body as { code: string }).code, 'agent_update_refused');
  assert.equal(mainAgentStatus().configured, false);

  const created = await browser('/api/backends/accounts', {
    method: 'POST',
    body: { backend: 'codex', name: 'RobotYard' },
    cookie,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const account = (created.body as { account: ProviderAccount }).account;

  const saved = await browser(`/api/agents/${encodeURIComponent(seat)}/config`, {
    method: 'PATCH',
    body: { backend: account.instanceId, model: 'gpt-5.5' },
    cookie,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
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

test('the welcome refuses with an honest 503 when RobotYard holds no sign-in, and starts nothing', async () => {
  // The account exists and is not signed in; the only file left would be the
  // host's own `~/.codex`, and door 4 (criterion 18) forbids reading it: the
  // screen gets the documented unavailable state, and no mission row is left
  // behind for the reaper (R3).
  const refused = await browser('/api/setup/main-agent/chat', { method: 'POST', body: { locale: 'en' }, cookie });
  assert.equal(refused.status, 503);
  assert.equal((refused.body as { code: string }).code, 'chat_unavailable');
  // The browser shows gateway-owned copy, never a raw code or the daemon's prose.
  assert.match((refused.body as { error: string }).error, /not available/);
  const missions = db.prepare('SELECT COUNT(*) AS n FROM missions').get() as { n: number };
  assert.equal(missions.n, 0, 'no welcome mission was started');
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
  assert.equal((anonymous.body as { code: string }).code, 'unauthorized');
  assert.equal((anonymous.body as { user?: unknown }).user, undefined, 'no data of any kind');
});

// ── the shipped kernel ────────────────────────────────────────────────────────
//
// The mount above proves the routes; it cannot prove the composition, because
// the bundled modules seed the home at boot. F1 lived exactly there: a bundled
// nightly-backup trigger made `hasUserWork()` true before the team step was
// written, so the welcome could never start on a real fresh home.

const serverDir = fileURLToPath(new URL('..', import.meta.url));

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => probe.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = probe.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve())));
  return address.port;
}

test('the shipped kernel starts the welcome on a real fresh home: chat answers 201 and the saved model survives', { timeout: 180_000 }, async () => {
  assert.ok(existsSync(join(serverDir, 'dist', 'index.js')), 'the shipped build exists (pretest builds it)');
  const scratch = mkdtempSync(join(tmpdir(), 'robotyard-s1-kernel-'));
  const fakeUser = join(scratch, 'user');
  const home = join(scratch, 'home');
  mkdirSync(fakeUser);
  mkdirSync(join(scratch, 'workspace'));
  // The supervisor stand-ins (the verification harness's): they record what the
  // daemon asks of systemd and touch nothing on the host. The unit is absent
  // until `enable` is asked for, then reads back the written unit's identity.
  const fakebin = join(scratch, 'fakebin');
  mkdirSync(fakebin);
  const hostCmdLog = join(scratch, 'hostcmd.log');
  writeFileSync(hostCmdLog, '');
  writeFileSync(join(fakebin, 'systemctl'), `#!/bin/sh
echo "$(date -Is) systemctl $*" >> "$HOSTCMD_LOG"
STATE="$HOSTCMD_LOG.unit"; U="$HOME/.config/systemd/user/robotyard-daemon.service"
case "$*" in
  *" enable "*) touch "$STATE";;
  *" disable "*) rm -f "$STATE";;
  *is-system-running*) echo running;;
  *show*)
    if [ -f "$STATE" ]; then
      ENV=$(grep '^Environment=' "$U" | sed 's/^Environment=//' | tr '\n' ' ')
      WD=$(grep '^WorkingDirectory=' "$U" | sed 's/^WorkingDirectory=//')
      printf 'LoadState=loaded\nActiveState=active\nEnvironment=%s\nWorkingDirectory=%s\nNeedDaemonReload=no\nUnitFileState=enabled\n' "$ENV" "$WD"
    else
      printf 'LoadState=not-found\nActiveState=inactive\nNeedDaemonReload=no\nUnitFileState=\n'
    fi;;
esac
exit 0
`);
  writeFileSync(join(fakebin, 'loginctl'), `#!/bin/sh
echo "$(date -Is) loginctl $*" >> "$HOSTCMD_LOG"
case "$*" in *show-user*) echo no;; esac
exit 0
`);
  chmodSync(join(fakebin, 'systemctl'), 0o755);
  chmodSync(join(fakebin, 'loginctl'), 0o755);
  // No `~/.codex/auth.json` here: the welcome must run on a sign-in RobotYard
  // holds (`backend-accounts/<id>/auth.json`), never on the host's ambient login.
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  let output = '';
  let child: ChildProcess | undefined;

  try {
    child = spawn(process.execPath, ['dist/index.js'], {
      cwd: serverDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: `${PROVIDER_BIN}${delimiter}${fakebin}${delimiter}/usr/bin:/bin`,
        HOME: fakeUser,
        TMPDIR: scratch,
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(scratch, 'bun-cache'),
        ROBOTYARD_HOME: home,
        HOSTCMD_LOG: hostCmdLog,
        PORT: String(port),
        NODE_ENV: 'production',
        TIMON_RESOURCE_GUARD_ENABLED: '0',
      },
    });
    child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
    child.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });

    let ready = false;
    for (let i = 0; i < 300 && !ready; i += 1) {
      const health = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1_000) }).catch(() => null);
      ready = health?.status === 200;
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `the shipped kernel never became ready:\n${output}`);

    const gateway = createGateway({ upstream: origin });
    const browserHome = `localhost:${port}`;
    let cookie = '';
    const call = async (path: string, init: { method?: string; body?: unknown } = {}) => {
      const method = init.method ?? 'GET';
      const headers = new Headers({ host: browserHome });
      if (cookie !== '') headers.set('cookie', cookie);
      if (method !== 'GET') headers.set('origin', `http://${browserHome}`);
      if (init.body !== undefined) headers.set('content-type', 'application/json');
      const response = await gateway.handle(new Request(`http://${browserHome}${path}`, {
        method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }));
      for (const line of response.headers.getSetCookie()) {
        if (line.startsWith(`${SESSION_COOKIE}=`)) cookie = line.split(';')[0]!;
      }
      const text = await response.text();
      let body: unknown = text;
      try { body = JSON.parse(text); } catch { /* the document is HTML */ }
      return { status: response.status, body };
    };

    assert.equal((await call('/api/auth/me')).status, 200);
    const account = await call('/api/auth/setup', { method: 'POST', body: { email: EMAIL, name: 'Owner', password: PASSWORD } });
    assert.equal(account.status, 201, JSON.stringify(account.body));

    // The seeded trigger of the bundled backup must not read as the owner's work.
    const inspected = await new Promise<string>((resolve) => {
      const probe = spawn(process.execPath, ['-e', `
        const { Database } = require('bun:sqlite');
        const db = new Database(${JSON.stringify(join(home, 'timon.db'))}, { readonly: true });
        const team = db.query("SELECT value FROM settings WHERE key = 'onboarding.team.v1'").get();
        const triggers = db.query('SELECT id, created_by, owner_user_id FROM triggers').all();
        console.log(JSON.stringify({ team: team?.value ?? null, triggers }));
      `]);
      let out = '';
      probe.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
      probe.once('exit', () => resolve(out));
    });
    const state = JSON.parse(inspected.trim()) as { team: string | null; triggers: { id: string; created_by: string; owner_user_id: string | null }[] };
    assert.equal(state.team, JSON.stringify({ status: 'pending' }), 'the team step is pending on a fresh home');
    assert.deepEqual(state.triggers.map((trigger) => trigger.id), ['timon-backup-nightly'], 'only the bundled routine is seeded');
    // Read as the build's own by provenance (no owner, a routine row), not by id.
    assert.deepEqual(
      state.triggers.map((trigger) => [trigger.created_by, trigger.owner_user_id]),
      [['routine', null]],
      'the bundled seed has no owner and is a routine: the build seeded it',
    );

    // The composed browser's setup is signed-in at every user count AND gated on
    // the two promises the browser is about to make. With no service and no
    // account, it refuses and writes nothing.
    const refused = await call('/api/setup', {
      method: 'POST',
      body: { edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false },
    });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal((refused.body as { code?: string }).code, 'service_not_ready');
    assert.equal(existsSync(join(home, 'timon.config.json')), false, 'a refused setup writes no configuration');

    // The background step installs the unit; the stand-in records the call it
    // was given and reads the unit back. This is the S1 service path, reused.
    const installed = await call('/api/onboarding', { method: 'POST', body: { action: 'install-service', mode: 'session' } });
    assert.ok([200, 400, 500].includes(installed.status), `POST /api/onboarding -> ${installed.status} ${JSON.stringify(installed.body)}`);
    const status = await call('/api/onboarding', { method: 'POST', body: { action: 'service-status' } });
    assert.equal(status.status, 200, JSON.stringify(status.body));
    const service = status.body as { installed: boolean; offSession: boolean | null };
    assert.equal(service.installed, true, `the unit must be registered by the install: ${JSON.stringify(status.body)}\n${readFileSync(hostCmdLog, 'utf8')}`);
    assert.equal(service.offSession, false, 'Linger=no is unchanged');

    // The service is ready; the provider is not. The second precondition refuses.
    const noProvider = await call('/api/setup', {
      method: 'POST',
      body: { edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false },
    });
    assert.equal(noProvider.status, 409, JSON.stringify(noProvider.body));
    assert.equal((noProvider.body as { code?: string }).code, 'no_provider');

    const renamed = await call('/api/setup/main-agent/name', { method: 'POST', body: { name: 'Nova' } });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));

    // The one lane's account, created THROUGH the Surface and signed in through
    // it: the file lands under the daemon's 0700 account root.
    const created = await call('/api/backends/accounts', { method: 'POST', body: { backend: 'codex', name: 'RobotYard' } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const providerAccount = (created.body as { account: { id: string; instanceId: string; ready: boolean } }).account;
    assert.equal(providerAccount.ready, false, 'an account exists and is not signed in yet');
    // The attempt's identity is the daemon's, issued through the Surface (R1).
    const issued = await call(`/api/backends/accounts/${providerAccount.id}/login/attempt`, { method: 'POST', body: {} });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    const loginPath = `/api/backends/accounts/${providerAccount.id}/login?attemptId=${(issued.body as { attempt: { attemptId: string } }).attempt.attemptId}`;
    const loginStarted = await call(loginPath, { method: 'POST', body: {} });
    assert.equal(loginStarted.status, 202, JSON.stringify(loginStarted.body));
    let signedIn = false;
    for (let i = 0; i < 100 && !signedIn; i += 1) {
      const view = await call(loginPath);
      const state = (view.body as { login?: { state?: string } }).login?.state;
      signedIn = state === 'connected';
      if (!signedIn) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(signedIn, `the witness account never signed in:\n${output}`);
    assert.ok(existsSync(join(home, 'backend-accounts', providerAccount.id, 'auth.json')), 'the sign-in lives under the account root, not in the host home');
    assert.equal(existsSync(join(fakeUser, '.codex')), false, 'nothing of the host\'s own Codex folder is created');

    // Account, service and the caller's own signed-in account are all there: the
    // composed browser's configuration write may now land, and the same seat is
    // configured below.
    const written = await call('/api/setup', {
      method: 'POST',
      body: { edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false },
    });
    assert.equal(written.status, 200, JSON.stringify(written.body));

    const saved = await call('/api/agents/Nova/config', {
      method: 'PATCH',
      body: { backend: providerAccount.instanceId, model: 'gpt-5.5', cwd: join(scratch, 'workspace') },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    const started = await call('/api/setup/main-agent/chat', { method: 'POST', body: { locale: 'en' } });
    assert.equal(started.status, 201, `the welcome must start on the shipped kernel: ${JSON.stringify(started.body)}\n${output}`);
    const welcome = started.body as { mission_id: string; agent: string; resumed: boolean };
    assert.equal(welcome.agent, 'Nova');
    assert.equal(welcome.resumed, false);

    const missions = await call('/api/missions?agent=Nova&limit=20');
    // The answer, not just the shape, on failure: a CI-only refusal has to be
    // readable from the log without a second round.
    assert.equal(missions.status, 200, `GET /api/missions -> ${missions.status} ${JSON.stringify(missions.body)}\n${output}`);
    const listed = missions.body as { missions: { id: string; source_channel: string }[] };
    assert.ok(Array.isArray(listed.missions), `the mission list answer: ${JSON.stringify(missions.body)}\n${output}`);
    assert.deepEqual(listed.missions.map((mission) => mission.id), [welcome.mission_id], `one welcome mission: ${JSON.stringify(missions.body)}\n${output}`);

    // The owner's model choice survives the welcome start: nothing overrides it.
    // The sheet saved the account instance the provider step signed in — the
    // bare backend would read the host's login, so neither the browser nor the
    // daemon accepts it as a seat.
    const config = JSON.parse(readFileSync(join(home, 'agents', 'Nova', 'config.json'), 'utf8')) as { model?: string; backend?: string };
    assert.equal(config.backend, providerAccount.instanceId);
    assert.equal(config.model, 'gpt-5.5');

    // The witness provider answers in the same mission: the first reply is real
    // mission history, not a fixture message.
    let assistant = 0;
    for (let i = 0; i < 60 && assistant === 0; i += 1) {
      const view = await call(`/api/missions/${welcome.mission_id}?view=chat`);
      const body = view.body as { events?: { type: string }[] };
      assistant = body.events?.filter((event) => event.type === 'assistant').length ?? 0;
      if (assistant === 0) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.ok(assistant > 0, `the welcome mission received no reply:\n${output}`);

    // The mission ran on the account RobotYard holds: the credential the provider
    // linked is the one under the account root, not the host's home.
    const linked = readFileSync(
      join(home, 'provider-runs', 'provider-codex', welcome.mission_id, '.timon-auth-source'),
      'utf8',
    ).trim();
    assert.equal(
      realpathSync(linked),
      realpathSync(join(home, 'backend-accounts', providerAccount.id, 'auth.json')),
      'the welcome linked the RobotYard-held sign-in',
    );

    // The six writes the gateway used to shadow all reach the daemon, with the
    // status the Surface documents for this state (R1). The welcome's skip comes
    // last: it answers the step the assertions above are about.
    assert.equal((await call('/api/onboarding/profile', { method: 'PUT', body: { profile: 'developer' } })).status, 200);
    assert.equal((await call('/api/onboarding/usage-kind', { method: 'PUT', body: { usageKind: 'solo' } })).status, 200);
    // `200` once a restart is due, `409 steps_pending` while the
    // wizard still holds a step: both are the Surface's, and neither is a `405`.
    const restart = await call('/api/setup/restart', { method: 'POST', body: {} });
    assert.ok([200, 409].includes(restart.status), `POST /api/setup/restart -> ${restart.status} ${JSON.stringify(restart.body)}`);
    if (restart.status === 409) assert.equal((restart.body as { code?: string }).code, 'steps_pending');
    const conversation = await call('/api/missions', { method: 'POST', body: { agent_name: 'Nova', mission: 'A plain question.' } });
    assert.equal(conversation.status, 201, JSON.stringify(conversation.body));
    assert.equal(typeof (conversation.body as { mission_id?: unknown }).mission_id, 'string');
    const skipped = await call('/api/setup/main-agent', { method: 'POST', body: { skip: true } });
    assert.equal(skipped.status, 200, JSON.stringify(skipped.body));
    assert.equal((skipped.body as { status: string }).status, 'complete');
  } finally {
    child?.kill('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (child !== undefined && child.exitCode === null) child.kill('SIGKILL');
  }
});
