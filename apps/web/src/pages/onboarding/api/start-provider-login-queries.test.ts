import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { providerLoginKeys } from './read-provider-login-queries.ts';
import { forgetProviderLoginStarts, startProviderLoginMutation } from './start-provider-login-queries.ts';
import type { LoginAnswer, StartLogin } from './start-provider-login.ts';

/**
 * 30a: the start's answer carries the provider's one-time hint, and TanStack
 * keeps a detached mutation — answer included — until its `gcTime`. These run
 * the card's own factory on a real `QueryClient` and read BOTH caches, so what
 * they prove is what the browser holds, not a copy of the rule.
 */
const HINT = { state: 'waiting', verificationUrl: 'https://example.invalid/device', userCode: 'ABCD-1234' } as const;

const holdsHint = (value: unknown): boolean => /ABCD-1234|example\.invalid|verificationUrl|userCode/.test(JSON.stringify(value) ?? '');

function material(client: QueryClient): { queries: number; mutations: number } {
  return {
    queries: client.getQueryCache().getAll().filter((query) => holdsHint(query.state.data)).length,
    mutations: client.getMutationCache().getAll().filter((mutation) => holdsHint(mutation.state.data) || holdsHint(mutation.state.variables)).length,
  };
}

/** The start's answer, or a request that is held until its signal aborts it. */
function stubStart(answer: 'hint' | 'held'): void {
  vi.stubGlobal('fetch', (_path: string, init: RequestInit) => {
    if (answer === 'hint') {
      return Promise.resolve(new Response(JSON.stringify({ login: HINT }), { status: 202, headers: { 'content-type': 'application/json' } }));
    }
    return new Promise<Response>((_resolve, reject) => {
      // As `fetch` does: a signal aborted before the call rejects at once.
      if (init.signal?.aborted) reject(new DOMException('aborted', 'AbortError'));
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  });
}

/** The card's own use: an observer on the factory, as `useMutation` makes one. */
function observe(client: QueryClient, gcTime?: number) {
  const options = startProviderLoginMutation();
  return new MutationObserver<LoginAnswer, Error, StartLogin>(client, gcTime === undefined ? options : { ...options, gcTime });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the provider sign-in start, in the client caches', () => {
  it('keeps no detached start: the factory sets gcTime to 0', () => {
    expect(startProviderLoginMutation().gcTime).toBe(0);
  });

  it('seeds the attempt query from the answer, and forgetting leaves the hint in no mutation', async () => {
    stubStart('hint');
    const client = new QueryClient();
    // The default gcTime (5 minutes) is what the base relied on: forgetting has
    // to work on its own, without the factory's gcTime.
    const observer = observe(client, 5 * 60_000);
    await observer.mutate({ accountId: 'a-1' });
    observer.reset();
    // Detached but still held, hint and all: this is the 30a defect.
    expect(material(client)).toEqual({ queries: 1, mutations: 1 });
    forgetProviderLoginStarts(client);
    expect(material(client).mutations).toBe(0);
    // The attempt's query is the card's; every terminal path removes it.
    client.removeQueries({ queryKey: providerLoginKeys.account('a-1') });
    expect(material(client)).toEqual({ queries: 0, mutations: 0 });
  });

  it('drops a detached start by itself once its gcTime of 0 runs out', async () => {
    vi.useFakeTimers();
    stubStart('hint');
    const client = new QueryClient();
    const observer = observe(client);
    await observer.mutate({ accountId: 'a-1' });
    observer.reset();
    await vi.runAllTimersAsync();
    expect(material(client).mutations).toBe(0);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
  });

  it('never drops a start still in flight', async () => {
    stubStart('held');
    const client = new QueryClient();
    const observer = observe(client);
    const controller = new AbortController();
    const pending = observer.mutate({ accountId: 'a-1', signal: controller.signal }).catch(() => undefined);
    await Promise.resolve();
    forgetProviderLoginStarts(client);
    expect(client.getMutationCache().findAll({ status: 'pending' })).toHaveLength(1);
    controller.abort();
    await pending;
  });

  it('writes nothing for an abandoned start, and keeps nothing once it is forgotten', async () => {
    stubStart('held');
    const client = new QueryClient();
    const observer = observe(client);
    const controller = new AbortController();
    const pending = observer.mutate({ accountId: 'a-1', signal: controller.signal }).then(
      () => 'answered',
      () => 'aborted',
    );
    controller.abort();
    expect(await pending).toBe('aborted');
    expect(client.getQueryData(providerLoginKeys.account('a-1'))).toBeUndefined();
    observer.reset();
    forgetProviderLoginStarts(client);
    expect(material(client)).toEqual({ queries: 0, mutations: 0 });
    expect(client.getMutationCache().getAll()).toHaveLength(0);
  });
});
