import { request } from '../../../shared/api/index.ts';

/**
 * Rename the existing seat. Idempotent for the same valid name; the daemon
 * refuses a name another agent holds and never creates a second seat.
 */
export function renameMainAgent(input: { name: string }): Promise<{ name: string }> {
  return request<{ name: string }>('/api/setup/main-agent/name', { method: 'POST', body: input });
}
