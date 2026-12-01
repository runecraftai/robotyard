/**
 * Signing a subscription account in from the browser (TODO #52, volet 3).
 * The CLI is a fake child driven by the test: no real `claude` nor `codex`
 * runs. Isolated TIMON_HOME, witness server on 127.0.0.1:0.
 */
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { grantTestPermissions, postTestAccount } from '../../../../tests/helpers/accounts.js';

process.env.TIMON_HOME = mkdtempSync(join(tmpdir(), 'timon-account-login-'));
await import('../../../../tests/helpers/paid-license.js');
process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';

const { createDaemonAuthMiddleware } = await import('../http/auth.js');
const { registerRoutes: registerUserRoutes } = await import('../users/routes.js');
const { registerAccountRoutes } = await import('./account-routes.js');
const {
  accountConfigDir, accountLoginStagingDir, getBackendAccount, setBackendAccountStatus,
} = await import('../../backends/accounts.js');
const { normalizeLoginCode, resetAccountLogins, setLoginOptions } = await import('../../backends/account-login.js');
const { dbApi } = await import('../../db.js');
const { SESSION_COOKIE } = await import('../../users/session.js');
const { issueMissionApiToken } = await import('../../users/api-tokens.js');

class FakeCli extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  holdExit = false;
  constructor(readonly args: string[], readonly env: NodeJS.ProcessEnv) { super(); }
  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    if (!this.holdExit && this.exitCode === null && this.signalCode === null) {
      this.signalCode = signal;
      this.emit('exit', null, signal);
    }
    return true;
  }
  exit(code: number): void {
    this.exitCode = code;
    this.emit('exit', code, null);
  }
}

const CODE = 'Secr3tAuthCode_abc#St4te-xyz';
/** Who the next sign-in turns out to be. */
let nextEmail = 'ada@perso.example';
let lastCli: FakeCli | null = null;
/** The program the last login was started with (the CLI, or the `node` running it). */
let lastSpawned: string | null = null;
const runs: string[][] = [];
/** The program each identity probe was started with, in order. */
const ranWith: string[] = [];

