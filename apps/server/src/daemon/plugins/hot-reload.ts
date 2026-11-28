/**
 * Hot reload of a plugin's WHOLE source tree, not just its entry file.
 *
 * Node's ESM cache is keyed by URL and cannot be purged. `import(entry?rev=…)`
 * gives the entry a fresh URL, but its relative imports (`./core.js`) resolve
 * against the entry's URL *with its query dropped*, so they keep coming from
 * the cache: a plugin split across files kept running its old `lib/*.js`
 * until the daemon restarted (TODO #359).
 *
 * The fix has two halves:
 *  - a resolve hook that carries the entry's `rev` onto every module resolved
 *    inside the plugin's own directory, so a remount really re-evaluates the
 *    tree;
 *  - a tree stamp (`treeStamp`) that makes the loader notice such an edit in
 *    the first place.
 *
 * The hook never touches a module outside the plugin directory (the daemon's
 * own modules stay singletons) nor anything under `node_modules` below it (the
 * plugin's own dependencies).
 *
 * The plugin directory is compared by its real path, and the entry is imported
 * under its real path too: a plugin installed from a local folder is a link in
 * `<home>/plugins/node_modules`, and a resolver that keeps links would
 * otherwise hand the hook URLs under the linked path, never inside the root,
 * so its sub-modules kept the old version until a restart (#134).
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { basename, dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const SKIPPED_DIRS = new Set(['node_modules', '.git']);
/** A plugin directory is small; this only bounds a pathological tree (a link
 *  to a home directory, a build cache) so the poll can never become expensive. */
const MAX_ENTRIES = 5_000;

/**
 * Fingerprint of every file of a plugin directory (path, size, mtime), minus
 * `node_modules` and `.git`. Directory mtimes are included, so an added or
 * deleted file changes it even when the survivors are untouched. Symlinks
 * inside the tree are stamped, never followed (no cycles).
 */
export function treeStamp(dir: string): string {
  const hash = createHash('sha1');
  let seen = 0;
  const walk = (current: string, rel: string): void => {
    let names: string[];
    try {
      names = readdirSync(current).sort();
    } catch {
      return; // vanished mid-walk: the next poll sees the final state
    }
    for (const name of names) {
      if (++seen > MAX_ENTRIES) return;
      if (SKIPPED_DIRS.has(name)) continue;
      const abs = join(current, name);
      let st;
      try { st = lstatSync(abs); } catch { continue; }
      hash.update(`${rel}${name}|${st.size}|${st.mtimeMs}\n`);
      if (st.isDirectory()) walk(abs, `${rel}${name}/`);
    }
  };
  try {
    hash.update(`.|${statSync(dir).mtimeMs}\n`);
  } catch {
    return 'missing';
  }
  walk(dir, '');
  return hash.digest('hex').slice(0, 16);
}

/**
 * Resolve hook, evaluated off-thread by Node's module hooks. Inlined as a
 * `data:` URL: it must load without any TypeScript step, from `src/` under
 * tsx as well as from `dist/`.
 */
export const HOOK_SOURCE = `
// The drive letter of a Windows file URL is not stable: the resolved URL can
// say \`file:///c:/\` where the root, from realpath, says \`file:///C:/\`. A
// sub-module then left the revision and came from the cache, next to a fresh
// entry (TIM-0116). Only the drive letter is folded, never the rest of the path.
function drive(url) {
  return url.replace(/^file:\\/\\/\\/([A-Za-z]):/, (_m, d) => 'file:///' + d.toLowerCase() + ':');
}
export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
  const parent = context.parentURL;
  if (!parent || parent.indexOf('?') === -1 || result.url.indexOf('file:') !== 0 || result.url.indexOf('?') !== -1) return result;
  let params;
  try { params = new URL(parent).searchParams; } catch { return result; }
  const root = params.get('root');
  const rev = params.get('rev');
  if (!root || !rev || drive(result.url).indexOf(drive(root)) !== 0) return result;
  if (result.format === 'commonjs' || /\\.cjs$/.test(result.url)) return result;
  if (result.url.slice(root.length).split('/').indexOf('node_modules') !== -1) return result;
  return { ...result, url: result.url + '?' + new URLSearchParams({ rev, root }).toString() };
}
`;

let hooksReady: boolean | null = null;

/** Registers the hook once. `false` on a Node without `module.register`: the
 *  entry still reloads, its sub-modules fall back to the cache as before. */
function ensureHooks(): boolean {
  if (hooksReady !== null) return hooksReady;
  try {
    register(`data:text/javascript,${encodeURIComponent(HOOK_SOURCE)}`);
    hooksReady = true;
  } catch (err) {
    console.warn(`[plugins] sub-module hot reload unavailable: ${(err as Error).message}`);
    hooksReady = false;
  }
  return hooksReady;
}

