import { mutationOptions } from '@tanstack/react-query';

import { providerLoginKeys } from './read-provider-login-queries.ts';
import { submitProviderLoginCode } from './submit-provider-login-code.ts';

export const submitProviderLoginCodeKeys = {
  root: ['onboarding', 'provider-login-code'] as const,
};

export function submitProviderLoginCodeMutation() {
  return mutationOptions({
    mutationKey: submitProviderLoginCodeKeys.root,
    mutationFn: submitProviderLoginCode,
    onSuccess: (answer, variables, _context, { client }) => {
      client.setQueryData(providerLoginKeys.account(variables.accountId), answer);
    },
  });
}
