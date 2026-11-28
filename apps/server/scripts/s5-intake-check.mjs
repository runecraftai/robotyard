#!/usr/bin/env node
/**
 * U1 — the intake join, for the S5 destination set only.
 *
 * Three inputs, all recorded rather than inferred:
 *   <proof.tsv>  the S4 final relocated tree   (node manifest.mjs <proof>)
 *   <ry.tsv>     this worktree                 (node manifest.mjs .)
 *   <move.tsv>   the recorded movement         (S4 ledger)
 *
 * The S5 destination set is read from `move.tsv`, never from a rule list: every
 * row whose `to` sits under one of the roots below is an S5-owned destination.
 *
 * Prints one line and exits 0 when:
 *   imported=N identical=N missing=0 extra=0 witness=0
 *
 *   imported   S5 destination files present in this worktree
 *   identical  of those, byte-identical to the <proof> file at the same path
 *   missing    S5 destination files of <proof> absent from the worktree
 *   extra      files under an S5 root that <proof> does not have, and that are
 *              not a path this change adds on purpose (S5_ADDED below)
 *   witness    files under the Next witness destinations (`apps/web/**`) whose
 *              bytes come from <proof>: S5 imports none of that tree
 *
 * Usage:
 *   bun apps/server/scripts/s5-intake-check.mjs /tmp/proof.tsv /tmp/ry.tsv \
 *     ../../data/robotyard-s4-relocation-proof/artifacts/ledger/move.tsv
 */
import { readFileSync } from 'node:fs';
import process from 'node:process';

/** The S5-owned destinations of the ledger (plan §4 U1 step 2). */
const S5_ROOTS = [
  'apps/server/src/daemon/',
  'apps/server/bin/',
  'apps/server/native/fence/',
  'apps/server/official-providers/',
  'apps/server/fixtures/',
  'apps/server/presets/',
  'apps/server/scripts/',
  'apps/server/tests/',
  'apps/server/docs/',
  'apps/server/builtin-plugins.json',
  'packages/sdk/',
  'packages/plugin-agent-import/',
  'packages/plugin-github-issues/',
  'packages/plugin-hermes-gateway/',
  'packages/plugin-theme-timon/',
];

/**
 * The examples the daemon's manifest and suite name, measured with
 *   grep -rhoE "examples/plugin-[a-z0-9-]+" apps/server/{src,tests,bin,scripts} \
 *     apps/server/builtin-plugins.json | sort -u
 * on <proof>. `examples/plugin-ok` is named by one test and exists nowhere in the
 * tree, so it has no files to import. No other example comes along (S7 owns the rest).
 */
const S5_EXAMPLES = [
  'examples/plugin-agent-sync/',
  'examples/plugin-bundle/',
  'examples/plugin-dictation/',
  'examples/plugin-forge/',
  'examples/plugin-hello/',
  'examples/plugin-provider/',
  'examples/plugin-provider-cursor/',
  'examples/plugin-quota-monitor/',
  'examples/plugin-remote-backend/',
  'examples/plugin-todo-connector/',
  'examples/plugin-todo-connector-discord/',
  'examples/plugin-webhook-bridge/',
  'examples/plugin-widget/',
];

S5_ROOTS.push(...S5_EXAMPLES);

/**
 * Paths this change adds under an S5 root that <proof> cannot have, with the
 * unit that adds each. They are listed, not filtered out silently.
 */
const S5_ADDED = new Map([
  ['apps/server/scripts/s5-intake-check.mjs', 'U1 verification'],
  ['apps/server/scripts/s5-suite-compare.mjs', 'U2 suite comparison'],
  ['apps/server/tests/fixtures/bun-residue.tsv', 'U2 residue ledger'],
  ['apps/server/tests/fixtures/schema/reference.json', 'U4 reference schema'],
  ['apps/server/tests/new-home-restart.test.ts', 'U4 acceptance A3'],
  ['apps/server/tests/pty-probe.test.ts', 'U2 step 9'],
  ['apps/server/tests/terminal-on-bun.test.ts', 'U2 step 9'],
  ['apps/server/scripts/s5-pty-input-probe.mjs', 'U2 step 9 verification'],
  ['apps/server/src/daemon/db/sqlite-compat.ts', 'U2 compatibility module'],
  ['apps/server/src/daemon/db/sqlite-compat.test.ts', 'U2 compatibility module'],
  ['apps/server/src/daemon/db/migrate.ts', 'U4 migrator'],
  ['apps/server/src/daemon/db/migrate.test.ts', 'U4 migrator'],
  ['apps/server/src/daemon/db/client.ts', 'skeleton, retained by U1 step 3'],
  ['apps/server/src/daemon/db/schema.ts', 'U4 Drizzle schema'],
  ['apps/server/src/daemon/home-identity.test.ts', 'U3 acceptance'],
  ['apps/server/src/daemon/test-preload.ts', 'U2 step 3'],
  ['apps/server/src/daemon/test-tmp.ts', 'U2 step 3'],
]);

