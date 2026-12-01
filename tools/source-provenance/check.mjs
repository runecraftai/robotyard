#!/usr/bin/env node
/**
 * The S2 slice's provenance allowlist, enforced.
 *
 * `slice-s2.tsv` records, per path, where the product file came from and which
 * delta was approved. `slice-s2-baseline.txt` freezes the product files the
 * slice *reaches* without changing: each line is a path and the sha256 of its
 * bytes at the base this slice was cut from. This is the consumer: it turns
 * both records into a gate that FAILS CLOSED. Nothing here approves anything by
 * pattern — a path is listed exactly or it is not listed at all.
 *
 * What it checks:
 *  - the list itself: the exact header, ten columns, a non-empty
 *    `allowed-delta` and `purpose` on every row, no wildcard in a target;
 *  - the approved delta is VALIDATED, not described: every row carries the
 *    sha256 of the target as approved, and the gate recomputes it, so a changed
 *    or edited target fails until its delta is reviewed again;
 *  - every row's frozen origin: a `name@commit` pin and a sha256 digest that must
 *    equal the digest of the same target in `slice-s2-origins.tsv`, the reviewed
 *    origin record. A digest edited in the allowlist alone (or a placeholder such
 *    as 64 zeros) is no longer an accepted answer; a placeholder delta is an
 *    unexplained one and fails;
 *  - every listed target exists on disk (no phantom approval);
 *  - every changed path in the deny scope is listed: `apps/**`, `packages/**`,
 *    `package.json` and `bun.lock` — the product tree, the dependency edge and
 *    the bundle edge. Tooling outside that scope (`.github/`, `tools/`, docs) is
 *    reviewed as tooling, not as ported product source;
 *  - THE REACHABLE GRAPH, not just changed paths: static imports, re-exports,
 *    dynamic `import()`, Vite's `new URL('…', import.meta.url)` asset form and
 *    CSS `@import` / `url()` are followed from the five document entry points.
 *    A local specifier that resolves to nothing fails — Vite would ship or reject
 *    it later, and this gate must not pass a file it could not walk — and an
 *    `import.meta.glob` (which this walker cannot enumerate) fails rather than
 *    being skipped. Every product file the graph reaches must be listed with its
 *    delta or frozen in the baseline, and a frozen file whose bytes drifted fails
 *    until its delta is recorded;
 *  - every file in the onboarding asset directory and the stylesheet are listed,
 *    so a new byte of borrowed art or CSS cannot arrive unrecorded.
 *
 * What it cannot know offline: the origin tree itself. The source digest is
 * compared against the checked-in origin record, never invented; both files and
 * the reviewed delta travel in the same change.
 *
 * Fail closed means fail closed: if the diff cannot be computed (no base ref, no
 * git), this exits non-zero instead of passing vacuously.
 *
 *   node tools/source-provenance/check.mjs                 # against origin/main
 *   node tools/source-provenance/check.mjs --base <ref>   # against any ref
 *   node tools/source-provenance/check.mjs --file a.ts --file b.ts  # proof mode
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CWD = process.cwd();
const ROOT = relative(CWD, join(HERE, '..', '..')).replace(/\\/g, '/') || '.';
const TSV = join(HERE, 'slice-s2.tsv');
const ORIGINS = join(HERE, 'slice-s2-origins.tsv');
const TARGETS = join(HERE, 'slice-s2-targets.txt');
const BASELINE = join(HERE, 'slice-s2-baseline.txt');
const ASSET_DIR = join(HERE, '..', '..', 'apps', 'web', 'src', 'pages', 'onboarding', 'ui', 'assets');
const STYLESHEET = 'apps/web/src/styles.css';
const HEADER = ['slice', 'target', 'export-or-resource', 'origin', 'source-path', 'source-pin', 'source-sha256', 'allowed-delta', 'purpose'];
/** The paths whose provenance is the product's own: the tree, the dependency edge, the bundle edge. */
const DENY_SCOPE = /^(apps\/|packages\/|package\.json$|bun\.lock$)/;
/**
 * The five document paths of the onboarding slice, each from the module that
 * really mounts it. `/` is the app entry (which also owns the stylesheet edge),
 * and the other four are the pages the router declares.
 */