function codexIdToken(email: string): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({
    email, sub: `sub-${email}`,
    'https://api.openai.com/auth': { chatgpt_account_id: `acct-${email}`, chatgpt_user_id: `user-${email}` },
  })}.sig`;
}

function fakeSpawn(cmd: string, args: string[], opts: { env: NodeJS.ProcessEnv; cwd: string }): ChildProcess {
  const cli = new FakeCli(args, opts.env);
  lastCli = cli;
  lastSpawned = cmd;
  setImmediate(() => {
    // Started by name, or as the script a chosen `node` runs.
    if (cmd === 'codex' || posix.basename(args[0] ?? '') === 'codex') {
      cli.stdout.write('\u001b[94mhttps://auth.openai.com/codex/device\u001b[0m\n2. Enter this one-time code\n   \u001b[94mABCD-12345\u001b[0m\n');
      return;
    }
    cli.stdout.write('If the browser didn\'t open, visit: https://claude.com/cai/oauth/authorize?code=true&state=abc\nPaste code here if prompted > ');
    cli.stdin.on('data', (chunk: Buffer) => {
      const code = chunk.toString().trim();
      if (code !== CODE) return cli.exit(1);
      const dir = opts.env.CLAUDE_CONFIG_DIR!;
      writeFileSync(join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: `token-${nextEmail}` } }));
      writeFileSync(join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: nextEmail } }));
      cli.exit(0);
    });
  });
  return cli as unknown as ChildProcess;
}

/** The codex device page was approved: the CLI writes its file and leaves. */
function approveCodex(): void {
  const cli = lastCli!;
  writeFileSync(join(cli.env.CODEX_HOME!, 'auth.json'), JSON.stringify({ tokens: { id_token: codexIdToken(nextEmail) } }));
  cli.exit(0);
}

async function fakeRun(cmd: string, args: string[], env: NodeJS.ProcessEnv) {
  ranWith.push(cmd);
  // What the CLI was asked, without the script a chosen `node` runs first.
  runs.push(args[0]?.startsWith('/') ? args.slice(1) : args);
  const dir = env.CLAUDE_CONFIG_DIR!;
  if (args[1] === 'logout') return { code: 0, stdout: '' };
  if (!existsSync(join(dir, '.credentials.json'))) return { code: 1, stdout: JSON.stringify({ loggedIn: false }) };
  const email = (JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8')) as { oauthAccount: { emailAddress: string } }).oauthAccount.emailAddress;
  return { code: 0, stdout: JSON.stringify({ loggedIn: true, email, orgId: `org-${email}` }) };
}

setLoginOptions({ spawn: fakeSpawn, run: fakeRun, platform: 'linux', promptTimeoutMs: 5_000, retainMs: 60_000, resolveBin: () => null });

const logged: string[] = [];
{
  const { mountOfficialProviders } = await import('../../../../tests/helpers/official-providers.js');
  await mountOfficialProviders();
}

for (const level of ['log', 'warn', 'error'] as const) {
  const original = console[level];
  console[level] = (...parts: unknown[]) => { logged.push(parts.map(String).join(' ')); original(...parts); };
}

const DAEMON = 'witness-daemon-token';
const app = express();
app.use(createDaemonAuthMiddleware({ token: DAEMON, required: true }));
app.use(express.json());
registerUserRoutes(app, { setupPolicy: 'free' });
registerAccountRoutes(app);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => { resetAccountLogins(); server.close(); });

type Login = { state: string; failure: string | null; identity: string | null; codeSent: boolean; prompt: { kind: string; url: string; code?: string } | null };
type Reply = { status: number; text: string; json: Record<string, unknown> & { login?: Login; account?: { id: string; state: string; connected: boolean; identity?: string | null } } };

async function call(method: string, path: string, opts: { body?: unknown; cookie?: string; bearer?: string } = {}): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.cookie) headers.cookie = `${SESSION_COOKIE}=${encodeURIComponent(opts.cookie)}`;
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  const res = await fetch(`${base}${path}`, { method, headers, ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }) });
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : {} };
}

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const line = res.headers.getSetCookie().find((l) => l.startsWith(`${SESSION_COOKIE}=`))!;
  return decodeURIComponent(line.split(';')[0]!.slice(SESSION_COOKIE.length + 1));
}

/** The attempt identity, issued by the daemon (never minted by the caller). */
async function issue(id: string, cookie: string): Promise<string> {
  const issued = await call('POST', `/api/backends/accounts/${id}/login/attempt`, { cookie, body: {} });
  assert.equal(issued.status, 201, issued.text);
  const attemptId = (issued.json['attempt'] as { attemptId?: unknown } | undefined)?.attemptId;
  assert.equal(typeof attemptId, 'string');
  return attemptId as string;
}

async function settled(id: string, cookie: string): Promise<Login> {
  for (let i = 0; i < 100; i++) {
    const login = (await call('GET', `/api/backends/accounts/${id}/login`, { cookie })).json.login!;
    if (login.state === 'connected' || login.state === 'failed') return login;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the flow never settled');
}

async function waitingFor(id: string, cookie: string): Promise<Login> {
  for (let i = 0; i < 100; i++) {
    const login = (await call('GET', `/api/backends/accounts/${id}/login`, { cookie })).json.login!;
    if (login.state !== 'starting') return login;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the CLI never printed its prompt');
}

async function createAccount(cookie: string, body: Record<string, unknown>): Promise<string> {
  const created = await call('POST', '/api/backends/accounts', { cookie, body });
  assert.equal(created.status, 201, created.text);
  return created.json.account!.id;
}

/** The whole paste flow, as the browser does it. */
async function connectClaude(id: string, cookie: string): Promise<Login> {
  assert.equal((await call('POST', `/api/backends/accounts/${id}/login`, { cookie, body: {} })).status, 202);
  const waiting = await waitingFor(id, cookie);
  assert.equal(waiting.state, 'waiting');
  const sent = await call('POST', `/api/backends/accounts/${id}/login/code`, { cookie, body: { code: CODE } });
  assert.equal(sent.status, 200, sent.text);
  return settled(id, cookie);
}

assert.equal((await call('POST', '/api/auth/setup', { body: { email: 'admin@example.com', name: 'Admin', password: 'admin-secret' } })).status, 201);
const admin = await login('admin@example.com', 'admin-secret');
for (const who of ['ada', 'bob']) {
  assert.equal((await postTestAccount(dbApi, { email: `${who}@example.com`, name: who, password: `${who}-secret` })).status, 201);
}
const ada = await login('ada@example.com', 'ada-secret');
const bob = await login('bob@example.com', 'bob-secret');
const adaId = dbApi.getUserByEmail('ada@example.com')!.id;
const bobId = dbApi.getUserByEmail('bob@example.com')!.id;
// Signing one's own accounts in is the `accounts` level of the Providers screen.
grantTestPermissions(dbApi, adaId, ['providers:accounts']);
// The one lane holds ONE account per provider per owner (door 4): the codex tests
// below share it instead of minting a second subscription node.
let adaCodex = '';
grantTestPermissions(dbApi, bobId, ['providers:accounts']);
const adaPerso = await createAccount(ada, { backend: 'claude', name: 'Perso' });

test('an anonymous caller is refused on every sign-in route', async () => {
  for (const [method, path] of [['POST', 'login'], ['GET', 'login'], ['POST', 'login/code'], ['DELETE', 'login']] as const) {
    const res = await call(method, `/api/backends/accounts/${adaPerso}/${path}`, { body: method === 'POST' ? {} : undefined });
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});

test('the daemon token and a mission token never start a sign-in', async () => {
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { bearer: DAEMON, body: {} })).status, 403);
  dbApi.createMission('mission-login', 'login-agent', 'brief', undefined, adaId);
  const secret = issueMissionApiToken('mission-login');
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { bearer: secret, body: {} })).status, 403);
});

test('a user never signs in someone else\'s account, granted or not', async () => {
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { cookie: bob, body: {} })).status, 404);
  assert.equal((await call('PUT', `/api/backends/accounts/${adaPerso}/grants`, { cookie: admin, body: { userIds: [bobId] } })).status, 200);
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { cookie: bob, body: {} })).status, 403,
    'a granted account is used, not signed in');
  assert.equal((await call('PUT', `/api/backends/accounts/${adaPerso}/grants`, { cookie: admin, body: { userIds: [] } })).status, 200);
});

test('a user signs their account in by pasting the code; nothing secret leaves', async () => {
  setBackendAccountStatus(adaPerso, 'reauth');
  const started = await call('POST', `/api/backends/accounts/${adaPerso}/login`, { cookie: ada, body: {} });
  assert.equal(started.status, 202);
  const waiting = await waitingFor(adaPerso, ada);
  assert.deepEqual(waiting.prompt, { kind: 'paste-code', url: 'https://claude.com/cai/oauth/authorize?code=true&state=abc' });

  const otherSession = await login('ada@example.com', 'ada-secret');
  assert.equal((await call('GET', `/api/backends/accounts/${adaPerso}/login`, { cookie: otherSession })).status, 404,
    'the flow belongs to the session that started it');
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login/code`, { cookie: otherSession, body: { code: CODE } })).status, 404);
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login/code`, { cookie: ada, body: { code: `${CODE}\nmore` } })).status, 400,
    'a line break would feed the CLI\'s next prompt');
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login/code`, { cookie: ada, body: { code: 'not a code' } })).status, 400);

  const sent = await call('POST', `/api/backends/accounts/${adaPerso}/login/code`, { cookie: ada, body: { code: CODE } });
  assert.equal(sent.status, 200);
  assert.ok(!sent.text.includes(CODE), 'the code is never echoed back');
  const done = await settled(adaPerso, ada);
  assert.equal(done.state, 'connected');
  assert.equal(done.identity, 'ada@perso.example');

  const row = getBackendAccount(adaPerso)!;
  assert.equal(row.status, 'active', 'signed in again: back in rotation');
  assert.equal(row.identity_label, 'ada@perso.example');
  const credential = join(accountConfigDir(adaPerso), '.credentials.json');
  assert.ok(existsSync(credential));
  if (process.platform !== 'win32') assert.equal(statSync(credential).mode & 0o777, 0o600);
  assert.equal(existsSync(accountLoginStagingDir(adaPerso)), false, 'no copy of the sign-in survives the flow');
  assert.ok(!logged.some((line) => line.includes(CODE) || line.includes('Secr3t')), 'the code never reaches a log');

  const page = (await call('GET', '/api/backends/accounts', { cookie: ada })).json;
  assert.deepEqual([...(page.backends as string[])].sort(), ['claude', 'codex'], 'where an account can be added');
  const listed = page.accounts as { id: string; connected: boolean; identity: string }[];
  const mine = listed.find((a) => a.id === adaPerso)!;
  assert.equal(mine.connected, true);
  assert.equal(mine.identity, 'ada@perso.example');
  assert.ok(dbApi.listAuditLog().some((entry) => entry.action === 'backend_account.connect' && entry.user_id === adaId));
});

