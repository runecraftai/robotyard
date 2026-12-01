import { mutationOptions } from '@tanstack/react-query';

import { createProviderAccount } from './create-provider-account.ts';
import { providerAccountKeys } from './list-provider-accounts-queries.ts';

export const createProviderAccountKeys = {
  root: ['onboarding', 'create-provider-account'] as const,
};

export function createProviderAccountMutation() {
  return mutationOptions({
    mutationKey: createProviderAccountKeys.root,
    mutationFn: createProviderAccount,
    networkMode: 'always',
    gcTime: 0,
    onSuccess: (_result, _variables, _context, { client }) => {
      void client.invalidateQueries({ queryKey: providerAccountKeys.root });
    },
  });
}
