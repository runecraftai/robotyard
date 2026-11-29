import { queryOptions } from '@tanstack/react-query';

import { listProviderAccounts } from './list-provider-accounts.ts';

export const providerAccountKeys = {
  root: ['onboarding', 'provider-accounts'] as const,
};

export function providerAccountsQuery(enabled = true) {
  return queryOptions({
    queryKey: providerAccountKeys.root,
    queryFn: ({ signal }) => listProviderAccounts(signal),
    staleTime: 0,
    enabled,
  });
}
