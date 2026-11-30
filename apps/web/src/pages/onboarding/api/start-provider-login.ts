import type { ProviderLoginView } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * The provider's own sign-in, started for one account of this installation.
 * The daemon runs it in the account's RobotYard-owned root and returns the
 * interactive hints only; no credential ever reaches this browser.
 */
export type LoginState = ProviderLoginView['state'];

export type LoginAnswer = { login: ProviderLoginView };

export function startProviderLogin(accountId: string): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, {
    method: 'POST',
    body: {},
  });
}
