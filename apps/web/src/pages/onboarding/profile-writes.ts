/**
 * The profile screen's two writes, and what each answer does to the screen.
 *
 * They are separate fields with separate refusals (criterion 34): the answer
 * that lands in one is not evidence about the other, so a success there never
 * clears a failure here, and Continue stays closed until each failed write is
 * retried or its saved value is picked again as the explicit answer.
 *
 * Pure, and apart from the view, so the browser test can walk the exact
 * sequence that used to advance with an unresolved choice.
 */
import type { OnboardingProfile, UsageKind } from './onboarding-profile.ts';

/** One write the owner made, and what the daemon answered. */
export type ProfileWriteOutcome =
  | { field: 'profile'; value: OnboardingProfile; ok: boolean }
  | { field: 'usage'; value: UsageKind; ok: boolean };

/** The failed choice per field; `null` while that field has nothing outstanding. */
export type ProfileFailures = { profile: OnboardingProfile | null; usage: UsageKind | null };

export const NO_PROFILE_FAILURES: ProfileFailures = { profile: null, usage: null };

/** Only the field that was written changes: the other keeps its own state. */
export function afterProfileWrite(state: ProfileFailures, outcome: ProfileWriteOutcome): ProfileFailures {
  if (outcome.field === 'profile') return { ...state, profile: outcome.ok ? null : outcome.value };
  return { ...state, usage: outcome.ok ? null : outcome.value };
}

/** Picking the saved value again is the explicit way to clear one field's refusal. */
export function afterSavedPick(state: ProfileFailures, field: 'profile' | 'usage'): ProfileFailures {
  return field === 'profile' ? { ...state, profile: null } : { ...state, usage: null };
}

/** Continue needs a saved profile and no outstanding refusal in either field. */
export function profileMayContinue(state: ProfileFailures, confirmedProfile: OnboardingProfile | null): boolean {
  return confirmedProfile !== null && state.profile === null && state.usage === null;
}
