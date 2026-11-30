import { createMemoryHistory } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';

import { createAppRouter } from './router.tsx';

/**
 * The router's document paths. The entry decision itself is
 * `pages/session/landing.test.ts`, and the whole loop against a real daemon and
 * gateway is `apps/server/tests/onboarding-loop.test.ts`.
 */

async function resolve(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();

  return router.state;
}

function lastRoute(state: Awaited<ReturnType<typeof resolve>>): string | undefined {
  return state.matches.at(-1)?.routeId;
}

describe('the router', () => {
  it('resolves the entry at the root', async () => {
    const state = await resolve('/');

    expect(lastRoute(state)).toBe('/');
  });

  it('resolves every document path of the slice', async () => {
    for (const path of ['/onboarding', '/login', '/bots', '/setup/agent']) {
      const state = await resolve(path);
      expect(state.location.pathname).toBe(path);
      expect(lastRoute(state)).toBe(path);
    }
  });

  it('keeps the onboarding step as a suggestion in the query string', async () => {
    const state = await resolve('/onboarding?step=provider');

    expect(state.location.pathname).toBe('/onboarding');
    expect(state.location.search).toMatchObject({ step: 'provider' });
  });

  it('has no page of this slice for an unlisted path', async () => {
    const state = await resolve('/pantheon');

    // The packaged entry never serves the shell for such a path (the gateway
    // answers 404); were it mounted anyway, no slice route would claim it.
    expect(lastRoute(state)).toBe('__root__');
  });
});
