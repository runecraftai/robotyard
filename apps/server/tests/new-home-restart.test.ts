import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import Database from '../src/daemon/db/sqlite-compat.js';

const serverDir = fileURLToPath(new URL('..', import.meta.url));
const fixtureDir = join(serverDir, 'src/daemon/plugins/fixtures/kv-record');

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

// developer.unsignedPlugins has no environment override: write it into the new
// RobotYard home after the first full boot and before starting with the fixture.
test('a brand-new RobotYard home reads back the exact fixture record after restart', { timeout: 90_000 }, async () => {
  const scratch = mkdtempSync(join(tmpdir(), 's5-restart-'));
  const fakeUser = join(scratch, 'user');
  const home = join(scratch, 'new-home');
  mkdirSync(fakeUser);
  const previous = readdirSync(fakeUser);
  let running: ChildProcess | undefined;
  let finished: Promise<number | null> | undefined;
  let output = '';
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const base = `${origin}/api/plugins/fixture-kv/record`;
  const dbFile = join(home, 'timon.db');

  async function start() {
    output = '';
    const child = spawn(process.execPath, ['dist/index.js'], {
      cwd: serverDir, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        // Don't probe the operator's installed tools: this is a bare home.
        PATH: process.platform === 'win32' ? process.env.SystemRoot : '/usr/bin:/bin',
        HOME: fakeUser, USERPROFILE: fakeUser, TMPDIR: scratch,
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(scratch, 'bun-cache'),
        ROBOTYARD_HOME: home, PORT: String(port), NODE_ENV: 'production',
        TIMON_APP_ENABLED: '0', TIMON_RESOURCE_GUARD_ENABLED: '0',
      },
    });
    running = child;
    child.stdout.on('data', (text) => { output += text; });
    child.stderr.on('data', (text) => { output += text; });
    finished = new Promise((resolve) => child.once('exit', resolve).once('error', () => resolve(null)));
    for (let i = 0; i < 150; i++) {
      assert.ok(child.exitCode === null && child.pid, output);
      const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1_000) }).catch(() => null);
      if (response?.status === 200) return;
      await delay(100);
    }
    assert.fail(`daemon never became ready:\n${output}`);
  }

  async function stop() {
    running?.kill('SIGTERM');
    const code = await finished;
    running = undefined;
    assert.equal(code, 0, output);
  }

  const headers = () => ({
    Authorization: `Bearer ${readFileSync(join(home, 'daemon-token'), 'utf8').trim()}`,
    'Content-Type': 'application/json',
  });

  try {
    assert.equal(existsSync(home), false);
    await start();
    await stop();
    assert.ok(existsSync(join(home, 'robotyard-home.json')));
    const config = join(home, 'timon.config.json');
    const current = existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')) : {};
    writeFileSync(config, JSON.stringify({ ...current, developer: { ...current.developer, unsignedPlugins: true } }));
    const root = join(home, 'plugins');
    const packages = join(root, 'node_modules/@fixtures');
    mkdirSync(packages, { recursive: true });
    symlinkSync(fixtureDir, join(packages, 'kv-record'), 'dir');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { '@fixtures/kv-record': 'file:fixture' } }));

    await start();
    const value = `s5-${randomUUID()}`;
    const put = await fetch(base, { method: 'PUT', headers: headers(), body: JSON.stringify({ value }) });
    assert.equal(put.status, 200, `${await put.clone().text()}\n${output}`);
    const record = await put.json() as { id: string; value: string };
    assert.match(record.id, /^[0-9a-f-]{36}$/);
    assert.equal(record.value, value);
    await stop();

    const db = new Database(dbFile, { readonly: true });
    try {
      assert.equal(db.prepare('SELECT count(*) FROM __drizzle_migrations').pluck().get(), 2);
    } finally { db.close(); }

    await start();
    const read = await fetch(`${base}/${record.id}`, { headers: headers() });
    assert.equal(read.status, 200, await read.clone().text());
    assert.deepEqual(await read.json(), record);
    await stop();
    assert.deepEqual(readdirSync(fakeUser), previous);
  } finally {
    if (running) {
      running.kill('SIGKILL');
      await finished;
    }
    rmSync(scratch, { recursive: true, force: true });
  }
});
