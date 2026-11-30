import { queryOptions } from '@tanstack/react-query';

import { getAgentConfig } from './get-agent-config.ts';

export const agentConfigKeys = {
  agent: (name: string) => ['onboarding', 'agent-config', name] as const,
};

export function agentConfigQuery(name: string | null) {
  return queryOptions({
    queryKey: agentConfigKeys.agent(name ?? ''),
    queryFn: ({ signal }) => getAgentConfig(name ?? '', signal),
    enabled: name !== null,
    staleTime: 0,
  });
}
