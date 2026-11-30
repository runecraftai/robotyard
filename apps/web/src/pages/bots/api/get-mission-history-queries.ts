import { queryOptions } from '@tanstack/react-query';

import { getMissionHistory } from './get-mission-history.ts';

export const missionHistoryKeys = {
  mission: (missionId: string) => ['bots', 'mission-history', missionId] as const,
};

export function missionHistoryQuery(missionId: string | null) {
  return queryOptions({
    queryKey: missionHistoryKeys.mission(missionId ?? ''),
    queryFn: ({ signal }) => getMissionHistory(missionId ?? '', signal),
    enabled: missionId !== null,
    staleTime: 0,
  });
}
