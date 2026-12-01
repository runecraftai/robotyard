import { describe, expect, it } from 'vitest';

import type { ProviderCliInventory } from '@robotyard/contracts';

import { providerReadiness } from './provider-step.tsx';

/**
 * The four states the provider card can be in. Readiness is claimed only when a
 * RobotYard account exists for the one approved lane (Codex), is signed in
 * through RobotYard, and the catalogue lists a model for THAT account's
 * instance — a discovered executable, a stored model string or another
 * provider's catalogue entry is not one of these inputs.
 */
describe('the provider card readiness', () => {
  const codex = { id: 'codex@a-1', defaultModel: 'gpt-5.5', models: [{ id: 'gpt-5.5' }] };
  const account = (over: { id?: string; instanceId?: string; backend?: string; ready?: boolean } = {}) => ({
    id: 'a-1',
    instanceId: 'codex@a-1',
    backend: 'codex',
    ready: true,
    ...over,
  });
  /** The selected lane's own tool state, as the machine reports it. */
  const inventory = (over: { installed?: boolean } = {}): ProviderCliInventory => ({
    backends: [{
      provider: 'codex',
      name: 'codex',
      label: 'Codex',
      installed: over.installed ?? true,
      ready: false,
      reason: null,
    }],
    jobs: {},
    updateCheck: false,
  });

  it('is no-account without a RobotYard account, whatever the catalogue lists', () => {
    expect(providerReadiness({ accounts: [], catalog: [codex], inventory: inventory() })).toEqual({ kind: 'no-account' });
  });

  it('is not-connected for an account that was never signed in through RobotYard', () => {
    const accounts = [account({ ready: false })];
    expect(providerReadiness({ accounts, catalog: [codex], inventory: inventory() })).toEqual({ kind: 'not-connected', accountId: 'a-1' });
  });

  it('is no-model when the connected account lists nothing this daemon can launch', () => {
    const accounts = [account()];
    expect(providerReadiness({ accounts, catalog: [{ id: 'codex@a-1', defaultModel: null, models: [] }], inventory: inventory() }))
      .toEqual({ kind: 'no-model', accountId: 'a-1' });
  });

  it('uses the daemon default only while it is one of the listed models', () => {
    const accounts = [account()];
    const unlisted = { id: 'codex@a-1', defaultModel: 'gpt-9', models: [{ id: 'gpt-5.5' }, { id: 'gpt-5.6' }] };
    expect(providerReadiness({ accounts, catalog: [unlisted], inventory: inventory() })).toEqual({ kind: 'ready', accountId: 'a-1', model: 'gpt-5.5' });
  });

  it('is ready with the catalogue model only when account, sign-in and model all hold', () => {
    const accounts = [account()];
    expect(providerReadiness({ accounts, catalog: [codex], inventory: inventory() }))
      .toEqual({ kind: 'ready', accountId: 'a-1', model: 'gpt-5.5' });
  });

  it('never pairs a codex account with another provider catalogue entry', () => {
    const accounts = [account()];
    const claude = { id: 'claude@a-9', defaultModel: 'sonnet', models: [{ id: 'sonnet' }] };
    expect(providerReadiness({ accounts, catalog: [claude], inventory: inventory() })).toEqual({ kind: 'no-model', accountId: 'a-1' });
  });

  it('never pairs an account with the bare backend: that one would read the host sign-in', () => {
    const accounts = [account()];
    expect(providerReadiness({ accounts, catalog: [{ id: 'codex', defaultModel: 'gpt-5.5', models: [{ id: 'gpt-5.5' }] }], inventory: inventory() }))
      .toEqual({ kind: 'no-model', accountId: 'a-1' });
  });

  it('ignores an account outside the approved lane', () => {
    const accounts = [account({ id: 'a-claude', instanceId: 'claude@a-claude', backend: 'claude' }), account()];
    expect(providerReadiness({ accounts, catalog: [codex], inventory: inventory() }))
      .toEqual({ kind: 'ready', accountId: 'a-1', model: 'gpt-5.5' });
    expect(providerReadiness({ accounts: [accounts[0]!], catalog: [codex], inventory: inventory() })).toEqual({ kind: 'no-account' });
  });

  it('is no-installation without the selected lane on this machine', () => {
    const accounts = [account()];
    expect(providerReadiness({ accounts, catalog: [codex], inventory: inventory({ installed: false }) }))
      .toEqual({ kind: 'no-installation' });
    expect(providerReadiness({ accounts, catalog: [codex] })).toEqual({ kind: 'no-installation' });
    // Another provider's installed tool is not the selected lane's evidence.
    const other = { ...inventory(), backends: [{ ...inventory().backends[0]!, provider: 'claude' }] };
    expect(providerReadiness({ accounts, catalog: [codex], inventory: other })).toEqual({ kind: 'no-installation' });
  });
});
