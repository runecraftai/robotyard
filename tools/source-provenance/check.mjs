#!/usr/bin/env node
/**
 * The S2 slice's provenance allowlist, enforced.
 *
 * `slice-s2.tsv` records, per path, where the product file came from and which
 * delta was approved. This is its consumer: it turns the record into a gate that
 * FAILS CLOSED. Nothing here approves anything by pattern — a path is listed
 * exactly or it is not listed at all.
 *
 * What it checks:
 *  - the list itself: the exact header, nine columns, a non-empty
 *    `allowed-delta` and `purpose` on every row, no wildcard in a target;
 *  - every listed target exists on disk (no phantom approval);
 *  - every changed path in the deny scope is listed: `apps/**`, `packages/**`,
 *    `package.json` and `bun.lock` — the product tree, the dependency edge and
 *    the bundle edge. Tooling outside that scope (`.github/`, `tools/`, docs) is
 *    reviewed as tooling, not as ported product source;
 *  - every file in the onboarding asset directory and the stylesheet are listed,
 *    so a new byte of borrowed art or CSS cannot arrive unrecorded.
 *
 * Fail closed means fail closed: if the diff cannot be computed (no base ref, no
 * git), this exits non-zero instead of passing vacuously.
 *
 *   node tools/source-provenance/check.mjs                 # against origin/main
 *   node tools/source-provenance/check.mjs --base <ref>   # against any ref
 *   node tools/source-provenance/check.mjs --file a.ts --file b.ts  # proof mode
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = relative(process.cwd(), join(HERE, '..', '..')).replace(/\\/g, '/') || '.';
const TSV = join(HERE, 'slice-s2.tsv');
const ASSET_DIR = join(HERE, '..', '..', 'apps', 'web', 'src', 'pages', 'onboarding', 'ui', 'assets');
const STYLESHEET = 'apps/web/src/styles.css';
const HEADER = ['slice', 'target', 'export-or-resource', 'origin', 'source-path', 'source-pin', 'source-sha256', 'allowed-delta', 'purpose'];
/** The paths whose provenance is the product's own: the tree, the dependency edge, the bundle edge. */
const DENY_SCOPE = /^(apps\/|packages\/|package\.json$|bun\.lock$)/;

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
    if (row.target.trim() === '') fail(`line ${index + 2}: no target`);
    if (/[*?]/.test(row.target)) fail(`line ${index + 2}: wildcard in a target (${row.target})`);
    if (row['allowed-delta'].trim() === '') fail(`line ${index + 2}: no allowed delta (${row.target})`);
    if (row.purpose.trim() === '') fail(`line ${index + 2}: no purpose (${row.target})`);
    return row;
  });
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

if (!existsSync(TSV)) fail('no allowlist');
for (const row of listed) {
  if (!existsSync(join(ROOT, row.target))) fail(`listed but missing on disk: ${row.target}`);
}
for (const root of expectedRoots()) {
  if (!targets.has(root.path)) fail(`unrecorded ${root.why}: ${root.path}`);
}

const changedPaths = changed();
const unlisted = changedPaths.filter((path) => DENY_SCOPE.test(path) && !targets.has(path));
if (unlisted.length > 0) {
  fail(`unlisted change(s) in the product tree:\n  ${unlisted.join('\n  ')}\nRecord each path and its approved delta in tools/source-provenance/slice-s2.tsv.`);
}

process.stdout.write(`provenance: ${listed.length} entries, ${changedPaths.length} changed paths, all listed\n`);