test('the superadmin signs in an account for another user, audited', async () => {
  const bobWork = await createAccount(admin, { backend: 'claude', name: 'Work', ownerUserId: bobId });
  nextEmail = 'bob@work.example';
  const done = await connectClaude(bobWork, admin);
  assert.equal(done.state, 'connected');
  assert.equal(getBackendAccount(bobWork)!.owner_user_id, bobId, 'registered under the target user');
  const audit = dbApi.listAuditLog().find((entry) => entry.action === 'backend_account.connect' && entry.target?.includes(bobWork));
  assert.ok(audit);
  assert.equal(audit!.user_id, dbApi.getUserByEmail('admin@example.com')!.id);
  assert.ok(audit!.target!.includes(`owner:${bobId}`));
});

test('the same subscription under a second name is refused, and nothing is installed', async () => {
  const second = await createAccount(ada, { backend: 'claude', name: 'Second' });
  nextEmail = 'ada@perso.example';
  const done = await connectClaude(second, ada);
  assert.equal(done.state, 'failed');
  assert.equal(done.failure, 'duplicate');
  assert.equal(getBackendAccount(second)!.identity_key, null);
  assert.equal(existsSync(join(accountConfigDir(second), '.credentials.json')), false);
});

test('a reconnect as someone else is refused and the previous sign-in stays', async () => {
  const credential = join(accountConfigDir(adaPerso), '.credentials.json');
  const before = readFileSync(credential, 'utf8');
  nextEmail = 'stranger@example.com';
  const done = await connectClaude(adaPerso, ada);
  assert.equal(done.state, 'failed');
  assert.equal(done.failure, 'mismatch');
  assert.equal(done.identity, 'ada@perso.example', 'says who was expected');
  assert.equal(readFileSync(credential, 'utf8'), before);
  assert.equal(getBackendAccount(adaPerso)!.identity_label, 'ada@perso.example');
});

