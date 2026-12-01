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

/**
 * Where the card's one sign-in attempt stands, from what the card actually
 * knows. The view and every exit read this one answer, so "an attempt the card
 * may still own" and "an attempt with its own Cancel on screen" cannot drift
 * apart (criterion 30):
 *
 * - `idle`: no attempt is claimed;
 * - `starting`: the account create, the attempt's identity (issued by the
 *   daemon, never minted from this browser's clock: R1) or the start request is
 *   out — not observable yet, so every exit waits, but the owner's own Cancel
 *   abandons the request and cancels whatever the daemon may have started (a
 *   held request has no other way out; an issued identity alone starts
 *   nothing, and the daemon retires it unstarted);
 * - `confirming`: the start was sent (its answer may have been lost) and the
 *   first status read has not answered;
 * - `unconfirmed`: the status read FAILED — the provider may or may not be
 *   waiting, and the card says exactly that instead of a stale hint or a
 *   definitive refusal; a failed poll after a waiting answer lands here too;
 * - `live`: the daemon answered `starting`/`waiting`;
 * - `settled`: the daemon answered `connected`, `failed` or `cancelled`.
 */
export type SignInPhase = 'idle' | 'starting' | 'confirming' | 'unconfirmed' | 'live' | 'settled';

export function signInPhase(input: {
  /** The account the card started (or is starting) a sign-in on. */
  accountId: string | null;
  /** The account create, the identity request or the start request is in flight. */
  starting: boolean;
  /** The last status read failed (whatever an earlier read answered). */
  readFailed: boolean;
  /** The daemon's last answered state, when the last read succeeded. */
  state: 'starting' | 'waiting' | 'stopping' | 'unknown' | 'connected' | 'failed' | 'cancelled' | undefined;
}): SignInPhase {
  // A create in flight has no account yet and is still an attempt the owner
  // must be able to abandon (criterion 30).
  if (input.starting) return 'starting';
  if (input.accountId === null) return 'idle';
  if (input.readFailed || input.state === 'unknown' || input.state === 'stopping') return 'unconfirmed';
  if (input.state === undefined) return 'confirming';
  if (input.state === 'starting' || input.state === 'waiting') return 'live';
  return 'settled';
}

/** The attempt may still be running on the daemon: every exit cancels it first. */
export function signInOpen(phase: SignInPhase): boolean {
  return phase === 'confirming' || phase === 'unconfirmed' || phase === 'live';
}

/**
 * The controls the sign-in band offers. An open attempt ALWAYS offers its own
 * Cancel, and so does a start still in flight: a held request otherwise left
 * the owner with no exit but a reload (criterion 30). An unconfirmed attempt
 * also offers to read its status again; the provider's one-time hint is shown
 * only while a live answer is on screen and no cancellation was refused.
 */
export function signInControls(phase: SignInPhase, cancelRefused: boolean): { band: boolean; cancel: boolean; recheck: boolean; hint: boolean } {
  const pending = signInOpen(phase) || phase === 'starting';
  return {
    band: pending,
    cancel: pending,
    recheck: phase === 'unconfirmed' && !cancelRefused,
    hint: phase === 'live' && !cancelRefused,
  };
}

/** Which sentence the sign-in band says; `null` when no band is on screen. */
export type SignInBand = 'cancel-refused' | 'unconfirmed' | 'confirming' | 'confirming-lost' | 'starting' | 'waiting';

export function signInBand(phase: SignInPhase, cancelRefused: boolean, startLost: boolean): SignInBand | null {
  if (!signInControls(phase, cancelRefused).band) return null;
  if (cancelRefused) return 'cancel-refused';
  if (phase === 'unconfirmed') return 'unconfirmed';
  if (phase === 'confirming') return startLost ? 'confirming-lost' : 'confirming';
  if (phase === 'starting') return 'starting';
  return 'waiting';
}

/**
 * The band's own words. They live beside the controls so a test can hold them
 * to one rule: a sentence names only a control the band actually renders
 * (`waiting` is followed by the provider's hint when there is one).
 */
export const SIGN_IN_BAND_COPY: Record<SignInBand, string> = {
  'cancel-refused': 'The daemon did not confirm that the sign-in stopped. Cancel again.',
  unconfirmed:
    'This sign-in could not be confirmed: the provider may still be waiting for you. Cancel it, or check its status again.',
  confirming: 'Checking the sign-in with the provider…',
  'confirming-lost': 'The provider did not answer the start. Checking whether the sign-in began…',
  starting: 'Starting the provider sign-in…',
  waiting: "Waiting for the provider's own sign-in",
};

/** What an exit says while the start is out: the band's Cancel is on screen then. */
export const START_EXIT_COPY = 'The sign-in is starting. Wait for the provider, or cancel it before leaving.';
