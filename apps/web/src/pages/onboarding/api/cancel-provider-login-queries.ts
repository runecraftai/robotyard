import { mutationOptions } from '@tanstack/react-query';

import { cancelProviderLogin } from './cancel-provider-login.ts';
import { providerLoginKeys } from './read-provider-login-queries.ts';

export const cancelProviderLoginKeys = {
  root: ['onboarding', 'provider-login-cancel'] as const,
};

export function cancelProviderLoginMutation() {
  return mutationOptions({
    mutationKey: cancelProviderLoginKeys.root,
    mutationFn: cancelProviderLogin,
    onSuccess: (answer, accountId, _context, { client }) => {
      client.setQueryData(providerLoginKeys.account(accountId), answer);
    },
  });
}
