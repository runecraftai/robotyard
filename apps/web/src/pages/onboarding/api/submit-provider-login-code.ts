import { request } from '../../../shared/api/index.ts';

import type { LoginAnswer } from './start-provider-login.ts';

/** Complete a sign-in that asked for manual completion; the code stays ephemeral. */
export function submitProviderLoginCode(input: { accountId: string; code: string }): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(input.accountId)}/login/code`, {
    method: 'POST',
    body: { code: input.code },
  });
}
