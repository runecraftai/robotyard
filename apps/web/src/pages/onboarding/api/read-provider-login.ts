import { request } from '../../../shared/api/index.ts';

import { checkLoginAnswer, loginPath, type LoginAnswer, type LoginAttempt } from './start-provider-login.ts';

/** The prompt has exactly one reader: the mounted attempt, not a query cache. */
export async function readProviderLogin(attempt: LoginAttempt, signal: AbortSignal) {
  const answer = await request<LoginAnswer>(loginPath(attempt), { signal });
  return checkLoginAnswer(answer, attempt.attemptId);
}
