import type { ServiceStatus } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * What `install-service` answers: the request's own outcome, never the readiness
 * proof (that is the status read the step does afterwards — a 200 from the
 * install says nothing about linger).
 */
export type InstallServiceAnswer = Pick<ServiceStatus, 'ok' | 'installed' | 'offSession'> & {
  lines?: string[];
  command?: string | null;
  reason?: string | null;
};

/**
 * Register RobotYard's own `systemd --user` unit for **this** session: it runs
 * while the owner is logged in and stops at logout, leaving `Linger=` alone.
 */
export function installService(): Promise<InstallServiceAnswer> {
  return request<InstallServiceAnswer>('/api/onboarding', {
    method: 'POST',
    body: { action: 'install-service', mode: 'session' },
  });
}
