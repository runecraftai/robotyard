import { describe, expect, it } from 'vitest';

import {
  SIGN_IN_BAND_COPY,
  START_EXIT_COPY,
  llmBack,
  planContinue,
  planStatus,
  providerExit,
  signInBand,
  signInControls,
  signInOpen,
  signInPhase,
  startProvesNothingStarted,
  type SignInPhase,
} from './llm-choice.ts';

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

describe('the sign-in attempt, as one state machine', () => {
  const STATES = [undefined, 'starting', 'waiting', 'connected', 'failed', 'cancelled'] as const;

  it('offers its own Cancel in EVERY state where the daemon may still hold the attempt', () => {
    // Exhaustive over what the card can know: an account or none, a start in
    // flight or not, a failed read or not, and each answered state (criterion 30).
    for (const accountId of [null, 'a-1']) {
      for (const starting of [false, true]) {
        for (const readFailed of [false, true]) {
          for (const state of STATES) {
            const phase = signInPhase({ accountId, starting, readFailed, state });
            for (const cancelRefused of [false, true]) {
              const controls = signInControls(phase, cancelRefused);
              // Open means every exit cancels first; a start still out is not
              // open (its exits wait) but it is pending, and a held request has
              // no other way out. The band and its Cancel are on screen in
              // exactly those states, refused or not.
              const pending = signInOpen(phase) || phase === 'starting';
              expect(controls.cancel).toBe(pending);
              expect(controls.band).toBe(pending);
              // A hint is never shown for an attempt the card could not confirm.
              if (controls.hint) expect(phase).toBe('live');
            }
          }
        }
      }
    }
  });

  it('says a lost start whose first status read failed is unconfirmed, with Cancel and a re-read', () => {
    // The fifth review's counterexample: POST lost, then GET 500.
    const phase = signInPhase({ accountId: 'a-1', starting: false, readFailed: true, state: undefined });
    expect(phase).toBe('unconfirmed');
    expect(signInOpen(phase)).toBe(true);
    expect(signInControls(phase, false)).toEqual({ band: true, cancel: true, recheck: true, hint: false });
  });

  it('withdraws a waiting hint when a later poll fails, instead of keeping it as a claim', () => {
    const phase = signInPhase({ accountId: 'a-1', starting: false, readFailed: true, state: 'waiting' });
    expect(phase).toBe('unconfirmed');
    expect(signInControls(phase, false).hint).toBe(false);
  });

  it('keeps an unanswered start open while its first read is out', () => {
    const phase = signInPhase({ accountId: 'a-1', starting: false, readFailed: false, state: undefined });
    expect(phase).toBe('confirming');
    expect(signInControls(phase, false)).toEqual({ band: true, cancel: true, recheck: false, hint: false });
  });

  it('makes the exits wait for a start in flight, and offers the owner its own Cancel there', () => {
    // 30b: a held start told the owner to cancel it and showed no Cancel; the
    // request has no answer to wait for, so the band's Cancel is the way out.
    for (const accountId of [null, 'a-1']) {
      const phase = signInPhase({ accountId, starting: true, readFailed: true, state: 'waiting' });
      expect(phase).toBe('starting');
      expect(signInOpen(phase)).toBe(false);
      expect(providerExit({ starting: true, attemptOpen: signInOpen(phase), view: 'plan' })).toBe('block');
      expect(signInControls(phase, false)).toEqual({ band: true, cancel: true, recheck: false, hint: false });
      expect(signInBand(phase, false, false)).toBe('starting');
    }
  });

  it('names only controls that are on screen, in every phase and after a refused cancellation', () => {
    // The class behind 30b: a sentence that tells the owner to cancel, or to
    // check the status again, is only ever shown beside that control.
    const PHASES: readonly SignInPhase[] = ['idle', 'starting', 'confirming', 'unconfirmed', 'live', 'settled'];
    for (const phase of PHASES) {
      for (const cancelRefused of [false, true]) {
        for (const startLost of [false, true]) {
          const controls = signInControls(phase, cancelRefused);
          const band = signInBand(phase, cancelRefused, startLost);
          expect(band !== null).toBe(controls.band);
          if (band === null) continue;
          const copy = SIGN_IN_BAND_COPY[band];
          if (/\bcancel\b/i.test(copy)) expect(controls.cancel).toBe(true);
          if (/check its status again/i.test(copy)) expect(controls.recheck).toBe(true);
        }
        // An exit that waits says to cancel: the band's Cancel must be there.
        const starting = phase === 'starting';
        if (providerExit({ starting, attemptOpen: signInOpen(phase), view: 'plan' }) === 'block') {
          expect(START_EXIT_COPY).toMatch(/cancel/i);
          expect(signInControls(phase, cancelRefused).cancel).toBe(true);
        }
      }
    }
  });

  it('shows the hint only for a live answer, and not beside a refused cancellation', () => {
    const live = signInPhase({ accountId: 'a-1', starting: false, readFailed: false, state: 'waiting' });
    expect(live).toBe('live');
    expect(signInControls(live, false).hint).toBe(true);
    expect(signInControls(live, true)).toEqual({ band: true, cancel: true, recheck: false, hint: false });
  });

  it('closes on every terminal answer, and claims nothing without an account', () => {
    for (const state of ['connected', 'failed', 'cancelled'] as const) {
      expect(signInOpen(signInPhase({ accountId: 'a-1', starting: false, readFailed: false, state }))).toBe(false);
    }
    expect(signInPhase({ accountId: null, starting: false, readFailed: true, state: 'waiting' })).toBe('idle');
  });
});
