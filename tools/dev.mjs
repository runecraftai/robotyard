import { spawn } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { fenceBuildOutput } from '../apps/server/native/fence/build.mjs';

const server = fileURLToPath(new URL('../apps/server/', import.meta.url));
const web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const bun = process.execPath;
const launcher = fileURLToPath(import.meta.url);
const workerFlag = '--robotyard-dev-worker';
const posix = process.platform !== 'win32';
const signalCode = { SIGINT: 130, SIGTERM: 143 };

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

function launch(viteArgs) {
  // One private process group for all children and their descendants. The
  // foreground launcher stays outside it so it can reap even a failed worker.
  const worker = spawn(bun, [launcher, workerFlag, ...viteArgs], {
    detached: true, stdio: 'inherit',
  });
  let interrupted;
  for (const signal of Object.keys(signalCode)) {
    process.on(signal, () => {
      interrupted ??= signalCode[signal];
      worker.kill(signal);
    });
  }
  worker.on('error', (error) => {
    console.error(`[dev] cannot start supervisor: ${error.message}`);
    process.exitCode = 1;
  });
  worker.on('exit', (code) => {
    signalGroup(worker.pid, 'SIGKILL');
    process.exitCode = interrupted ?? code ?? 1;
  });
}

function fenceBuilt() {
  const file = fenceBuildOutput(process.arch);
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

async function supervise(viteArgs) {
  const children = new Set();
  let stopping;

  function stop(code, signal = 'SIGTERM') {
    if (stopping) return;
    process.exitCode = code;
    // Set the guard before signaling: the supervisor receives the signal too.
    stopping = Promise.all([...children].map(({ closed }) => closed));
    if (posix) signalGroup(process.pid, signal);
    else for (const { child } of children) child.kill(signal);
    // Give the daemon time to finish its own shutdown before the launcher
    // clears any stragglers from the group.
    void (async () => {
      await Promise.race([stopping, setTimeout(5000, undefined, { ref: false })]);
      process.exit(code);
    })();
  }

  for (const signal of Object.keys(signalCode)) {
    process.on(signal, () => stop(signalCode[signal], signal));
  }

  function start(name, cwd, command, args, env, service = false) {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const closed = new Promise((resolve) => child.once('close', resolve));
    const entry = { child, closed };
    children.add(entry);
    void closed.then(() => children.delete(entry));
    for (const [stream, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => {
        output.write(`[${name}] ${line}\n`);
      });
    }
    child.on('error', (error) => {
      if (!stopping) console.error(`[dev] ${name} could not start: ${error.message}`);
      if (service) stop(1);
    });
    if (service) child.once('exit', (code, signal) => {
      if (stopping) return;
      console.error(`[dev] ${name} exited unexpectedly (${signal ?? `code ${code}`}); stopping the stack.`);
      stop(1);
    });
    return closed;
  }

  if (process.platform !== 'linux') {
    console.warn('[fence] skipped: the native fence builds only on Linux.');
  } else if (!fenceBuilt()) {
    console.log('[fence] building the native fence for this checkout.');
    const code = await start('fence', server, bun, ['run', 'build:fence', '--ci'], process.env);
    if (stopping) return;
    if (code !== 0) {
      console.error('[dev] build:fence failed; the stack was not started.');
      process.exitCode = 1;
      return;
    }
    if (!fenceBuilt()) console.warn('[fence] unavailable on this toolchain; fenced missions cannot run.');
  }

  const { PORT, ROBOTYARD_DAEMON_URL, ROBOTYARD_GATEWAY_URL, ...daemonEnv } = process.env;
  if (ROBOTYARD_DAEMON_URL !== undefined) {
    const url = new URL(ROBOTYARD_DAEMON_URL);
    daemonEnv.PORT = url.port || (url.protocol === 'https:' ? '443' : '80');
  }
  const webEnv = { ...process.env };
  if (ROBOTYARD_GATEWAY_URL === undefined && PORT !== undefined) {
    webEnv.ROBOTYARD_GATEWAY_URL = `http://127.0.0.1:${PORT}`;
  }
  const require = createRequire(join(web, 'package.json'));
  const vite = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
  const watch = ['--watch', '--no-clear-screen', '--preload', launcher];
  start('daemon', server, bun, [...watch, 'src/daemon/index.ts'], daemonEnv, true);
  start('gateway', server, bun, [...watch, 'src/gateway/main.ts'], process.env, true);
  start('web', web, 'node', [vite, '--strictPort', ...viteArgs], webEnv, true);
}

if (!import.meta.main) {
  // Bun's watcher stays alive after an uncaught boot error (e.g. a failed
  // gateway bind), so the supervisor never learns the service is dead. In
  // watched dev children, surface the error, and exit only for a failure to
  // bind the port: every load or parse error of a watched reload arrives here
  // too, and that one must leave the stack up so fixing the file recovers it.
  process.on('uncaughtException', (error) => {
    console.error(error);
    if (error?.syscall === 'listen' || error?.code === 'EADDRINUSE') process.exit(1);
  });
} else {
  const args = process.argv.slice(2);
  if (!posix || args[0] === workerFlag) {
    await supervise(posix ? args.slice(1) : args);
  } else {
    launch(args);
  }
}