const ENTRY_POINTS = [
  'apps/web/src/main.tsx',
  'apps/web/src/pages/onboarding/ui/onboarding-page.tsx',
  'apps/web/src/pages/login/ui/login-page.tsx',
  'apps/web/src/pages/bots/ui/bots-page.tsx',
  'apps/web/src/pages/onboarding/ui/setup-agent-page.tsx',
];
const RESOLUTIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.css', '/index.ts', '/index.tsx'];
/** `from '...'`, a side-effect `import '...'` and a dynamic `import('...')`. */
const IMPORT_SPEC = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;
/** Vite's asset edge: `new URL('./x.svg', import.meta.url)` is shipped as written. */
const BUNDLER_URL = /\bnew\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g;
/** The form this walker cannot enumerate, and must therefore refuse. */
const UNFOLLOWABLE = /\bimport\.meta\.glob\s*\(/;
/** CSS `@import` and every `url(...)` asset a listed stylesheet pulls in. */
const CSS_SPEC = /@import\s+(?:url\(\s*)?['"]([^'"]+)['"]|url\(\s*['"]?([^'")]+?)['"]?\s*\)/g;
const PLACEHOLDER_DELTA = /^(?:-|n\/?a|none|tbd|todo|unknown|\?+)$/i;
/** Zeros or one repeated nibble: a digest-shaped placeholder, never a measurement. */
const PLACEHOLDER_DIGEST = /^(?:0{64}|([0-9a-f])\1{63})$/;

const fail = (message) => {
  process.stderr.write(`provenance: ${message}\n`);
  process.exit(1);
};

function args(argv) {
  const out = { base: null, files: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--base') out.base = argv[++index] ?? fail('--base needs a ref');
    else if (arg === '--file') out.files.push(argv[++index] ?? fail('--file needs a path'));
    else fail(`unknown argument ${arg}`);
  }
  return out;
}

const options = args(process.argv.slice(2));
const toPosix = (path) => path.split(sep).join('/');
const here = (path) => join(ROOT, path);
const digest = (path) => createHash('sha256').update(readFileSync(here(path))).digest('hex');

function rows() {
  const text = readFileSync(TSV, 'utf8').replace(/^\ufeff/, '');
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  if (lines.length < 2) fail('the allowlist is empty');
  const header = lines[0].split('\t');
  if (header.join('\t') !== HEADER.join('\t')) fail(`unexpected header: ${header.join(', ')}`);
  return lines.slice(1).map((line, index) => {
    const cells = line.split('\t');
    if (cells.length !== HEADER.length) fail(`line ${index + 2}: ${cells.length} columns, expected ${HEADER.length}`);
    const row = Object.fromEntries(HEADER.map((key, at) => [key, cells[at]]));
    const at = `line ${index + 2} (${row.target})`;
    if (row.target.trim() === '') fail(`line ${index + 2}: no target`);
    if (/[*?]/.test(row.target)) fail(`line ${index + 2}: wildcard in a target (${row.target})`);
    const delta = row['allowed-delta'].trim();
    if (delta === '' || PLACEHOLDER_DELTA.test(delta)) fail(`${at}: unexplained delta`);
    if (row.purpose.trim() === '') fail(`${at}: no purpose`);
    // Frozen origin: every source pin is a commit, every origin names what it is.
    if (row.origin.trim() === '') fail(`${at}: no origin`);
    const pins = row['source-pin'].split('+').map((part) => part.trim()).filter(Boolean);
    if (pins.length === 0) fail(`${at}: no frozen source pin`);
    for (const pin of pins) {
      if (!/^[a-z0-9][a-z0-9._-]*@[0-9a-f]{7,40}$/.test(pin)) fail(`${at}: pin is not name@commit (${pin})`);
    }
    // A digest of the frozen source, or the two recorded no-source cases: an
    // in-tree file, or a document this build authors rather than ports.
    const sourceDigest = row['source-sha256'].trim();
    const noSource = ['n/a (in-tree)', 'not-a-blob'].includes(sourceDigest);
    if (!noSource && !/^[0-9a-f]{64}(?: \+ [0-9a-f]{64})*$/.test(sourceDigest)) {
      fail(`${at}: no frozen sha256 of the source`);
    }
    if (sourceDigest.split(' + ').some((digest) => PLACEHOLDER_DIGEST.test(digest))) {
      fail(`${at}: placeholder sha256 of the source`);
    }
    // The approved result is measured, never asserted: the allowlist's
    // `allowed-delta` prose is only as good as the bytes it was reviewed on, and
    // `slice-s2-targets.txt` (below) is where those bytes are recorded. The
    // provenance files cannot hash themselves; the record says so.
    if (row['source-path'].trim() === '') fail(`${at}: no source path`);
    return row;
  });
}

/**
 * The reviewed origin record: for each ported target, the pin, the source path
 * and the digest of the frozen source. The allowlist's own claims are compared
 * against it, so a digest edited in one file alone is not an approval.
 */
function origins() {
  const text = readFileSync(ORIGINS, 'utf8').replace(/^\ufeff/, '');
  const lines = text.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'));
  const header = (lines.shift() ?? '').split('\t');
  if (header.join('\t') !== 'target\torigin\tsource-path\tsource-sha256') fail(`origins: unexpected header: ${header.join(', ')}`);
  const record = new Map();
  for (const line of lines) {
    const [target, origin, sourcePath, digest] = line.split('\t');
    if (!target || !origin || !sourcePath || !digest) fail(`origins: not target<TAB>origin<TAB>source-path<TAB>sha256: ${line}`);
    if (record.has(target)) fail(`origins: duplicate target: ${target}`);
    if (!/^[0-9a-f]{64}(?: \+ [0-9a-f]{64})*$/.test(digest) || digest.split(' + ').some((part) => PLACEHOLDER_DIGEST.test(part))) {
      fail(`origins: bad sha256 for ${target}`);
    }
    record.set(target, { origin, sourcePath, digest });
  }
  if (record.size === 0) fail('the origin record is empty');
  return record;
}

/** The frozen, unchanged product files this slice reaches: path + sha256. */
function baseline() {
  const text = readFileSync(BASELINE, 'utf8').replace(/^\ufeff/, '');  const frozen = new Map();
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const [path, sha] = line.split('\t');
    if (path === undefined || sha === undefined) fail(`baseline: not path<TAB>sha256: ${line}`);
    if (!/^[0-9a-f]{64}$/.test(sha.trim())) fail(`baseline: bad sha256 for ${path}`);
    frozen.set(path.trim(), sha.trim());
  }
  if (frozen.size === 0) fail('the frozen baseline is empty');
  return frozen;
}

/**
 * The approved result of every listed target: `path<TAB>sha256` of the bytes the
 * delta was reviewed on. Without it the allowlist validates its own prose; with
 * it, an edited target is a changed approval and the gate refuses until the row
 * and the record are reviewed together. The provenance files cannot hash
 * themselves and are simply absent here.
 */
function approvedTargets() {
  const text = readFileSync(TARGETS, 'utf8').replace(/^\ufeff/, '');
  const record = new Map();
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const [path, sha] = line.split('\t');
    if (path === undefined || sha === undefined) fail(`targets: not path<TAB>sha256: ${line}`);
    if (!/^[0-9a-f]{64}$/.test(sha.trim()) || PLACEHOLDER_DIGEST.test(sha.trim())) fail(`targets: bad sha256 for ${path}`);
    record.set(path.trim(), sha.trim());
  }
  if (record.size === 0) fail('the approved target record is empty');
  return record;
}

