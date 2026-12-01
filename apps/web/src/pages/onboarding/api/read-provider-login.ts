import { ApiError, request } from '../../../shared/api/index.ts';

import type { LoginAnswer } from './start-provider-login.ts';

/**
 * The sign-in in progress on this account, as the daemon sees it.
 *
 * `404 signin_not_in_progress` is an ANSWER, not a transient error: nothing is
 * running, so it is converted into the terminal `cancelled` view here. Left as a
 * rejected promise it looked like "not read yet" and the poll asked again every
 * two seconds forever (criterion 30).
 */
export async function readProviderLogin(accountId: string, signal?: AbortSignal): Promise<LoginAnswer> {
  try {
    return await request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, { signal });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'signin_not_in_progress') {
      return { login: { state: 'cancelled', reason: 'cancelled' } };
    }
    throw error;
  }
}
