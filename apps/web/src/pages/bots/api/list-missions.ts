import type { MissionSummary } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

export type MissionListAnswer = {
  missions: MissionSummary[];
  has_more: boolean;
  next_cursor: string | null;
};

/**
 * The owner's missions for the main seat, latest first. The browser picks the
 * most recently active one as Timon does; it never opens a board of other bots.
 */
export function listMissions(agent: string, signal?: AbortSignal): Promise<MissionListAnswer> {
  return request<MissionListAnswer>(`/api/missions?agent=${encodeURIComponent(agent)}&limit=20`, { signal });
}