/** Parse a manifest: `<path>\t<type>\t<sha256|->\t<target|->` per line. */
function parseManifest(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const [path, type, digest] = line.split('\t');
    out.set(path, { type, digest });
  }
  return out;
}

function underS5(path) {
  return S5_ROOTS.some((root) => (root.endsWith('/') ? path.startsWith(root) : path === root));
}

function main() {
  const [proofFile, ryFile, moveFile] = process.argv.slice(2);
  if (!proofFile || !ryFile || !moveFile) {
    process.stderr.write('usage: s5-intake-check.mjs <proof.tsv> <ry.tsv> <move.tsv>\n');
    process.exit(2);
  }

  const proof = parseManifest(readFileSync(proofFile, 'utf8'));
  const ry = parseManifest(readFileSync(ryFile, 'utf8'));

  const rows = readFileSync(moveFile, 'utf8').split('\n').filter((l) => l !== '').slice(1);
  const witnessDests = new Set();
  const movedS5Dests = new Set();
  for (const row of rows) {
    const [, to, kind] = row.split('\t');
    if (kind !== 'file' || !to || to === '-removed-') continue;
    if (underS5(to)) movedS5Dests.add(to);
    if (to.startsWith('apps/web/')) witnessDests.add(to);
  }

  // The S5 destination set is what <proof> holds under an S5 root. `move.tsv`
  // records the movement, which is delta 1: a file delta 2d* adds
  // (`apps/server/src/daemon/package-root.ts`) is in <proof> and has no row
  // there, so the set is read from the proof rather than from the ledger.
  const s5Dests = new Set();
  for (const [path, entry] of proof) {
    if (entry.type === 'file' && underS5(path)) s5Dests.add(path);
  }
  for (const dest of movedS5Dests) if (!s5Dests.has(dest)) s5Dests.add(dest);

  let imported = 0;
  let identical = 0;
  let missing = 0;
  const missingPaths = [];
  for (const dest of s5Dests) {
    const want = proof.get(dest);
    const have = ry.get(dest);
    if (!want || want.type !== 'file') {
      missing += 1;
      missingPaths.push(`${dest} (not a file in <proof>)`);
      continue;
    }
    if (!have) {
      missing += 1;
      missingPaths.push(dest);
      continue;
    }
    imported += 1;
    if (have.digest === want.digest) identical += 1;
  }

  const extraPaths = [];
  for (const [path, entry] of ry) {
    if (entry.type !== 'file') continue;
    if (!underS5(path)) continue;
    if (proof.has(path)) continue;
    if (S5_ADDED.has(path)) continue;
    extraPaths.push(path);
  }

  let witness = 0;
  const witnessPaths = [];
  for (const [path, entry] of ry) {
    if (!witnessDests.has(path)) continue;
    const want = proof.get(path);
    if (want && want.digest === entry.digest) {
      witness += 1;
      witnessPaths.push(path);
    }
  }

  const ok = missing === 0 && extraPaths.length === 0 && witness === 0 && identical === imported;
  process.stdout.write(
    `imported=${imported} identical=${identical} missing=${missing} extra=${extraPaths.length} witness=${witness}\n`,
  );
  if (missingPaths.length) process.stdout.write(`  missing: ${missingPaths.slice(0, 10).join(', ')}\n`);
  if (extraPaths.length) process.stdout.write(`  extra: ${extraPaths.slice(0, 10).join(', ')}\n`);
  if (witnessPaths.length) process.stdout.write(`  witness: ${witnessPaths.slice(0, 10).join(', ')}\n`);
  process.exit(ok ? 0 : 1);
}

main();
