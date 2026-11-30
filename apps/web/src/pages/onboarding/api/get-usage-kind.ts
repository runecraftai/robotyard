import type { UsageKindAnswer } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** The account's saved usage-kind answer, or nulls when it has not answered yet. */
export function getUsageKind(signal?: AbortSignal): Promise<UsageKindAnswer> {
  return request<UsageKindAnswer>('/api/onboarding/usage-kind', { signal });
}
