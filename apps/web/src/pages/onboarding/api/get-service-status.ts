import type { ServiceStatus } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * What the machine says about the user service: registered or not, lingering or
 * not, which session mode was recorded. Read-only, and the reason the service
 * step can block instead of guessing.
 */
export function getServiceStatus(): Promise<ServiceStatus> {
  return request<ServiceStatus>('/api/onboarding', {
    method: 'POST',
    body: { action: 'service-status' },
  });
}
