import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const server = fileURLToPath(new URL('../..', import.meta.url));
const boot = "await import('./src/daemon/home-permissions-boot.ts')";

function probe(args: string[], home: string, vars: Record<string, string | undefined> = {}) {
  return spawnSync(process.execPath, args, {
    cwd: server, encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, NODE_TEST_CONTEXT: undefined, ROBOTYARD_TEST_SEAM: undefined, ROBOTYARD_HOME: undefined, TIMON_HOME: undefined, ...vars },
  });
}

function scratch(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 's5-home-'));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('missing and empty homes start with only the owner-only marker', () => scratch((dir) => {
  const empty = join(dir, 'empty');
  mkdirSync(empty);
  for (const home of [join(dir, 'missing'), empty]) {
    const r = probe(['-e', boot], dir, { ROBOTYARD_HOME: home });
    assert.equal(r.status, 0, r.stderr);
    const file = join(home, 'robotyard-home.json');
    assert.deepEqual(readdirSync(home), ['robotyard-home.json']);
    const marker = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(marker.product, 'RobotYard');
    assert.equal(marker.schema, 1);
    assert.match(marker.homeId, /^[0-9a-f-]{36}$/);
    assert.ok(Number.isFinite(marker.createdAt));
    if (process.platform !== 'win32') {
      assert.equal(statSync(home).mode & 0o777, 0o700);
      assert.equal(statSync(file).mode & 0o777, 0o600);
    }
  }
}));

test('legacy paths and non-empty foreign homes are refused without writing', () => scratch((dir) => {
  const foreign = join(dir, 'foreign');
  const wrong = join(dir, 'wrong-marker');
  mkdirSync(foreign);
  mkdirSync(wrong);
  const config = join(foreign, 'timon.config.json');
  writeFileSync(config, '{}\n');
  writeFileSync(join(wrong, 'robotyard-home.json'), '{"product":"another"}\n');
  const previous = statSync(config);
  for (const home of [join(dir, '.timon'), join(dir, '.pkos'), foreign, wrong]) {
    const r = probe(['./src/daemon/index.ts'], dir, { ROBOTYARD_HOME: home });
    assert.notEqual(r.status, 0, r.stdout);
    assert.ok(r.stderr.includes(home), r.stderr);
  }
  assert.equal(statSync(config).mtimeMs, previous.mtimeMs);
  assert.equal(readFileSync(config, 'utf8'), '{}\n');
  assert.deepEqual(readdirSync(foreign), ['timon.config.json']);
  assert.deepEqual(readdirSync(wrong), ['robotyard-home.json']);
}));

test('daemon ignores an inherited Timon home; CLI refuses it before reading config', () => scratch((dir) => {
  const previous = join(dir, '.timon');
  mkdirSync(previous);
  const config = join(previous, 'timon.config.json');
  writeFileSync(config, '{}\n');
  const guard = join(dir, 'deny-old-home.ts');
  writeFileSync(guard, `import fs from 'node:fs';
    const prefix = ${JSON.stringify(previous)};
    for (const method of ['readFileSync', 'existsSync', 'lstatSync']) {
      const original = fs[method];
      fs[method] = function(path, ...args) {
        if (String(path).startsWith(prefix)) {
          console.error('legacy filesystem access');
          process.exit(77);
        }
        return original.call(this, path, ...args);
      };
    }`);
  const vars = { TIMON_HOME: previous };
  const daemon = probe(['--preload', guard, '-e', boot], dir, vars);
  assert.equal(daemon.status, 0, daemon.stderr);
  assert.ok(existsSync(join(dir, '.robotyard', 'robotyard-home.json')));
  const cli = probe(['--preload', guard, './bin/robot', 'service', 'install', '--dry-run'], dir, vars);
  assert.equal(cli.status, 1, cli.stderr);
  assert.ok(cli.stderr.includes(`robot refuses inherited TIMON_HOME: ${previous}`), cli.stderr);
  assert.doesNotMatch(cli.stderr, /legacy filesystem access/);
}));

test('a CLI dry run on a new home leaves it marked, so the next command and the daemon accept it', () => scratch((dir) => {
  const run = () => probe(['./bin/robot', 'service', 'install', '--dry-run'], dir);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const home = join(dir, '.robotyard');
  assert.ok(existsSync(join(home, 'robotyard-home.json')), `marker missing beside ${readdirSync(home)}`);
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  const daemon = probe(['-e', boot], dir);
  assert.equal(daemon.status, 0, daemon.stderr);
}));
