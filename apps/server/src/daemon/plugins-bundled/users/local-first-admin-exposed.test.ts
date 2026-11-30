/**
 * Slice S1 criterion 2, second half: dropping the mailed code for the local
 * first account does not weaken admission on a listener anyone can reach. There
 * the setup token — printable only by a reader of the home — is still required,
 * and a request without it creates nothing.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const home = mkdtempSync(join(tmpdir(), 'robotyard-local-admin-exposed-'));
process.env.TIMON_HOME = home;
process.env.TIMON_RESOURCE_GUARD_ENABLED = '0';
writeFileSync(join(home, 'timon.config.json'), JSON.stringify({
  daemon: { listen: { host: '0.0.0.0', port: 3100 }, auth: 'required' },
}));

const { createDaemonAuthMiddleware } = await import('../http/auth.js');
const { BUNDLED_USER_ROUTES, registerRoutes } = await import('./routes.js');
const { dbApi } = await import('../../db.js');

const daemon = express();
daemon.use(createDaemonAuthMiddleware({ token: 'witness-daemon-token', required: true }));
daemon.use(express.json());
registerRoutes(daemon, BUNDLED_USER_ROUTES);
const server = daemon.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => { server.close(); });

const body = JSON.stringify({ email: 'owner@example.com', name: 'Owner', password: 'local-password' });

test('an exposed listener still demands the local setup proof before any user exists', async () => {
  const anonymous = await fetch(`${base}/api/auth/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  assert.equal(anonymous.status, 403);
  assert.equal((await anonymous.json() as { error: string }).error, 'setup_token_required');
  assert.equal(dbApi.countUsers(), 0);
});
