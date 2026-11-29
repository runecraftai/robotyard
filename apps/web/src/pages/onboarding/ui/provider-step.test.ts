import { describe, expect, it } from 'vitest';

import { providerReadiness } from './provider-step.tsx';

/**
 * The four states the provider card can be in. Readiness is claimed only when a
 * RobotYard account exists, is signed in through RobotYard, and the catalogue
 * lists a model for it — a discovered executable or a stored model string is
 * not one of these inputs.
 */
describe('the provider card readiness', () => {
  const model = { id: 'm-1', defaultModel: 'm-1', models: [{ id: 'm-1' }] };

  it('is no-account without a RobotYard account, whatever the catalogue lists', () => {
    expect(providerReadiness({ accounts: [], catalog: [model] })).toEqual({ kind: 'no-account' });
  });

  it('is not-connected for an account that was never signed in through RobotYard', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: false }];
    expect(providerReadiness({ accounts, catalog: [model] })).toEqual({ kind: 'not-connected', accountId: 'a-1' });
  });

  it('is no-model when the connected account lists nothing this daemon can launch', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: true }];
    expect(providerReadiness({ accounts, catalog: [{ id: 'b', defaultModel: null, models: [] }] }))
      .toEqual({ kind: 'no-model', accountId: 'a-1' });
  });

  it('is ready with the catalogue model only when account, sign-in and model all hold', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: true }];
    expect(providerReadiness({ accounts, catalog: [model] }))
      .toEqual({ kind: 'ready', accountId: 'a-1', model: 'm-1' });
  });
});
