import { request } from '../../../shared/api/index.ts';

/**
 * The provider's own sign-in, started for one account of this installation.
 * The daemon runs it in the account's RobotYard-owned root and returns the
 * interactive hints only; no credential ever reaches this browser.
 */
export type LoginState = 'starting' | 'waiting' | 'connected' | 'failed' | 'cancelled';

export type LoginAnswer = {
  login: {
    state: LoginState;
    verificationUrl?: string;
    userCode?: string;
    expiresAt?: string;
    reason?: string;
  };
};

export function startProviderLogin(accountId: string): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, {
    method: 'POST',
    body: {},
  });
}
