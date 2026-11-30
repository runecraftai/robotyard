/**
 * Slice S1 criterion 2 and 3: the first RobotYard owner makes their account
 * locally — no mailed code, one first admin, one host-only browser session —
 * and a refused form writes nothing.
 *
 * The routes are mounted exactly as the bundled plugin mounts them
 * (`BUNDLED_USER_ROUTES`), not with a test-only option: this is the packaged
 * path, and the daemon's own authentication middleware sits in front of it.
 */
import { Database } from 'bun:sqlite';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const home = mkdtempSync(join(tmpdir(), 'robotyard-local-admin-'));
process.env.TIMON_HOME = home;
process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';
writeFileSync(join(home, 'timon.config.json'), JSON.stringify({ daemon: { authThrottle: { maxAttempts: 1000 } } }));

const { createDaemonAuthMiddleware } = await import('../http/auth.js');
const { BUNDLED_USER_ROUTES, registerRoutes } = await import('./routes.js');
const { SESSION_COOKIE } = await import('../../users/session.js');
const { dbApi } = await import('../../db.js');

const TOKEN = 'witness-daemon-token';
const daemon = express();
daemon.use(createDaemonAuthMiddleware({ token: TOKEN, required: true }));
daemon.use(express.json());
registerRoutes(daemon, BUNDLED_USER_ROUTES);
const server = daemon.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => { server.close(); });

type Json = Record<string, unknown>;

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as Json) : {}, res };
}

function sessionCookie(res: Response): string {
  for (const line of res.headers.getSetCookie()) {
    const match = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(line);
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return '';
}

const EMAIL = 'owner@example.com';
const PASSWORD = 'local-password';
const account = { email: EMAIL, name: 'Owner', password: PASSWORD };

test('a fresh bundled home asks for a local account, never an emailed code', async () => {
  const me = await (await fetch(`${base}/api/auth/me`)).json() as Json;

  assert.equal(me.needsSetup, true);
  assert.equal(me.user, null);
  assert.equal(me.setupRequiresEmailCode, false);
  assert.equal(me.emailUnverified, false);
});

test('an invalid field is refused on the account step and writes no user', async () => {
  const short = await post('/api/auth/setup', { ...account, password: 'seven77' });
  assert.equal(short.status, 400);
  assert.equal(short.json.code, 'setup_fields_required');
  const noEmail = await post('/api/auth/setup', { ...account, email: 'not-an-address' });
  assert.equal(noEmail.status, 400);
  assert.equal(noEmail.json.code, 'setup_fields_required');
  assert.equal(dbApi.countUsers(), 0);
  assert.equal(sessionCookie(short.res), '');
});

test('two simultaneous admissions create one account and one session', async () => {
  const [first, second] = await Promise.all([
    post('/api/auth/setup', account),
    post('/api/auth/setup', account),
  ]);
  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [201, 409]);
  assert.equal(dbApi.countUsers(), 1);
  const conflict = first.status === 409 ? first : second;
  // The loser is one of the two documented refusals; the legacy shape (`{error}`) is normalized by the browser client.
  assert.match(String(conflict.json.code ?? conflict.json.error), /^(already_set_up|setup_in_progress)$/);

  const created = first.status === 201 ? first : second;
  const cookie = sessionCookie(created.res);
  assert.ok(cookie, 'the account opens one browser session');
  // Host-only, scoped and unreadable from script: exactly what the daemon issued.
  const line = created.res.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE}=`))!;
  assert.match(line, /Path=\//);
  assert.match(line, /HttpOnly/);
  assert.match(line, /SameSite=Lax/);
  assert.doesNotMatch(line, /Domain=/i);

  // The password is stored as a scrypt hash, never as the text that was sent.
  const db = new Database(join(home, 'timon.db'), { readonly: true });
  const row = db.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
  db.close();
  assert.match(row.password_hash, /^scrypt\$/);
  assert.equal(row.password_hash.includes(PASSWORD), false);
  assert.equal(JSON.stringify(created.json).includes(PASSWORD), false);

  const me = await (await fetch(`${base}/api/auth/me`, { headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(cookie)}` } })).json() as Json;
  assert.equal((me.user as Json).email, EMAIL);
  assert.equal(me.needsSetup, false);
  assert.equal(me.setupRequiresEmailCode, false);
  assert.equal(me.emailUnverified, false, 'a local account has no address waiting for a code');
  assert.equal(dbApi.userEmailUnverified(dbApi.getUserByEmail(EMAIL)!.id), false);
});

test('the account exists once: a later admission is refused without a second user', async () => {
  const again = await post('/api/auth/setup', { ...account, email: 'second@example.com' });
  assert.equal(again.status, 409);
  assert.equal(again.json.code, 'already_set_up');
  assert.equal(dbApi.countUsers(), 1);
});
