import { describe, expect, it } from 'vitest';

import { providerLoginQuery } from './read-provider-login-queries.ts';

/**
 * 30: the sign-in poll stops on every terminal answer, on a failed read and on
 * an expired attempt. The answer it asks with is the same factory the card uses,
 * so this is the behaviour, not a copy of it.
 */
function interval(state: { status: 'pending' | 'success' | 'error'; data?: unknown }): number | false {
  const options = providerLoginQuery('a-1', 2_000);
  const next = options.refetchInterval as (query: { state: unknown }) => number | false | undefined;
  return next({ state }) ?? false;
}

const waiting = (over: Record<string, unknown> = {}) => ({
  status: 'success' as const,
  data: { login: { state: 'waiting', expiresAt: Date.now() + 60_000, ...over } },
});

describe('the provider sign-in poll', () => {
  it('keeps asking only while an attempt can still be in progress', () => {
    expect(interval({ status: 'pending' })).toBe(2_000);
    expect(interval(waiting())).toBe(2_000);
    expect(interval(waiting({ state: 'starting' }))).toBe(2_000);
  });

  it('stops on every terminal answer', () => {
    for (const state of ['connected', 'failed', 'cancelled']) {
      expect(interval(waiting({ state }))).toBe(false);
    }
  });

  it('stops on an expired attempt', () => {
    expect(interval(waiting({ expiresAt: Date.now() - 1 }))).toBe(false);
  });

  it('stops on a failed read instead of asking a refusal every two seconds', () => {
    // `read-provider-login.ts` turns the daemon's "no attempt" answer into the
    // terminal `cancelled` view; any other refusal is still terminal here.
    expect(interval({ status: 'error' })).toBe(false);
  });

  it('is not sent while the card holds it for an in-flight start', () => {
    // A read racing the start answered "none in progress" and, landing after the
    // start's own answer, painted a live attempt as cancelled (criterion 30).
    expect(providerLoginQuery('a-1', 2_000, true).enabled).toBe(false);
    expect(providerLoginQuery('a-1', 2_000).enabled).toBe(true);
    expect(providerLoginQuery(null, 2_000).enabled).toBe(false);
  });
});
