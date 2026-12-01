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
 *
 * A failed read is terminal for the POLL, not for the card: the view shows the
 * attempt as unconfirmed, with its Cancel and an explicit re-read
 * (`signInPhase`, criterion 30).
 *
 * `held` keeps the read from racing the start: a status read sent before the
 * daemon registered the attempt answers "none in progress", and landing after
 * the start's own answer it painted a live attempt as cancelled and stopped the
 * poll over it. The card holds the read while its start is in flight; the
 * start's answer seeds the cache, and the read resumes from there.
 */
export function providerLoginQuery(accountId: string | null, pollMs: number | false = false, held = false) {
  return queryOptions({
    queryKey: providerLoginKeys.account(accountId ?? 'none'),
    queryFn: ({ signal }) => readProviderLogin(accountId ?? '', signal),
    enabled: accountId !== null && !held,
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
