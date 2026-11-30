import { queryOptions } from '@tanstack/react-query';

import { getServiceStatus } from './get-service-status.ts';

export const serviceStatusKeys = {
  root: ['onboarding', 'service-status'] as const,
};

export function serviceStatusQuery(enabled = true) {
  return queryOptions({
    queryKey: serviceStatusKeys.root,
    queryFn: () => getServiceStatus(),
    staleTime: 0,
    enabled,
  });
}
