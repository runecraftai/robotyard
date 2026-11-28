#!/usr/bin/env node
/**
 * U2 — the daemon suite under Bun, against the S4 baseline.
 *
 *   bun scripts/s5-suite-compare.mjs <bun-junit.xml> <baseline.tsv> <residue.tsv>
 *
 * The identity is S4's: `(file, depth, status, title)`.
 *
 * `baseline.tsv` is `artifacts/baseline/s5-scope-cases.tsv` (10 348 cases:
 * 10 318 pass, 3 fail, 27 skipped), extracted from S4's `orchestrator.cases.tsv`
 * with every file already projected to its RobotYard path.
 *
 * Bun's JUnit writes test names without depth. Match a nested Node case when
 * its file and title are unique and Bun emits it. When Bun folds a subtest
 * into its parent instead, a residue row must identify the missing case.
 *
 * `residue.tsv` is the closed list of every case that differs:
 *
 *   file <TAB> title <TAB> s4 status <TAB> bun status <TAB> class <TAB> reason
 *
 * `class` is one of `runner-shape`, `runtime-api`, `cross-root`, `fixed`,
 * `identity`. The run fails when a difference has no row, when a row names no
 * difference, or when a row turns a baseline `pass` into a `fail` outside
 * `cross-root`.
 *
 * `--self-test` runs the comparator on two small fixtures and asserts that one
 * missing file and one renamed case both show up as differences.
 */
import { readFileSync } from 'node:fs';
import process from 'node:process';

const CLASSES = new Set(['runner-shape', 'runtime-api', 'cross-root', 'fixed', 'identity']);
const SEP = '\u0000';
const CROSS_ROOT_SKIP_EXCEPTIONS = new Set([
  // D1 omits the desktop Electron runtime; electron/path.txt is absent.
  `apps/server/src/daemon/host/packaged-service.test.ts${SEP}Electron stages ASAR archives as files and cleans up a failed copy`,
  // D1 omits apps/docs/docs/plugins; the case passed with that S4 proof tree present.
  `apps/server/src/daemon/skills-bundled.test.ts${SEP}every docs page it names exists in public-docs/docs/plugins`,
]);
const SDK_SUITE = 'packages/sdk/src/testing/index.ts';
const SDK_CALLERS = /^apps\/server\/src\/daemon\/(?:backends\/contract|official-providers\/(?:acp|claude|copilot|grok|kimi|zai))\.test\.ts$/;

/**
 * Every `<testcase>`, under the file of the outermost `<testsuite>` around it.
 * A `describe` group nests a suite inside the file's: a case that follows the
 * group's closing tag still belongs to the file.
 */
export function parseJunit(text) {
  const cases = [];
  const open = [];
  const token = /<testsuite\b([^>]*?)(\/?)>|<\/testsuite>|<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const [tag, suite, selfClosed, testcase, inner = ''] of text.matchAll(token)) {
    if (suite !== undefined) {
      if (!selfClosed) open.push(attributes(suite));
    } else if (tag === '</testsuite>') {
      open.pop();
    } else {
      const attrs = attributes(testcase);
      const outer = open[0] ?? {};
      const status = /<failure\b/.test(inner) || /<error\b/.test(inner)
        ? 'fail'
        : /<skipped\b/.test(inner) ? 'skipped' : 'pass';
      const file = normaliseFile(outer.file ?? outer.name ?? '');
      cases.push({ file, depth: 0, title: (attrs.name ?? '').trim(), status });
    }
  }
  return cases;
}

function attributes(source) {
  const out = {};
  for (const m of source.matchAll(/([a-zA-Z_:-]+)="([^"]*)"/g)) out[m[1]] = unescapeXml(m[2]);
  return out;
}

function unescapeXml(value) {
  return value
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'").replaceAll('&amp;', '&');
}

/** Bun reports the suite relative to the package it ran in. */
function normaliseFile(file) {
  const path = file.split('\\').join('/');
  return path.startsWith('apps/server/') ? path : `apps/server/${path}`;
}

export function readBaseline(text) {
  const rows = [];
  for (const line of text.split('\n').slice(1)) {
    if (!line.trim()) continue;
    const [file, depth, status, title] = line.split('\t');
    rows.push({ file: file.trim(), depth: Number(depth), status: status.trim(), title: (title ?? '').trim() });
  }
  return rows;
}

export function readResidue(text) {
  const rows = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [file, title, s4, bun, cls, ...reason] = line.split('\t');
    if (file === 'file' && title === 'title') continue;
    const row = {
      file: file.trim(), title: (title ?? '').trim(), s4: (s4 ?? '').trim(),
      bun: (bun ?? '').trim(), class: (cls ?? '').trim(), reason: reason.join('\t').trim(),
    };
    rows.set(`${row.file}${SEP}${row.title}`, row);
  }
  return rows;
}

const key = (c) => `${c.file}${SEP}${c.depth}${SEP}${c.title}`;
const looseKey = (c) => `${c.file}${SEP}${c.title}`;

