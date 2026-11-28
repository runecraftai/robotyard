import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { bunTerminalSpawner, defaultSpawner } from './pty.js';

const spawnShell = () => bunTerminalSpawner({
  shell: '/bin/sh', args: [], cwd: tmpdir(), cols: 80, rows: 24,
  env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: tmpdir(), TERM: 'xterm-256color' },
});

test('Linux Bun PTY accepts input, resizes, and returns the shell exit code', { skip: process.platform !== 'linux', timeout: 15_000 }, async () => {
  assert.equal(defaultSpawner('linux'), bunTerminalSpawner);
  const pty = spawnShell();
  const exit = new Promise<number>((resolve) => pty.onExit(({ exitCode }) => resolve(exitCode)));
  let output = '';
  let ready!: () => void;
  const match = new Promise<void>((resolve) => { ready = resolve; });
  pty.onData((data) => {
    output += data;
    if (/(?:\r|\n)fini-42\r?\n/.test(output) && /\r?\n30 100\r?\n/.test(output)) ready();
  });
  const timeout = AbortSignal.timeout(10_000);
  try {
    pty.resize(100, 30);
    // Some shells print their prompt on the same line as the first output.
    pty.write('printf "\\nfini-%s\\n" "$((6*7))"; stty size\r');
    await Promise.race([match, exit.then((code) => assert.fail(`shell exited ${code}: ${output}`)),
      new Promise<never>((_, reject) => timeout.addEventListener('abort', () => reject(new Error(output)), { once: true }))]);
    pty.write('exit 7\r');
    assert.equal(await exit, 7);
  } finally {
    pty.kill();
  }
});

test('Linux Bun PTY reports the signal when killed', { skip: process.platform !== 'linux' }, async () => {
  const pty = spawnShell();
  const exit = new Promise<number | undefined>((resolve) => pty.onExit(({ signal }) => resolve(signal)));
  pty.kill();
  assert.equal(await exit, 1);
});

test('closing a terminal ends a shell that is waiting for input', { skip: process.platform !== 'linux', timeout: 15_000 }, async () => {
  const pty = spawnShell();
  const exit = new Promise<number | undefined>((resolve) => pty.onExit(({ signal }) => resolve(signal)));
  // Only once it prompts: a shell killed while starting dies of any signal.
  await new Promise<void>((resolve) => pty.onData(() => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 300));
  pty.kill();
  assert.equal(await exit, 1);
});