test('a wrong code fails the flow', async () => {
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { cookie: ada, body: {} })).status, 202);
  await waitingFor(adaPerso, ada);
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login/code`, { cookie: ada, body: { code: 'wrong#code' } })).status, 200);
  const done = await settled(adaPerso, ada);
  assert.equal(done.failure, 'code_rejected');
});

test('an attempt-specific cancel stays nonterminal until the child exits and staging is gone', async () => {
  const attemptId = await issue(adaPerso, ada);
  const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${attemptId}`;
  assert.equal((await call('POST', path, { cookie: ada, body: {} })).status, 202);
  const child = lastCli!;
  child.holdExit = true;
  const staging = accountLoginStagingDir(adaPerso);
  try {
    const pending = await call('DELETE', path, { cookie: ada });
    assert.deepEqual(pending.json.cancellation, { attemptId, outcome: 'stopping' });
    const read = await call('GET', path, { cookie: ada });
    assert.equal(read.json.login?.state, 'stopping');
    assert.equal(read.json.login?.prompt, null);
    assert.equal(existsSync(staging), true);
  } finally {
    child.exit(1);
  }
  const stopped = await call('DELETE', path, { cookie: ada });
  assert.deepEqual(stopped.json.cancellation, { attemptId, outcome: 'stopped' });
  assert.equal(existsSync(staging), false);
  assert.equal(logged.some((line) => line.startsWith('[account-login]') && line.includes(adaPerso)), false);
});

