import type { ProviderAccount } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * One account of the one supported provider, held under RobotYard's own root.
 * `signal` is the owner's Cancel while the create is still out; it never
 * travels in the body.
 */
export function createProviderAccount({ signal, ...input }: { backend: string; name: string; signal?: AbortSignal }): Promise<{ account: ProviderAccount }> {
  return request<{ account: ProviderAccount }>('/api/backends/accounts', {
    method: 'POST',
    body: input,
    ...(signal === undefined ? {} : { signal }),
  });
}
