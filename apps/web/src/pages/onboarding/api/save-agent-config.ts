import type { AgentConfig } from './get-agent-config.ts';

import { request } from '../../../shared/api/index.ts';

export type AgentConfigPatch = {
  look?: unknown;
  backend?: string;
  model?: string;
  reasoningEffort?: string | null;
  permission_mode?: string;
};

/**
 * The sheet's save: one selected backend instance, no role field. The daemon
 * checks the name is the main seat and records `configured` only when this
 * write lands, so a failure reopens the same named seat.
 */
export function saveAgentConfig(input: { name: string; patch: AgentConfigPatch }): Promise<AgentConfig> {
  return request<AgentConfig>(`/api/agents/${encodeURIComponent(input.name)}/config`, {
    method: 'PATCH',
    body: input.patch,
  });
}
