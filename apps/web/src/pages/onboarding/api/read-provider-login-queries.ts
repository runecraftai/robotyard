import { readProviderLogin } from './read-provider-login.ts';
import type { LoginAttempt, LoginState } from './start-provider-login.ts';

export const providerLoginKeys = {
  account: (accountId: string) => ['onboarding', 'provider-login', accountId] as const,
};

/** A read cannot overlap the next poll or outlive the owner's lease silently. */
export function readLoginStatus(attempt: LoginAttempt, signal: AbortSignal) {
  return readProviderLogin(attempt, AbortSignal.any([signal, AbortSignal.timeout(5_000)]));
}

export function shouldPollLogin(state: LoginState): boolean {
  return state === 'starting' || state === 'waiting' || state === 'stopping';
}
