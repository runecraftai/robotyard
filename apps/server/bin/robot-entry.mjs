import { spawnSync } from 'node:child_process';
import { robotYardCliHome, underTestSeam } from './robot-home.mjs';

let robotYardHome;
try {
  robotYardHome = robotYardCliHome();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// Keep the documented `node bin/robot` command usable, but resolve and
// render the service under Bun so process.execPath is the real Bun binary.
if (!process.versions.bun) {
  const child = spawnSync(process.env.ROBOTYARD_BUN || 'bun', process.argv.slice(1), { stdio: 'inherit' });
  if (child.error) console.error(`robot needs Bun: ${child.error.message}`);
  process.exit(child.status ?? 1);
}

const { checkRobotYardHome } = await import('../dist/home-identity.js');
try {
  // Test homes predate the marker; the legacy refusal above holds for them too.
  if (!underTestSeam()) checkRobotYardHome(robotYardHome);
} catch (error) {
  // A fenced mission may not list the home: it then reads nothing of it, and talks to its daemon.
  if (!(process.env.TIMON_MISSION_ID && ['EACCES', 'EPERM'].includes(error.code))) {
    console.error(error.message);
    process.exit(1);
  }
}
process.env.ROBOTYARD_HOME = robotYardHome;
process.env.TIMON_HOME = robotYardHome;

export { checkRobotYardHome, robotYardHome };
export { DAEMON_DEFAULT_PORT } from '@robotyard/contracts';
