import type { CatalogBackend } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** The daemon's catalogue for the selected account: which models can be launched, with which efforts. */
export function getProviderCatalog(signal?: AbortSignal): Promise<{ backends: CatalogBackend[] }> {
  return request<{ backends: CatalogBackend[] }>('/api/backends/catalog', { signal });
}
