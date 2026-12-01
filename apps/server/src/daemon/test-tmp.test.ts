/**
 * A taken scratch name is retried, never adopted: the preload runs in every
 * test process, so a leftover `<pid>-<random>` of a killed process (or a
 * recycled pid) used to abort that whole file with EEXIST and left the S5
 * regression gate with a runner error it could not account for.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT_NAME, setupScratch } from './test-tmp.js';

const rootOf = (realTmp: string): string => join(realTmp, ROOT_NAME);

test('a name already taken is retried with new randomness instead of aborting', () => {
  const realTmp = mkdtempSync(join(tmpdir(), 's5-taken-'));
  const env = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
  try {
    const root = rootOf(realTmp);
    mkdirSync(join(root, `${process.pid}-aaaaaa`), { recursive: true, mode: 0o700 });
    const names = ['aaaaaa', 'bbbbbb'];
    const { dir, cleanup } = setupScratch({ realTmp, random: () => names.shift() ?? 'cccccc' });
    try {
      assert.equal(dir, join(root, `${process.pid}-bbbbbb`));
      assert.ok(statSync(dir).isDirectory());
      // The taken one is the leftover of a dead run, not this process's dir.
      assert.deepEqual(readdirSync(root).sort(), [`${process.pid}-aaaaaa`, `${process.pid}-bbbbbb`].sort());
    } finally {
      cleanup();
    }
    assert.deepEqual(readdirSync(root), [`${process.pid}-aaaaaa`]);
  } finally {
    Object.assign(process.env, env);
    rmSync(realTmp, { recursive: true, force: true });
  }
});

test('sixteen taken names in a row is reported, not silently reused', () => {
  const realTmp = mkdtempSync(join(tmpdir(), 's5-taken-all-'));
  try {
    mkdirSync(join(rootOf(realTmp), `${process.pid}-aaaaaa`), { recursive: true, mode: 0o700 });
    assert.throws(() => setupScratch({ realTmp, random: () => 'aaaaaa' }), /already taken/);
  } finally {
    rmSync(realTmp, { recursive: true, force: true });
  }
});
