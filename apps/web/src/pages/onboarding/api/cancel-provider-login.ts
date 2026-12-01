import { request } from '../../../shared/api/index.ts';
import { loginPath, type LoginAttempt } from './start-provider-login.ts';

export const CANCEL_BOUND_MS = 10_000;

type Cancellation = { attemptId: string; outcome: 'stopping' | 'stopped' | 'connected' | 'unknown' };

async function readCancellation(attempt: LoginAttempt, signal: AbortSignal, keepalive = false): Promise<Cancellation['outcome']> {
  const answer = await request<{ cancellation: Cancellation }>(loginPath(attempt), { method: 'DELETE', signal, keepalive });
  const cancellation = answer?.cancellation;
  if (cancellation?.attemptId !== attempt.attemptId ||
      !['stopping', 'stopped', 'connected', 'unknown'].includes(cancellation.outcome)) return 'unknown';
  return cancellation.outcome;
}

/** Keep the owner guarded while the daemon is waiting for exit and cleanup. */
export async function cancelProviderLogin(attempt: LoginAttempt): Promise<Cancellation['outcome']> {
  const signal = AbortSignal.timeout(CANCEL_BOUND_MS);
  for (;;) {
    signal.throwIfAborted();
    const outcome = await readCancellation(attempt, signal);
    if (outcome !== 'stopping') return outcome;
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
  }
}

/** Best effort on document teardown; the daemon lease covers failed delivery. */
export function abandonProviderLogin(attempt: LoginAttempt): void {
  void readCancellation(attempt, AbortSignal.timeout(CANCEL_BOUND_MS), true).catch(() => {});
}
