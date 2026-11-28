/**
 * An import only ever lands in a RobotYard home. Each case runs in its own
 * process: the legacy refusal reads the account's home, fixed at start.
 */
import './test-home.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const here = import.meta.dirname;

function scratch(fn: (user: string) => void): void {
  const user = mkdtempSync(join(tmpdir(), 'ry-import-guard-'));
  try { fn(user); } finally { rmSync(user, { recursive: true, force: true }); }
}

/** Runs `body` as a CLI would: no test seam, the given account home, `export.ts` loaded. */
function cli(user: string, body: string): { status: number | null; output: string } {
  const script = join(user, 'cli.mjs');
  writeFileSync(script, `
    const { exportTimon, importTimon } = await import(${JSON.stringify(join(here, 'export.ts'))});
    try { ${body} } catch (error) { console.log(error.message); process.exit(3); }
  `);
  const env: NodeJS.ProcessEnv = {
    ...process.env, HOME: user, USERPROFILE: user, ROBOTYARD_HOME: join(user, 'own-home'),
    TIMON_RESOURCE_GUARD_ENABLED: '0',
  };
  delete env.NODE_TEST_CONTEXT;
  delete env.TIMON_HOME;
  const r = spawnSync(process.execPath, [script], { env, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, output: r.stdout + r.stderr };
}

/** A small archive made from a RobotYard source folder. */
function archive(user: string): string {
  const source = join(user, 'source');
  mkdirSync(join(source, 'agents', 'imported'), { recursive: true });
  writeFileSync(join(source, 'agents', 'imported', 'config.json'), '{}');
  writeFileSync(join(source, 'timon.config.json'), '{}');
  const out = join(user, 'archive.tar.gz');
  const made = cli(user, `exportTimon({ out: ${JSON.stringify(out)}, home: ${JSON.stringify(source)} });`);
  assert.equal(made.status, 0, made.output);
  return out;
}

/** Names, sizes, times and bytes of every file under `dir`. */
function fingerprint(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => join(e.parentPath, e.name)).sort()
    .map((file) => {
      const s = statSync(file);
      return `${file} ${s.size} ${s.mtimeMs} ${s.isFile() ? createHash('sha256').update(readFileSync(file)).digest('hex') : ''}`;
    }).join('\n');
}

function seedForeign(dir: string): void {
  mkdirSync(join(dir, 'agents', 'mine'), { recursive: true });
  writeFileSync(join(dir, 'timon.db'), 'theirs');
  writeFileSync(join(dir, 'agents', 'mine', 'config.json'), '{}');
}

test('import refuses the old product homes, forced or not, and leaves them byte for byte', () => scratch((user) => {
  const file = archive(user);
  for (const name of ['.timon', '.pkos']) {
    const home = join(user, name);
    seedForeign(home);
    const link = join(user, `link-to-${name.slice(1)}`);
    symlinkSync(home, link);
    const before = fingerprint(home);
    for (const to of [home, join(home, 'inside'), link]) {
      const r = cli(user, `importTimon({ file: ${JSON.stringify(file)}, to: ${JSON.stringify(to)}, force: true });`);
      assert.equal(r.status, 3, `${to}: ${r.output}`);
      assert.match(r.output, /RobotYard refuses/);
    }
    assert.equal(fingerprint(home), before, name);
  }
}));

test('import refuses an inhabited folder without the marker, even with --force', () => scratch((user) => {
  const file = archive(user);
  const home = join(user, 'someone-elses');
  seedForeign(home);
  const before = fingerprint(home);
  const r = cli(user, `importTimon({ file: ${JSON.stringify(file)}, to: ${JSON.stringify(home)}, force: true });`);
  assert.equal(r.status, 3, r.output);
  assert.match(r.output, /missing or invalid robotyard-home\.json/);
  assert.equal(fingerprint(home), before);
}));

test('import into a new home marks it before its database, and a refused archive creates nothing', () => scratch((user) => {
  const file = archive(user);
  const home = join(user, 'fresh');
  const bad = join(user, 'bad.tar.gz');
  assert.equal(spawnSync('tar', ['-czf', bad, '-C', join(user, 'source'), '.']).status, 0);
  const refused = cli(user, `importTimon({ file: ${JSON.stringify(bad)}, to: ${JSON.stringify(home)} });`);
  assert.equal(refused.status, 3, refused.output);
  assert.equal(existsSync(home), false);

  const done = cli(user, `importTimon({ file: ${JSON.stringify(file)}, to: ${JSON.stringify(home)} });`);
  assert.equal(done.status, 0, done.output);
  const marker = JSON.parse(readFileSync(join(home, 'robotyard-home.json'), 'utf8')) as { product: string };
  assert.equal(marker.product, 'RobotYard');
  assert.ok(existsSync(join(home, 'agents', 'imported', 'config.json')));
}));

test('export never reads an old product home', () => scratch((user) => {
  const home = join(user, '.timon');
  seedForeign(home);
  const out = join(user, 'stolen.tar.gz');
  const r = cli(user, `exportTimon({ out: ${JSON.stringify(out)}, home: ${JSON.stringify(home)} });`);
  assert.equal(r.status, 3, r.output);
  assert.match(r.output, /RobotYard refuses the real ~\/\.timon/);
  assert.equal(existsSync(out), false);
}));
