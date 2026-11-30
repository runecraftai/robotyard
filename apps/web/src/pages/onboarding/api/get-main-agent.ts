import type { MainAgentStatus } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * The existing main seat, not a new bot: the daemon's `_main` orchestrator,
 * under whatever name it now holds, with the two markers the wizard resumes on —
 * `named` and `configured`.
 */
export function getMainAgent(signal?: AbortSignal): Promise<MainAgentStatus> {
  return request<MainAgentStatus>('/api/setup/main-agent', { signal });
}
