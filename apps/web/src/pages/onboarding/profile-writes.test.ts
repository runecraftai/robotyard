import { describe, expect, it } from 'vitest';

import {
  afterProfileWrite,
  afterSavedPick,
  NO_PROFILE_FAILURES,
  profileMayContinue,
  type ProfileFailures,
} from './profile-writes.ts';

/**
 * Criterion 34, in the exact sequence that used to advance: one field refused,
 * the other saved, and Continue turned open with the refusal still unresolved.
 * Both directions are walked, plus the two legitimate ways out — retry the
 * failed write, or pick the saved value again.
 */
describe('the profile and usage failures stay independent', () => {
  const refused = (field: 'profile' | 'usage'): ProfileFailures =>
    afterProfileWrite(NO_PROFILE_FAILURES, field === 'profile'
      ? { field: 'profile', value: 'automation', ok: false }
      : { field: 'usage', value: 'team', ok: false });

  const saved = (state: ProfileFailures, field: 'profile' | 'usage'): ProfileFailures =>
    afterProfileWrite(state, field === 'profile'
      ? { field: 'profile', value: 'automation', ok: true }
      : { field: 'usage', value: 'team', ok: true });

  it('does not clear a profile refusal when the usage write succeeds', () => {
    const afterProfile = refused('profile');
    expect(profileMayContinue(afterProfile, 'developer')).toBe(false);
    const afterUsageSuccess = saved(afterProfile, 'usage');
    expect(afterUsageSuccess.profile).toBe('automation');
    expect(profileMayContinue(afterUsageSuccess, 'developer')).toBe(false);
  });

  it('does not clear a usage refusal when the profile write succeeds', () => {
    const afterUsage = refused('usage');
    expect(profileMayContinue(afterUsage, 'developer')).toBe(false);
    const afterProfileSuccess = saved(afterUsage, 'profile');
    expect(afterProfileSuccess.usage).toBe('team');
    expect(profileMayContinue(afterProfileSuccess, 'developer')).toBe(false);
  });

  it('keeps the earlier saved choice in place while a field is refused', () => {
    // The highlight comes from the query data, which only a success updates: the
    // saved answer is untouched by the refusal.
    const state = refused('profile');
    expect(state.profile).toBe('automation');
    expect(profileMayContinue(state, 'developer')).toBe(false);
    expect(profileMayContinue(state, null)).toBe(false);
  });

  it('opens Continue once each field is retried or its saved value is picked', () => {
    const both = saved(saved(refused('profile'), 'usage'), 'profile');
    expect(profileMayContinue(both, 'developer')).toBe(true);

    const byPick = afterSavedPick(afterSavedPick(refused('profile'), 'profile'), 'usage');
    expect(profileMayContinue(byPick, 'developer')).toBe(true);
  });

  it('clears only the field that was picked', () => {
    const state = saved(refused('profile'), 'usage');
    expect(afterSavedPick(state, 'usage').profile).toBe('automation');
    expect(afterSavedPick(state, 'profile')).toEqual({ profile: null, usage: null });
  });
});
