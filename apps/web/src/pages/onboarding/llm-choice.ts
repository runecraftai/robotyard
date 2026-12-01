/**
 * The provider step's own decisions, pure: which branch is on screen and how the
 * subscription card must read. The split from the view is what lets the browser
 * test prove "Anyway / Local explore, but never claim readiness" without a DOM.
 */
import type { ProviderReadiness } from './ui/provider-step.tsx';

export type LlmView = 'fork' | 'plan' | 'local';

/** The branch a card opens; the fork opens the fork. */
export function llmBack(view: LlmView): LlmView {
  return view;
}

export type PlanStatus =
  /** The inventory or the account/catalogue read failed: unavailable, with Anyway. */
  | 'unavailable'
  /** Real, fresh evidence: the selected lane can launch a listed model. */
  | 'ready'
  /** Connected is not proven yet: pending copy, no ready promise. */
  | 'pending';

/**
 * The subscription card's status. Read errors are unavailable (never "ready");
 * readiness comes only from `providerReadiness`, which needs the account, its
 * RobotYard sign-in and a listed model of THAT instance.
 *
 * `reading` is a Check in flight or the fresh reads it (or the sign-in) started:
 * while those answers are outstanding the card is pending, and no Continue is
 * offered, however ready the pre-Check answers looked (criterion 30).
 *
 * `verifyFailed` is a Check that came back refused, rejected or dropped: the
 * answers on screen predate that failure, so they are no longer evidence of a
 * usable toolchain and the card is unavailable until a fresh Check succeeds.
 * Without it, a failed Check left Ready and Continue beside its own error.
 */
export function planStatus(
  readiness: ProviderReadiness,
  readFailed: boolean,
  reading = false,
  verifyFailed = false,
): PlanStatus {
  if (reading) return 'pending';
  if (readFailed || verifyFailed) return 'unavailable';
  return readiness.kind === 'ready' ? 'ready' : 'pending';
}

/** Whether a normal Continue is legitimate: only real selected-lane evidence. */
export function planContinue(
  readiness: ProviderReadiness,
  readFailed: boolean,
  reading = false,
  verifyFailed = false,
): string | null {
  return planStatus(readiness, readFailed, reading, verifyFailed) === 'ready' && readiness.kind === 'ready'
    ? readiness.model
    : null;
}

/**
 * What one press of the provider's single Back control does. It is pure so the
 * escape that mattered — a live attempt outliving the control, or a create/start
 * that had not been observed yet — is decided and tested here rather than in a
 * handler nobody can inspect (criterion 30).
 */
export type ProviderExit = 'block' | 'cancel' | 'fork' | 'leave';

export function providerExit(input: { starting: boolean; attemptOpen: boolean; view: LlmView }): ProviderExit {
  if (input.starting) return 'block';
  if (input.attemptOpen) return 'cancel';
  return input.view === 'fork' ? 'leave' : 'fork';
}

/**
 * Whether a failed start proves that nothing was started. Only the daemon's own
 * refusal does — an answer below `500`; `null` is no answer at all (a dropped
 * request) and a `5xx` is the gateway saying it could not read the daemon.
 *
 * The daemon starts the provider's program before it replies
 * (`backends/account-login.ts`), so an unanswered start may well be running: the
 * card keeps the account and lets the poll or a cancellation settle it. Dropping
 * the claim there is what let Back walk away from a live attempt (criterion 30).
 */
export function startProvesNothingStarted(status: number | null): boolean {
  return status !== null && status < 500;
}
