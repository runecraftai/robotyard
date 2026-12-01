import { afterEach, expect, it, vi } from 'vitest';

import { readLoginStatus, shouldPollLogin } from './read-provider-login-queries.ts';

const attempt = { accountId: 'a-1', attemptId: 'first' };
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

it('an absent status is unconfirmed, not a terminal receipt', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'signin_not_in_progress' }, { status: 404 })));
  await expect(readLoginStatus(attempt, signal)).rejects.toMatchObject({ status: 404 });
});

it('does not read a different attempt, even if it says connected', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ login: { attemptId: 'stale', state: 'connected' } })));
  await expect(readLoginStatus(attempt, signal)).rejects.toThrow('could not be confirmed');
});

it('polls while the process may be live, never after an authoritative terminal receipt', () => {
  for (const phase of ['starting', 'waiting', 'stopping'] as const) expect(shouldPollLogin(phase)).toBe(true);
  for (const phase of ['unknown', 'connected', 'cancelled', 'failed'] as const) expect(shouldPollLogin(phase)).toBe(false);
});
