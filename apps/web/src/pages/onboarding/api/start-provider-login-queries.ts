import { mutationOptions } from '@tanstack/react-query';

import { startProviderLogin } from './start-provider-login.ts';
import { providerLoginKeys } from './read-provider-login-queries.ts';

export const startProviderLoginKeys = {
  root: ['onboarding', 'provider-login-start'] as const,
};

export function startProviderLoginMutation() {
  return mutationOptions({
    mutationKey: startProviderLoginKeys.root,
    mutationFn: startProviderLogin,
    // The start's own answer is the attempt's first state: without it the card
    // waited for the next poll and a reader of the cache could see the previous
    // terminal answer (criterion 30).
    onSuccess: (answer, accountId, _context, { client }) => {
      client.setQueryData(providerLoginKeys.account(accountId), answer);
    },
  });
}