test('a pre-start cancel blocks its late start and does not cancel another attempt', async () => {
  const attemptId = await issue(adaPerso, ada);
  const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${attemptId}`;
  const before = lastCli;
  assert.deepEqual((await call('DELETE', path, { cookie: ada })).json.cancellation, { attemptId, outcome: 'stopped' });
  assert.equal((await call('POST', path, { cookie: ada, body: {} })).json.login?.state, 'failed');
  assert.equal(lastCli, before, 'the cancelled start never spawns');
  const otherId = await issue(adaPerso, ada);
  const other = `/api/backends/accounts/${adaPerso}/login?attemptId=${otherId}`;
  assert.equal((await call('POST', other, { cookie: ada, body: {} })).status, 202);
  assert.deepEqual((await call('DELETE', path, { cookie: ada })).json.cancellation, { attemptId, outcome: 'stopped' });
  assert.equal(lastCli!.signalCode, null);

  const refusedId = await issue(adaPerso, ada);
  const refused = `/api/backends/accounts/${adaPerso}/login?attemptId=${refusedId}`;
  const child = lastCli;
  assert.equal((await call('POST', refused, { cookie: ada, body: {} })).json.login?.state, 'failed');
  await call('DELETE', other, { cookie: ada });
  assert.equal((await call('POST', refused, { cookie: ada, body: {} })).json.login?.state, 'failed');
  assert.equal(lastCli, child, 'a refused start cannot spawn on replay after the hold clears');
});

/** Cancel an attempt until the daemon confirms it (the child exits first). */
async function stopAttempt(path: string, cookie: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const outcome = ((await call('DELETE', path, { cookie })).json['cancellation'] as { outcome?: string } | undefined)?.outcome;
    if (outcome === 'stopped') return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the attempt never stopped');
}

test('the attempt identity is the daemon\'s: an ID the caller minted is never admitted, whatever clock wrote it (R1)', async () => {
  // The browser's clock ahead of or behind the daemon's, by 1 s, 5 s and past
  // the start window: none of it is evidence, because the daemon never reads it.
  for (const skew of [0, 1_000, 5_000, -1_000, -5_000, -130_000]) {
    const minted = `${Date.now() + skew}.${crypto.randomUUID()}`;
    const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${minted}`;
    const before = lastCli;
    const started = await call('POST', path, { cookie: ada, body: {} });
    assert.equal(started.json.login?.state, 'unknown', `skew ${skew}`);
    assert.equal(lastCli, before, `a minted ID never spawns (skew ${skew})`);
    assert.deepEqual(started.json.login?.prompt, null);
  }
  // The issued one starts at once, and settles: Cancel is confirmed.
  for (let round = 0; round < 2; round++) {
    const attemptId = await issue(adaPerso, ada);
    assert.match(attemptId, /^\d{13}\.[0-9a-f-]{36}$/);
    const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${attemptId}`;
    const before = lastCli;
    const started = await call('POST', path, { cookie: ada, body: {} });
    assert.equal(started.status, 202);
    assert.notEqual(started.json.login?.state, 'unknown');
    assert.notEqual(lastCli, before, 'the issued attempt spawned its CLI');
    await stopAttempt(path, ada);
    assert.equal((await call('POST', path, { cookie: ada, body: {} })).json.login?.state, 'failed', 'a replay finds the receipt, never a second CLI');
  }
});

test('an issued attempt belongs to the session it was issued to', async () => {
  const attemptId = await issue(adaPerso, ada);
  const other = await login('ada@example.com', 'ada-secret');
  const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${attemptId}`;
  const before = lastCli;
  assert.equal((await call('POST', path, { cookie: other, body: {} })).json.login?.state, 'unknown');
  assert.equal(lastCli, before, 'another session cannot start it');
  assert.deepEqual((await call('DELETE', path, { cookie: other })).json['cancellation'], { attemptId, outcome: 'unknown' });
  // Its own session still can: the refusal above consumed nothing.
  assert.notEqual((await call('POST', path, { cookie: ada, body: {} })).json.login?.state, 'unknown');
  await stopAttempt(path, ada);
});

