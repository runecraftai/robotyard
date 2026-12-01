/**
 * Per-process scratch temp dir for the test suites.
 *
 * Copied from the reference tree's root `scripts/test-tmp.mjs`, which S5 does
 * not import (the root `scripts/` belongs to the release work). Behaviour is
 * unchanged: ~230 test files call `mkdtempSync(join(tmpdir(), …))` and never
 * delete the result, so the preload points TMPDIR/TMP/TEMP at a dir of its own
 * and removes it on exit. Every `tmpdir()` call — and every child process a
 * test spawns — lands inside.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Kept short: macOS caps a Unix socket path (sun_path) at 104 bytes. */
export const ROOT_NAME = 'timon-tests';
/** Older than this and not owned by a live process → left behind by a SIGKILL. */
export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;
/** Owner-only: test homes hold fake secrets, and the root is shared /tmp. */
const PRIVATE_MODE = 0o700;

function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: the process exists but belongs to someone else.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Creates `root` if needed, then refuses it unless it is a real directory
 * (never a symlink) and, on POSIX, owned by the current uid: a user who planted
 * `<tmp>/timon-tests` — or a symlink there — first would receive our test files
 * and steer the sweep's `rmSync` onto their target. An existing root of ours is
 * narrowed back to 0700. uid and mode do not exist on Windows: there the
 * per-user %TEMP% already provides the isolation.
 */
export function ensureRoot(root: string, opts: { uid?: number } = {}): void {
  try {
    mkdirSync(root, { mode: PRIVATE_MODE });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  const st = lstatSync(root);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`test scratch root ${root} is not a real directory; remove it and rerun`);
  }
  const uid = opts.uid ?? process.getuid?.();
  if (uid === undefined) return;
  if (st.uid !== uid) {
    throw new Error(`test scratch root ${root} belongs to uid ${st.uid}, not ${uid}; remove it and rerun`);
  }
  if ((st.mode & 0o777) !== PRIVATE_MODE) chmodSync(root, PRIVATE_MODE);
}

/**
 * Removes the scratch dirs a killed process could not clean (SIGKILL runs no
 * handler). Only direct children of `root` are considered, never anything
 * outside it. A recent dir, or one whose owning pid is still alive, is kept.
 */
export function sweepStale(root: string, opts: { maxAgeMs?: number; now?: number; keep?: string } = {}): string[] {
  const maxAgeMs = opts.maxAgeMs ?? STALE_AFTER_MS;
  const now = opts.now ?? Date.now();
  const removed: string[] = [];
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return removed;
  }
  for (const name of names) {
    if (name === opts.keep) continue;
    const full = join(root, name);
    try {
      if (now - lstatSync(full).mtimeMs <= maxAgeMs) continue;
      if (isAlive(Number.parseInt(name.split('-')[0] ?? '', 10))) continue;
      rmSync(full, { recursive: true, force: true });
      removed.push(name);
    } catch {
      // Raced with another process's sweep or cleanup: nothing to do.
    }
  }
  return removed;
}

/**
 * Creates `<realTmp>/timon-tests/<pid>-<random>` (0700) and redirects the three
 * variables `os.tmpdir()` reads (TMPDIR on POSIX, TEMP/TMP on Windows). Throws,
 * before touching anything, if the root fails `ensureRoot`.
 */
/**
 * Claims a fresh `<pid>-<random>` child of `root`. A name already taken is
 * retried with new randomness, never adopted: the preload runs in every test
 * process, and a killed process's leftover (or a recycled pid) must not abort
 * the whole file with EEXIST. Non-recursive on purpose: the root was vetted.
 */
function claimDir(root: string, random: () => string = () => randomBytes(3).toString('hex')): string {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const name = `${process.pid}-${random()}`;
    try {
      mkdirSync(join(root, name), { mode: PRIVATE_MODE });
      return name;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error(`test scratch dir under ${root} is already taken; remove it and rerun`);
}

export function setupScratch(opts: { realTmp?: string; uid?: number; random?: () => string } = {}): { root: string; dir: string; cleanup: () => void } {
  const root = join(opts.realTmp ?? tmpdir(), ROOT_NAME);
  ensureRoot(root, { uid: opts.uid });
  const name = claimDir(root, opts.random);
  const dir = join(root, name);
  sweepStale(root, { keep: name });
  process.env.TMPDIR = dir;
  process.env.TMP = dir;
  process.env.TEMP = dir;
  const cleanup = (): void => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // A file still held open (Windows) must not turn a green run red.
    }
  };
  return { root, dir, cleanup };
}
