/**
 * The packaged entry (§`## Surface`: "the packaged entry serves the Vite build,
 * with an SPA fallback only on approved document paths").
 *
 * The installed daemon is a private loopback service; the browser talks to the
 * gateway entry, and the entry is what serves `apps/web/dist`. This boots that
 * entry exactly as an install does — `bin/robotyard-serve.mjs`, no test mount —
 * and asks it for the documents and the paths that must not answer.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const serverDir = fileURLToPath(new URL('..', import.meta.url));
const webBuild = fileURLToPath(new URL('../src/test-fixtures/web-build/', import.meta.url));

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => probe.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = probe.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve())));
  return address.port;
}

const scratch = mkdtempSync(join(tmpdir(), 'robotyard-serve-'));
const pkg = JSON.parse(readFileSync(join(serverDir, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
/**
 * The documented command, exactly as `bun run serve` runs it: parsed out of
 * `package.json` so the test cannot drift from what an install starts (it used
 * to spawn `process.execPath`, which hid a `node` script and its crash).
 */
const serveCommand = pkg.scripts.serve ?? '';
const [serveProgram, ...serveArgs] = serveCommand.split(/\s+/).filter((part) => part !== '');
let child: ChildProcess | undefined;
let origin = '';

test.before(async () => {
  assert.ok(existsSync(join(serverDir, 'dist', 'gateway', 'main.js')), 'the shipped gateway is built (pretest builds it)');
  assert.equal(serveProgram, 'bun', 'the packaged entry runs under Bun: Elysia cannot listen through Node');
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  let output = '';
  child = spawn(serveProgram!, serveArgs, {
    cwd: serverDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(port),
      ROBOTYARD_WEB_ROOT: webBuild,
      // A port nothing listens on: the documents must not need the daemon, and
      // no test request may reach the owner's installation.
      ROBOTYARD_DAEMON_URL: 'http://127.0.0.1:1',
      HOME: scratch,
      TMPDIR: scratch,
    },
  });
  child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
  child.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
  for (let i = 0; i < 100; i += 1) {
    const response = await fetch(`${origin}/`, { headers: { host: `localhost:${port}` }, signal: AbortSignal.timeout(500) }).catch(() => null);
    if (response !== null) return;
    if (child.exitCode !== null) break;
    await delay(100);
  }
  assert.fail(`the packaged entry never answered:\n${output}`);
});

test.after(() => {
  child?.kill('SIGTERM');
});

function get(path: string, host?: string): Promise<Response> {
  return fetch(`${origin}${path}`, { headers: { host: host ?? new URL(origin).host }, redirect: 'manual' });
}

test('the packaged entry serves the interface through the gateway on the approved documents', async () => {
  for (const path of ['/', '/onboarding', '/login', '/bots', '/setup/agent']) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html/, path);
    assert.match(await response.text(), /<div id="root">/, path);
  }
});

test('the packaged entry serves the bundled assets of that build', async () => {
  const response = await get('/assets/app.js');

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/javascript/);
  assert.match(await response.text(), /robotyard/);
});

test('an unlisted document is a 404, never the shell', async () => {
  for (const path of ['/pantheon', '/threads/42', '/onboarding/extra']) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(await response.text(), /<div id="root">/, path);
  }
});

test('a rebound Host gets no document at all', async () => {
  for (const path of ['/', '/onboarding', '/assets/app.js']) {
    const response = await get(path, 'rebind.evil.example');
    assert.equal(response.status, 403, path);
  }
});
