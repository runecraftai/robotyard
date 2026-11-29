import { queryOptions } from '@tanstack/react-query';

import { readProviderLogin } from './read-provider-login.ts';

export const providerLoginKeys = {
  account: (accountId: string) => ['onboarding', 'provider-login', accountId] as const,
};

/**
 * The login state of one account, polled while the owner completes the
 * provider's own sign-in. `404 signin_not_in_progress` is an answer, not an
 * error to retry forever: the view treats it as "no attempt running".
 *
 * The poll STOPS on `connected` (criterion 6): a signed-in account is not
 * asked again every two seconds, and the card's ready state comes from the
 * accounts and catalogue queries the view invalidates on that transition.
 */
export function providerLoginQuery(accountId: string | null, pollMs: number | false = false) {
  return queryOptions({
    queryKey: providerLoginKeys.account(accountId ?? 'none'),
    queryFn: ({ signal }) => readProviderLogin(accountId ?? '', signal),
    enabled: accountId !== null,
    staleTime: 0,
    retry: false,
    refetchInterval: (query) => (query.state.data?.login?.state === 'connected' ? false : pollMs),
  });
}
