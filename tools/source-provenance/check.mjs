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
 *  - every row's FROZEN source pin: each `name@id` in `source-pin` must be the one
 *    frozen id of that source (`FROZEN_SOURCES`, full length — an abbreviation
 *    or another syntactically valid commit is not the frozen source), every
 *    `name@id` in `origin` must abbreviate that same id, and the reviewed origin
 *    record (`slice-s2-origins.tsv`) carries the same pin. The in-tree source is
 *    the slice's base commit, which git must show as an ancestor of HEAD;
 *  - every ported row's source digest must equal the digest of the same target
 *    in the origin record. A digest edited in the allowlist alone (or a
 *    placeholder such as 64 zeros) is no longer an accepted answer; a
 *    placeholder delta is an unexplained one and fails;
 *  - THE DELTA IS BOUND TO ITS SOURCE: every approval line in
 *    `slice-s2-targets.txt` carries, beside the approved target bytes, the
 *    sha256 of the row's pin, source path, source digest, delta text and target
 *    digest together. Editing the delta prose, the pin, the source or the target
 *    alone breaks that binding and fails until the row is approved again. An
 *    in-tree row's source is read from git at the frozen base: a recorded digest
 *    must be that blob's, and a target identical to its own source is not a
 *    delta (it belongs in the baseline);
 *  - every listed target exists on disk (no phantom approval);
 *  - every changed path in the deny scope is listed: `apps/**`, `packages/**`,
 *    `package.json` and `bun.lock` — the product tree, the dependency edge and
 *    the bundle edge. Tooling outside that scope (`.github/`, `tools/`, docs) is
 *    reviewed as tooling, not as ported product source;
 *  - THE REACHABLE GRAPH, not just changed paths: static imports, re-exports,
 *    dynamic `import()`, Vite's `new URL('…', import.meta.url)` asset form and
 *    CSS `@import` / `url()` are followed from the five document entry points.
 *    A stylesheet's `url(name.svg)` is resolved the way CSS resolves it —
 *    against the stylesheet, not as a package — and a `/` path against the
 *    app's public folder, so no asset a stylesheet ships is walked past.
 *    A local specifier that resolves to nothing fails — Vite would ship or reject
 *    it later, and this gate must not pass a file it could not walk — and an
 *    `import.meta.glob` (which this walker cannot enumerate) fails rather than
 *    being skipped. Every product file the graph reaches must be listed with its
 *    delta or frozen in the baseline, and a frozen file whose bytes drifted fails
 *    until its delta is recorded;
 *  - WHAT VITE SHIPS, not a guess at its syntax: the web app is built in memory
 *    (`build.write: false`, asset inlining off so nothing hides as a data URI)
 *    and every module of every emitted chunk and the source file of every
 *    emitted asset must be listed or frozen. The walk above reads import and
 *    `url()` syntax; this reads the bundler's own answer, so an `image-set()`
 *    string, a `-webkit-image-set()`, an `@font-face` source or an `index.html`
 *    `<link href>` cannot ship a file the gate never named. An emitted asset
 *    with no source file, or a source outside the repository, fails. The
 *    document walk reads Vite's own HTML asset table and the document's inline
 *    CSS (`<style>` blocks, `style=` attributes), and the emitted HTML may
 *    carry no `data:` URI and no `url()` at all: an inline form with `?inline`
 *    would otherwise ship repository bytes folded into `index.html`;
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
 *   node tools/source-provenance/check.mjs --measure       # print approval lines
 *
 * `--measure` prints the approval line every row has NOW, for the reviewer who
 * approved a delta to record it; it writes nothing and approves nothing.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CWD = process.cwd();
const ROOT = relative(CWD, join(HERE, '..', '..')).replace(/\\/g, '/') || '.';
const TSV = join(HERE, 'slice-s2.tsv');
const ORIGINS = join(HERE, 'slice-s2-origins.tsv');
const TARGETS = join(HERE, 'slice-s2-targets.txt');
const BASELINE = join(HERE, 'slice-s2-baseline.txt');
const ASSET_DIR = join(HERE, '..', '..', 'apps', 'web', 'src', 'pages', 'onboarding', 'ui', 'assets');
const STYLESHEET = 'apps/web/src/styles.css';
/** The app Vite builds: its own config, its own entry document. */
const WEB_APP = 'apps/web';
/**
 * The frozen sources, one immutable id each. A row may name only these, and
 * only by the full id: the gate does not accept "a" Timon commit, it accepts THE
 * one this slice was reviewed against. `robotyard` is this repository, frozen at
 * the slice's base. Changing a pin is a change to this gate, reviewed as such.
 */
