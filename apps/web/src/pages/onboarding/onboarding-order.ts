/**
 * The first run's order, amended by the Commander's decision of 2026-11-29
 * (`data/robotyard-slice1-s1-verify/decision-2026-11-29.md`, D1=O1): entry, the
 * local **account**, then the **service** choice, then the provider.
 *
 * The Surface makes `install-service` the signed-in action, so the account has
 * to exist before the question is answered. The old order asked for the service
 * first, and a fresh owner's every click was refused with `401`/`409`.
 *
 * Every answer comes from the daemon: `me` says whether this browser has a
 * session and whether the home still holds no account, `service-status` says
 * whether the unit is registered. The URL decides nothing.
 */
export type FirstOnboardingStep = 'account' | 'sign-in' | 'checking' | 'service' | 'ready';

export function firstOnboardingStep(seen: {
  /** `/api/auth/me` answered with a user. */
  signedIn: boolean;
  /** `/api/auth/me` says this home holds no account yet. */
  needsSetup: boolean;
  /** `service-status` answered `installed`, or this page just registered it. */
  serviceInstalled: boolean;
  /** `service-status` has not answered yet. */
  servicePending: boolean;
}): FirstOnboardingStep {
  // No session: the account step (a home with no account) or the sign-in. The
  // service choice is never offered here — it would be refused for everyone.
  if (!seen.signedIn) return seen.needsSetup ? 'account' : 'sign-in';
  if (seen.serviceInstalled) return 'ready';
  if (seen.servicePending) return 'checking';
  return 'service';
}
