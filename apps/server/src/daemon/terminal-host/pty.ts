/**
 * node-pty, loaded lazily so a host where the native module is missing only
 * loses the web terminal, not the process that loads it.
 */
import { chmodSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import type { Pty, PtySpawnOptions, PtySpawner } from './sessions.js';

type NodePtyOptions = {
  name: string; cols: number; rows: number; cwd: string; env: Record<string, string>;
  useConptyDll?: boolean;
};

type NodePty = {
  spawn(file: string, args: string[], opts: NodePtyOptions): Pty;
};

let nodePty: NodePty | null | undefined;
let loadFailure: string | null = null;

/**
 * node-pty's macOS prebuild ships `spawn-helper` without its executable bit
 * (npm extracts it 0644), and every spawn then fails with "posix_spawnp
 * failed". Packages are fixed at build time (`apps/desktop/scripts/pty-helper.mjs`);
 * this covers an install from a checkout. Best effort: a read-only location
 * keeps the original error.
 */
export function ensureSpawnHelperExecutable(moduleDir: string, platform: NodeJS.Platform = process.platform, arch: string = process.arch): boolean {
  if (platform !== 'darwin') return false;
  const helper = join(moduleDir, 'prebuilds', `${platform}-${arch}`, 'spawn-helper');
  try {
    if (!existsSync(helper) || (statSync(helper).mode & 0o111) === 0o111) return false;
    chmodSync(helper, 0o755);
    return true;
  } catch {
    return false;
  }
}

/**
 * Why node-pty did not load, in the words of the loader that refused it.
 * node-pty tries `build/Release`, then `build/Debug`, then the prebuilds, and
 * reports only the LAST error: a `pty.node` that exists but needs a newer
 * glibc (TIM-0162) was reported as a missing prebuild. Loading the built
 * addon directly gives its own error back.
 */
export function explainNodePtyFailure(
  moduleDir: string | null,
  error: Error,
  load: (path: string) => unknown = createRequire(import.meta.url),
): string {
  if (moduleDir) {
    for (const dir of ['Release', 'Debug']) {
      const addon = join(moduleDir, 'build', dir, 'pty.node');
      if (!existsSync(addon)) continue;
      try {
        load(addon);
      } catch (direct) {
        return `${addon}: ${(direct as Error).message.split('\n')[0]}`;
      }
    }
  }
  return error.message.split('\n')[0] ?? String(error);
}

/** node-pty, or null when its native binary does not load on this host. */
export function loadNodePty(): NodePty | null {
  if (nodePty !== undefined) return nodePty;
  const req = createRequire(import.meta.url);
  let moduleDir: string | null = null;
  try {
    moduleDir = dirname(req.resolve('node-pty/package.json'));
    ensureSpawnHelperExecutable(moduleDir);
    nodePty = req('node-pty') as NodePty;
  } catch (err) {
    loadFailure = explainNodePtyFailure(moduleDir, err as Error, req);
    console.warn('[terminal-web] node-pty unavailable:', loadFailure);
    nodePty = null;
  }
  return nodePty;
}

/** Whether the built-in terminal can start here, and why not; the doctor and the diagnostic report read it. */
export function nodePtyStatus(): { available: boolean; reason: string | null } {
  return loadNodePty() ? { available: true, reason: null } : { available: false, reason: loadFailure ?? 'node-pty did not load' };
}

/**
 * Options handed to node-pty for one terminal.
 *
 * Windows uses the ConPTY that node-pty ships (`prebuilds/<platform>-<arch>/
 * conpty/{conpty.dll,OpenConsole.exe}`), not the one of the OS. With the OS
 * one, node-pty 1.1.0's `kill()` forks `conpty_console_list_agent.js` to list
 * the console's processes; under the service (no attachable console, or a
 * shell already gone) it dies on "AttachConsole failed" and prints a stack
 * into daemon.log at every terminal closed (TODO #440). The shipped ConPTY
 * closes the session without that agent.
 */
export function ptySpawnOptions(opts: PtySpawnOptions, platform: NodeJS.Platform = process.platform): NodePtyOptions {
  return {
    name: 'xterm-256color',
    cols: opts.cols,
    rows: opts.rows,
    cwd: opts.cwd,
    env: opts.env,
    ...(platform === 'win32' ? { useConptyDll: true } : {}),
  };
}

export const nodePtySpawner: PtySpawner = (opts) => {
  const pty = loadNodePty();
  if (!pty) throw new Error('pty_unavailable');
  return pty.spawn(opts.shell, opts.args, ptySpawnOptions(opts));
};

/**
 * Bun's own PTY, behind the same `Pty` shape, so no session or protocol code
 * changes with the runtime.
 *
 * Why this exists at all: under Bun on Linux node-pty returns output but loses
 * input (S5 F2), which is a web terminal that shows a prompt and drops every
 * keystroke. `Bun.Terminal` passes the same probe (F3).
 */
export const bunTerminalSpawner: PtySpawner = (opts) => {
  const dataListeners: ((data: string) => void)[] = [];
  const exitListeners: ((event: { exitCode: number; signal?: number }) => void)[] = [];
  const decoder = new TextDecoder();
  const proc = Bun.spawn([opts.shell, ...opts.args], {
    cwd: opts.cwd,
    env: { ...opts.env, TERM: opts.env.TERM || 'xterm-256color' },
    terminal: {
      cols: opts.cols,
      rows: opts.rows,
      data(_terminal, data) {
        const text = decoder.decode(data, { stream: true });
        for (const listener of dataListeners) listener(text);
      },
    },
  });
  const terminal = proc.terminal;
  if (!terminal) throw new Error('pty_unavailable');

  let exited = false;
  const report = (exitCode: number, signal?: number | null) => {
    if (exited) return;
    exited = true;
    for (const listener of exitListeners) listener(signal ? { exitCode, signal } : { exitCode });
  };
  void proc.exited.then((code) => report(code, proc.signalCode ? SIGNALS[proc.signalCode] : undefined));

  return {
    pid: proc.pid,
    onData(listener) { dataListeners.push(listener); },
    onExit(listener) { exitListeners.push(listener); },
    write(data) { terminal.write(data); },
    resize(cols, rows) { terminal.resize(cols, rows); },
    // SIGHUP, as node-pty sends: an interactive shell ignores SIGTERM and would outlive its terminal.
    kill() { proc.kill('SIGHUP'); },
  };
};

/** `signalCode` arrives as a name (`SIGTERM`); the `Pty` contract carries the number. */
const SIGNALS: Record<string, number> = {
  SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGILL: 4, SIGTRAP: 5, SIGABRT: 6, SIGBUS: 7, SIGFPE: 8,
  SIGKILL: 9, SIGUSR1: 10, SIGSEGV: 11, SIGUSR2: 12, SIGPIPE: 13, SIGALRM: 14, SIGTERM: 15,
};

/**
 * Which spawner runs here, by measurement rather than by preference.
 *
 * Linux is measured: `Bun.Terminal` takes input, output and resize, and node-pty
 * under Bun loses input (S5 F2/F3). macOS and Windows are provisional until the
 * per-OS probe in D3 fixes them (S5 Q4).
 */
export function defaultSpawner(platform: NodeJS.Platform = process.platform): PtySpawner {
  return platform === 'linux' ? bunTerminalSpawner : nodePtySpawner;
}

/** Name of the spawner a platform uses, for the host log line and the probe table. */
export function spawnerName(platform: NodeJS.Platform = process.platform): 'bun-terminal' | 'node-pty' {
  return platform === 'linux' ? 'bun-terminal' : 'node-pty';
}
