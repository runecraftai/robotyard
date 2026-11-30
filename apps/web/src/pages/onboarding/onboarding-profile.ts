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
