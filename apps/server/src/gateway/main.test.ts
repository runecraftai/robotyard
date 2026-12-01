import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createGateway } from './main.ts';

/**
 * A real upstream on the loopback, not a mock: the relay's job is to preserve
 * what another HTTP server actually sends — status, headers, each Set-Cookie and
 * the shape of a stream while it is still open — and to project what it returns
 * to the documented browser contract.
 */
type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string };
type Handler = (req: IncomingMessage, res: import('node:http').ServerResponse) => void;

let server: Server;
let base: string;
let seen: Seen[];
let handler: Handler;

beforeEach(async () => {
  seen = [];
  handler = (req, res) => {
    // The main seat's gate reads the daemon before a mission may start (F1-ter,
    // F1-quater): a default upstream has already written the configuration.
    if (req.method === 'GET' && req.url === '/api/setup/main-agent') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ configured: true }));
      return;
    }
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

const jsonBody = (body: unknown, extra: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', ...extra },
  body: JSON.stringify(body),
});

function answer(body: unknown) {
  handler = (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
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
    const response = await relay('/api/auth/me', { method: 'DELETE', headers: { origin: 'http://localhost:3000' } });
    // A mutation that hid its Origin is refused earlier, as the contract orders it.
    const bare = await relay('/api/auth/me', { method: 'DELETE' });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    expect(bare.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it('relays only the agents methods and paths of the Surface', async () => {
    const patchName = await relay('/api/agents/Nova', { method: 'PATCH', headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: '{}' });
    const getConfig = await relay('/api/agents/Nova/config');

    expect(patchName.status).toBe(405);
    // `GET …/config` is not the listed method of a listed path: 405, never a relay.
    expect(getConfig.status).toBe(405);
    expect(seen).toHaveLength(0);
  });

  it('refuses a foreign Host before any upstream call', async () => {
    const response = await relay('/api/auth/me', {}, 'rebind.evil.example');

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: 'origin_forbidden' });
    expect(seen).toHaveLength(0);
  });

  it('checks Host and Origin before the route and the method', async () => {
    const wrongHost = await relay('/api/not-listed', {}, 'rebind.evil.example');
    const crossSite = await relay('/api/not-listed', { headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } });
    const crossSiteWrongMethod = await relay('/api/auth/me', { method: 'DELETE', headers: { 'sec-fetch-site': 'cross-site' } });

    for (const response of [wrongHost, crossSite, crossSiteWrongMethod]) expect(response.status).toBe(403);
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
      body: '{"email":"owner@example.com","password":"local-password"}',
    });
    expect(bare.status).toBe(403);
    expect(seen).toHaveLength(0);

    const answered = await relay('/api/auth/login', {
      ...jsonBody({ email: 'owner@example.com', password: 'local-password' }),
      headers: { 'content-type': 'application/json', cookie: 'timon_session=abc', origin: 'http://localhost:3000' },
    });
    expect(answered.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.cookie).toBe('timon_session=abc');
    expect(seen[0]?.headers['x-forwarded-host']).toBe('localhost:3000');
    expect(seen[0]?.body).toBe('{"email":"owner@example.com","password":"local-password"}');
  });

  it('never forwards a browser bearer upstream', async () => {
    await relay('/api/auth/me', { headers: { authorization: 'Bearer pasted-token' } });

    expect(seen[0]?.headers.authorization).toBeUndefined();
  });

  it('refuses a mutation whose content type is not JSON', async () => {
    const response = await relay('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'text/plain', origin: 'http://localhost:3000' },
      body: '{"email":"owner@example.com","password":"local-password"}',
    });

    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toMatchObject({ code: 'unsupported_media_type' });
    expect(seen).toHaveLength(0);
  });

  it('refuses a field the Surface does not list, on setup and on a mutation', async () => {
    const forced = await relay('/api/setup', jsonBody({
      edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false, force: true,
    }));
    const binaries = await relay('/api/setup', jsonBody({
      edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false, binaries: { codex: '/bin/true' },
    }));
    const role = await relay('/api/agents/Nova/config', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ role: 'orchestrator' }),
    });

    for (const response of [forced, binaries, role]) {
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ code: 'invalid_request' });
    }
    expect(seen).toHaveLength(0);
  });

  it('refuses a backend outside the one lane, and the bare lane id itself (only its account instance is a seat)', async () => {
    for (const backend of ['claude', 'codex', 'codex-evil', 'codexish', 'codex@bad id']) {
      const response = await relay('/api/agents/Nova/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ backend }),
      });
      expect(response.status, backend).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ code: 'agent_update_refused' });
    }
    expect(seen).toHaveLength(0);
  });

  it('refuses inline MCP servers and skill elements that are not ids', async () => {
    for (const body of [
      { mcp_servers: [{ command: '/bin/sh', args: ['-c', 'id'] }] },
      { skills: [{ id: 'tasks' }] },
      { mcp_servers: 'grepai' },
    ]) {
      const response = await relay('/api/agents/Nova/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify(body),
      });
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    expect(seen).toHaveLength(0);
  });

  it('accepts only the two onboarding actions, and the install needs a real session', async () => {
    const installBinary = await relay('/api/onboarding', jsonBody({ action: 'install-binary', name: 'codex' }));
    const anonymousInstall = await relay('/api/onboarding', jsonBody({ action: 'install-service', mode: 'session' }));
    expect(seen).toHaveLength(0);

    // A cookie whose name is right and whose session is invented: the daemon
    // knows no account behind it and answers `user: null` — on a fresh home,
    // which has no account to know. Presence alone is not authority (B1).
    answer({ user: null, needsSetup: true });
    const forgedInstall = await relay('/api/onboarding', jsonBody({ action: 'install-service', mode: 'session' }, { cookie: 'timon_session=forged' }));
    expect(forgedInstall.status).toBe(401);
    await expect(forgedInstall.json()).resolves.toMatchObject({ code: 'unauthorized' });
    // Who the caller is was asked; the install itself was not relayed.
    expect(seen.map((call) => `${call.method} ${call.url}`)).toEqual(['GET /api/auth/me']);

    handler = (req, res) => {
      const type = { 'content-type': 'application/json' };
      if (req.method === 'GET' && req.url === '/api/auth/me') {
        res.writeHead(200, type);
        res.end(JSON.stringify({ user: { id: 'u1', email: 'owner@example.com', name: 'Owner', is_superadmin: true }, needsSetup: false }));
        return;
      }
      res.writeHead(200, type);
      res.end(JSON.stringify({ ok: false, installed: false, offSession: null, lingering: false, sessionMode: null, sessionModeSupported: true, reason: 'no_systemd' }));
    };
    const signedInInstall = await relay('/api/onboarding', jsonBody({ action: 'install-service', mode: 'session' }, { cookie: 'timon_session=real' }));
    const status = await relay('/api/onboarding', jsonBody({ action: 'service-status' }));

    expect(installBinary.status).toBe(400);
    await expect(installBinary.json()).resolves.toMatchObject({ code: 'invalid_request' });
    // The `A` rule of the Surface: no session, no install, and nothing upstream.
    expect(anonymousInstall.status).toBe(401);
    await expect(anonymousInstall.json()).resolves.toMatchObject({ code: 'unauthorized' });
    // With the account first (Commander D1=O1, 2026-11-29) the session is what
    // the install needs: the daemon's own answer reaches the browser.
    expect(signedInInstall.status).toBe(200);
    // A machine whose service is not installed is a step ahead, not a failure:
    // the daemon's prose never crosses, and `reason` stays null.
    await expect(signedInInstall.json()).resolves.toMatchObject({ installed: false, reason: null });
    expect(status.status).toBe(200);
    expect(seen.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/auth/me',
      'GET /api/auth/me',
      'POST /api/onboarding',
      'POST /api/onboarding',
    ]);
    // The relayed install is the second onboarding call; the first one upstream
    // never ran, and the forged cookie never produced a body of its own.
    expect(seen.filter((call) => call.method === 'POST').map((call) => call.body)).toEqual([
      JSON.stringify({ action: 'install-service', mode: 'session' }),
      JSON.stringify({ action: 'service-status' }),
    ]);
  });

  it('refuses a query parameter the Surface does not name', async () => {
    const response = await relay('/api/missions?agent=Nova&limit=20&force=1');

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_query' });
    expect(seen).toHaveLength(0);
  });

  it('preserves the status, Retry-After and each distinct Set-Cookie header', async () => {
    handler = (_req, res) => {
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '7',
        'set-cookie': ['timon_session=one; Path=/; HttpOnly; SameSite=Lax', 'robot_prefs=two; Path=/; SameSite=Lax'],
      });
      res.end('{"error":"too many attempts","code":"throttled"}');
    };
    const response = await relay('/api/auth/login', jsonBody({ email: 'owner@example.com', password: 'wrong-password' }, { cookie: 'timon_session=old' }));

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('7');
    expect(response.headers.getSetCookie()).toHaveLength(2);
    await expect(response.json()).resolves.toMatchObject({ code: 'throttled' });
  });

  it('normalizes a daemon error to gateway-owned text and drops its internal details', async () => {
    handler = (_req, res) => {
      res.writeHead(409, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'step_not_pending', detail: '/home/owner/.robotyard/timon.db is locked' }));
    };
    const response = await relay('/api/setup/main-agent/chat', jsonBody({ locale: 'en' }));

    expect(response.status).toBe(409);
    const body = await response.json() as Record<string, unknown>;
    expect(body).toEqual({ error: 'This step is already complete.', code: 'step_not_pending' });
    expect(JSON.stringify(body)).not.toContain('/home/owner');
  });

  it('drops an error parameter that is not a documented one, detail and paths included', async () => {
    handler = (_req, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        error: 'agent_save_refused',
        code: 'agent_update_refused',
        params: { detail: '/home/owner/.timon/agents/Nova/config.json', fields: 'look', backend: 'codex' },
      }));
    };
    const response = await relay('/api/agents/Nova/config', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: '{}',
    });

    const body = await response.json() as Record<string, unknown>;
    expect(body).toEqual({ error: 'Those settings could not be saved.', code: 'agent_update_refused', params: { fields: 'look' } });
    expect(JSON.stringify(body)).not.toContain('/home/owner');
  });

  it('projects the session answer to the documented fields', async () => {
    answer({
      user: { id: 'u-1', email: 'owner@example.com', name: 'Owner', status: 'active', is_superadmin: true, created_at: 'x', last_login_at: null, avatar_url: null, password_hash: 'scrypt$secret' },
      needsSetup: false, setupRequiresToken: false, setupRequiresLicense: true, setupRequiresEmailCode: true,
      prefs: { scheme: 'light', theme: 'theme-timon', layout: '@timon/ui-layout' },
      emailUnverified: true, can: { 'agents:manage': true }, welcome: { seen: true },
    });
    const response = await relay('/api/auth/me');

    const body = await response.json() as Record<string, unknown>;
    expect(body).toEqual({
      user: { id: 'u-1', email: 'owner@example.com', name: 'Owner', status: 'active', is_superadmin: true, created_at: 'x', last_login_at: null, avatar_url: null },
      needsSetup: false,
      setupRequiresToken: false,
      setupRequiresLicense: false,
      setupRequiresEmailCode: false,
      prefs: { scheme: 'light' },
      emailUnverified: false,
    });
  });

  it('projects the provider inventory: no paths, no install commands, one lane', async () => {
    answer({
      backends: [
        { provider: 'claude', name: 'claude', label: 'Claude Code', path: '/home/owner/.local/bin/claude', installCommand: 'curl -fsSL https://claude.ai/install.sh | bash', installDocs: 'https://docs', signedIn: true, version: '2.1.310', latest: '2.1.312', updateAvailable: true, unsupportedVersion: false },
        { provider: 'codex', name: 'codex', label: 'Codex', path: '/home/owner/.local/bin/codex', installCommand: null, installDocs: 'https://docs', signedIn: true, version: '0.159.0', latest: null, updateAvailable: false, unsupportedVersion: false },
      ],
      jobs: { claude: { state: 'running', command: 'curl …' } },
      updateCheck: true,
    });
    const response = await relay('/api/host/provider-clis/check', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' }, body: '{}' });

    const body = await response.json() as { backends: Record<string, unknown>[]; jobs: unknown; updateCheck: boolean };
    expect(body.updateCheck).toBe(false);
    expect(body.jobs).toEqual({});
    expect(body.backends[0]).toEqual({ provider: 'claude', name: 'claude', label: 'Claude Code', installed: true, ready: false, reason: 'This build runs the selected provider only.' });
    expect(body.backends[1]).toEqual({ provider: 'codex', name: 'codex', label: 'Codex', installed: true, ready: true, reason: null });
    expect(JSON.stringify(body)).not.toContain('/home/owner');
    expect(JSON.stringify(body)).not.toContain('curl');
  });

  it('never claims a lane ready from a discovered binary alone (F6-a)', async () => {
    for (const signedIn of [false, null]) {
      answer({ backends: [{ provider: 'codex', name: 'codex', label: 'Codex', path: '/usr/bin/codex', signedIn }] });
      const response = await relay('/api/host/provider-clis');
      const body = await response.json() as { backends: Record<string, unknown>[] };
      expect(body.backends[0]).toEqual({
        provider: 'codex', name: 'codex', label: 'Codex', installed: true, ready: false,
        reason: 'No sign-in RobotYard holds: connect the provider account first.',
      });
    }
  });

  it('projects the accounts answer to the Surface Account fields', async () => {
    answer({
      accounts: [{ id: 'a-1', instance: 'codex@a-1', backend: 'codex', name: 'RobotYard', ownerUserId: 'u-1', mine: true, state: 'ready', connected: true, identity: 'owner@example.com', createdAt: 1, grantedTo: [] }],
      backends: ['claude', 'codex'],
    });
    const response = await relay('/api/backends/accounts');

    await expect(response.json()).resolves.toEqual({
      accounts: [{ id: 'a-1', instanceId: 'codex@a-1', backend: 'codex', name: 'RobotYard', status: 'ready', ready: true }],
      backends: ['codex'],
    });
  });

  it('every documented write on a path that also has a read reaches the daemon', async () => {
    // One entry per same-path pair used to shadow the other: the second one
    // never matched, so the write answered 405 and the provider card's Connect
    // was dead. Each relays here, with its documented body, and the read on the
    // same path still relays after it.
    const writes: { path: string; method: string; body: unknown }[] = [
      { path: '/api/backends/accounts', method: 'POST', body: { backend: 'codex', name: 'RobotYard' } },
      { path: '/api/onboarding/profile', method: 'PUT', body: { profile: 'developer' } },
      { path: '/api/onboarding/usage-kind', method: 'PUT', body: { usageKind: 'solo' } },
      { path: '/api/setup/main-agent', method: 'POST', body: { skip: true } },
      { path: '/api/setup/restart', method: 'POST', body: {} },
      { path: '/api/missions', method: 'POST', body: { agent_name: 'Nova', mission: 'hello' } },
    ];
    for (const write of writes) {
      const response = await relay(write.path, {
        method: write.method,
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify(write.body),
      });
      expect(response.status, `${write.method} ${write.path}`).toBe(200);
    }
    expect(seen.filter((one) => !(one.method === 'GET' && one.url === '/api/setup/main-agent'))
      .map((one) => `${one.method} ${one.url}`)).toEqual(writes.map((write) => `${write.method} ${write.path}`));

    for (const path of writes.map((write) => write.path)) {
      const response = await relay(path);
      expect(response.status, `GET ${path}`).toBe(200);
    }
  });

  it('round-trips profile and usage, and bounds the write before the daemon sees it', async () => {
    answer({ profile: 'developer', at: 41 });
    const read = await relay('/api/onboarding/profile');
    await expect(read.json()).resolves.toEqual({ profile: 'developer', at: 41 });

    const write = await relay('/api/onboarding/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ profile: 'automation' }),
    });
    expect(write.status).toBe(200);
    expect(JSON.parse(seen.at(-1)!.body)).toEqual({ profile: 'automation' });

    // An enum outside the three, an extra key and a wrong type stop here.
    for (const body of [{ profile: 'hacker' }, { profile: 'automation', extra: 1 }, { profile: 3 }]) {
      const before = seen.length;
      const refused = await relay('/api/onboarding/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify(body),
      });
      expect(refused.status).toBe(400);
      expect(seen.length).toBe(before);
    }

    // 256 bytes pass, 257 do not — and the refusal never reaches the daemon.
    const atLimit = JSON.stringify({ profile: 'developer', pad: 'x'.repeat(256 - JSON.stringify({ profile: 'developer', pad: '' }).length) });
    expect(Buffer.byteLength(atLimit, 'utf8')).toBe(256);
    const accepted = await relay('/api/onboarding/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: atLimit,
    });
    expect(accepted.status).toBe(400); // the extra key is still not the Surface's shape
    const before = seen.length;
    const over = await relay('/api/onboarding/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ profile: 'developer', pad: 'x'.repeat(300) }),
    });
    expect(over.status).toBe(413);
    await expect(over.json()).resolves.toMatchObject({ code: 'too_large' });
    expect(seen.length).toBe(before);

    // The usage row follows the same rules on its own path.
    answer({ usageKind: 'solo', at: 42 });
    const usage = await relay('/api/onboarding/usage-kind');
    await expect(usage.json()).resolves.toEqual({ usageKind: 'solo', at: 42 });
    const usageOver = await relay('/api/onboarding/usage-kind', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ usageKind: 'agency', pad: 'x'.repeat(300) }),
    });
    expect(usageOver.status).toBe(413);
  });

  it('keeps a domain refusal the daemon names for a profile write', async () => {
    handler = (_req, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_profile' }));
    };
    const refused = await relay('/api/onboarding/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ profile: 'developer' }),
    });
    expect(refused.status).toBe(400);
    await expect(refused.json()).resolves.toMatchObject({ code: 'invalid_profile' });
  });

  it('projects the sign-in to the Surface view: device hints only when real, no private fields', async () => {
    const attemptId = `${Date.now()}.${crypto.randomUUID()}`;
    const endpoint = `/api/backends/accounts/acct-1/login?attemptId=${attemptId}`;
    const login = (over: Record<string, unknown>) => ({
      attemptId, accountId: 'acct-1', backend: 'codex', state: 'waiting', failure: null, identity: 'ada@example.com',
      codeSent: false, startedAt: Date.now(), expiresAt: Date.now() + 600_000,
      prompt: { kind: 'device-code', url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345' }, ...over,
    });

    // A real, unexpired device-code prompt of the selected lane crosses flat.
    answer({ login: login({}) });
    const waiting = await relay(endpoint);
    await expect(waiting.json()).resolves.toEqual({
      login: { attemptId, state: 'waiting', verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'ABCD-12345', expiresAt: expect.any(Number) },
    });

    // `verifying` is pending, with no hints; the private identity never crosses.
    answer({ login: login({ state: 'verifying', prompt: { kind: 'paste-code', url: 'https://evil.example/x' } }) });
    const verifying = await relay(endpoint);
    const verifyingBody = (await verifying.json()) as { login: Record<string, unknown> };
    expect(verifyingBody.login['state']).toBe('waiting');
    expect(verifyingBody.login['verificationUrl']).toBeUndefined();
    expect(verifyingBody.login['userCode']).toBeUndefined();
    expect(JSON.stringify(verifyingBody)).not.toContain('evil');
    expect(JSON.stringify(verifyingBody)).not.toContain('ada@example.com');

    // A cancelled flow is cancelled; other failures keep a stable class, not prose.
    answer({ login: login({ state: 'failed', failure: 'cancelled', prompt: null }) });
    await expect((await relay(endpoint)).json()).resolves.toMatchObject({ login: { state: 'cancelled' } });
    answer({ login: login({ state: 'failed', failure: 'cli said: token xyz', prompt: null }) });
    const failed = (await (await relay(endpoint)).json()) as { login: Record<string, unknown> };
    expect(failed.login['state']).toBe('failed');
    expect(failed.login['reason']).toBeUndefined();
    expect(JSON.stringify(failed)).not.toContain('xyz');

    // A prompt outside the one provider page, another lane, an expired attempt or
    // a malformed code must withhold the hint without claiming the process ended.
    for (const bad of [
      login({ prompt: { kind: 'device-code', url: 'https://auth.openai.com.evil/codex/device', code: 'ABCD-12345' } }),
      login({ prompt: { kind: 'device-code', url: 'https://auth.openai.com/codex/device?x=1', code: 'ABCD-12345' } }),
      login({ backend: 'claude', prompt: { kind: 'device-code', url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345' } }),
      login({ prompt: { kind: 'device-code', url: 'https://auth.openai.com/codex/device', code: 'not a code' } }),
    ]) {
      answer({ login: bad });
      const closed = (await (await relay(endpoint)).json()) as { login: Record<string, unknown> };
      expect(closed.login['state']).toBe('unknown');
      expect(closed.login['verificationUrl']).toBeUndefined();
      expect(closed.login['userCode']).toBeUndefined();
    }

    // Expiry withholds the prompt; only the daemon can confirm exit.
    answer({ login: login({ expiresAt: Date.now() - 1 }) });
    const expired = (await (await relay(endpoint)).json()) as { login: Record<string, unknown> };
    expect(expired.login['state']).toBe('unknown');
    expect(expired.login['verificationUrl']).toBeUndefined();

    answer({ login: login({ attemptId: 'another attempt' }) });
    expect((await relay(endpoint)).status).toBe(502);
    expect((await relay('/api/backends/accounts/acct-1/login')).status).toBe(400);

    // Terminal success carries no hints either.
    answer({ login: login({ state: 'connected', prompt: null, identity: 'ada@example.com' }) });
    await expect((await relay(endpoint)).json()).resolves.toMatchObject({ login: { state: 'connected' } });
  });

  it('relays the daemon-issued attempt identity and nothing else (R1)', async () => {
    const endpoint = '/api/backends/accounts/acct-1/login/attempt';
    const attemptId = `${Date.now()}.${crypto.randomUUID()}`;
    answer({ attempt: { attemptId, accountId: 'acct-1', issuedAt: Date.now() } });
    const issued = await relay(endpoint, jsonBody({}));
    expect(issued.headers.get('cache-control')).toBe('no-store');
    await expect(issued.json()).resolves.toEqual({ attempt: { attemptId } });
    expect(seen.at(-1)).toMatchObject({ method: 'POST', url: '/api/backends/accounts/acct-1/login/attempt' });

    // An identity the relay cannot vouch for is not handed to the browser.
    for (const bad of [{ attempt: { attemptId: 'not-an-id' } }, { attempt: {} }, {}]) {
      answer(bad);
      expect((await relay(endpoint, jsonBody({}))).status).toBe(502);
    }
    // The browser names nothing: no body field, no query, no other method.
    expect((await relay(endpoint, jsonBody({ attemptId }))).status).toBe(400);
    expect((await relay(`${endpoint}?attemptId=${attemptId}`, jsonBody({}))).status).toBe(400);
    expect((await relay(endpoint, { method: 'GET' })).status).toBe(405);
  });

  it('accepts only a matching, recognized cancellation outcome', async () => {
    const attemptId = `${Date.now()}.${crypto.randomUUID()}`;
    const endpoint = `/api/backends/accounts/acct-1/login?attemptId=${attemptId}`;
    const cancel = () => relay(endpoint, { method: 'DELETE', headers: { origin: 'http://localhost:3000' } });
    for (const outcome of ['stopping', 'stopped', 'connected', 'unknown']) {
      answer({ cancellation: { attemptId, outcome, accountId: 'acct-1' } });
      const received = await cancel();
      expect(received.headers.get('cache-control')).toBe('no-store');
      await expect(received.json()).resolves.toEqual({ cancellation: { attemptId, outcome } });
    }
    answer({ login: { attemptId }, cancellation: { attemptId: `${Date.now()}.${crypto.randomUUID()}`, outcome: 'stopped' } });
    expect((await cancel()).status).toBe(502);
    answer({ cancellation: { attemptId, outcome: 'unrecognized' } });
    expect((await cancel()).status).toBe(502);
  });

  it('projects the service answer to stable codes, never the machine\'s prose', async () => {
    const text = 'unit robotyard.service at /home/owner/.config/systemd/user: systemctl said "failed"';

    answer({ ok: false, installed: false, lingering: null, sessionModeSupported: true, reason: text, lines: [text] });
    const ahead = await relay('/api/onboarding', jsonBody({ action: 'service-status' }));
    await expect(ahead.json()).resolves.toEqual({
      ok: false, installed: false, offSession: null, lingering: null, sessionMode: null, sessionModeSupported: true, foreign: false, reason: null,
    });

    // Another installation's unit keeps its own stable class instead of the
    // generic "install it" advice.
    answer({ ok: false, installed: false, offSession: null, lingering: null, sessionModeSupported: true, foreign: true, reason: text, lines: [text] });
    const foreign = (await (await relay('/api/onboarding', jsonBody({ action: 'service-status' }))).json()) as Record<string, unknown>;
    expect(foreign['foreign']).toBe(true);
    expect(foreign['reason']).toBe('service_foreign');
    expect(JSON.stringify(foreign)).not.toContain('systemctl');

    // A registered unit the machine will not call usable carries the stable code.
    answer({ ok: false, installed: true, offSession: false, lingering: false, sessionMode: 'session', sessionModeSupported: true, reason: text });
    const blocked = await relay('/api/onboarding', jsonBody({ action: 'service-status' }));
    expect(blocked.status).toBe(200);
    const body = (await blocked.json()) as Record<string, unknown>;
    expect(body['reason']).toBe('service_not_ready');
    expect(JSON.stringify(body)).not.toContain('systemctl');

    // The install gesture is the signed-in one: no cookie, no relay at all.
    const before = seen.length;
    const anonymous = await relay('/api/onboarding', jsonBody({ action: 'install-service', mode: 'session' }));
    expect(anonymous.status).toBe(401);
    expect(seen.length).toBe(before);
  });

  it('carries the chosen scheme through setup and onto the signed-in preference', async () => {
    // U1: the account is created with the scheme the onboarding showed, and the
    // switch afterwards writes the account's own preference. The daemon owns
    // both facts; the gateway only relays the documented body and re-projects it.
    answer({ user: { id: 'u1', email: 'ada@example.com', name: 'Ada' }, scheme: 'light' });
    const setup = await relay('/api/auth/setup', jsonBody({ email: 'ada@example.com', name: 'Ada', password: '12345678', scheme: 'light' }));
    expect(setup.status).toBe(200);
    expect(JSON.parse(seen.at(-1)!.body)).toEqual({ email: 'ada@example.com', name: 'Ada', password: '12345678', scheme: 'light' });

    // A scheme outside the two tokens is refused here, before the daemon is asked.
    const before = seen.length;
    const bad = await relay('/api/auth/setup', jsonBody({ email: 'ada@example.com', name: 'Ada', password: '12345678', scheme: 'sepia' }));
    expect(bad.status).toBe(400);
    expect(seen.length).toBe(before);

    // The daemon stores the account's row and answers `{prefs:{scheme,…}}`; the
    // browser's contract is the chosen scheme alone.
    answer({ prefs: { scheme: 'light', theme: 'theme-robotyard', layout: '@robotyard/ui-layout' } });
    const prefs = await relay('/api/prefs', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ scheme: 'light' }),
    });
    expect(prefs.status).toBe(200);
    await expect(prefs.json()).resolves.toEqual({ scheme: 'light' });
    expect(JSON.parse(seen.at(-1)!.body)).toEqual({ scheme: 'light' });

    const refused = await relay('/api/prefs', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ scheme: 'dark', theme: 'timon' }),
    });
    expect(refused.status).toBe(400);
  });

  it('refuses a body whose media type is not exactly application/json, empty bodies included', async () => {
    const jsonx = await relay('/api/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/jsonx', origin: 'http://localhost:3000' },
      body: JSON.stringify({ edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false }),
    });
    const plainEmpty = await relay('/api/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'text/plain', origin: 'http://localhost:3000' },
      body: '',
    });
    const jsonxEmpty = await relay('/api/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/jsonx', origin: 'http://localhost:3000' },
      body: '',
    });
    // A browser POST with no body at all carries no type: nothing to parse.
    const noBody = await relay('/api/auth/logout', { method: 'POST', headers: { origin: 'http://localhost:3000' } });

    for (const response of [jsonx, plainEmpty, jsonxEmpty]) expect(response.status).toBe(415);
    expect(noBody.status).toBe(200);
    expect(seen.map((one) => one.url)).toEqual(['/api/auth/logout']);
  });

  it('projects a catalog entry of the one lane only, and only for an account RobotYard holds', async () => {
    answer({
      backends: [
        { id: 'codex', label: 'Codex', models: [{ slug: 'gpt-5.5', label: 'GPT-5.5' }], defaultModel: 'gpt-5.5', signedIn: true },
        { id: 'claude', label: 'Claude', models: [{ slug: 'sonnet', label: 'Sonnet' }], defaultModel: 'sonnet' },
        {
          id: 'codex@a-1', instanceOf: 'codex', account: { id: 'a-1', name: 'RobotYard' },
          label: 'Codex · RobotYard', models: [{ slug: 'gpt-5.5', label: 'GPT-5.5' }], defaultModel: 'gpt-5.5',
        },
      ],
    });
    const response = await relay('/api/backends/catalog');

    await expect(response.json()).resolves.toEqual({
      backends: [{
        id: 'codex@a-1', label: 'Codex · RobotYard',
        models: [{ id: 'gpt-5.5', label: 'GPT-5.5', efforts: [] }],
        defaultModel: 'gpt-5.5', permissionModes: [], ready: true,
      }],
    });
  });

  it('refuses POST /api/missions until the daemon says the seat is configured (F1-ter, F1-quater)', async () => {
    handler = (req, res) => {
      if (req.method === 'GET' && req.url === '/api/setup/main-agent') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'pending', named: true, configured: false }));
        return;
      }
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ mission_id: 'm-1', agent_name: 'Nova' }));
    };
    const response = await relay('/api/missions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ agent_name: 'Nova', mission: 'before the sheet' }),
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'Save your agent\u2019s settings first.', code: 'config_not_saved' });
    // The mission door never reached the daemon: only the gate's own read did.
    expect(seen.map((one) => `${one.method} ${one.url}`)).toEqual(['GET /api/setup/main-agent']);
  });

  it('relays POST /api/missions once the daemon reports the configuration written', async () => {
    handler = (req, res) => {
      if (req.method === 'GET' && req.url === '/api/setup/main-agent') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ configured: true }));
        return;
      }
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ mission_id: 'm-1', agent_name: 'Nova', prompt: 'internal' }));
    };
    const response = await relay('/api/missions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ agent_name: 'Nova', mission: 'hello' }),
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ mission_id: 'm-1', agent_name: 'Nova' });
  });

  it('keeps the daemon’s 401 on a mission door opened while signed out (criterion 14)', async () => {
    handler = (req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
    };
    const response = await relay('/api/missions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ agent_name: 'Nova', mission: 'hello' }),
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Sign in again to continue.', code: 'unauthorized' });
    // Only the gate's own read was made: the mission door never reached the daemon.
    expect(seen).toHaveLength(1);
  });

  it('projects an agent to the sheet fields, dropping its prompt', async () => {
    answer({ name: 'Nova', role: 'orchestrator', backend: 'codex', model: 'gpt-5.5', cwd: '/home/owner/work', system_prompt: 'secret prompt', has_system_prompt: true, allowed_tools: [], roles: [], created_by: null });
    const response = await relay('/api/agents/Nova');

    await expect(response.json()).resolves.toEqual({
      name: 'Nova', role: 'orchestrator', backend: 'codex', model: 'gpt-5.5', cwd: '/home/owner/work',
    });
  });

  it('projects the mission list and its events to the documented shape', async () => {
    answer({ missions: [{ id: 'm-1', agent_name: 'Nova', mission: 'long prompt', status: 'running', started_at: 1, ended_at: null, exit_code: null, source_channel: 'setup', origin: 'user', owner: { id: 'u-1' }, last_event_at: 2 }], has_more: false, next_cursor: null });
    const list = await relay('/api/missions?agent=Nova&limit=20');
    await expect(list.json()).resolves.toEqual({
      missions: [{ id: 'm-1', agent_name: 'Nova', source_channel: 'setup', started_at: 1, last_event_at: 2, status: 'running' }],
      has_more: false,
      next_cursor: null,
    });

    answer({ id: 'm-1', agent_name: 'Nova', status: 'running', running: true, turn_active: false, turn_complete: false, cwd: '/home/owner', events: [{ id: 1, type: 'assistant', timestamp: 3, payload: { text: 'hi' }, internals: 'x' }] });
    const view = await relay('/api/missions/m-1?view=chat');
    await expect(view.json()).resolves.toEqual({
      id: 'm-1', agent_name: 'Nova', status: 'running', running: true, turn_active: false, turn_complete: false,
      events: [{ id: 1, type: 'assistant', timestamp: 3, payload: { text: 'hi' } }],
    });

    // A tool event's arguments (paths, commands) never cross; the origin that keeps
    // a daemon-authored `user` event out of the owner's bubbles does.
    answer({
      id: 'm-1', agent_name: 'Nova', status: 'running', running: true, turn_active: false, turn_complete: false,
      events: [
        { id: 2, type: 'user', timestamp: 4, payload: { text: 'go', origin: { kind: 'system', from: 'orchestrator', presentation: { secret: 'x' } } } },
        { id: 3, type: 'tool_use', timestamp: 5, payload: { tool: 'Bash', input: { command: 'cat /home/owner/.ssh/id_ed25519' }, path: '/home/owner/.robotyard/timon.db' } },
      ],
    });
    const secretView = await relay('/api/missions/m-1?view=chat');
    const secretBody = await secretView.text();
    expect(secretBody).not.toContain('/home/owner');
    expect(secretBody).not.toContain('id_ed25519');
    expect(JSON.parse(secretBody)).toMatchObject({
      events: [
        { id: 2, type: 'user', payload: { text: 'go', origin: { kind: 'system', from: 'orchestrator' } } },
        { id: 3, type: 'tool_use', payload: {} },
      ],
    });
  });

  it('projects the welcome teammates to a name and a role', async () => {
    answer({
      status: 'pending', available: true, named: false, configured: false, name: '_main', avatarUrl: null, tour: true,
      team: [{ name: 'Ada', role: 'coder', soul: '/home/owner/secret', owner_user_id: 'u-1' }],
    });
    const response = await relay('/api/setup/main-agent');

    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({ team: [{ name: 'Ada', role: 'coder' }] });
    expect(JSON.stringify(body)).not.toContain('/home/owner');
  });

  it('never promotes a daemon sentence to an error code', async () => {
    handler = (_req, res) => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'open /home/owner/.codex/auth.json: permission denied' }));
    };
    const response = await relay('/api/auth/me');

    const body = await response.json() as Record<string, unknown>;
    expect(body).toEqual({ error: 'The request failed. Try again.', code: 'request_failed' });
    expect(JSON.stringify(body)).not.toContain('/home/owner');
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
    const rebound = await app.handle(
      new Request('http://localhost/', { headers: { host: 'rebind.evil.example' } }),
    );
    const asset = await app.handle(
      new Request('http://localhost/assets/app.js', { headers: { host: 'localhost:3000' } }),
    );

    expect(document.status).toBe(200);
    expect(document.headers.get('content-type')).toBe('text/html; charset=utf-8');
    await expect(document.text()).resolves.toContain('<div id="root">');
    expect(unlisted.status).toBe(404);
    expect(rebound.status).toBe(403);
    expect(asset.status).toBe(200);
    await expect(asset.text()).resolves.toContain('robotyard');
  });

  it('sends the document CSP on every approved document and on nothing else', async () => {
    const root = new URL('../test-fixtures/web-build/', import.meta.url);
    const app = createGateway({ upstream: base, webRoot: root.pathname });
    const policy =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

    for (const path of ['/', '/onboarding', '/login', '/bots', '/setup/agent']) {
      const document = await app.handle(new Request(`http://localhost${path}`, { headers: { host: 'localhost:3000' } }));
      expect(document.status).toBe(200);
      expect(document.headers.get('content-security-policy')).toBe(policy);
    }

    // The bundled assets are not documents: no policy is needed there, and none is sent.
    const asset = await app.handle(new Request('http://localhost/assets/app.js', { headers: { host: 'localhost:3000' } }));
    expect(asset.headers.get('content-security-policy')).toBeNull();
    const api = await app.handle(new Request('http://localhost/api/health', { headers: { host: 'localhost:3000' } }));
    expect(api.headers.get('content-security-policy')).toBeNull();
  });
});
