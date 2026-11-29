/**
 * F3 (criterion 17): a signed-in catalogue read — what `GET /api/backends/accounts`
 * and `GET /api/backends/catalog` do on every read — starts no provider CLI
 * outside the one lane.
 *
 * The discovery probe IS a process (`copilot --acp`, `opencode acp`,
 * `pi --list-models`…): it reaches the vendor's hosts. The boot probe was
 * narrowed first, and the reads re-primed every profile again, so the browser
 * walk from entry to first reply started five non-selected CLIs. This test puts
 * a witness on PATH for every CLI the product knows and fails on any spawn the
 * lane does not own.
 */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';
await import('../src/daemon/test-home.js');

const bin = mkdtempSync(join(tmpdir(), 'robotyard-lane-bin-'));
const logFile = join(bin, 'spawns.log');
writeFileSync(logFile, '');
// One witness per CLI name the product ships a dialect for: a probe that runs
// one writes its own command line and exits, so no network is touched.
const WITNESSES = [
  'codex', 'claude', 'copilot', 'opencode', 'hermes', 'hermes-acp', 'qwen', 'pi', 'grok', 'cursor-agent', 'gemini', 'ollama',
];
for (const name of WITNESSES) {
  const file = join(bin, name);
  writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> ${JSON.stringify(logFile)}\nexit 1\n`);
  chmodSync(file, 0o755);
}
process.env.PATH = `${bin}${delimiter}${process.env.PATH ?? ''}`;
mkdirSync(bin, { recursive: true });

await import('./helpers/official-providers.js').then((mount) => mount.mountOfficialProviders());

const { backendCatalog, primeModelDiscovery } = await import('../src/daemon/backends/catalog.js');
const { activeProfiles } = await import('../src/daemon/backends/registry.js');
const { isSelectedProvider } = await import('@robotyard/contracts');

/** The probe is asynchronous; the refused provider answers a failure at once. */
const settle = () => delay(1_500);

function spawns(): string[] {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, 'utf8').split('\n').map((line) => line.trim()).filter((line) => line !== '');
}

test('the machine offers providers outside the lane, so the narrowing is what keeps them still', () => {
  const probed = activeProfiles()
    .filter((entry) => !entry.account)
    .filter((entry) => entry.profile.modelsEndpoint !== undefined || entry.dialect.discoverModels !== undefined)
    .map((entry) => entry.profile.id);
  assert.ok(
    probed.some((id) => !isSelectedProvider(id)),
    `the narrowing is only meaningful with a probe outside the lane (found: ${probed.join(', ') || 'none'})`,
  );
});

test('a catalogue read starts no provider CLI outside the selected lane', async () => {
  primeModelDiscovery(isSelectedProvider);
  await settle();
  writeFileSync(logFile, '');

  // One read of the catalogue: the same call `GET /api/backends/accounts` makes.
  backendCatalog();
  await settle();

  const outside = spawns().filter((line) => !isSelectedProvider(line.split(' ')[0]));
  assert.deepEqual(outside, [], `a catalogue read started a provider outside the lane: ${outside.join(', ')}`);
});
