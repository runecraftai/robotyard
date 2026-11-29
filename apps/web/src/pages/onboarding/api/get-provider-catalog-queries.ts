import { queryOptions } from '@tanstack/react-query';

import { getProviderCatalog } from './get-provider-catalog.ts';

export const providerCatalogKeys = {
  root: ['onboarding', 'provider-catalog'] as const,
};

export function providerCatalogQuery(enabled = true) {
  return queryOptions({
    queryKey: providerCatalogKeys.root,
    queryFn: ({ signal }) => getProviderCatalog(signal),
    staleTime: 0,
    enabled,
  });
}