/**
 * Compare one side against the other.
 * Returns `{ identical, differences, unexplained }`.
 */
export function compare(baseline, bunCases, residue) {
  const baselineKeys = new Set(baseline.map(key));
  // Node attributes the SDK bench to its declaration site; Bun attributes it
  // to the daemon test importing it. Project only unambiguous exact titles
  // from the known callers, never titles already declared at the call site.
  const sdkTitles = new Set(baseline.filter((c) => c.file === SDK_SUITE).map((c) => c.title));
  const sdkCandidates = new Map();
  for (const c of bunCases) {
    if (SDK_CALLERS.test(c.file) && sdkTitles.has(c.title) && !baselineKeys.has(key(c))) {
      sdkCandidates.set(c.title, (sdkCandidates.get(c.title) ?? 0) + 1);
    }
  }
  bunCases = bunCases.map((c) => SDK_CALLERS.test(c.file) && !baselineKeys.has(key(c)) && sdkCandidates.get(c.title) === 1
    ? { ...c, file: SDK_SUITE }
    : c);

  const nested = new Map();
  for (const c of baseline) {
    if (c.depth > 0) {
      const id = looseKey(c);
      nested.set(id, nested.has(id) ? null : c.depth);
    }
  }
  bunCases = bunCases.map((c) => {
    const depth = nested.get(looseKey(c));
    return depth && !baselineKeys.has(key(c)) ? { ...c, depth } : c;
  });

  const bun = new Map();
  for (const c of bunCases) if (!bun.has(key(c))) bun.set(key(c), c);

  const differences = [];
  const used = new Set();
  let identical = 0;

  for (const base of baseline) {
    const match = bun.get(key(base));
    if (match) {
      if (match.status === base.status) { identical += 1; continue; }
      differences.push({ ...base, bunStatus: match.status, why: 'status changed' });
      used.add(looseKey(base));
      continue;
    }
    // A `node:test` subtest: Bun folds it into its parent.
    if (base.depth > 0) {
      differences.push({ ...base, bunStatus: 'runner-shape', why: 'subtest not reported' });
      used.add(looseKey(base));
      continue;
    }
    differences.push({ ...base, bunStatus: 'missing', why: 'case absent from the Bun run' });
    used.add(looseKey(base));
  }

  const extra = [];
  for (const c of bunCases) {
    if (baselineKeys.has(key(c))) continue;
    extra.push(c);
    used.add(looseKey(c));
  }

  const unexplained = [];
  const byClass = new Map();
  for (const diff of differences) {
    const row = residue.get(looseKey(diff));
    if (!row) { unexplained.push({ ...diff, problem: 'no residue row' }); continue; }
    if (row.s4 !== diff.status || row.bun !== diff.bunStatus || !row.reason) {
      unexplained.push({ ...diff, problem: 'residue status or reason does not match' });
      continue;
    }
    byClass.set(row.class, (byClass.get(row.class) ?? 0) + 1);
  }
  for (const c of extra) {
    const row = residue.get(looseKey(c));
    if (!row) { unexplained.push({ ...c, why: 'case new under Bun', problem: 'no residue row' }); continue; }
    if (row.s4 !== 'missing' || row.bun !== c.status || !row.reason) {
      unexplained.push({ ...c, problem: 'residue status or reason does not match' });
      continue;
    }
    byClass.set(row.class, (byClass.get(row.class) ?? 0) + 1);
  }
  for (const [id, row] of residue) {
    if (!used.has(id) || !CLASSES.has(row.class)) {
      unexplained.push({ file: row.file, title: row.title, problem: CLASSES.has(row.class) ? 'residue row names no difference' : `unknown class ${row.class}` });
    }
  }

  return { identical, differences, extra, byClass, unexplained };
}

/**
 * The acceptance rule U2 states: no baseline `pass` becomes a `fail`, except a
 * `cross-root` case (one that reads a root S5 does not import). Only the two
 * measured D1 cross-root skips are accepted; other new skips fail.
 */
export function acceptanceFailures(differences, residue) {
  const failures = [];
  for (const diff of differences) {
    const id = looseKey(diff);
    const row = residue.get(id);
    if (!row) continue;
    if (diff.status === 'pass' && diff.bunStatus === 'fail' && row.class !== 'cross-root') {
      failures.push(`${diff.file} :: ${diff.title} — baseline pass, Bun fail, class ${row.class}`);
    }
    const acceptedSkip = diff.status === 'pass' && diff.depth === 0 && row.class === 'cross-root'
      && CROSS_ROOT_SKIP_EXCEPTIONS.has(id);
    if (diff.status !== 'skipped' && diff.bunStatus === 'skipped' && !acceptedSkip) {
      failures.push(`${diff.file} :: ${diff.title} — a new skip (baseline ${diff.status})`);
    }
  }
  return failures;
}

