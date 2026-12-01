import { describe, expect, it } from 'vitest';

import { llmBack, planContinue, planStatus, providerExit, startProvesNothingStarted } from './llm-choice.ts';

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

  it('holds the card at pending while a Check or its fresh reads are in flight', () => {
    const ready = { kind: 'ready', accountId: 'a', model: 'gpt-5.5' } as const;
    // Pre-Check evidence said ready; the Check is still out, so Ready and
    // Continue must not be on screen together with "Checking…" (criterion 30).
    expect(planStatus(ready, false, true)).toBe('pending');
    expect(planContinue(ready, false, true)).toBeNull();
    // Once the reads answer, the same evidence may claim readiness again.
    expect(planStatus(ready, false, false)).toBe('ready');
  });

  it('withdraws Ready and Continue once a Check has failed, until a fresh Check answers', () => {
    const ready = { kind: 'ready', accountId: 'a', model: 'gpt-5.5' } as const;
    // The counterexample: a held Check over a ready fixture, then 500. The old
    // readings were older than the failure, so the card was Ready with Continue
    // beside its own error (criterion 30).
    expect(planStatus(ready, false, false, true)).toBe('unavailable');
    expect(planContinue(ready, false, false, true)).toBeNull();
    // The fresh reads a successful Check starts put the card at pending first,
    // and only their own answer may restore readiness.
    expect(planStatus(ready, false, true, true)).toBe('pending');
    expect(planStatus(ready, false, false, false)).toBe('ready');
  });
});

describe('the provider step’s one Back control', () => {
  it('is blocked while an attempt is being created or started, before it is observed live', () => {
    expect(providerExit({ starting: true, attemptOpen: false, view: 'fork' })).toBe('block');
    expect(providerExit({ starting: true, attemptOpen: false, view: 'plan' })).toBe('block');
  });

  it('cancels an attempt the card may still own before it goes anywhere', () => {
    expect(providerExit({ starting: false, attemptOpen: true, view: 'fork' })).toBe('cancel');
    expect(providerExit({ starting: false, attemptOpen: true, view: 'plan' })).toBe('cancel');
  });

  it('returns a branch to the fork, and only the fork leaves the step', () => {
    expect(providerExit({ starting: false, attemptOpen: false, view: 'plan' })).toBe('fork');
    expect(providerExit({ starting: false, attemptOpen: false, view: 'local' })).toBe('fork');
    expect(providerExit({ starting: false, attemptOpen: false, view: 'fork' })).toBe('leave');
  });
});

describe('a start whose answer never arrived', () => {
  it('proves nothing started only on the daemon’s own refusal', () => {
    // The daemon starts the provider's program before it replies, so a dropped
    // request or a gateway that could not read the daemon leaves an attempt the
    // card must still own — the lost-response exit of criterion 30.
    expect(startProvesNothingStarted(null)).toBe(false);
    expect(startProvesNothingStarted(500)).toBe(false);
    expect(startProvesNothingStarted(502)).toBe(false);
    expect(startProvesNothingStarted(400)).toBe(true);
    expect(startProvesNothingStarted(404)).toBe(true);
    expect(startProvesNothingStarted(401)).toBe(true);
  });
});
