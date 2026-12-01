import { mutationOptions, type QueryClient } from '@tanstack/react-query';

import { startProviderLogin } from './start-provider-login.ts';
import { providerLoginKeys } from './read-provider-login-queries.ts';

export const startProviderLoginKeys = {
  root: ['onboarding', 'provider-login-start'] as const,
};

export function startProviderLoginMutation() {
  return mutationOptions({
    mutationKey: startProviderLoginKeys.root,
    mutationFn: startProviderLogin,
    // The answer carries the provider's one-time hint. A detached mutation is
    // otherwise kept, answer and all, for the default five minutes after the
    // card let go of it; the card also removes it as soon as it settles
    // (`forgetProviderLoginStarts`), so no copy outlives the attempt (criterion 30).
    gcTime: 0,
    // The start's own answer is the attempt's first state: without it the card
    // waited for the next poll and a reader of the cache could see the previous
    // terminal answer (criterion 30).
    onSuccess: (answer, { accountId }, _context, { client }) => {
      client.setQueryData(providerLoginKeys.account(accountId), answer);
    },
  });
}

/**
 * Drop every settled start from the mutation cache. The card has already
 * copied the answer it needs into the attempt's query, which it removes on
 * every terminal path; the mutation's own copy of the hint is never read again.
 */
export function forgetProviderLoginStarts(client: QueryClient): void {
  const cache = client.getMutationCache();
  for (const mutation of cache.findAll({ mutationKey: startProviderLoginKeys.root })) {
    if (mutation.state.status !== 'pending') cache.remove(mutation);
  }
}
