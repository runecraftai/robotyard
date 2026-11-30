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
 */
export function planStatus(readiness: ProviderReadiness, readFailed: boolean): PlanStatus {
  if (readFailed) return 'unavailable';
  return readiness.kind === 'ready' ? 'ready' : 'pending';
}

/** Whether a normal Continue is legitimate: only real selected-lane evidence. */
export function planContinue(readiness: ProviderReadiness, readFailed: boolean): string | null {
  return planStatus(readiness, readFailed) === 'ready' && readiness.kind === 'ready' ? readiness.model : null;
}
