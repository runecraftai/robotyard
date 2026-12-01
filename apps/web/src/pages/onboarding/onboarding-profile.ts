/**
 * The profile answer and the agent view it recommends. The profile is a saved
 * id and nothing else; the recommendation is the source's mapping:
 * developer → Sheet, automation → Interview, beginner (and no answer) →
 * Templates. S3 renders the three views; S2 records the recommendation and
 * opens the existing Sheet (the S1 seat).
 */
import { ONBOARDING_PROFILES, USAGE_KINDS, type OnboardingProfile, type UsageKind } from '@robotyard/contracts';

export { ONBOARDING_PROFILES, USAGE_KINDS };
export type { OnboardingProfile, UsageKind };

export type AgentCreationView = 'sheet' | 'interview' | 'templates';

export function isOnboardingProfile(value: unknown): value is OnboardingProfile {
  return typeof value === 'string' && (ONBOARDING_PROFILES as readonly string[]).includes(value);
}

export function isUsageKind(value: unknown): value is UsageKind {
  return typeof value === 'string' && (USAGE_KINDS as readonly string[]).includes(value);
}

/** The view each profile opens on; no answer is the simplest, Templates. */
export function agentViewFor(profile: OnboardingProfile | null): AgentCreationView {
  if (profile === 'developer') return 'sheet';
  if (profile === 'automation') return 'interview';
  return 'templates';
}

/**
 * What the Sheet's entry shows, from the one profile read it waits on. A read
 * that FAILED is an error with a retry, never the "loading" it used to be
 * (`undefined` either way, and `retry: false` never asks again by itself), so
 * the owner is not left on an endless "Opening the main agent…" (criterion 32).
 * The recommendation comes only from an answered read.
 */
export type SheetEntry = { kind: 'loading' } | { kind: 'error' } | { kind: 'sheet'; view: AgentCreationView };

export function sheetEntry(read: { answer: { profile: OnboardingProfile | null } | undefined; failed: boolean }): SheetEntry {
  if (read.failed) return { kind: 'error' };
  if (read.answer === undefined) return { kind: 'loading' };
  return { kind: 'sheet', view: agentViewFor(read.answer.profile) };
}
