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
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