const FROZEN_SOURCES = new Map([
  ['timon', '7b9d6655dcfe09d3b6e4a98b2c39fc43eb407dd2'],
  ['timon-migration', 'c014b2f9d77383a6babc644c37d31dafc4c9ef502e818600975d16fb5a49e48a'],
  ['robot-heads', '0.3.0'],
  ['robotyard', '8f65fbca7f939f815b17e49849ad8e8e1b1e0304'],
]);
const IN_TREE = 'robotyard';
/** The app's own roots for a `/` path: Vite's public folder, then the app. */
const WEB_ROOTS = ['apps/web/public', 'apps/web'];
const HEADER = ['slice', 'target', 'export-or-resource', 'origin', 'source-path', 'source-pin', 'source-sha256', 'allowed-delta', 'purpose'];
/** The paths whose provenance is the product's own: the tree, the dependency edge, the bundle edge. */
const DENY_SCOPE = /^(apps\/|packages\/|package\.json$|bun\.lock$)/;
/**
 * The five document paths of the onboarding slice, each from the module that
 * really mounts it. `/` is the app entry (which also owns the stylesheet edge),
 * and the other four are the pages the router declares.
 */
const ENTRY_POINTS = [
  'apps/web/index.html',
  'apps/web/vite.config.ts',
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
const PLACEHOLDER_DELTA = /^(?:-|n\/?a|none|tbd|todo|unknown|\?+)$/i;
/** Zeros or one repeated nibble: a digest-shaped placeholder, never a measurement. */
const PLACEHOLDER_DIGEST = /^(?:0{64}|([0-9a-f])\1{63})$/;

const fail = (message) => {
  process.stderr.write(`provenance: ${message}\n`);
  process.exit(1);
};

function args(argv) {
  const out = { base: null, files: [], measure: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--measure') out.measure = true;
    else if (arg === '--base') out.base = argv[++index] ?? fail('--base needs a ref');
    else if (arg === '--file') out.files.push(argv[++index] ?? fail('--file needs a path'));
    else fail(`unknown argument ${arg}`);
  }
  return out;
}

const options = args(process.argv.slice(2));
const toPosix = (path) => path.split(sep).join('/');
const here = (path) => join(ROOT, path);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const digest = (path) => sha256(readFileSync(here(path)));
const git = (...argv) => execFileSync('git', argv, { cwd: here('.'), stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });

/** `name@id`, split; `null` when the entry is not that shape. */
function pinParts(entry) {
  const match = /^([a-z0-9][a-z0-9._-]*)@([0-9a-z.]+)$/.exec(entry.trim());
  return match === null ? null : { name: match[1], id: match[2] };
}

/** The frozen in-tree source must be a commit git has, and an ancestor of HEAD. */
function frozenBaseVerified() {
  const base = FROZEN_SOURCES.get(IN_TREE);
  try {
    git('cat-file', '-e', `${base}^{commit}`);
    git('merge-base', '--is-ancestor', base, 'HEAD');
  } catch {
    fail(`cannot verify the frozen in-tree source ${IN_TREE}@${base}: git must have it as an ancestor of HEAD (fetch the history)`);
  }
  return base;
}

/** An in-tree source's bytes at the frozen base, or `null` when the path did not exist there. */
function inTreeSource(path) {
  const base = FROZEN_SOURCES.get(IN_TREE);
  try {
    git('cat-file', '-e', `${base}:${path}`);
  } catch {
    return null;
  }
  return git('show', `${base}:${path}`);
}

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
    // Frozen origin: every source pin IS the frozen id of its source, in full,
    // and every origin entry abbreviates that same id. A syntactically valid
    // pin to any other commit is not the reviewed source.
    if (row.origin.trim() === '') fail(`${at}: no origin`);
    const pins = row['source-pin'].split('+').map((part) => part.trim()).filter(Boolean);
    if (pins.length === 0) fail(`${at}: no frozen source pin`);
    for (const pin of pins) {
      const parts = pinParts(pin);
      if (parts === null) fail(`${at}: pin is not name@id (${pin})`);
      const frozenId = FROZEN_SOURCES.get(parts.name);
      if (frozenId === undefined) fail(`${at}: unknown source ${parts.name} (${pin}): only a frozen source may be pinned`);
      if (parts.id !== frozenId) fail(`${at}: source pin is not the frozen ${parts.name} (${pin}; frozen: ${parts.name}@${frozenId})`);
    }
    row.inTree = pins.every((pin) => pinParts(pin).name === IN_TREE);
    for (const entry of row.origin.split('+').map((part) => part.trim()).filter(Boolean)) {
      const parts = pinParts(entry);
      const frozenId = parts === null ? undefined : FROZEN_SOURCES.get(parts.name);
      if (parts === null || frozenId === undefined || parts.id.length < 5 || !frozenId.startsWith(parts.id)) {
        fail(`${at}: origin ${entry} is not the frozen source it names`);
      }
      if (!pins.some((pin) => pinParts(pin).name === parts.name) && !(parts.name === 'timon-migration' || parts.name === 'robot-heads')) {
        fail(`${at}: origin ${entry} has no source pin`);
      }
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
  if (header.join('\t') !== 'target\torigin\tsource-path\tsource-pin\tsource-sha256') fail(`origins: unexpected header: ${header.join(', ')}`);
  const record = new Map();
  for (const line of lines) {
    const [target, origin, sourcePath, pin, digest] = line.split('\t');
    if (!target || !origin || !sourcePath || !pin || !digest) fail(`origins: not target<TAB>origin<TAB>source-path<TAB>source-pin<TAB>sha256: ${line}`);
    if (record.has(target)) fail(`origins: duplicate target: ${target}`);
    if (!/^[0-9a-f]{64}(?: \+ [0-9a-f]{64})*$/.test(digest) || digest.split(' + ').some((part) => PLACEHOLDER_DIGEST.test(part))) {
      fail(`origins: bad sha256 for ${target}`);
    }
    record.set(target, { origin, sourcePath, pin, digest });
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
    const [path, sha, approval] = line.split('\t');
    if (path === undefined || sha === undefined || approval === undefined) fail(`targets: not path<TAB>sha256<TAB>approval: ${line}`);
    if (!/^[0-9a-f]{64}$/.test(sha.trim()) || PLACEHOLDER_DIGEST.test(sha.trim())) fail(`targets: bad sha256 for ${path}`);
    if (!/^[0-9a-f]{64}$/.test(approval.trim()) || PLACEHOLDER_DIGEST.test(approval.trim())) fail(`targets: bad approval for ${path}`);
    if (record.has(path.trim())) fail(`targets: duplicate target: ${path}`);
    record.set(path.trim(), { sha: sha.trim(), approval: approval.trim() });
  }
  if (record.size === 0) fail('the approved target record is empty');
  return record;
}

/** Resolve one import/asset specifier: a product file, `null` for a package, `undefined` when a local path has no file. */
function resolveSpec(fromFile, spec) {
  const clean = spec.split('#')[0].split('?')[0];
  if (!clean.startsWith('.') && !clean.startsWith('/')) return null;
  // A `/` path is the app's own: Vite serves it from the public folder, or from
  // the app root — never from the repository root.
  const bases = clean.startsWith('/')
    ? WEB_ROOTS.map((root) => here(join(root, clean)))
    : [resolve(dirname(here(fromFile)), clean)];
  for (const base of bases) {
    for (const suffix of RESOLUTIONS) {
      const candidate = `${base}${suffix}`;
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return toPosix(relative(here('.'), candidate));
      }
    }
  }
  return undefined;
}

