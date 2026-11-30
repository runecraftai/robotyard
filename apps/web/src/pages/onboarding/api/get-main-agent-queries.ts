import { queryOptions } from '@tanstack/react-query';

import { getMainAgent } from './get-main-agent.ts';

export const mainAgentKeys = {
  root: ['onboarding', 'main-agent'] as const,
};

export function mainAgentQuery(enabled = true) {
  return queryOptions({
    queryKey: mainAgentKeys.root,
    queryFn: ({ signal }) => getMainAgent(signal),
    staleTime: 0,
    enabled,
  });
}