/** Resolve one import/asset specifier: a product file, `null` for a package, `undefined` when a local path has no file. */
function resolveSpec(fromFile, spec) {
  const clean = spec.split('#')[0].split('?')[0];
  if (!clean.startsWith('.') && !clean.startsWith('/')) return null;
  const base = clean.startsWith('/') ? here(clean) : resolve(dirname(here(fromFile)), clean);
  for (const suffix of RESOLUTIONS) {
    const candidate = `${base}${suffix}`;
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return toPosix(relative(here('.'), candidate));
    }
  }
  return undefined;
}

/**
 * One edge of the graph, or a refusal. A local specifier with no file behind it
 * is dropped by a resolver that cannot tell "package" from "typo", and the
 * file it names is then never reached — the review's missing-local-edge control
 * passed for exactly that reason. Vite would either ship the edge (a URL asset)
 * or fail the build later, so this gate refuses instead of walking past it.
 */
function edge(fromFile, spec) {
  const next = resolveSpec(fromFile, spec);
  if (next === undefined) fail(`unresolved local import from ${fromFile}: ${spec}`);
  return next;
}

/** Every product file reachable from the five document entry points. */
function reachable() {
  const reached = new Set();
  const queue = [...ENTRY_POINTS];
  while (queue.length > 0) {
    const file = queue.pop();
    if (reached.has(file)) continue;
    if (!existsSync(here(file))) fail(`reached but missing on disk: ${file}`);
    reached.add(file);
    const text = readFileSync(here(file), 'utf8');
    if (file.endsWith('.css')) {
      for (const match of text.matchAll(CSS_SPEC)) {
        const spec = (match[1] ?? match[2] ?? '').trim();
        if (spec === '') continue;
        const next = edge(file, spec);
        if (next !== null && next !== undefined && !reached.has(next)) queue.push(next);
      }
      continue;
    }
    if (UNFOLLOWABLE.test(text)) {
      fail(`unfollowable bundler edge in ${file}: import.meta.glob cannot be enumerated by this gate`);
    }
    for (const match of [...text.matchAll(IMPORT_SPEC), ...text.matchAll(BUNDLER_URL)]) {
      const next = edge(file, match[1]);
      if (next !== null && next !== undefined && !reached.has(next)) queue.push(next);
    }
  }
  return [...reached].sort();
}

function expectedRoots() {
  const roots = [];
  for (const entry of readdirSync(ASSET_DIR, { withFileTypes: true })) {
    if (entry.isFile()) roots.push({ path: `apps/web/src/pages/onboarding/ui/assets/${entry.name}`, why: 'an onboarding asset' });
  }
  roots.push({ path: STYLESHEET, why: 'the product stylesheet' });
  return roots;
}

