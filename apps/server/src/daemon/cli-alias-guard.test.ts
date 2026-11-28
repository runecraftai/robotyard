/**
 * `timon`, the old name missions call: it answers inside a mission only, and no
 * command-line path reaches another product's home, token or port.
 */
import './test-home.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { refuseLegacyHome } from './home-identity.js';
import { MISSION_BIN_DIR, withMissionBin } from './host/mission-bin.js';

const server = join(import.meta.dirname, '..', '..');
const helpers = await import(join(server, 'bin', 'robot-home.mjs')) as {
  ROBOTYARD_DEFAULT_PORT: number;
  robotYardCliHome: (env: NodeJS.ProcessEnv, opts?: { inheritedAllowed?: boolean }) => string;
  ownsDaemonToken: (home: string, env: NodeJS.ProcessEnv) => boolean;
  refuseLegacyHome: (home: string) => void;
};
const { resolveApiUrl } = await import(join(server, 'bin', 'cli-api.mjs')) as { resolveApiUrl: (home: string) => string };

function scratch(fn: (user: string) => void): void {
  const user = mkdtempSync(join(tmpdir(), 'ry-alias-'));
  try { fn(user); } finally { rmSync(user, { recursive: true, force: true }); }
}

/** A user home holding another product's home, and a preload that ends the process on any read of it. */
function withLegacy(user: string): { guard: string } {
  mkdirSync(join(user, '.timon'));
  writeFileSync(join(user, '.timon', 'daemon-token'), 'theirs\n');
  const guard = join(user, 'guard.mjs');
  writeFileSync(guard, `import fs from 'node:fs';
    const prefix = ${JSON.stringify(join(user, '.timon'))};
    for (const method of ['readFileSync', 'readdirSync', 'openSync']) {
      const original = fs[method];
      fs[method] = function (path, ...args) {
        if (String(path).startsWith(prefix)) { console.error('legacy filesystem access'); process.exit(77); }
        return original.call(this, path, ...args);
      };
    }`);
  return { guard };
}

/** The command as a person or a mission runs it: no test seam. */
function run(file: string, args: string[], user: string, vars: NodeJS.ProcessEnv = {}, preload?: string) {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: user, USERPROFILE: user, ...vars };
  const r = spawnSync(process.execPath, [...(preload ? ['--preload', preload] : []), join(server, file), ...args], { env, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, output: r.stdout + r.stderr };
}

test('outside a mission the alias does nothing, and names the command to run', () => scratch((user) => {
  const { guard } = withLegacy(user);
  const r = run('bin/timon', ['list'], user, {}, guard);
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /inside a RobotYard mission only.*`robot`/s);
  // `.bun` is the runtime's own cache.
  assert.deepEqual(readdirSync(user).filter((entry) => entry !== '.bun').sort(), ['.timon', 'guard.mjs']);
}));

test('inside a mission the alias answers on the RobotYard home, never the old one', () => scratch((user) => {
  const { guard } = withLegacy(user);
  const mission = { TIMON_MISSION_ID: 'mission-1' };
  const ok = run('bin/timon', ['--help'], user, mission, guard);
  assert.equal(ok.status, 0, ok.output);
  assert.doesNotMatch(ok.output, /legacy filesystem access/);

  const link = join(user, 'linked');
  symlinkSync(join(user, '.timon'), link);
  for (const vars of [{ ROBOTYARD_HOME: join(user, '.timon') }, { TIMON_HOME: join(user, '.timon') }, { ROBOTYARD_HOME: link }]) {
    const refused = run('bin/timon', ['--help'], user, { ...mission, ...vars }, guard);
    assert.equal(refused.status, 1, refused.output);
    assert.match(refused.output, /RobotYard refuses the real ~\/\.timon/);
    assert.doesNotMatch(refused.output, /legacy filesystem access/);
  }
}));

test('`robot` refuses an inherited home outside a mission and an unmarked inhabited one', () => scratch((user) => {
  const foreign = join(user, 'foreign');
  mkdirSync(foreign);
  writeFileSync(join(foreign, 'timon.db'), 'theirs');
  const inherited = run('bin/robot', ['--help'], user, { TIMON_HOME: foreign });
  assert.equal(inherited.status, 1);
  assert.match(inherited.output, /refuses inherited TIMON_HOME/);
  const unmarked = run('bin/robot', ['--help'], user, { ROBOTYARD_HOME: foreign });
  assert.equal(unmarked.status, 1);
  assert.match(unmarked.output, /missing or invalid robotyard-home\.json/);
  assert.deepEqual(readdirSync(foreign), ['timon.db']);
}));

test('helpers default to the RobotYard home and port, and read a token only from a marked home', () => scratch((user) => {
  assert.equal(helpers.ROBOTYARD_DEFAULT_PORT, 4310);
  assert.equal(resolveApiUrl(user), 'http://localhost:4310');
  assert.equal(helpers.robotYardCliHome({}), join(process.env.HOME ?? '', '.robotyard'));
  assert.throws(() => helpers.robotYardCliHome({ TIMON_HOME: '/elsewhere' }, { inheritedAllowed: false }), /inherited TIMON_HOME/);
  assert.equal(helpers.robotYardCliHome({ TIMON_HOME: '/elsewhere' }, { inheritedAllowed: true }), '/elsewhere');
  assert.equal(helpers.ownsDaemonToken(user, {}), false);
  writeFileSync(join(user, 'robotyard-home.json'), JSON.stringify({ product: 'RobotYard' }));
  assert.equal(helpers.ownsDaemonToken(user, {}), true);
}));

test('the command-line and daemon refusals of the old homes agree', () => {
  const user = process.env.HOME ?? '';
  for (const path of [join(user, '.timon'), join(user, '.timon', 'x'), join(user, '.pkos'), join(user, '.robotyard'), join(user, '.timonx')]) {
    const refused = (fn: (home: string) => void) => { try { fn(path); return false; } catch { return true; } };
    assert.equal(refused(helpers.refuseLegacyHome), refused(refuseLegacyHome), path);
  }
});

test('a mission finds its own `robot` and `timon` before any other on the PATH', { skip: process.platform === 'win32' }, () => scratch((user) => {
  const other = join(user, 'other-bin');
  mkdirSync(other);
  for (const name of ['robot', 'timon']) writeFileSync(join(other, name), '#!/bin/sh\necho another product\n', { mode: 0o755 });
  const home = join(user, '.robotyard');
  const env = withMissionBin({ PATH: [other, '/usr/bin', '/bin'].join(delimiter), HOME: user, TIMON_MISSION_ID: 'mission-1' }, process.platform, home);
  assert.equal(env.PATH?.split(delimiter)[0], MISSION_BIN_DIR);
  assert.equal(env.ROBOTYARD_HOME, home);
  assert.equal(withMissionBin(env, process.platform, home).PATH, env.PATH, 'applied twice, listed once');
  for (const name of ['robot', 'timon']) {
    assert.ok(existsSync(join(MISSION_BIN_DIR, name)));
    const found = spawnSync('/bin/sh', ['-c', `command -v ${name}; ${name} --help`], { env, encoding: 'utf8', timeout: 60_000 });
    assert.equal(found.status, 0, found.stdout + found.stderr);
    assert.equal(found.stdout.split('\n')[0], join(MISSION_BIN_DIR, name));
    assert.doesNotMatch(found.stdout, /another product/);
  }
}));
