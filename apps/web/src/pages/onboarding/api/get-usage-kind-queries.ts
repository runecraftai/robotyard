import { queryOptions } from '@tanstack/react-query';

import { getUsageKind } from './get-usage-kind.ts';

export const usageKindKeys = {
  root: ['onboarding', 'usage-kind'] as const,
};

export function usageKindQuery(enabled = true) {
  return queryOptions({
    queryKey: usageKindKeys.root,
    queryFn: ({ signal }) => getUsageKind(signal),
    staleTime: 0,
    enabled,
  });
}
