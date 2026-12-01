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

const ATTEMPT_ID = /^\d{13}\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * The attempt's identity, issued by the daemon. It is never minted from this
 * browser's clock: the browser may be on another machine, and a clock one
 * second ahead of the daemon's must not keep the provider from starting (R1).
 * An issued identity starts nothing by itself.
 */
export async function issueProviderLoginAttempt({ accountId, signal }: { accountId: string; signal: AbortSignal }): Promise<string> {
  const answer = await request<{ attempt?: { attemptId?: unknown } }>(
    `/api/backends/accounts/${encodeURIComponent(accountId)}/login/attempt`,
    { method: 'POST', body: {}, signal },
  );
  const attemptId = answer?.attempt?.attemptId;
  if (typeof attemptId !== 'string' || !ATTEMPT_ID.test(attemptId)) throw new Error('The sign-in could not be started.');
  return attemptId;
}

/** Start replies carry only a receipt; the live prompt is read separately. */
export async function startProviderLogin(attempt: LoginAttempt & { signal: AbortSignal }): Promise<Omit<ProviderLoginView, 'verificationUrl' | 'userCode'>> {
  const answer = await request<LoginAnswer>(loginPath(attempt), { method: 'POST', body: {}, signal: attempt.signal });
  const { attemptId, state, reason, expiresAt } = checkLoginAnswer(answer, attempt.attemptId);
  return { attemptId, state, ...(reason === undefined ? {} : { reason }), ...(expiresAt === undefined ? {} : { expiresAt }) };
}
