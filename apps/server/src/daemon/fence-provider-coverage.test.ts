import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('../../tests/helpers/fence-provider-coverage.ts', import.meta.url));

// Bun caches os.homedir(). Use real startup env, not a mock or a HOME change
// in a running process. Each assertion gets a fresh user and daemon home.
function runFixture(...args: string[]): string[] {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'ry-fence-')));
  const home = join(scratch, 'user');
  try {
    mkdirSync(home, { mode: 0o700 });
    const child = spawnSync(process.execPath, [fixture, ...args], {
      encoding: 'utf8', timeout: 30_000,
      env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        HOME: home, USERPROFILE: home, TMPDIR: scratch, TEMP: scratch, TMP: scratch,
        XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
        XDG_DATA_HOME: join(home, '.local', 'share'), XDG_STATE_HOME: join(home, '.local', 'state'),
        NODE_TEST_CONTEXT: 'bun-test', NODE_ENV: 'test',
      },
    });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`);
    return child.stdout.trimEnd().split(/\r?\n/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const listing = runFixture('list').find((line) => line.startsWith('FENCE_CASES '));
assert.ok(listing, 'child did not enumerate fence cases');
const cases = JSON.parse(listing.slice('FENCE_CASES '.length)) as { name: string; skip: boolean }[];
assert.ok(cases.length > 0);
assert.equal(new Set(cases.map(({ name }) => name)).size, cases.length, 'duplicate fence case name');
for (const { name, skip } of cases) {
  test(name, { skip, timeout: 35_000 }, () => {
    assert.ok(runFixture('case', name).includes('FENCE_CASE_PASSED'), 'child did not run the requested fence assertion');
  });
}