function selfTest() {
  const baseline = [
    { file: 'apps/server/a.test.ts', depth: 0, status: 'pass', title: 'one' },
    { file: 'apps/server/b.test.ts', depth: 0, status: 'pass', title: 'two' },
    { file: 'apps/server/b.test.ts', depth: 0, status: 'pass', title: 'renamed' },
    { file: 'apps/server/a.test.ts', depth: 1, status: 'pass', title: 'nested' },
    { file: SDK_SUITE, depth: 0, status: 'pass', title: '[provider] SDK check' },
  ];
  const bunCases = [
    { file: 'apps/server/a.test.ts', depth: 0, status: 'pass', title: 'one' },
    { file: 'apps/server/b.test.ts', depth: 0, status: 'pass', title: 'renamed twice' },
    { file: 'apps/server/a.test.ts', depth: 0, status: 'pass', title: 'nested' },
    { file: 'apps/server/src/daemon/backends/contract.test.ts', depth: 0, status: 'pass', title: '[provider] SDK check' },
  ];
  const result = compare(baseline, bunCases, new Map());
  const problems = result.unexplained.map((u) => u.file + ' ' + u.title);
  const missingFile = problems.some((p) => p.includes('b.test.ts two'));
  const renamed = problems.some((p) => p.includes('b.test.ts renamed'));
  const extra = problems.some((p) => p.includes('renamed twice'));
  if (!missingFile || !renamed || !extra || result.identical !== 3) {
    process.stderr.write(`self-test FAILED: missingFile=${missingFile} renamed=${renamed} extra=${extra}\n`);
    for (const p of problems) process.stderr.write(`  ${p}\n`);
    return 1;
  }
  const nestedXml = '<testsuites><testsuite name="a" file="a.test.ts"><testsuite name="group" file="a.test.ts">'
    + '<testcase name="inside" /></testsuite><testcase name="after the group"><failure /></testcase></testsuite></testsuites>';
  const parsed = parseJunit(nestedXml).map((c) => `${c.file} ${c.status} ${c.title}`).join('|');
  if (parsed !== 'apps/server/a.test.ts pass inside|apps/server/a.test.ts fail after the group') {
    process.stderr.write(`self-test FAILED: nested suites parsed as ${parsed}\n`);
    return 1;
  }
  const skipCases = [
    ['apps/server/src/daemon/host/packaged-service.test.ts', 'Electron stages ASAR archives as files and cleans up a failed copy'],
    ['apps/server/src/daemon/skills-bundled.test.ts', 'every docs page it names exists in public-docs/docs/plugins'],
  ];
  const rejects = (diff, cls) => acceptanceFailures([diff], new Map([[looseKey(diff), { class: cls }]])).length > 0;
  for (const [file, title] of skipCases) {
    const skip = { file, title, depth: 0, status: 'pass', bunStatus: 'skipped' };
    if (rejects(skip, 'cross-root') || !rejects(skip, 'runtime-api')
      || !rejects({ ...skip, file: 'apps/server/a.test.ts' }, 'cross-root')
      || !rejects({ ...skip, title: `${title} (new)` }, 'cross-root')
      || !rejects({ ...skip, depth: 1 }, 'cross-root')) {
      process.stderr.write(`self-test FAILED: skip exception did not match exact case ${file} :: ${title}\n`);
      return 1;
    }
  }
  process.stdout.write('self-test: case differences detected; only the two named cross-root skips accepted\n');
  return 0;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) process.exit(selfTest());
  const [junitFile, baselineFile, residueFile] = args;
  if (!junitFile || !baselineFile || !residueFile) {
    process.stderr.write('usage: s5-suite-compare.mjs <bun-junit.xml> <baseline.tsv> <residue.tsv> | --self-test\n');
    process.exit(2);
  }

  const bunCases = parseJunit(readFileSync(junitFile, 'utf8'));
  const baseline = readBaseline(readFileSync(baselineFile, 'utf8'));
  const residue = readResidue(readFileSync(residueFile, 'utf8'));
  const result = compare(baseline, bunCases, residue);
  const failures = acceptanceFailures(result.differences, residue);

  process.stdout.write(`identical=${result.identical}\n`);
  process.stdout.write(`baseline=${baseline.length} bun=${bunCases.length}\n`);
  process.stdout.write(`residue=${result.differences.length + result.extra.length} by-class=${JSON.stringify(Object.fromEntries([...result.byClass].sort()))}\n`);
  process.stdout.write(`unexplained=${result.unexplained.length}\n`);
  for (const u of result.unexplained.slice(0, 25)) {
    process.stdout.write(`  unexplained: ${u.file} :: ${u.title} — ${u.problem}${u.bunStatus ? ` (bun ${u.bunStatus})` : ''}\n`);
  }
  for (const f of failures.slice(0, 25)) process.stdout.write(`  unacceptable: ${f}\n`);
  process.exit(result.unexplained.length === 0 && failures.length === 0 ? 0 : 1);
}

if (import.meta.main) main();
