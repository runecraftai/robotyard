#!/usr/bin/env node
/**
 * The packaged entry: the surface a browser opens.
 *
 * The daemon is the systemd user service, on its private loopback port; this
 * process is the only HTTP surface the browser talks to. It serves the built
 * interface on the approved document paths and its bundled assets, and relays
 * the documented browser API to the daemon — nothing else gets a page, and no
 * path outside `/api` is a generic proxy (`apps/server/src/gateway/main.ts`).
 *
 * Where the build is: `ROBOTYARD_WEB_ROOT` when the package names it, else the
 * `web/` folder staged next to `dist/` in an install, else the `apps/web/dist`
 * of this checkout. Where the daemon is: `ROBOTYARD_DAEMON_URL`, else the
 * product's loopback default. Listener: `PORT`, else 3000.
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const serverRoot = resolve(here, '..');

function webRoot() {
  const named = process.env.ROBOTYARD_WEB_ROOT;
  if (named) return resolve(named);
  const staged = join(serverRoot, 'web');
  if (existsSync(join(staged, 'index.html'))) return staged;
  return resolve(serverRoot, '..', 'web', 'dist');
}

const root = webRoot();
if (!existsSync(join(root, 'index.html'))) {
  console.error(`[robotyard] no built interface at ${root}: build apps/web, or set ROBOTYARD_WEB_ROOT`);
  process.exit(2);
}

const gatewayModule = join(serverRoot, 'dist', 'gateway', 'main.js');
if (!existsSync(gatewayModule)) {
  console.error(`[robotyard] no built gateway at ${gatewayModule}: build apps/server`);
  process.exit(2);
}

const { createGateway } = await import(gatewayModule);
const app = createGateway({
  upstream: process.env.ROBOTYARD_DAEMON_URL ?? undefined,
  webRoot: root,
});
app.listen(Number(process.env.PORT ?? 3000));
console.log(`RobotYard interface on http://localhost:${app.server?.port} (build: ${root})`);
