import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

export const HOME_MARKER = 'robotyard-home.json';
export const defaultRobotYardHome = () => join(homedir(), '.robotyard');

function within(path: string, parent: string): boolean {
  const suffix = relative(parent, path);
  return suffix === '' || (resolve(parent, suffix) === path && suffix !== '..' && !suffix.startsWith(`..${sep}`));
}

export function refuseLegacyHome(home: string): void {
  for (const name of ['.timon', '.pkos']) {
    if (within(home, join(homedir(), name))) {
      throw new Error(`RobotYard refuses the real ~/${name}: ${home}`);
    }
  }
}

/**
 * Whether nothing in `home` may be read: a legacy path, or a folder holding a
 * database or a configuration with no RobotYard marker beside it.
 */
export function isForeignHome(input: string): boolean {
  const home = resolve(input);
  try {
    refuseLegacyHome(home);
    refuseLegacyHome(existsSync(home) ? realpathSync(home) : home);
  } catch {
    return true;
  }
  return !existsSync(join(home, HOME_MARKER))
    && ['timon.db', 'timon.config.json'].some((file) => existsSync(join(home, file)));
}

/** CLI, boot and the database layer share the guard. Only `create` writes: the entry check of the CLI never does. */
export function checkRobotYardHome(input: string, create = false): void {
  const home = resolve(input);
  refuseLegacyHome(home);

  // A home or an ancestor symlink must not point at another installation.
  // Resolve only existing ancestors; refuse the known legacy paths lexically first.
  const parent = resolve(home, '..');
  let existing = home;
  for (;;) {
    try {
      const st = lstatSync(existing);
      if (existing === home && !st.isDirectory()) throw new Error(`RobotYard refuses ${home}: not a real directory`);
      refuseLegacyHome(realpathSync(existing));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (existing === resolve(existing, '..')) throw error;
      existing = existing === home ? parent : resolve(existing, '..');
    }
  }
  if (existing !== home && !create) return;
  if (existing !== home) mkdirSync(home, { recursive: true, mode: 0o700 });

  const file = join(home, HOME_MARKER);
  const entries = readdirSync(home);
  if (entries.length === 0) {
    if (create) {
      writeFileSync(file, `${JSON.stringify({ product: 'RobotYard', schema: 1, homeId: randomUUID(), createdAt: Date.now() })}\n`, {
        flag: 'wx', mode: 0o600,
      });
    }
    return;
  }

  try {
    if (!entries.includes(HOME_MARKER) || !lstatSync(file).isFile()) throw new Error('missing marker');
    const marker = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    if (marker.product === 'RobotYard' && marker.schema === 1
      && typeof marker.homeId === 'string' && typeof marker.createdAt === 'number') return;
  } catch { /* Report the same refusal for a missing, invalid or unreadable marker. */ }
  throw new Error(`RobotYard refuses ${home}: missing or invalid ${HOME_MARKER}`);
}
