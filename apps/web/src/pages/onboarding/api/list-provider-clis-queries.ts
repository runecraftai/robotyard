import { queryOptions } from '@tanstack/react-query';

import { listProviderClis } from './list-provider-clis.ts';

export const providerCliKeys = {
  root: ['onboarding', 'provider-clis'] as const,
};

export function providerClisQuery(enabled = true) {
  return queryOptions({
    queryKey: providerCliKeys.root,
    queryFn: ({ signal }) => listProviderClis(signal),
    staleTime: 0,
    enabled,
  });
}
