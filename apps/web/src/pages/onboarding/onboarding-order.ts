/**
 * The first run's order, amended by the Commander's decision of 2026-11-29
 * (`data/robotyard-slice1-s1-verify/decision-2026-11-29.md`, D1=O1): entry and
 * language, the local **account**, then the **service** choice, then the
 * provider and the profile.
 *
 * The Surface makes `install-service` the signed-in action, so the account has
 * to exist before the question is answered. The old order asked for the service
 * first, and a fresh owner's every click was refused with `401`/`409`.
 *
 * Every answer comes from the daemon: `me` says whether this browser has a
 * session and whether the home still holds no account, `service-status` says
 * whether the unit is registered and enabled. The URL decides nothing.
 */
import type { ServiceStatus } from '@robotyard/contracts';

import { servicePrepared } from './service-preparation.ts';

export type FirstOnboardingStep = 'account' | 'sign-in' | 'checking' | 'service' | 'ready';

export function firstOnboardingStep(seen: {
  /** `/api/auth/me` answered with a user. */
  signedIn: boolean;
  /** `/api/auth/me` says this home holds no account yet. */
  needsSetup: boolean;
  /** `service-status` answered a registered unit the machine confirmed stops with the session (or this page just verified one). */
  serviceInstalled: boolean;
  /** `service-status` has not answered yet. */
  servicePending: boolean;
  /** The status itself, when it has answered: its off-session answer is the gate. */
  service?: ServiceStatus | undefined;
  /**
   * The daemon's durable answer that this installation is configured: the
   * configuration write happened (`firstRun:false`) or the main seat exists.
   * It decides before the first-run questions do.
   */
  configured?: boolean | undefined;
  /** That durable answer is still being read: do not ask a first-run question yet. */
  configuredPending?: boolean;
}): FirstOnboardingStep {
  // No session: the account step (a home with no account) or the sign-in. The
  // service choice is never offered here — it would be refused for everyone.
  if (!seen.signedIn) return seen.needsSetup ? 'account' : 'sign-in';
  if (seen.configuredPending === true) return 'checking';
  // A returning owner: the written configuration is durable, so a fresh browser
  // cache must not offer the first-run service question again (door 3).
  if (seen.configured === true) return 'ready';
  if (seen.serviceInstalled || servicePrepared(seen.service)) return 'ready';
  if (seen.servicePending) return 'checking';
  return 'service';
}

/** The dots of the dotted steps (the splash carries none). */
export const ONBOARDING_DOTTED_STEPS = ['account', 'background', 'provider', 'profile'] as const;

export type OnboardingDottedStep = (typeof ONBOARDING_DOTTED_STEPS)[number];
export type DotState = 'done' | 'current' | 'todo';

/** One state per dot, or `null` for a step that shows none (the splash). */
export function progressDots(step: string): DotState[] | null {
  const at = (ONBOARDING_DOTTED_STEPS as readonly string[]).indexOf(step);
  if (at < 0) return null;
  return ONBOARDING_DOTTED_STEPS.map((_, index) => (index < at ? 'done' : index === at ? 'current' : 'todo'));
}
