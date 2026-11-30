import { describe, expect, it } from 'vitest';

import { agentViewFor, isOnboardingProfile, isUsageKind } from './onboarding-profile.ts';

describe('the profile recommendation', () => {
  it('maps the three answers exactly as the source does', () => {
    expect(agentViewFor('developer')).toBe('sheet');
    expect(agentViewFor('automation')).toBe('interview');
    expect(agentViewFor('beginner')).toBe('templates');
  });

  it('treats no answer as the simplest view, never as a completed profile', () => {
    expect(agentViewFor(null)).toBe('templates');
  });

  it('accepts only the stored ids', () => {
    expect(isOnboardingProfile('developer')).toBe(true);
    expect(isOnboardingProfile('hacker')).toBe(false);
    expect(isOnboardingProfile(null)).toBe(false);
    expect(isUsageKind('agency')).toBe(true);
    expect(isUsageKind('enterprise')).toBe(false);
  });
});
