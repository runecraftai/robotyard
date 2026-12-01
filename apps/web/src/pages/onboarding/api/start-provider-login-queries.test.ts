import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';

import { cancelProviderLoginMutation } from './cancel-provider-login-queries.ts';
import { startProviderLoginMutation } from './start-provider-login-queries.ts';

const attempt = { accountId: 'a-1', attemptId: 'first', signal: new AbortController().signal };
afterEach(() => { vi.unstubAllGlobals(); onlineManager.setOnline(true); });

it('a start receipt puts no prompt in either cache, including after detach', async () => {
  const login = { attemptId: 'first', state: 'waiting', verificationUrl: 'https://example.invalid/device', userCode: 'SYNTHETIC' };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ login })));
  const client = new QueryClient();
  const observer = new MutationObserver(client, startProviderLoginMutation());
  await expect(observer.mutate(attempt)).resolves.toEqual({ attemptId: 'first', state: 'waiting' });
  observer.reset();
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  expect(JSON.stringify(client.getMutationCache().getAll().map((entry) => entry.state.data))).not.toContain('SYNTHETIC');
});

it('the actions do not queue offline, and a late or malformed acknowledgment cannot settle this attempt', async () => {
  onlineManager.setOnline(false);
  const send = vi.fn(async () => Response.json({ cancellation: { attemptId: 'old', outcome: 'stopped' } }));
  vi.stubGlobal('fetch', send);
  const client = new QueryClient();
  await expect(new MutationObserver(client, startProviderLoginMutation()).mutate(attempt)).rejects.toThrow('could not be confirmed');
  const cancel = new MutationObserver(client, cancelProviderLoginMutation());
  await expect(cancel.mutate(attempt)).resolves.toBe('unknown');
  send.mockImplementation(async () => Response.json({ cancellation: { attemptId: 'first', outcome: 'connected' } }));
  await expect(cancel.mutate(attempt)).resolves.toBe('connected');
  expect(send).toHaveBeenCalledTimes(3);
});
