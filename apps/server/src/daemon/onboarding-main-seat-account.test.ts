/**
 * R11 — the main seat's sheet may only bind an account this caller holds.
 *
 * `PATCH /api/agents/<main>/config {backend:"codex@zzzzzzzz"}` used to be saved
 * as-is and to mark the first run configured: the welcome then refused every
 * message (`503`), with the dead id in the seat. The refusal now comes before the
 * write, before `markMainAgentConfigured`, and with the Surface's own code.
 */
import './test-home.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';

await import('../../tests/helpers/paid-license.js');
await import('../../tests/helpers/claude-provider.js');

const { agentDir } = await import('./paths.js');
const { upsertAgent } = await import('./agent.js');
const { mainAgentName } = await import('./main-agent.js');
const { mainAgentConfigured } = await import('./onboarding-main-agent.js');
const { dbApi } = await import('./db.js');
const { createTestAccount } = await import('../../tests/helpers/accounts.js');
const { registerRoutes } = await import('./plugins-bundled/agents/routes.js');
const { createBackendAccount } = await import('./backends/accounts.js');

const owner = createTestAccount(dbApi, {
  id: randomUUID(), email: `owner-${randomUUID()}@example.test`, name: 'Owner', passwordHash: 'x', status: 'active', isSuperadmin: true,
});
// The seat the onboarding screen writes: an orchestrator, which is what names it.
upsertAgent({ name: 'Nova', system_prompt: 'You are Nova.', config: { cwd: process.env.TIMON_HOME, role: 'orchestrator' } });
const seat = mainAgentName();
assert.equal(seat, 'Nova');
const seatName = seat!;
const backendOfSeat = () => (JSON.parse(readFileSync(join(agentDir(seatName), 'config.json'), 'utf8')) as { backend?: string }).backend ?? null;

async function patch(body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const app = express();
  app.use(express.json());
  // The owner's own session, as the daemon's auth leaves it for the browser.
  app.use((req, _res, next) => {
    req.auth = { kind: 'session', user: dbApi.getUserById(owner.id), isSuperadmin: true } as typeof req.auth;
    next();
  });
  registerRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/agents/${seatName}/config`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('the sheet refuses a backend that names no account the caller holds, before the write (R11)', async () => {
  assert.equal(mainAgentConfigured(), false, 'nothing marked the first run configured yet');
  const answer = await patch({ backend: 'codex@zzzzzzzz', model: 'gpt-5.5' });

  assert.equal(answer.status, 409);
  assert.equal(answer.body.code, 'provider_not_ready');
  assert.equal(backendOfSeat(), null, 'the seat kept no dead id');
  assert.equal(mainAgentConfigured(), false, 'the refusal never marked the configuration done');
});

test('the sheet lets the superadmin bind an account of another owner, as the launch rule does', async () => {
  const other = createTestAccount(dbApi, {
    id: randomUUID(), email: `other-${randomUUID()}@example.test`, name: 'Other', passwordHash: 'x', status: 'active',
  });
  const theirs = createBackendAccount({ backend: 'codex', name: 'Theirs', ownerUserId: other.id });
  const answer = await patch({ backend: `codex@${theirs.id}`, model: 'gpt-5.5' });

  // Refused only when the caller may NOT launch on it (`accountInstanceRefusal`):
  // the superadmin may, so this is a valid seat, not a dead id.
  assert.equal(answer.status, 200);
  assert.equal(backendOfSeat(), `codex@${theirs.id}`);

  // Back to the owner's own account for the last test.
  const mine = createBackendAccount({ backend: 'codex', name: 'Mine again', ownerUserId: owner.id });
  assert.equal((await patch({ backend: `codex@${mine.id}`, model: 'gpt-5.5' })).status, 200);
});

test('the sheet still saves the account the caller holds, and marks the first run configured', async () => {
  const mine = createBackendAccount({ backend: 'codex', name: 'RobotYard', ownerUserId: owner.id });
  const answer = await patch({ backend: `codex@${mine.id}`, model: 'gpt-5.5' });

  assert.equal(answer.status, 200);
  assert.equal(backendOfSeat(), `codex@${mine.id}`);
  assert.equal(mainAgentConfigured(), true);
});
