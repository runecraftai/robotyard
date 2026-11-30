import { request } from '../../../shared/api/index.ts';

import type { LoginAnswer } from './start-provider-login.ts';

/** Give up on the attempt: the daemon clears the ephemeral interactive material. */
export function cancelProviderLogin(accountId: string): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, {
    method: 'DELETE',
  });
}
