import { describe, expect, it } from 'vitest';

import { providerReadiness } from './provider-step.tsx';

/**
 * The four states the provider card can be in. Readiness is claimed only when a
 * RobotYard account exists for the one approved lane (Codex), is signed in
 * through RobotYard, and the catalogue lists a model for THAT backend — a
 * discovered executable, a stored model string or another provider's catalogue
 * entry is not one of these inputs.
 */
describe('the provider card readiness', () => {
  const codex = { id: 'codex', defaultModel: 'gpt-5.5', models: [{ id: 'gpt-5.5' }] };

  it('is no-account without a RobotYard account, whatever the catalogue lists', () => {
    expect(providerReadiness({ accounts: [], catalog: [codex] })).toEqual({ kind: 'no-account' });
  });

  it('is not-connected for an account that was never signed in through RobotYard', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: false }];
    expect(providerReadiness({ accounts, catalog: [codex] })).toEqual({ kind: 'not-connected', accountId: 'a-1' });
  });

  it('is no-model when the connected account lists nothing this daemon can launch', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: true }];
    expect(providerReadiness({ accounts, catalog: [{ id: 'codex', defaultModel: null, models: [] }] }))
      .toEqual({ kind: 'no-model', accountId: 'a-1' });
  });

  it('is ready with the catalogue model only when account, sign-in and model all hold', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: true }];
    expect(providerReadiness({ accounts, catalog: [codex] }))
      .toEqual({ kind: 'ready', accountId: 'a-1', model: 'gpt-5.5' });
  });

  it('never pairs a codex account with another provider catalogue entry', () => {
    const accounts = [{ id: 'a-1', backend: 'codex', connected: true }];
    const claude = { id: 'claude', defaultModel: 'sonnet', models: [{ id: 'sonnet' }] };
    expect(providerReadiness({ accounts, catalog: [claude] })).toEqual({ kind: 'no-model', accountId: 'a-1' });
  });

  it('ignores an account outside the approved lane', () => {
    const accounts = [
      { id: 'a-claude', backend: 'claude', connected: true },
      { id: 'a-codex', backend: 'codex', connected: true },
    ];
    expect(providerReadiness({ accounts, catalog: [codex] }))
      .toEqual({ kind: 'ready', accountId: 'a-codex', model: 'gpt-5.5' });
    expect(providerReadiness({ accounts: [accounts[0]!], catalog: [codex] })).toEqual({ kind: 'no-account' });
  });
});
