/**
 * `bun test` preload (see `apps/server/bunfig.toml`).
 *
 * Two jobs, both of them safety items:
 *
 * 1. `NODE_TEST_CONTEXT`. Bun's runner sets `NODE_ENV=test` and nothing else,
 *    while 16 non-test modules — including `paths.ts`'s home guard and the
 *    licence guard — key their test behaviour on `NODE_TEST_CONTEXT` (S5 F7).
 *    Without this line the guard that stops a test from writing into a real
 *    home is silent. It runs before any daemon module loads.
 * 2. A scratch temp dir per test process, so the suite stops filling /tmp.
 *
 * And one parity item: `node:test` turns the event loop between two cases,
 * `bun test` does not, so what a case left on `setImmediate` (a fake child's
 * exit) would never run before the next one.
 */
import { afterEach } from 'bun:test';
import { mkdtempSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { setupScratch } from './test-tmp.js';

process.env.NODE_TEST_CONTEXT ??= 'bun-test';
// The command-line helpers accept this suite's unmarked homes under their own variable (`bin/robot-home.mjs`).
process.env.ROBOTYARD_TEST_SEAM = '1';

const { dir, cleanup } = setupScratch({ realTmp: process.env.TIMON_TEST_REAL_TMPDIR || undefined });
// Some tests import the database indirectly before creating their own home.
// Give each Bun test isolate a scratch default; explicit fixtures can replace it.
process.env.TIMON_HOME = realpathSync.native(mkdtempSync(join(dir, 'timon-test-home-')));
delete process.env.ROBOTYARD_HOME;

process.on('exit', cleanup);

afterEach(() => new Promise<void>((resolve) => { setImmediate(resolve); }));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  const onSignal = (): void => {
    cleanup();
    // Only restore the default "die on signal" if nobody else (the test runner)
    // took charge of this signal; otherwise its handler decides how to exit.
    if (process.listenerCount(signal) === 1) {
      process.removeListener(signal, onSignal);
      process.kill(process.pid, signal);
    }
  };
  process.on(signal, onSignal);
}
