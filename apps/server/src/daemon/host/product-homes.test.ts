/** The product homes under the account home: never a plugin's credential folder, never a mission's reading. */
import '../test-home.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { isForeignHome } from '../home-identity.js';
import { protectedHomeDirProblem } from '../backends/credential-home-dirs.js';
import { DEFAULT_DENY_HOME_DIRS } from './isolation.js';

test('no provider may declare a product home, or anything in it, as its credential folder', () => {
  for (const dir of ['.robotyard', '.robotyard/secrets', '.robotyard-dev', '.RobotYard', '.timon', '.timon-dev', '.pkos']) {
    assert.match(protectedHomeDirProblem(dir) ?? '', /holds credentials that belong to the user/, dir);
  }
  assert.equal(protectedHomeDirProblem('.acme'), null);
});

test('the default fence denies the other product homes', () => {
  for (const dir of ['.timon', '.timon-dev', '.pkos']) assert.ok(DEFAULT_DENY_HOME_DIRS.includes(dir), dir);
});

test('nothing is read from a legacy home, nor from an unmarked folder holding a database or a configuration', () => {
  for (const home of [join(homedir(), '.timon'), join(homedir(), '.pkos', 'x')]) assert.equal(isForeignHome(home), true, home);
  const dir = mkdtempSync(join(tmpdir(), 'ry-foreign-'));
  try {
    assert.equal(isForeignHome(dir), false);
    writeFileSync(join(dir, 'timon.config.json'), '{}');
    assert.equal(isForeignHome(dir), true);
    writeFileSync(join(dir, 'robotyard-home.json'), '{}');
    assert.equal(isForeignHome(dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no grant opens another product home to a mission, whatever asks for it', async () => {
  const { resolveFence } = await import('./isolation.js');
  const { TimonConfigSchema } = await import('../config/schema.js');
  const user = realpathSync(mkdtempSync(join(tmpdir(), 'ry-grant-')));
  try {
    const own = join(user, 'ry-home');
    const theirs = join(user, '.timon', 'workspace', 'task');
    for (const dir of [own, theirs]) mkdirSync(dir, { recursive: true });
    const policy = resolveFence(TimonConfigSchema.parse({}), { timonHome: own, home: user, cwd: theirs, missionId: 'probe', platform: 'linux' });
    const opened = [...policy.ro, ...policy.rw, ...policy.exec].filter((path) => path.startsWith(join(user, '.timon')));
    assert.deepEqual(opened, []);
    assert.ok(policy.ignored.some((entry) => /another product's home/.test(entry.reason)), JSON.stringify(policy.ignored));
  } finally {
    rmSync(user, { recursive: true, force: true });
  }
});
