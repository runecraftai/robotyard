import { describe, expect, it } from 'vitest';

import { firstOnboardingStep } from './onboarding-order.ts';

/**
 * The Commander's decision of 2026-11-29 (D1=O1) settles the first run's order:
 * the local account comes BEFORE the service choice, because the Surface makes
 * `install-service` the signed-in action. The old order offered the service
 * first, and a fresh owner's every click was refused with `401`/`409`.
 */
const seen = (over: Partial<Parameters<typeof firstOnboardingStep>[0]> = {}) =>
  firstOnboardingStep({ signedIn: false, needsSetup: true, serviceInstalled: false, servicePending: false, ...over });

describe('the first run’s amended order', () => {
  it('lands a fresh home with zero users on the account, never on the service step', () => {
    expect(seen()).toBe('account');
    expect(seen({ servicePending: true })).toBe('account');
    expect(seen({ serviceInstalled: true })).toBe('account');
  });

  it('cannot reach the service step before a session exists', () => {
    for (const needsSetup of [true, false]) {
      for (const serviceInstalled of [true, false]) {
        for (const servicePending of [true, false]) {
          expect(seen({ needsSetup, serviceInstalled, servicePending })).not.toBe('service');
        }
      }
    }
  });

  it('meets the service choice only once the session exists', () => {
    expect(seen({ signedIn: true, needsSetup: false })).toBe('service');
  });

  it('waits for the daemon’s answer before it picks the step', () => {
    expect(seen({ signedIn: true, servicePending: true })).toBe('checking');
  });

  it('moves on to the provider only when the unit is registered for this home', () => {
    expect(seen({ signedIn: true, serviceInstalled: true, servicePending: true })).toBe('ready');
  });

  it('sends an installation with an account and no session to the sign-in, not the account', () => {
    expect(seen({ needsSetup: false })).toBe('sign-in');
  });
});
