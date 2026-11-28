/**
 * `timon` is the old name missions still call. Outside a mission it does
 * nothing: the command is `robot`. Imported before anything reads a home.
 */
import { underTestSeam } from './robot-home.mjs';

if (!process.env.TIMON_MISSION_ID && !underTestSeam()) {
  console.error('timon works inside a RobotYard mission only. Outside one, run `robot`.');
  process.exit(1);
}
