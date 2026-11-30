import { describe, expect, it } from 'vitest';

import { llmBack, planContinue, planStatus } from './llm-choice.ts';

describe('the provider step decisions', () => {
  it('keeps the branch the fork opened', () => {
    expect(llmBack('plan')).toBe('plan');
    expect(llmBack('local')).toBe('local');
    expect(llmBack('fork')).toBe('fork');
  });

  it('is ready only on real selected-lane evidence', () => {
    expect(planStatus({ kind: 'ready', accountId: 'a', model: 'gpt-5.5' }, false)).toBe('ready');
    expect(planContinue({ kind: 'ready', accountId: 'a', model: 'gpt-5.5' }, false)).toBe('gpt-5.5');
  });

  it('never claims readiness from a missing account, a missing model or a failed read', () => {
    expect(planStatus({ kind: 'no-account' }, false)).toBe('pending');
    expect(planStatus({ kind: 'not-connected', accountId: 'a' }, false)).toBe('pending');
    expect(planStatus({ kind: 'no-model', accountId: 'a' }, false)).toBe('pending');
    expect(planStatus({ kind: 'ready', accountId: 'a', model: 'gpt-5.5' }, true)).toBe('unavailable');
    expect(planContinue({ kind: 'ready', accountId: 'a', model: 'gpt-5.5' }, true)).toBeNull();
  });
});
