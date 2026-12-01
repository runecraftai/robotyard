import { describe, expect, it } from 'vitest';

import { agentViewFor, isOnboardingProfile, isUsageKind, sheetEntry } from './onboarding-profile.ts';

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

describe('the Sheet entry after root', () => {
  it('says a failed profile read instead of loading for good', () => {
    // The fifth review's counterexample: one profile GET 500 right after `/`
    // handed over to the onboarding (criterion 32).
    expect(sheetEntry({ answer: undefined, failed: true })).toEqual({ kind: 'error' });
  });

  it('never recommends from a read that failed, even over an older answer', () => {
    expect(sheetEntry({ answer: { profile: 'developer' }, failed: true })).toEqual({ kind: 'error' });
  });

  it('waits only while the read is really outstanding', () => {
    expect(sheetEntry({ answer: undefined, failed: false })).toEqual({ kind: 'loading' });
  });

  it('opens on the saved answer’s own recommendation once it is read', () => {
    expect(sheetEntry({ answer: { profile: 'developer' }, failed: false })).toEqual({ kind: 'sheet', view: 'sheet' });
    expect(sheetEntry({ answer: { profile: 'automation' }, failed: false })).toEqual({ kind: 'sheet', view: 'interview' });
    expect(sheetEntry({ answer: { profile: 'beginner' }, failed: false })).toEqual({ kind: 'sheet', view: 'templates' });
    expect(sheetEntry({ answer: { profile: null }, failed: false })).toEqual({ kind: 'sheet', view: 'templates' });
  });
});
