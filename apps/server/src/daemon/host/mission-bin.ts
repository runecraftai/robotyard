import { delimiter, join, posix, win32 } from 'node:path';
import { packageRoot } from '../package-root.js';
import { pathKeyOf } from './launch-path.js';

/** The folder holding `robot` and the legacy `timon`, put on a mission's PATH and nowhere else. */
export const MISSION_BIN_DIR = join(packageRoot(), 'mission-bin');

/**
 * `env` with the mission's commands ahead of everything else on PATH: a `timon`
 * installed on this machine by another product must never answer a mission. The
 * home and the runtime are this daemon's, for those commands to work on.
 */
export function withMissionBin(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string, dir: string = MISSION_BIN_DIR): NodeJS.ProcessEnv {
  const key = pathKeyOf(env, platform);
  const separator = platform === process.platform ? delimiter : (platform === 'win32' ? win32 : posix).delimiter;
  const rest = (env[key] ?? '').split(separator).filter((entry) => entry && entry !== dir);
  return {
    ...env,
    [key]: [dir, ...rest].join(separator),
    ROBOTYARD_HOME: home,
    ...(process.versions.bun ? { ROBOTYARD_BUN: process.execPath } : {}),
  };
}
