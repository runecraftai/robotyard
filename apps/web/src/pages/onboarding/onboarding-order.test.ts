import { describe, expect, it } from 'vitest';

import type { ServiceStatus } from '@robotyard/contracts';

import { firstOnboardingStep, progressDots } from './onboarding-order.ts';

const registered: ServiceStatus = {
  ok: true,
  installed: true,
  offSession: false,
  lingering: false,
  sessionMode: 'session',
  sessionModeSupported: true,
  foreign: false,
  reason: null,
};

const step = (over: Partial<Parameters<typeof firstOnboardingStep>[0]> = {}) =>
  firstOnboardingStep({ signedIn: true, needsSetup: false, serviceInstalled: false, servicePending: false, ...over });

/**
 * The Commander's D1=O1 of 2026-11-29: account before the service question, and
 * only a real, enabled unit skips it.
 */
describe('the first run\'s order', () => {
  it('sends a fresh home to the account and a returning one to the sign-in', () => {
    expect(step({ signedIn: false, needsSetup: true })).toBe('account');
    expect(step({ signedIn: false, needsSetup: false })).toBe('sign-in');
    // A session never sees the account: first-admin signup is not for it.
    expect(step({ signedIn: true, needsSetup: true })).not.toBe('account');
  });

  it('asks for the service only after the account exists', () => {
    expect(step()).toBe('service');
    expect(step({ servicePending: true })).toBe('checking');
  });

  it('skips the choice for a registered, enabled unit — and only then', () => {
    expect(step({ service: registered })).toBe('ready');
    expect(step({ service: { ...registered, installed: false } })).toBe('service');
    expect(step({ service: { ...registered, offSession: null } })).toBe('service');
    // A lingering unit is not the logged-in choice: the machine did not honour it.
    expect(step({ service: { ...registered, offSession: true, lingering: true } })).toBe('service');
    // Another installation's unit is not this machine's evidence either.
    expect(step({ service: { ...registered, installed: false, foreign: true } })).toBe('service');
    expect(step({ serviceInstalled: true })).toBe('ready');
  });

  it('never re-asks a first-run question of an already configured owner', () => {
    // Durable configuration first: a fresh cache or a re-login must not land on
    // Background because today's service read came back empty (door 3).
    expect(step({ configured: true })).toBe('ready');
    expect(step({ configured: true, servicePending: true })).toBe('ready');
    expect(step({ configuredPending: true })).toBe('checking');
    // An unfinished run still meets the open step.
    expect(step({ configured: false })).toBe('service');
  });

  it('shows four dots on the dotted steps and none on the splash', () => {
    expect(progressDots('splash')).toBeNull();
    expect(progressDots('account')).toEqual(['current', 'todo', 'todo', 'todo']);
    expect(progressDots('provider')).toEqual(['done', 'done', 'current', 'todo']);
    expect(progressDots('profile')).toEqual(['done', 'done', 'done', 'current']);
  });
});
