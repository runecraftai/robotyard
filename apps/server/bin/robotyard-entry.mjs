import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

if (process.env.TIMON_HOME !== undefined) {
  console.error(`robotyard refuses inherited TIMON_HOME: ${process.env.TIMON_HOME}`);
  process.exit(1);
}

// Keep the documented `node bin/robotyard` command usable, but resolve and
// render the service under Bun so process.execPath is the real Bun binary.
if (!process.versions.bun) {
  const child = spawnSync('bun', process.argv.slice(1), { stdio: 'inherit' });
  if (child.error) console.error(`robotyard needs Bun: ${child.error.message}`);
  process.exit(child.status ?? 1);
}

const { checkRobotYardHome, defaultRobotYardHome } = await import('../dist/home-identity.js');
const robotYardHome = resolve(process.env.ROBOTYARD_HOME || defaultRobotYardHome());
try {
  checkRobotYardHome(robotYardHome);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
process.env.ROBOTYARD_HOME = robotYardHome;
process.env.TIMON_HOME = robotYardHome;

export { checkRobotYardHome, robotYardHome };
export { DAEMON_DEFAULT_PORT } from '@robotyard/contracts';
