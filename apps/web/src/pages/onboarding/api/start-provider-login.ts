import type { ProviderLoginView } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

export type LoginState = ProviderLoginView['state'];
export type LoginAnswer = { login: ProviderLoginView };
export type LoginAttempt = { accountId: string; attemptId: string };

export function loginPath({ accountId, attemptId }: LoginAttempt): string {
  return `/api/backends/accounts/${encodeURIComponent(accountId)}/login?attemptId=${encodeURIComponent(attemptId)}`;
}

export function checkLoginAnswer(answer: LoginAnswer | undefined, attemptId: string): ProviderLoginView {
  const login = answer?.login;
  if (login?.attemptId !== attemptId ||
      !['starting', 'waiting', 'stopping', 'unknown', 'connected', 'failed', 'cancelled'].includes(login.state)) {
    throw new Error('The sign-in could not be confirmed.');
  }
  return login;
}

/** Start replies carry only a receipt; the live prompt is read separately. */
export async function startProviderLogin(attempt: LoginAttempt & { signal: AbortSignal }): Promise<Omit<ProviderLoginView, 'verificationUrl' | 'userCode'>> {
  const answer = await request<LoginAnswer>(loginPath(attempt), { method: 'POST', body: {}, signal: attempt.signal });
  const { attemptId, state, reason, expiresAt } = checkLoginAnswer(answer, attempt.attemptId);
  return { attemptId, state, ...(reason === undefined ? {} : { reason }), ...(expiresAt === undefined ? {} : { expiresAt }) };
}
