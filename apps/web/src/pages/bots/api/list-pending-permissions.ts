import { request } from '../../../shared/api/index.ts';

export type PendingPermission = {
  id: string;
  mission_id: string;
  tool: string;
  scopes?: string[];
};

/** The tool calls waiting on this owner's answer, for this conversation only. */
export function listPendingPermissions(missionId: string, signal?: AbortSignal): Promise<{ pending: PendingPermission[] }> {
  return request<{ pending: PendingPermission[] }>(
    `/api/permissions?mission_id=${encodeURIComponent(missionId)}`,
    { signal },
  );
}
