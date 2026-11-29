import type { ProviderAccount } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

export type AccountsAnswer = { accounts: ProviderAccount[]; backends: string[] };

/**
 * The subscription accounts this installation holds, scoped to the owner. Only
 * one provider is supported on day one (`codex`), and `backends` is where the
 * daemon says an account can be added — never a guess by the browser.
 */
export function listProviderAccounts(signal?: AbortSignal): Promise<AccountsAnswer> {
  return request<AccountsAnswer>('/api/backends/accounts', { signal });
}
