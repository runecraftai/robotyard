#!/usr/bin/env bun
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJunit } from './s5-suite-compare.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const identity = ({ kind, file, title }) => `${kind}\0${file}\0${title}`;
const inherited = new Map();
const baseline = readFileSync(new URL('../tests/fixtures/s5-delivery-baseline.tsv', import.meta.url), 'utf8');
for (const line of baseline.trimEnd().split('\n').slice(2)) {
  const [kind, file, title, prerequisite, ...extra] = line.split('\t');
  const id = identity({ kind, file, title });
  if ((kind !== 'case' && kind !== 'load') || !file || !title || !prerequisite || extra.length || inherited.has(id)
    || isAbsolute(prerequisite) || prerequisite.split('/').includes('..')) {
    throw new Error(`Invalid or duplicate D1 baseline row: ${line}`);
  }
  inherited.set(id, prerequisite);
}

function readLoadErrors(log, root) {
  // Stock Bun 1.4.4 counts file-load errors in the console but not in JUnit.
  // Recognise its missing-module diagnostics, then match exact identities below.
  const block = /^# Unhandled error between tests\r?\n-+\r?\nerror: Cannot find module '([^'\r\n]+)' from '([^'\r\n]+)'\r?\n-+[ \t]*$/gm;
  return [...log.matchAll(block)].map(([, request, importer]) => ({
    kind: 'load',
    file: relative(root, importer),
    title: relative(root, resolve(dirname(importer), request)),
  }));
}

export function checkRun(xml, log, exitCode, { root = repo, present = (path) => existsSync(resolve(root, path)) } = {}) {
  const cases = parseJunit(xml);
  const failed = cases.filter((c) => c.status === 'fail').map((c) => ({ ...c, kind: 'case' }));
  const loads = readLoadErrors(log, root);
  const counts = xml.match(/<testsuites\b[^>]*\btests="(\d+)"[^>]*\bfailures="(\d+)"/);
  const footer = log.match(/^ *(\d+) fail *\r?\n(?: *(\d+) errors? *\r?\n)?(?: *\d+ expect\(\) calls? *\r?\n)?Ran ([\d,]+) tests? across /m);
  // Never accept unknown runner errors or a partial report. The missing-module
  // diagnostics must account for every error absent from the JUnit case table.
  if (!counts || !footer || !xml.trimEnd().endsWith('</testsuites>') || !cases.length
    || /<error\b/.test(xml) || Number(footer[2] ?? 0) !== loads.length
    || Number(counts[1]) !== cases.length || Number(footer[3].replaceAll(',', '')) !== cases.length + loads.length
    || Number(counts[2]) !== failed.length || Number(footer[1]) !== failed.length + loads.length
    || exitCode !== (failed.length + loads.length ? 1 : 0)) {
    throw new Error('Bun did not complete with matching test totals and accounted runner errors');
  }
  const expected = new Map(inherited);
  const known = [];
  const regressions = [];
  for (const c of [...failed, ...loads]) {
    const id = identity(c);
    const prerequisite = expected.get(id);
    const label = `${c.kind === 'load' ? 'load ' : ''}${c.file} :: ${c.title}`;
    if (prerequisite && !present(prerequisite)) {
      expected.delete(id);
      known.push(`${label} (missing ${prerequisite})`);
    } else {
      regressions.push(label);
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
  const missing = { root: '/checkout', present: () => false };
  assert.equal(checkRun(report, summary, 1, missing).known.length, 1);
  assert.equal(checkRun(report, summary, 1, { present: () => true }).regressions.length, 1);
  assert.equal(checkRun(xml(file, `${title} (changed)`), summary, 1, missing).regressions.length, 1);
  assert.equal(checkRun(xml('tests/other.test.ts', title), summary, 1, missing).regressions.length, 1);
  const withError = '0 pass\n 2 fail\n 1 error\n 3 expect() calls\nRan 2 tests across 2 files.\n';
  const load = `# Unhandled error between tests\n---\nerror: Cannot find module '../../../desktop/scripts/release-notes.mjs' from '/checkout/apps/server/src/daemon/release-notes.test.ts'\n---\n`;
  assert.equal(checkRun(report, load + withError, 1, missing).known.length, 2);
  assert.equal(checkRun(report, load.replace('release-notes.mjs', 'something-else.mjs') + withError, 1, missing).regressions.length, 1);
  const restored = { root: missing.root, present: (path) => path === 'apps/desktop/scripts/release-notes.mjs' };
  assert.equal(checkRun(report, load + withError, 1, restored).regressions.length, 1);
  assert.throws(() => checkRun(report, withError, 1), /accounted runner errors/);
  const passing = report.replace('failures="1"', 'failures="0"').replace('<failure />', '');
  assert.deepEqual(checkRun(passing, summary.replace('1 fail', '0 fail'), 0), { known: [], regressions: [] });
  assert.throws(() => checkRun(report, summary.replace('1 fail', '2 fail'), 1));
  assert.throws(() => checkRun(report, summary, 137));
  assert.throws(() => checkRun(report.replace('</testsuites>', ''), summary, 1));
  console.log('S5 regression gate self-test: exact case and load identities only; unexpected outcomes stay red');
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'robotyard-s5-gate-'));
  try {
    const report = join(dir, 'suite.junit.xml');
    const child = Bun.spawn([process.execPath, 'test', '--isolate', '--timeout=120000', '--reporter=junit', `--reporter-outfile=${report}`, 'src', 'tests'], {
      stdout: 'inherit', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' },
    });
    const stderr = [];
    for await (const chunk of child.stderr) {
      process.stderr.write(chunk);
      stderr.push(chunk);
    }
    const exitCode = await child.exited;
    const { known, regressions } = checkRun(readFileSync(report, 'utf8'), Buffer.concat(stderr).toString('utf8'), exitCode);
    console.log(`S5 regression gate: ${known.length}/${inherited.size} named inherited absences; ${regressions.length} additional failures`);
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
