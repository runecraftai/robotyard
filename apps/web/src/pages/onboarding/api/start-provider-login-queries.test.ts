import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';

import { cancelProviderLoginMutation } from './cancel-provider-login-queries.ts';
import { issueProviderLoginAttemptMutation, startProviderLoginMutation } from './start-provider-login-queries.ts';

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

it('the attempt identity is the daemon\'s, whatever this browser\'s clock says (R1)', async () => {
  const issued = `${1_700_000_000_000}.0f0e0d0c-0b0a-4908-8706-050403020100`;
  const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ attempt: { attemptId: issued } }));
  vi.stubGlobal('fetch', send);
  const client = new QueryClient();
  for (const skew of [1_000, 5_000, -1_000, -5_000]) {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000 + skew);
    const observer = new MutationObserver(client, issueProviderLoginAttemptMutation());
    await expect(observer.mutate({ accountId: 'a-1', signal: new AbortController().signal })).resolves.toBe(issued);
    clock.mockRestore();
  }
  // The browser names nothing: no query, an empty body, on the issue route.
  for (const [url, init] of send.mock.calls) {
    expect(url).toBe('/api/backends/accounts/a-1/login/attempt');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{}');
  }
});

it('an identity the daemon did not issue in shape is refused, and the request does not queue offline', async () => {
  onlineManager.setOnline(false);
  const send = vi.fn(async () => Response.json({ attempt: { attemptId: 'not-an-id' } }));
  vi.stubGlobal('fetch', send);
  const client = new QueryClient();
  const observer = new MutationObserver(client, issueProviderLoginAttemptMutation());
  await expect(observer.mutate({ accountId: 'a-1', signal: new AbortController().signal })).rejects.toThrow('could not be started');
  expect(send).toHaveBeenCalledTimes(1);
});
