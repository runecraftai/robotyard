/**
 * A case whose subject reads the account's home. Bun fixes `os.homedir()` at
 * process start, so such a case runs in its own process, started with a scratch
 * HOME (the shape of `fence-provider-coverage.test.ts`). There `caseHome()` is
 * that folder. Node reads HOME at each call and runs the case as it is.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../..', import.meta.url));

export const caseHome = (): string | undefined => process.env.RY_CASE_HOME;

export function testWithOwnHome(file: string, title: string, body: () => void | Promise<void>): void {
  if (!process.versions.bun || process.env.RY_CASE_HOME) {
    test(title, body);
    return;
  }
  test(title, { timeout: 120_000 }, () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'ry-case-home-')));
    try {
      const only = `^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
      const run = spawnSync(process.execPath, ['test', '--isolate', '--timeout=110000', file, '-t', only], {
        cwd: server, encoding: 'utf8', timeout: 115_000, env: { ...process.env, HOME: home, USERPROFILE: home, RY_CASE_HOME: home },
      });
      const output = `${run.stdout}${run.stderr}`;
      assert.equal(run.status, 0, output);
      assert.match(output, /^ 1 pass$/m, 'the case ran, once');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
}
