import type { ServiceStatus } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * Register RobotYard's own `systemd --user` unit for **this** session: it runs
 * while the owner is logged in and stops at logout, leaving `Linger=` alone.
 */
export function installService(): Promise<ServiceStatus & { lines?: string[]; command?: string | null }> {
  return request<ServiceStatus & { lines?: string[]; command?: string | null }>('/api/onboarding', {
    method: 'POST',
    body: { action: 'install-service', mode: 'session' },
  });
}
