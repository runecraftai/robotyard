import { request } from '../../../shared/api/index.ts';

import type { LoginAnswer } from './start-provider-login.ts';

/** The sign-in in progress on this account, as the daemon sees it. */
export function readProviderLogin(accountId: string, signal?: AbortSignal): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, { signal });
}