/** Resolve CSS escapes before interpreting identifiers and resource URLs. */
function cssText(text) {
  return text.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|(\r\n|[\n\r\f])|([^]))/gi, (_match, hex, newline, escaped) => {
    if (hex !== undefined) {
      const point = Number.parseInt(hex, 16);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
    }
    return newline === undefined ? escaped : '';
  });
}

const cssTokens = /\/\*[^]*?\*\/|"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|(?:[-\w]|\\(?:[0-9a-f]{1,6}(?:\r\n|[ \t\r\n\f])?|[^]))+|[^\s]/gi;

/** Resource-bearing tokens; image-set strings are URLs, type() strings aren't. */
function cssReferences(value, importRule = false) {
  const tokens = (value.match(cssTokens) ?? []).filter((token) => !token.startsWith('/*'));
  const refs = [];
  const stack = [];
  if (importRule && tokens[0]?.match(/^['"]/)) refs.push(cssText(tokens[0].slice(1, -1)));
  for (let i = 0; i < tokens.length; i += 1) {
    const word = tokens[i];
    if (word === ')') { stack.pop(); continue; }
    if (word === '(') { stack.push(''); continue; }
    const name = cssText(word).toLowerCase();
    if (tokens[i + 1] === '(' && /^[-\w]+$/.test(name)) {
      i += 1;
      if (name !== 'url') { stack.push(name); continue; }
      const end = tokens.indexOf(')', i + 1);
      if (end < 0) fail('unterminated stylesheet url()');
      const raw = tokens.slice(i + 1, end).join('');
      refs.push(cssText(/^['"]/.test(raw) ? raw.slice(1, -1) : raw));
      i = end;
      continue;
    }
    if (/^['"]/.test(word) && ['image-set', '-webkit-image-set'].includes(stack.at(-1))) refs.push(cssText(word.slice(1, -1)));
  }
  if (importRule && refs.length === 0) fail('unsupported stylesheet @import target');
  return refs;
}

function stylesheetReferences(file, source) {
  const fromApp = createRequire(resolve(here(WEB_APP), 'package.json'));
  let root;
  try {
    root = createRequire(fromApp.resolve('vite'))('postcss').parse(source, { from: file });
  } catch {
    fail(`cannot parse stylesheet ${file}`);
  }
  const refs = [];
  root.walkAtRules((rule) => {
    if (cssText(rule.name).toLowerCase() === 'import') refs.push(...cssReferences(rule.params, true));
  });
  root.walkDecls((decl) => refs.push(...cssReferences(decl.value)));
  return refs;
}

/**
 * The document attributes Vite treats as assets — its own table
 * (`DEFAULT_HTML_ASSET_SOURCES`, vite 7 `assetSource.ts`), plus the module
 * `<script src>`. A tag or attribute missing here is one Vite may resolve,
 * inline or emit while this gate walks past it (the ninth review's SVG
 * `<image href>`), so the table is the bundler's, not a guess at it.
 */
const DOCUMENT_ASSETS = {
  audio: ['src'], embed: ['src'], img: ['src'], image: ['href', 'xlink:href'], input: ['src'],
  link: ['href'], object: ['data'], script: ['src'], source: ['src'], track: ['src'],
  use: ['href', 'xlink:href'], video: ['src', 'poster'], meta: ['content'],
};
const DOCUMENT_SRCSETS = { img: ['srcset'], link: ['imagesrcset'], source: ['srcset'] };
/** `<meta content>` is an asset only for these names and properties (Vite's own filter). */
const META_ASSET_NAMES = [
  'msapplication-tileimage', 'msapplication-square70x70logo', 'msapplication-square150x150logo',
  'msapplication-wide310x150logo', 'msapplication-square310x310logo', 'msapplication-config', 'twitter:image',
];
const META_ASSET_PROPERTIES = [
  'og:image', 'og:image:url', 'og:image:secure_url', 'og:audio', 'og:audio:secure_url', 'og:video', 'og:video:secure_url',
];

/**
 * Asset references of a document: the asset attributes of every tag above, and
 * the `url()`/`@import` of its inline CSS — each `<style>` block and each
 * `style=` attribute is read by the same stylesheet walk as a `.css` file,
 * because Vite processes (and inlines `?inline`) those too. Quoted values may
 * contain >.
 */
function documentReferences(file, source) {
  const refs = [];
  const html = source.replace(/<!--[^]*?-->/g, '');
  for (const [, css] of html.matchAll(/<style\b(?:"[^"]*"|'[^']*'|[^'">])*>([^]*?)<\/style\s*>/gi)) {
    refs.push(...stylesheetReferences(file, css));
  }
  if (/<style\b/i.test(html.replace(/<style\b(?:"[^"]*"|'[^']*'|[^'">])*>[^]*?<\/style\s*>/gi, ''))) {
    fail(`unterminated document <style> in ${file}`);
  }
  const markup = html.replace(/(<style\b(?:"[^"]*"|'[^']*'|[^'">])*>)[^]*?(<\/style\s*>)/gi, '$1$2');
  const tags = /<([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  for (const [, rawTag, attrs] of markup.matchAll(tags)) {
    const tag = rawTag.toLowerCase();
    const values = new Map();
    for (const [, name, double, single, bare] of attrs.matchAll(/([^\s/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      values.set(name.toLowerCase(), double ?? single ?? bare);
    }
    const style = values.get('style');
    if (style !== undefined && style.trim() !== '') {
      if (style.includes('&')) fail(`unresolved document style attribute in ${file}`);
      refs.push(...stylesheetReferences(file, `x{${style}}`));
    }
    for (const name of DOCUMENT_SRCSETS[tag] ?? []) {
      if ((values.get(name) ?? '') !== '') fail(`unsupported document ${name} in ${file}`);
    }
    if (tag === 'meta') {
      const named = META_ASSET_NAMES.includes((values.get('name') ?? '').trim().toLowerCase())
        || META_ASSET_PROPERTIES.includes((values.get('property') ?? '').trim().toLowerCase());
      if (!named) continue;
    }
    for (const name of DOCUMENT_ASSETS[tag] ?? []) {
      const value = values.get(name);
      if (value === undefined) continue;
      if (value.includes('&')) fail(`unresolved document asset in ${file}`);
      refs.push(value);
    }
  }
  return refs;
}

/**
 * What the emitted document may still carry inline after the build: nothing.
 * Every asset leaves the document as a file the shipped walk names, so a
 * `data:` URI or a CSS `url()` anywhere in the emitted HTML text — inside a
 * `<style>`, a `style=` attribute, an SVG `<image>`, or a tag no table lists —
 * is bytes this gate cannot attribute (the ninth review's `?inline` forms).
 */
function inlineDocumentAssets(file, source) {
  const text = source.replace(/<!--[^]*?-->/g, '');
  if (/data\s*:/i.test(text)) fail(`inline data: URI in shipped document ${file}`);
  if (/url\s*\(/i.test(text)) fail(`inline stylesheet url() in shipped document ${file}`);
}

function assetEdge(file, spec, kind) {
  if (spec.startsWith('#')) return null;
  if (spec === '' || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(spec) || /[\u0000-\u0020\\]/.test(spec)) {
    fail(`unapproved ${kind} asset reference in ${file}`);
  }
  const next = resolveSpec(file, spec.startsWith('.') || spec.startsWith('/') ? spec : `./${spec}`);
  if (next === undefined) fail(`unresolved ${kind} edge from ${file}: ${spec}`);
  return next;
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
    if (file.endsWith('.css') || file.endsWith('.html')) {
      const kind = file.endsWith('.css') ? 'stylesheet' : 'document';
      const specs = kind === 'stylesheet' ? stylesheetReferences(file, text) : documentReferences(file, text);
      for (const spec of specs) {
        const next = assetEdge(file, spec, kind);
        if (next !== null && !reached.has(next)) queue.push(next);
      }
      continue;
    }
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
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

/**
 * Every repository file Vite ships for the app, read from the bundler's own
 * output rather than from import syntax: each module id of each emitted chunk
 * and each emitted asset's `originalFileNames`. The build runs in memory with
 * the app's own config, inlining disabled so that a small asset is emitted (and
 * named) instead of folded into a data URI. Installed dependencies are the
 * dependency edge (`package.json`, `bun.lock`), recorded there — and only they:
 * see `installedDependency`.
 */
async function shipped() {
  const webRoot = resolve(here(WEB_APP));
  let vite;
  try {
    const fromApp = createRequire(join(webRoot, 'package.json'));
    vite = await import(pathToFileURL(fromApp.resolve('vite')).href);
  } catch {
    return fail(`cannot load Vite from ${WEB_APP}: install the workspace first; this gate reads what Vite ships`);
  }
  let result;
  try {
    result = await vite.build({
      root: webRoot,
      configFile: join(webRoot, 'vite.config.ts'),
      logLevel: 'silent',
      build: { write: false, assetsInlineLimit: 0, sourcemap: false, copyPublicDir: false },
    });
  } catch (error) {
    return fail(`the ${WEB_APP} build failed, so what it ships is unknown: ${error instanceof Error ? error.message : String(error)}`);
  }
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((entry) => entry?.output ?? []);
  if (outputs.length === 0) fail(`the ${WEB_APP} build emitted nothing`);
  const files = new Set();
  const emitted = new Set(outputs.map((output) => output.fileName));
  for (const output of outputs) {
    if (output.type !== 'asset' || !/\.(?:css|html)$/i.test(output.fileName)) continue;
    const source = Buffer.from(output.source).toString('utf8');
    if (output.fileName.endsWith('.html')) inlineDocumentAssets(output.fileName, source);
    const specs = output.fileName.endsWith('.css')
      ? stylesheetReferences(output.fileName, source)
      : documentReferences(output.fileName, source);
    for (const spec of specs) {
      if (spec.startsWith('#')) continue;
      if (spec === '' || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(spec) || /[\u0000-\u0020\\]/.test(spec)) {
        fail(`unapproved shipped asset reference in ${output.fileName}`);
      }
      const clean = spec.split(/[?#]/, 1)[0];
      const resolved = clean.startsWith('/') ? clean.slice(1) : toPosix(relative(webRoot, resolve(webRoot, dirname(output.fileName), clean)));
      if (!emitted.has(resolved) && !existsSync(resolve(webRoot, 'public', resolved))) {
        fail(`unresolved shipped asset from ${output.fileName}: ${spec}`);
      }
    }
  }
  const repository = resolve(here('.'));
  for (const output of outputs) {
    const sources = output.type === 'chunk' ? output.moduleIds : (output.originalFileNames ?? []);
    if (output.type === 'asset' && sources.length === 0) fail(`shipped asset with no source file: ${output.fileName}`);
    for (const id of sources) {
      // Rollup's virtual helpers (`\0…`) are generated code, not a file.
      if (id.startsWith('\0')) continue;
      const clean = id.split('?')[0];
      const absolute = isAbsolute(clean) ? clean : resolve(webRoot, clean);
      const path = toPosix(relative(repository, absolute));
      if (path.startsWith('../') || isAbsolute(path)) fail(`shipped from outside the repository: ${id} (in ${output.fileName})`);
      if (installedDependency(path, absolute)) continue;
      if (!existsSync(absolute)) fail(`shipped but missing on disk: ${path} (in ${output.fileName})`);
      files.add(path);
    }
  }
  // Vite's public folder is copied as-is: every file there ships too.
  const publicDir = here(join(WEB_APP, 'public'));
  if (existsSync(publicDir)) {
    for (const entry of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
      const path = toPosix(relative(repository, join(entry.parentPath ?? entry.path, entry.name)));
      if (entry.isSymbolicLink()) fail(`unsupported symlink in shipped public files: ${path}`);
      if (entry.isFile()) files.add(path);
    }
  }
  return [...files].sort();
}

/**
 * Where `bun install` writes dependencies: `node_modules` at the repository root
 * and at each workspace the root `package.json` declares. A pattern this cannot
 * expand exactly is refused rather than guessed at.
 */
function installRoots() {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(here('package.json'), 'utf8'));
  } catch {
    return fail('cannot read the root package.json, so the dependency install roots are unknown');
  }
  const patterns = Array.isArray(manifest.workspaces) ? manifest.workspaces : (manifest.workspaces?.packages ?? []);
  const roots = ['node_modules'];
  for (const pattern of patterns) {
    const parent = typeof pattern === 'string' && pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
    if (typeof parent !== 'string' || parent === '' || /[*?[\]{}!]|^\.|^\/|\.\./.test(parent)) {
      fail(`unsupported workspace pattern in the root package.json: ${String(pattern)}`);
    }
    const dirs = parent === pattern
      ? [parent]
      : (existsSync(here(parent)) ? readdirSync(here(parent), { withFileTypes: true }) : [])
          .filter((entry) => entry.isDirectory())
          .map((entry) => `${parent}/${entry.name}`);
    for (const dir of dirs) {
      if (existsSync(here(join(dir, 'package.json')))) roots.push(`${dir}/node_modules`);
    }
  }
  return roots;
}

/** Every path git tracks under a `node_modules` segment: committed, therefore source. */
function trackedUnderNodeModules() {
  let listing;
  try {
    listing = git('ls-files', '-z', '--cached').toString('utf8');
  } catch {
    return fail('cannot list the tracked files, so a committed node_modules file cannot be told from a dependency');
  }
  return new Set(listing.split('\0').filter((path) => path.split('/').includes('node_modules')));
}

let dependencyFacts = null;
/**
 * A shipped module is dependency code, exempt from the allowlist, only when it
 * is what `bun install` put there: its path AND its real path lie under an
 * install root (`installRoots`), and git tracks neither. A `node_modules`
 * segment is a name, not an origin (AD-011: a label does not establish
 * provenance). A file committed under one — `docs/node_modules/x.js`, or a
 * force-added `apps/web/node_modules/x/index.js` — and a file in a
 * `node_modules` folder no install creates are ordinary source: they must be
 * listed and approved like any other shipped file, and outside the product
 * tree they cannot be.
 */
function installedDependency(path, absolute) {
  if (!path.split('/').includes('node_modules')) return false;
  dependencyFacts ??= { roots: installRoots(), tracked: trackedUnderNodeModules() };
  let real;
  try {
    real = toPosix(relative(realpathSync(here('.')), realpathSync(absolute)));
  } catch {
    return false;
  }
  return [path, real].every(
    (candidate) => !dependencyFacts.tracked.has(candidate) && dependencyFacts.roots.some((root) => candidate.startsWith(`${root}/`)),
  );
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

/**
 * An in-tree row's source: the blob of its source path (or of the target, for a
 * repository seam) at the frozen base. A recorded digest must be that blob's,
 * and a target byte-identical to it is no delta at all.
 */
function inTreeSourceDigest(row) {
  const sourcePath = row['source-path'].trim() === '(repository seam)' ? row.target : row['source-path'].trim();
  const bytes = inTreeSource(sourcePath);
  const recordedDigest = row['source-sha256'].trim();
  if (bytes === null) {
    if (recordedDigest !== 'n/a (in-tree)') fail(`line for ${row.target}: a source digest for a path absent at the frozen base (${sourcePath})`);
    return 'absent';
  }
  const frozen = sha256(bytes);
  if (recordedDigest !== 'n/a (in-tree)' && recordedDigest !== frozen) {
    fail(`source digest disagrees with the frozen source: ${row.target} (${IN_TREE}@${FROZEN_SOURCES.get(IN_TREE)}:${sourcePath})`);
  }
  if (sourcePath === row.target && existsSync(here(row.target)) && digest(row.target) === frozen) {
    fail(`no delta from its frozen source: ${row.target} is byte-identical to ${sourcePath} at the base; freeze it in slice-s2-baseline.txt instead`);
  }
  return frozen;
}

/** The approval binding: the delta text, bound to its pin, its source and its target. */
function approvalOf(row, source) {
  return sha256(
    ['approval/v1', row.target, row['source-pin'].trim(), row['source-path'].trim(), source, row['allowed-delta'].trim(), digest(row.target)].join('\n'),
  );
}

/**
 * Trusted archive supplied outside the checkout. Its pinned envelope binds the
 * source pin/path to the archived bytes independently of the PR's TSV files.
 * Format: { sources: [{ pin, sourcePath, blobs: [{ sha256, base64 }] }] }.
 */
function verifySourceArchive(listed) {
  const path = process.env.ROBOTYARD_SOURCE_ARCHIVE;
  const expected = process.env.ROBOTYARD_SOURCE_ARCHIVE_SHA256;
  if (!path || !existsSync(path)) fail('missing frozen source archive: set ROBOTYARD_SOURCE_ARCHIVE to the provisioned file');
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) fail('missing or invalid ROBOTYARD_SOURCE_ARCHIVE_SHA256 for the frozen source archive');
  const bytes = readFileSync(path);
  if (sha256(bytes) !== expected) fail('frozen source archive does not match ROBOTYARD_SOURCE_ARCHIVE_SHA256');
  let sources;
  try { ({ sources } = JSON.parse(bytes.toString('utf8'))); } catch { fail('invalid frozen source archive JSON'); }
  if (!Array.isArray(sources)) fail('missing source inventory in the frozen source archive');
  for (const row of listed) {
    if (row.inTree) continue;
    const archived = sources.filter((source) => source?.pin === row['source-pin'].trim() && source.sourcePath === row['source-path'].trim());
    const blobs = archived.length === 1 ? archived[0].blobs : null;
    if (!Array.isArray(blobs) || blobs.length === 0) fail(`missing pinned source in the frozen source archive: ${row.target}`);
    const measured = blobs.map((blob) => {
      if (!blob || typeof blob.base64 !== 'string' || typeof blob.sha256 !== 'string') {
        fail(`invalid archived source blob: ${row.target}`);
      }
      const decoded = Buffer.from(blob.base64, 'base64');
      const digest = sha256(decoded);
      if (decoded.toString('base64') !== blob.base64 || digest !== blob.sha256) fail(`archived source hash mismatch: ${row.target}`);
      return digest;
    });
    const wanted = row['source-sha256'].trim();
    // Authoring-only references still need pinned archive bytes; they have no
    // historical copied-blob hash in the allowlist to compare against.
    if (wanted !== 'not-a-blob' && wanted !== 'n/a (in-tree)' && measured.join(' + ') !== wanted) {
      fail(`source digest disagrees with the frozen source archive: ${row.target}`);
    }
  }
}

const listed = rows();
frozenBaseVerified();
if (options.measure) {
  for (const row of listed) {
    if (row.target.startsWith('tools/source-provenance/')) continue;
    const source = row.inTree ? inTreeSourceDigest(row) : row['source-sha256'].trim();
    process.stdout.write(`${row.target}\t${digest(row.target)}\t${approvalOf(row, source)}\n`);
  }
  process.exit(0);
}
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
  // A frozen line is the base's own bytes, read from git — not a digest that
  // merely agrees with today's file.
  const atBase = inTreeSource(path);
  if (atBase === null || sha256(atBase) !== sha) fail(`frozen line is not the frozen base's blob: ${path} (${IN_TREE}@${FROZEN_SOURCES.get(IN_TREE)})`);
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
    fail(`no approved target record for ${row.target}: add it to tools/source-provenance/slice-s2-targets.txt`);
  } else if (digest(row.target) !== measured.sha) {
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
    if (entry.pin !== row['source-pin']) fail(`source pin disagrees with the origin record: ${row.target}`);
  } else if (recorded.has(row.target)) {
    fail(`origin record for an in-tree target: ${row.target}`);
  }
  if (self) continue;
  // The delta's own source, as the binding sees it: an in-tree row's is the
  // frozen base's blob (read from git, never asserted), a ported row's is the
  // reviewed digest above.
  const source = row.inTree ? inTreeSourceDigest(row) : sourceDigest;
  if (approvalOf(row, source) !== measured.approval) {
    fail(
      `approved delta does not match its source: ${row.target}\n`
        + 'The pin, the source, the delta text or the target changed since this delta was approved. Review the row and '
        + 're-record its approval line in tools/source-provenance/slice-s2-targets.txt (`--measure` prints it).',
    );
  }
}

const unlisted = changedPaths.filter((path) => DENY_SCOPE.test(path) && !targets.has(path));
if (unlisted.length > 0) {
  fail(`unlisted change(s) in the product tree:\n  ${unlisted.join('\n  ')}\nRecord each path and its approved delta in tools/source-provenance/slice-s2.tsv.`);
}

// The bundler's answer, for every form the walk above cannot parse: what the
// build emits is what reaches the browser, whatever syntax pulled it in. It
// runs LAST: the build loads the app's own `vite.config.ts`, so that file (and
// every other product byte) must already be listed and approved above before
// any of its code runs inside this gate.
const shippedFiles = await shipped();
const unnamedShipped = shippedFiles.filter((path) => !(DENY_SCOPE.test(path) && (targets.has(path) || frozen.has(path))));
if (unnamedShipped.length > 0) {
  fail(`shipped but unlisted product source:\n  ${unnamedShipped.join('\n  ')}\nVite emits each of these for the app. Record each path and its approved delta in tools/source-provenance/slice-s2.tsv (or freeze it in slice-s2-baseline.txt).`);
}

verifySourceArchive(listed);

process.stdout.write(
  `provenance: ${listed.length} entries, ${frozen.size} frozen, ${graph.length} reached, ${shippedFiles.length} shipped, ${changedPaths.length} changed paths, all listed\n`,
);
