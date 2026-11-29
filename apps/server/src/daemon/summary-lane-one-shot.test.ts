/**
 * F1-quater-b — the daemon's own one-shot tasks (titles, memory capture and
 * synthesis, scoring, dreaming, the librarian, compaction summaries) are launches
 * like any other: inside the lane the composition recorded, on a sign-in
 * RobotYard holds, never on another provider and never on the host's own CLI
 * folder. `runOneShot` is the one place they all pass, and it refuses before
 * anything is built, sealed or spawned.
 *
 * Proved here without any provider process: the host's spawn is recorded, so a
 * refusal that spawned something would show it.
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { removeHomeOnExit } from '../../tests/helpers/test-home.js';

// A throwaway home, set before the registry is imported (paths.js reads it on load).
const TMP_HOME = mkdtempSync(join(tmpdir(), 'timon-oneshot-lane-'));
process.env.TIMON_HOME = TMP_HOME;
process.env.CODEX_AUTH_DIR = join(TMP_HOME, 'codex-auth');
process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';
removeHomeOnExit(TMP_HOME);

await import('../../tests/helpers/paid-license.js');
const { mountOfficialProviders } = await import('../../tests/helpers/official-providers.js');
await mountOfficialProviders();

const { getHost } = await import('./host/index.js');
const { oneShotPrompt } = await import('./summary.js');
const { setLaunchLane } = await import('./backends/launch-lane.js');
const { BackendAccountError } = await import('./backends/account-error.js');
const { forgetHostSignIn, hostSignInDir, recordHostSignIn } = await import('./backends/host-sign-in.js');
const { installedProgram } = await import('../../tests/helpers/witness-cli.js');
const { isSelectedProvider } = await import('@robotyard/contracts');
type AgentConfig = import('./agent.js').AgentConfig;

const cfg = (backend: string): AgentConfig => ({ backend, cwd: TMP_HOME } as AgentConfig);

/** Runs `fn` with the host's spawn recorded: no provider process is ever started. */
async function withoutSpawning<T>(fn: (spawned: string[]) => Promise<T>): Promise<T> {
  const host = getHost();
  const original = host.spawn;
  const spawned: string[] = [];
  host.spawn = ((cmd: string, args: string[]) => {
    spawned.push([cmd, ...args].join(' '));
    throw new Error('a refused one-shot must not reach the spawn');
  }) as typeof host.spawn;
  try {
    return await fn(spawned);
  } finally {
    host.spawn = original;
  }
}

test('a one-shot on a backend outside the lane is refused before any spawn (F1-quater)', async () => {
  setLaunchLane(isSelectedProvider);
  await withoutSpawning(async (spawned) => {
    await assert.rejects(
      oneShotPrompt('acme.titler', cfg('claude'), 'Name this mission.', 'Titles only.'),
      (err: unknown) => err instanceof Error && /one provider, and claude is not it/.test(err.message),
    );
    assert.deepEqual(spawned, [], 'nothing was spawned');
  });
});

test('a one-shot on the bare lane id with no kept sign-in is refused before any spawn (F1-quater-b)', async () => {
  setLaunchLane(isSelectedProvider);
  await withoutSpawning(async (spawned) => {
    // RobotYard holds no codex sign-in: the only file left is the host's own
    // `~/.codex/auth.json`, which no launch may read (door 4, criterion 18).
    await assert.rejects(
      oneShotPrompt('acme.titler', cfg('codex'), 'Name this mission.', 'Titles only.'),
      (err: unknown) => err instanceof BackendAccountError && err.code === 'unavailable'
        && /no sign-in RobotYard holds/.test(err.message),
    );
    assert.deepEqual(spawned, [], 'nothing was spawned');
  });
});

test('a one-shot whose CLI left before reading its launch does not take the daemon down', async () => {
  // The one-shot writes its prompt to a pipe; a CLI that exits first makes that
  // write raise `EPIPE` on the stream. Unheard, it is an UNCAUGHT error and the
  // whole daemon dies with it (seen on CI, once a title one-shot began running on
  // the lane's own account). The process's exit must settle the one-shot instead.
  installedProgram('codex');
  mkdirSync(hostSignInDir('codex'), { recursive: true });
  writeFileSync(join(hostSignInDir('codex'), 'auth.json'), '{"kept":true}');
  recordHostSignIn('codex', { key: 'k-oneshot', label: 'owner@example.com' });
  setLaunchLane(isSelectedProvider);

  const host = getHost();
  const original = host.spawn;
  const children: ChildProcessWithoutNullStreams[] = [];
  const broke: string[] = [];
  host.spawn = ((cmd: string, args: string[]) => {
    const child = new EventEmitter() as ChildProcessWithoutNullStreams & { pid?: number; kill: () => boolean };
    child.pid = 4321;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    const stdin = new PassThrough();
    child.stdin = stdin;
    child.kill = () => true;
    // The pipe breaks where the launch payload actually lands: the CLI this
    // one-shot runs left before reading it.
    const write = stdin.write.bind(stdin);
    stdin.write = ((chunk: unknown, ...rest: unknown[]) => {
      const outcome = (write as (...args: unknown[]) => boolean)(chunk, ...rest);
      if (broke.length === 0) {
        broke.push('write');
        setImmediate(() => stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
      }
      return outcome;
    }) as typeof stdin.write;
    children.push(child);
    // The program's own identity check answers first (`--version`); the one-shot
    // that follows is the launch whose payload the CLI never reads.
    setImmediate(() => {
      if (args.includes('--version')) child.stdout.write('codex-cli 0.159.0\n');
      child.emit('exit', 0, null);
      child.emit('close', 0, null);
    });
    return child;
  }) as unknown as typeof host.spawn;
  try {
    await assert.rejects(
      oneShotPrompt('acme.titler', cfg('codex'), 'Name this mission.', 'Titles only.'),
      /exited without result/,
    );
    assert.equal(broke.length, 1, children.length === 0
      ? 'the one-shot spawned nothing (the refusal, not the pipe, was tested)'
      : 'the launch payload reached a pipe that broke');
  } finally {
    host.spawn = original;
    forgetHostSignIn('codex');
  }
});

test('outside a composed daemon the inherited one-shot rules stand', async () => {
  setLaunchLane(undefined);
  try {
    // No lane recorded (no product boot): the confinement is the composition's,
    // so this mount is not refused BY THE LANE. Whatever happens next is the
    // pre-existing launch path (here: no CLI to run), unchanged.
    const failure = await oneShotPrompt('acme.titler', cfg('claude'), 'Name this.', 'Titles only.', undefined, 50)
      .then(() => null, (err: unknown) => (err as Error).message);
    assert.ok(failure !== null, 'the launch was attempted');
    assert.doesNotMatch(failure, /one provider, and claude is not it/);
    assert.doesNotMatch(failure, /no sign-in RobotYard holds/);
  } finally {
    setLaunchLane(undefined);
  }
});
