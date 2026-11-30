import { request } from '../../../shared/api/index.ts';

export type WelcomeStart = { mission_id: string; agent: string; resumed: boolean };

/**
 * Start the main agent's welcome — or find the one already open, which the
 * daemon answers `200 resumed` instead of starting a second mission. This is
 * the only path that opens it; a reconnect reads history instead.
 */
export function startWelcome(input: { locale: string }): Promise<WelcomeStart> {
  return request<WelcomeStart>('/api/setup/main-agent/chat', { method: 'POST', body: input });
}
