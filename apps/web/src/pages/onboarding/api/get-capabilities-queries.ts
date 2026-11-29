import { queryOptions } from '@tanstack/react-query';

import { getCapabilities } from './get-capabilities.ts';

export const capabilitiesKeys = {
  root: ['onboarding', 'capabilities'] as const,
};

export function capabilitiesQuery(enabled = true) {
  return queryOptions({
    queryKey: capabilitiesKeys.root,
    queryFn: ({ signal }) => getCapabilities(signal),
    staleTime: 0,
    enabled,
  });
}
