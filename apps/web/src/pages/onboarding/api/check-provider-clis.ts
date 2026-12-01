import type { ProviderCliInventory } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** "Check again": the selected lane's local check. It starts no other provider and asks no vendor. */
export function checkProviderClis(): Promise<ProviderCliInventory> {
  return request<ProviderCliInventory>('/api/host/provider-clis/check', { method: 'POST', body: {} });
}
