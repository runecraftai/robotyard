import type { MissionEvent } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

export type MissionHistory = {
  id: string;
  agent_name: string;
  status: string;
  running: boolean;
  turn_active: boolean;
  turn_complete: boolean;
  events: MissionEvent[];
  newest_event_id: number | null;
};

/**
 * The persisted conversation, read from the daemon rather than kept in the tab:
 * a reload, a second tab and a sign-in again all restore this same thread.
 */
export function getMissionHistory(missionId: string, signal?: AbortSignal): Promise<MissionHistory> {
  return request<MissionHistory>(`/api/missions/${encodeURIComponent(missionId)}?view=chat`, { signal });
}
