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
 * The poll STOPS on every terminal answer — `connected`, `failed` and
 * `cancelled` — on a failed read and on an attempt whose expiry has passed
 * (criterion 6): a signed-in, refused, absent or expired attempt is not asked
 * again every two seconds. The card's ready state comes from the accounts and
 * catalogue queries the view re-reads on the `connected` transition.
 */
export function providerLoginQuery(accountId: string | null, pollMs: number | false = false) {
  return queryOptions({
    queryKey: providerLoginKeys.account(accountId ?? 'none'),
    queryFn: ({ signal }) => readProviderLogin(accountId ?? '', signal),
    enabled: accountId !== null,
    staleTime: 0,
    retry: false,
    refetchInterval: (query) => {
      // A failed read is terminal too: the poll does not retry a refusal that
      // `retry: false` already stopped (`read-provider-login.ts` turns the
      // daemon's "no attempt" answer into the terminal `cancelled` view).
      if (query.state.status === 'error') return false;
      const login = query.state.data?.login;
      if (login === undefined) return pollMs;
      if (login.state === 'connected' || login.state === 'failed' || login.state === 'cancelled') return false;
      if (login.expiresAt !== undefined && login.expiresAt <= Date.now()) return false;
      return pollMs;
    },
  });
}
