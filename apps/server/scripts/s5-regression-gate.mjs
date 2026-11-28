#!/usr/bin/env bun
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseJunit } from './s5-suite-compare.mjs';

const repo = new URL('../../../', import.meta.url);
const identity = ({ file, title }) => `${file}\0${title}`;

// Eleven inherited absences re-measured on this delivery with stock isolated
// Bun, not taken from S4 or the earlier D1 proof. This is the limit, not a
// claim that the full suite contains only eleven failures.
const inherited = new Map([
  [identity({ file: 'apps/server/tests/docs-local.test.ts', title: 'loads a packaged export, and the checkout when no export exists' }), 'apps/docs/scripts/export-markdown.mjs'],
  [identity({ file: 'apps/server/src/daemon/data-version-plugins.test.ts', title: 'TIM-0068: the desktop reads a partial backup recorded by the daemon as partial, and says it once' }), 'apps/desktop/src/data-restore.ts'],
  [identity({ file: 'apps/server/src/daemon/native-browser-mcp.test.ts', title: 'the Google refusal rule of the browser MCP is the one the browser panel applies' }), 'apps/web/src/lib/google-signin.ts'],
  ...[
    'bash -n: the script parses',
    '--dry-run: clone, builds, unit with installDir, linger, enable --now, doctor, zero real systemctl',
    '--dry-run is idempotent: a clone already there becomes a pull --ff-only',
    'Node < 20 is refused before any clone',
    'a missing git is refused',
    'without --dry-run, a TIMON mission is refused (nothing is launched)',
    'a live unit pointing elsewhere is refused, even in dry-run',
    'an existing target folder outside git is refused',
  ].map((title) => [identity({ file: 'apps/server/src/daemon/install-linux.test.ts', title }), 'scripts/install-linux.sh']),
]);

export function checkRun(xml, summary, exitCode, present = (path) => existsSync(new URL(path, repo))) {
  const cases = parseJunit(xml);
  const failed = cases.filter((c) => c.status === 'fail');
  const counts = xml.match(/<testsuites\b[^>]*\btests="(\d+)"[^>]*\bfailures="(\d+)"/);
  const footer = summary.match(/^\s*(\d+) fail\s*\nRan ([\d,]+) tests? across /m);
  // Bun can report file-load errors only in the console totals.
  const runnerErrors = summary.match(/^ *([1-9]\d*) errors? *$/m);
  if (runnerErrors || /<error\b/.test(xml)) {
    throw new Error(`Bun reported ${runnerErrors?.[1] ?? 'unclassified'} runner error(s) outside the named baseline`);
  }
  // A partial report, crash, or failure without a matching case never passes.
  if (!counts || !footer || !xml.trimEnd().endsWith('</testsuites>') || !cases.length
    || Number(counts[1]) !== cases.length || Number(footer[2].replaceAll(',', '')) !== cases.length
    || Number(counts[2]) !== failed.length || Number(footer[1]) !== failed.length
    || exitCode !== (failed.length ? 1 : 0)) {
    throw new Error('Bun did not complete with matching test totals');
  }
  const expected = new Map(inherited);
  const known = [];
  const regressions = [];
  for (const c of failed) {
    const id = identity(c);
    const prerequisite = expected.get(id);
    if (prerequisite && !present(prerequisite)) {
      expected.delete(id);
      known.push(`${c.file} :: ${c.title} (missing ${prerequisite})`);
    } else {
      regressions.push(`${c.file} :: ${c.title}`);
    }
  }
  return { known, regressions };
}

function selfTest() {
  const xml = (file, title) => `<testsuites tests="1" failures="1"><testsuite file="${file}"><testcase name="${title}"><failure /></testcase></testsuite></testsuites>`;
  const summary = '0 pass\n 1 fail\nRan 1 test across 1 file.\n';
  const file = 'src/daemon/install-linux.test.ts';
  const title = 'bash -n: the script parses';
  const report = xml(file, title);
  assert.equal(checkRun(report, summary, 1, () => false).known.length, 1);
  assert.equal(checkRun(report, summary, 1, () => true).regressions.length, 1);
  assert.equal(checkRun(xml(file, `${title} (changed)`), summary, 1, () => false).regressions.length, 1);
  assert.equal(checkRun(xml('tests/other.test.ts', title), summary, 1, () => false).regressions.length, 1);
  assert.throws(() => checkRun(report, summary.replace('1 fail', '1 fail\n 1 error'), 1), /1 runner error/);
  const passing = report.replace('failures="1"', 'failures="0"').replace('<failure />', '');
  assert.deepEqual(checkRun(passing, summary.replace('1 fail', '0 fail'), 0), { known: [], regressions: [] });
  assert.throws(() => checkRun(report, summary.replace('1 fail', '2 fail'), 1));
  assert.throws(() => checkRun(report, summary, 137));
  assert.throws(() => checkRun(report.replace('</testsuites>', ''), summary, 1));
  console.log('S5 regression gate self-test: exact identities only; unexpected failures and runner errors stay red');
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'robotyard-s5-gate-'));
  try {
    const report = join(dir, 'suite.junit.xml');
    const child = Bun.spawn([process.execPath, 'test', '--isolate', '--timeout=120000', '--reporter=junit', `--reporter-outfile=${report}`, 'src', 'tests'], {
      stdout: 'inherit', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' },
    });
    let summary = '';
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) {
      process.stderr.write(chunk);
      summary = (summary + decoder.decode(chunk, { stream: true })).slice(-8192);
    }
    const exitCode = await child.exited;
    const { known, regressions } = checkRun(readFileSync(report, 'utf8'), summary, exitCode);
    console.log(`S5 regression gate: ${known.length}/${inherited.size} inherited failures; ${regressions.length} additional failures`);
    for (const item of known) console.log(`  inherited: ${item}`);
    for (const item of regressions) console.error(`  additional: ${item}`);
    return regressions.length === 0 ? 0 : 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    if (process.argv.includes('--self-test')) selfTest();
    else process.exitCode = await main();
  } catch (error) {
    console.error(`S5 regression gate: ${error.message}`);
    process.exitCode = 1;
  }
}
