import { queryOptions } from '@tanstack/react-query';

import { listPendingPermissions } from './list-pending-permissions.ts';

export const pendingPermissionKeys = {
  mission: (missionId: string) => ['bots', 'permissions', missionId] as const,
};

export function pendingPermissionsQuery(missionId: string | null) {
  return queryOptions({
    queryKey: pendingPermissionKeys.mission(missionId ?? ''),
    queryFn: ({ signal }) => listPendingPermissions(missionId ?? '', signal),
    enabled: missionId !== null,
    staleTime: 0,
  });
}
