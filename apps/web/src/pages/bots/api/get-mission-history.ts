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

export type MissionHistoryDelta = {
  events: MissionEvent[];
  /** The gap is too wide for a delta: re-read the whole thread instead. */
  reset: boolean;
  newest_event_id: number | null;
};

/**
 * What arrived after `after`, for a stream that dropped (criterion 16, `##
 * Surface` `GET /api/missions/:id`): the daemon's own delta page, merged by
 * event id, so a reconnect never duplicates a bubble and never resends a turn.
 */
export function getMissionHistoryAfter(missionId: string, after: number, signal?: AbortSignal): Promise<MissionHistoryDelta> {
  return request<MissionHistoryDelta>(`/api/missions/${encodeURIComponent(missionId)}?view=chat&after=${after}`, { signal });
}
