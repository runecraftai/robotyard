import { request } from '../../../shared/api/index.ts';

export type AgentConfig = {
  name: string;
  role: string | null;
  backend: string | null;
  model: string | null;
  reasoningEffort: string | null;
  permission_mode: string | null;
  look: unknown;
  cwd: string | null;
};

/** The saved configuration of one agent: what the sheet prefills from. */
export function getAgentConfig(name: string, signal?: AbortSignal): Promise<AgentConfig> {
  return request<AgentConfig>(`/api/agents/${encodeURIComponent(name)}`, { signal });
}
