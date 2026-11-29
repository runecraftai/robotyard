import type { ProviderAccount } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** One account of the one supported provider, held under RobotYard's own root. */
export function createProviderAccount(input: { backend: string; name: string }): Promise<{ account: ProviderAccount }> {
  return request<{ account: ProviderAccount }>('/api/backends/accounts', { method: 'POST', body: input });
}
