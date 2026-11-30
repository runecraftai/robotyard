import type { ProviderCliInventory } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** The provider CLIs on this machine, as the provider step shows them. Read-only. */
export function listProviderClis(signal?: AbortSignal): Promise<ProviderCliInventory> {
  return request<ProviderCliInventory>('/api/host/provider-clis', { signal });
}
