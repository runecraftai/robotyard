import { request } from '../../../shared/api/index.ts';

import type { LoginAnswer } from './start-provider-login.ts';

/**
 * How long a cancellation may stay unanswered. A held DELETE kept the card's
 * Cancel disabled and its exits waiting with no end; past this bound the
 * request is abandoned and the card says the cancellation was not confirmed,
 * with its "Cancel again" (criterion 30).
 */
export const CANCEL_BOUND_MS = 10_000;

/** Give up on the attempt: the daemon clears the ephemeral interactive material. */
export function cancelProviderLogin(accountId: string): Promise<LoginAnswer> {
  return request<LoginAnswer>(`/api/backends/accounts/${encodeURIComponent(accountId)}/login`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(CANCEL_BOUND_MS),
  });
}