test('an unstarted attempt retires on the daemon\'s clock: its late start cannot spawn and its cancel is confirmed', async () => {
  setLoginOptions({ startWindowMs: 40 });
  try {
    const attemptId = await issue(adaPerso, ada);
    const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${attemptId}`;
    await new Promise((resolve) => setTimeout(resolve, 120));
    const before = lastCli;
    assert.equal((await call('POST', path, { cookie: ada, body: {} })).json.login?.state, 'failed');
    assert.equal(lastCli, before, 'a retired attempt never spawns');
    assert.deepEqual((await call('DELETE', path, { cookie: ada })).json['cancellation'], { attemptId, outcome: 'stopped' });
  } finally {
    setLoginOptions({ startWindowMs: 120_000 });
  }
});

test('issuing is bounded per session: the oldest unstarted attempt is retired, never left admissible', async () => {
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) ids.push(await issue(adaPerso, ada));
  const before = lastCli;
  const oldest = `/api/backends/accounts/${adaPerso}/login?attemptId=${ids[0]}`;
  assert.equal((await call('POST', oldest, { cookie: ada, body: {} })).json.login?.state, 'failed');
  assert.equal(lastCli, before);
  assert.deepEqual((await call('DELETE', oldest, { cookie: ada })).json['cancellation'], { attemptId: ids[0], outcome: 'stopped' });
  const newest = `/api/backends/accounts/${adaPerso}/login?attemptId=${ids[4]}`;
  assert.notEqual((await call('POST', newest, { cookie: ada, body: {} })).json.login?.state, 'unknown');
  await stopAttempt(newest, ada);
});

test('a cancelled flow stops the CLI and clears its staging', async () => {
  assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { cookie: ada, body: {} })).status, 202);
  await waitingFor(adaPerso, ada);
  const cli = lastCli!;
  assert.ok(existsSync(accountLoginStagingDir(adaPerso)));
  const cancelled = await call('DELETE', `/api/backends/accounts/${adaPerso}/login`, { cookie: ada });
  assert.equal(cancelled.json.login!.failure, 'cancelled');
  assert.equal(cli.signalCode, 'SIGTERM');
  assert.equal(existsSync(accountLoginStagingDir(adaPerso)), false);
});

test('an expired flow stops the CLI', async () => {
  setLoginOptions({ ttlMs: () => 150 });
  try {
    assert.equal((await call('POST', `/api/backends/accounts/${adaPerso}/login`, { cookie: ada, body: {} })).status, 202);
    const cli = lastCli!;
    const done = await settled(adaPerso, ada);
    assert.equal(done.failure, 'expired');
    assert.equal(done.prompt, null);
    assert.equal(cli.signalCode, 'SIGTERM');
  } finally {
    setLoginOptions({ ttlMs: () => 60_000 });
  }
});

test('codex signs in with a device code', async () => {
  const codex = await createAccount(ada, { backend: 'codex', name: 'GPT' });
  adaCodex = codex;
  // One account per provider: a second node for the same owner is the Surface's
  // documented conflict, not a silent second subscription.
  const second = await call('POST', '/api/backends/accounts', { cookie: ada, body: { backend: 'codex', name: 'Second' } });
  assert.equal(second.status, 409, second.text);
  assert.equal(second.json.code, 'backend_account_conflict');
  assert.equal((await call('POST', `/api/backends/accounts/${codex}/login`, { cookie: ada, body: {} })).status, 202);
  const waiting = await waitingFor(codex, ada);
  assert.deepEqual(waiting.prompt, { kind: 'device-code', url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345' });
  assert.ok(lastCli!.args.includes('--device-auth'));
  assert.ok(lastCli!.args.includes('cli_auth_credentials_store=file'), 'the sign-in is a file the missions can link to');
  assert.equal(lastCli!.env.OPENAI_API_KEY, '', 'an inherited key never signs the account in');
  assert.equal((await call('POST', `/api/backends/accounts/${codex}/login/code`, { cookie: ada, body: { code: 'ABCD' } })).status, 409,
    'a device flow takes no pasted code');
  nextEmail = 'ada@gpt.example';
  approveCodex();
  const done = await settled(codex, ada);
  assert.equal(done.state, 'connected');
  assert.equal(done.identity, 'ada@gpt.example');
  assert.ok(existsSync(join(accountConfigDir(codex), 'auth.json')));
});

// TODO #486: an npm codex runs `env node`, which the service's PATH does not hold.
test('codex login gets its own folder and a node on PATH, as a mission does', { skip: process.platform === 'win32' }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'timon-login-path-'));
  const [servicePath, cliDir, nodeDir] = ['service', 'cli', 'node'].map((name) => join(root, name));
  for (const dir of [servicePath!, cliDir!, nodeDir!]) mkdirSync(dir);
  writeFileSync(join(cliDir!, 'codex'), '#!/usr/bin/env node\n', { mode: 0o755 });
  writeFileSync(join(nodeDir!, 'node'), '', { mode: 0o755 });
  const inherited = process.env.PATH;
  process.env.PATH = servicePath;
  setLoginOptions({ resolveBin: (name) => name === 'codex' ? join(cliDir!, 'codex') : name === 'node' ? join(nodeDir!, 'node') : null });
  const codex = adaCodex === '' ? await createAccount(ada, { backend: 'codex', name: 'GPT launch path' }) : adaCodex;
  try {
    assert.equal((await call('POST', `/api/backends/accounts/${codex}/login`, { cookie: ada, body: {} })).status, 202);
    await waitingFor(codex, ada);
    assert.deepEqual(lastCli!.env.PATH?.split(posix.delimiter), [cliDir, servicePath, nodeDir],
      'the CLI folder first, the service PATH kept, then the node found elsewhere');
    assert.equal(lastSpawned, join(nodeDir!, 'node'), 'and the CLI runs on that node (#1211)');
    assert.equal(lastCli!.args[0], join(cliDir!, 'codex'));
  } finally {
    process.env.PATH = inherited;
    setLoginOptions({ resolveBin: () => null });
    await call('DELETE', `/api/backends/accounts/${codex}/login`, { cookie: ada });
    rmSync(root, { recursive: true, force: true });
  }
});

// #1211: the login runs outside the fence, so a Node CLI starts with the `node` the host
// chose, as a mission's does, never through the first `node` its `env node` line finds.
test('a Node CLI\'s login and its identity probe run on the node the host chose, not on its shebang', { skip: process.platform === 'win32' }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'timon-login-node-'));
  const [cliDir, nodeDir] = ['cli', 'node'].map((name) => join(root, name));
  for (const dir of [cliDir!, nodeDir!]) mkdirSync(dir);
  const claude = join(cliDir!, 'claude');
  const node = join(nodeDir!, 'node');
  writeFileSync(claude, '#!/usr/bin/env node\n', { mode: 0o755 });
  // A `node` beside the CLI: the one its shebang would take first, which must not run it.
  writeFileSync(join(cliDir!, 'node'), '', { mode: 0o755 });
  writeFileSync(node, '', { mode: 0o755 });
  setLoginOptions({ resolveBin: (name) => name === 'claude' ? claude : name === 'node' ? node : null });
  const id = await createAccount(ada, { backend: 'claude', name: 'Claude on node' });
  const probes = ranWith.length;
  try {
    nextEmail = 'ada@node.example';
    const done = await connectClaude(id, ada);
    assert.equal(done.state, 'connected', JSON.stringify(done));
    assert.equal(lastSpawned, node, 'the login CLI is started by the chosen node');
    assert.equal(lastCli!.args[0], claude, 'with the CLI as its script');
    assert.deepEqual(lastCli!.args.slice(1, 3), ['auth', 'login']);
    const probed = ranWith.slice(probes);
    assert.ok(probed.length > 0, 'the identity was probed');
    assert.ok(probed.every((cmd) => cmd === node), 'every probe runs on the chosen node');
  } finally {
    setLoginOptions({ resolveBin: () => null });
    rmSync(root, { recursive: true, force: true });
  }
});

test('a native CLI, or one with no node chosen, still starts by its own name', async () => {
  const id = await createAccount(ada, { backend: 'claude', name: 'Claude by name' });
  nextEmail = 'ada@byname.example';
  const done = await connectClaude(id, ada);
  assert.equal(done.state, 'connected', JSON.stringify(done));
  assert.equal(lastSpawned, 'claude');
  assert.deepEqual(lastCli!.args.slice(0, 2), ['auth', 'login']);
});

test('macOS claude signs in in place; a refused identity is signed out and waits for a reconnect', async () => {
  setLoginOptions({ platform: 'darwin' });
  try {
    const mac = await createAccount(ada, { backend: 'claude', name: 'Mac' });
    nextEmail = 'ada@perso.example';
    const done = await connectClaude(mac, ada);
    assert.equal(done.failure, 'duplicate');
    assert.ok(runs.some((args) => args.join(' ') === 'auth logout'));
    assert.equal(getBackendAccount(mac)!.status, 'reauth');
  } finally {
    setLoginOptions({ platform: 'linux' });
  }
});

test('deleting an account stops its flow', async () => {
  const doomed = await createAccount(ada, { backend: 'claude', name: 'Doomed' });
  assert.equal((await call('POST', `/api/backends/accounts/${doomed}/login`, { cookie: ada, body: {} })).status, 202);
  await waitingFor(doomed, ada);
  const cli = lastCli!;
  assert.equal((await call('DELETE', `/api/backends/accounts/${doomed}`, { cookie: ada })).status, 200);
  assert.equal(cli.signalCode, 'SIGTERM');
  assert.equal((await call('GET', `/api/backends/accounts/${doomed}/login`, { cookie: ada })).status, 404);
});

test('the pasted text may be the code or the final URL of the provider\'s page', () => {
  assert.equal(normalizeLoginCode('  abc_DEF-1#state.2 '), 'abc_DEF-1#state.2');
  assert.equal(normalizeLoginCode('https://platform.claude.com/oauth/code/callback?code=abc&state=xyz'), 'abc#xyz');
  assert.equal(normalizeLoginCode('https://example.com/?nothing=1'), null);
  assert.equal(normalizeLoginCode('two words'), null);
  assert.equal(normalizeLoginCode('a;rm -rf'), null);
  assert.equal(normalizeLoginCode('a+b/c=%2F#st=ate'), 'a+b/c=%2F#st=ate', 'any printable code the provider may show');
  assert.equal(normalizeLoginCode('abc\u0007def'), null);
});

test('a staging directory that cannot be removed never takes the daemon down', async () => {
  const attemptId = await issue(adaPerso, ada);
  const path = `/api/backends/accounts/${adaPerso}/login?attemptId=${attemptId}`;
  assert.equal((await call('POST', path, { cookie: ada, body: {} })).status, 202);
  setLoginOptions({ removeDir: () => { throw Object.assign(new Error('locked'), { code: 'EBUSY' }); } });
  try {
    const pending = await call('DELETE', path, { cookie: ada });
    assert.deepEqual(pending.json.cancellation, { attemptId, outcome: 'stopping' });
  } finally {
    setLoginOptions({ removeDir: (dir) => rmSync(dir, { recursive: true, force: true }) });
  }
  const stopped = await call('DELETE', path, { cookie: ada });
  assert.deepEqual(stopped.json.cancellation, { attemptId, outcome: 'stopped' });
});
