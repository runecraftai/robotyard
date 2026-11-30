import type { UsageKind, UsageKindAnswer } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** Writes only the enum id — never an address, a consent or a lead. */
export function saveUsageKind(usageKind: UsageKind): Promise<UsageKindAnswer> {
  return request<UsageKindAnswer>('/api/onboarding/usage-kind', { method: 'PUT', body: { usageKind } });
}
