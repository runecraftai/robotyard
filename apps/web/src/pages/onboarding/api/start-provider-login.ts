import type { ProviderLoginView } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * The provider's own sign-in, started for one account of this installation.
 * The daemon runs it in the account's RobotYard-owned root and returns the
 * interactive hints only; no credential ever reaches this browser.
 */
export type LoginState = ProviderLoginView['state'];

export type LoginAnswer = { login: ProviderLoginView };

/**
 * `signal` is the owner's Cancel on a start that has not answered: the request
 * is abandoned in the browser, and the card cancels on the daemon whatever the
 * start may already have begun there.
 */
export type StartLogin = { accountId: string; signal?: AbortSignal };

export function startProviderLogin({ accountId, signal }: StartLogin): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, {
    method: 'POST',
    body: {},
    ...(signal === undefined ? {} : { signal }),
  });
}