function changed() {
  if (options.files.length > 0) return options.files.map(toPosix).sort();
  const base = options.base ?? process.env.GITHUB_BASE_REF ?? 'origin/main';
  const tryDiff = (ref) => execFileSync('git', ['diff', '--name-only', '--no-renames', `${ref}...HEAD`], { encoding: 'utf8' })
    .split('\n').filter(Boolean).map(toPosix);
  try {
    return tryDiff(base).sort();
  } catch {
    // A base ref that is not fetched locally is not a pass: fetch-free CI shows
    // the base branch as `origin/<name>`, and GITHUB_BASE_REF is the bare name.
    try {
      return tryDiff(`origin/${base}`).sort();
    } catch {
      return fail(`cannot compute the diff against ${base}: fetch the base ref, or pass --file for proof mode`);
    }
  }
}

const listed = rows();
const targets = new Set(listed.map((row) => row.target));
const recorded = origins();
const approved = approvedTargets();
const frozen = baseline();
const graph = reachable();
const changedPaths = changed();

if (!existsSync(TSV)) fail('no allowlist');
for (const target of recorded.keys()) {
  if (!targets.has(target)) fail(`origin record for an unlisted target: ${target}`);
}
for (const target of approved.keys()) {
  if (!targets.has(target)) fail(`approved-target record for an unlisted target: ${target}`);
}
for (const [path, sha] of frozen) {
  if (targets.has(path)) fail(`both listed and frozen: ${path} (a delta row replaces the baseline entry)`);
  if (!existsSync(here(path))) fail(`frozen but missing on disk: ${path}`);
  if (digest(path) !== sha) fail(`frozen source changed: ${path}\nRecord it in tools/source-provenance/slice-s2.tsv with its origin and approved delta.`);
}
for (const root of expectedRoots()) {
  if (!targets.has(root.path)) fail(`unrecorded ${root.why}: ${root.path}`);
}

// The graph, not the diff, and before the byte checks: a product file reached by
// an already-listed importer is not allowed to arrive unnamed, even when its own
// path never changed. Running it first is also what makes a negative control
// report the real defect instead of the digest it perturbed to inject it.
const unnamed = graph.filter((path) => DENY_SCOPE.test(path) && !targets.has(path) && !frozen.has(path));
if (unnamed.length > 0) {
  fail(`reached but unlisted product source:\n  ${unnamed.join('\n  ')}\nRecord each path and its approved delta in tools/source-provenance/slice-s2.tsv (or freeze it in slice-s2-baseline.txt).`);
}

for (const row of listed) {
  if (!existsSync(here(row.target))) fail(`listed but missing on disk: ${row.target}`);
  // The approved delta is the bytes that won the approval: a later edit is not
  // covered by the same review, and the gate says so instead of trusting prose.
  const self = row.target.startsWith('tools/source-provenance/');
  const measured = approved.get(row.target);
  if (self) {
    if (measured !== undefined) fail(`approved-target record for a provenance file: ${row.target}`);
  } else if (measured === undefined) {
    fail(`no approved target record for ${row.target}: add its sha256 to tools/source-provenance/slice-s2-targets.txt`);
  } else if (digest(row.target) !== measured) {
    fail(`approved target changed: ${row.target}\nRe-measure it and record the new approved delta in tools/source-provenance/slice-s2.tsv.`);
  }
  // A ported row's source digest must be the reviewed origin record's own.
  const sourceDigest = row['source-sha256'].trim();
  if (sourceDigest !== 'n/a (in-tree)' && sourceDigest !== 'not-a-blob') {
    const entry = recorded.get(row.target);
    if (entry === undefined) fail(`no origin record for ${row.target}: add it to tools/source-provenance/slice-s2-origins.tsv`);
    if (entry.digest !== sourceDigest) fail(`source digest disagrees with the origin record: ${row.target}`);
    if (entry.origin !== row.origin || entry.sourcePath !== row['source-path']) {
      fail(`origin or source path disagrees with the origin record: ${row.target}`);
    }
  } else if (recorded.has(row.target)) {
    fail(`origin record for an in-tree target: ${row.target}`);
  }
}

const unlisted = changedPaths.filter((path) => DENY_SCOPE.test(path) && !targets.has(path));
if (unlisted.length > 0) {
  fail(`unlisted change(s) in the product tree:\n  ${unlisted.join('\n  ')}\nRecord each path and its approved delta in tools/source-provenance/slice-s2.tsv.`);
}

process.stdout.write(
  `provenance: ${listed.length} entries, ${frozen.size} frozen, ${graph.length} reached, ${changedPaths.length} changed paths, all listed\n`,
);
