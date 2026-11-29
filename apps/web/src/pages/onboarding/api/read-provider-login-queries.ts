import { queryOptions } from '@tanstack/react-query';

import { readProviderLogin } from './read-provider-login.ts';

export const providerLoginKeys = {
  account: (accountId: string) => ['onboarding', 'provider-login', accountId] as const,
};

/**
 * The login state of one account, polled while the owner completes the
 * provider's own sign-in. `404 signin_not_in_progress` is an answer, not an
 * error to retry forever: the view treats it as "no attempt running".
 */
export function providerLoginQuery(accountId: string | null, pollMs: number | false = false) {
  return queryOptions({
    queryKey: providerLoginKeys.account(accountId ?? 'none'),
    queryFn: ({ signal }) => readProviderLogin(accountId ?? '', signal),
    enabled: accountId !== null,
    staleTime: 0,
    retry: false,
    refetchInterval: pollMs,
  });
}
