import { queryOptions } from '@tanstack/react-query';

import { listMissions } from './list-missions.ts';

export const missionListKeys = {
  agent: (agent: string) => ['bots', 'missions', agent] as const,
};

export function missionListQuery(agent: string, enabled = true) {
  return queryOptions({
    queryKey: missionListKeys.agent(agent),
    queryFn: ({ signal }) => listMissions(agent, signal),
    staleTime: 0,
    enabled,
  });
}