/**
 * URL to import a plugin's host half from. With `dir`, every module the entry
 * pulls from inside that directory is re-evaluated under the same `rev`.
 * Without it (a built-in, whose files never change under the daemon), only the
 * entry is busted: its modules stay shared, exactly as before.
 */
export function entryUrl(entry: string, rev: string, dir: string | null): string {
  // Bun's ESM cache ignores `?rev` on a file URL (S5 F6): the query is dropped
  // and the cached module comes back. There the cache that works is
  // `require.cache`, so a hot plugin evicts everything under its real directory
  // and is imported by its real path, with no query. A plugin's own
  // `node_modules` is left alone, as with the hook below. After a failed import
  // even that is not enough: see `importFailed`.
  if (process.versions.bun && dir !== null) {
    let real = entry;
    let realDir = dir;
    try {
      real = realpathSync(entry);
      realDir = realpathSync(dir);
    } catch { /* import will fail and report it */ }
    evictRequireCache(dir);
    if (!failed.has(realDir)) return pathToFileURL(real).href;
    return pathToFileURL(join(reloadCopy(realDir), relative(realDir, real))).href;
  }
  if (dir === null || !ensureHooks()) return `${pathToFileURL(entry).href}?rev=${encodeURIComponent(rev)}`;
  // A plugin installed from a local folder is linked by npm
  // (`<home>/plugins/node_modules/<pkg>` -> the folder; a junction on
  // Windows). Node's default resolver turns the entry URL into its real path,
  // but one that keeps links (`--preserve-symlinks`) resolves the entry and
  // every relative import under the linked path. The entry URL and the root
  // must therefore be built from the same path, whatever the resolver does:
  // both real. A relative import of a real URL stays real in either mode.
  let realEntry = entry;
  let realDir = dir;
  try {
    realEntry = realpathSync(entry);
    realDir = realpathSync(dir);
  } catch { /* import will fail and report it */ }
  const root = pathToFileURL(realDir.endsWith(sep) ? realDir : realDir + sep).href;
  return `${pathToFileURL(realEntry).href}?${new URLSearchParams({ rev, root }).toString()}`;
}

const requireCache = createRequire(import.meta.url).cache;

/** Plugin folders (real paths) an import of which failed in this process, and the copies made for them. */
const failed = new Set<string>();
const copies = new Map<string, string[]>();
let copySeq = 0;

/**
 * Bun keeps a module whose import failed, by its path, for the life of the
 * process: no eviction brings it back. Every later import of that folder goes
 * through a fresh copy, which Bun has never seen.
 */
export function importFailed(dir: string): void {
  if (!process.versions.bun) return;
  try { failed.add(realpathSync(dir)); } catch { /* gone: nothing to import again */ }
}

/**
 * A copy of the plugin beside it, so that its dependencies resolve through the
 * same parents. The name starts with a dot and is listed in no manifest. The
 * plugin's own `node_modules` is linked, not copied.
 */
function reloadCopy(dir: string): string {
  const prefix = `.${basename(dir)}.reload-`;
  const copy = join(dirname(dir), `${prefix}${process.pid}-${++copySeq}`);
  cpSync(dir, copy, { recursive: true, filter: (source) => !SKIPPED_DIRS.has(basename(source)) });
  if (existsSync(join(dir, 'node_modules'))) symlinkSync(join(dir, 'node_modules'), join(copy, 'node_modules'), 'junction');
  const kept = copies.get(dir) ?? [];
  // The one before may still be running; older ones are not.
  for (const old of kept.splice(0, Math.max(0, kept.length - 1))) rmSync(old, { recursive: true, force: true });
  copies.set(dir, [...kept, copy]);
  return copy;
}

/** Removes every copy this process made. The folders stay marked: their old paths stay unusable. */
export function releaseReloadCopies(): void {
  for (const list of copies.values()) for (const copy of list) rmSync(copy, { recursive: true, force: true });
  copies.clear();
}

/**
 * Whether `file` is a module of the plugin rooted at `root`: under it, outside
 * its `node_modules`. Only a Windows drive letter is compared without case.
 */
export function inPluginTree(file: string, root: string): boolean {
  const drive = (path: string) => path.replace(/^([A-Za-z]):/, (_m, letter: string) => `${letter.toLowerCase()}:`);
  const prefix = drive(root.replace(/[\\/]*$/, ''));
  const path = drive(file);
  if (!path.startsWith(prefix) || !/^[\\/]/.test(path.slice(prefix.length))) return false;
  return !path.slice(prefix.length).split(/[\\/]/).includes('node_modules');
}

/**
 * CommonJS files (`.cjs`, or `.js` in a package without `"type": "module"`)
 * live in `require.cache`, outside the ESM hook's reach: evict the ones under
 * the plugin directory so the next import re-reads them.
 */
export function evictRequireCache(dir: string): void {
  let real = dir;
  try { real = realpathSync(dir); } catch { return; }
  for (const file of Object.keys(requireCache)) {
    if (inPluginTree(file, real)) delete requireCache[file];
  }
}
