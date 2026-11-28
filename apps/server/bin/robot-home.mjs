/**
 * Which home a RobotYard command-line process may use. No import beyond Node:
 * the MCP servers and scripts load this without a built `dist/`.
 */
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';

/** The port a RobotYard daemon listens on by default (`packages/contracts`). */
export const ROBOTYARD_DEFAULT_PORT = 4310;

/**
 * This repository's suite, which uses homes with no marker. A variable of its
 * own: test runners set `NODE_TEST_CONTEXT` in missions' own processes too.
 */
export const underTestSeam = (env = process.env) => env.ROBOTYARD_TEST_SEAM === '1';

const inside = (path, parent) => path === parent || path.startsWith(`${parent}${sep}`);

/** The path with the links of its existing part followed. */
function followed(path) {
  try { return realpathSync(path); } catch {}
  const parent = resolve(path, '..');
  return parent === path ? path : join(followed(parent), path.slice(parent.length).replace(/^[\\/]+/, ''));
}

export function refuseLegacyHome(home) {
  for (const name of ['.timon', '.pkos']) {
    const legacy = join(homedir(), name);
    if (inside(resolve(home), legacy) || inside(followed(resolve(home)), followed(legacy))) {
      throw new Error(`RobotYard refuses the real ~/${name}: ${home}`);
    }
  }
}

/**
 * The home this process works on, never a legacy one. `ROBOTYARD_HOME` names it,
 * else `~/.robotyard`. An inherited `TIMON_HOME` is how someone points another
 * product: it counts only under the test runner, or inside a mission, where the
 * daemon wrote it (`inheritedAllowed`).
 */
export function robotYardCliHome(env = process.env, { inheritedAllowed = Boolean(env.TIMON_MISSION_ID) } = {}) {
  const testing = underTestSeam(env);
  const own = env.ROBOTYARD_HOME;
  const inherited = env.TIMON_HOME;
  if (!testing && !inheritedAllowed && inherited !== undefined && inherited !== own) {
    throw new Error(`robot refuses inherited TIMON_HOME: ${inherited}`);
  }
  const named = testing ? inherited || own : own || (inheritedAllowed ? inherited : undefined);
  const home = resolve(named || join(homedir(), '.robotyard'));
  refuseLegacyHome(home);
  return home;
}

/**
 * Whether the operator's token may be read from `home`: only a marked RobotYard
 * home holds one this product wrote. Test homes predate the marker.
 */
export function ownsDaemonToken(home, env = process.env) {
  if (underTestSeam(env)) return true;
  try {
    const file = join(home, 'robotyard-home.json');
    return lstatSync(file).isFile() && JSON.parse(readFileSync(file, 'utf8')).product === 'RobotYard';
  } catch {
    return false;
  }
}

/** True when the folder holds nothing yet, or does not exist. */
export function emptyOrMissing(home) {
  try { return readdirSync(home).length === 0; } catch (error) { return error.code === 'ENOENT'; }
}
