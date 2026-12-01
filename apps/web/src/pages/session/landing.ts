import type { MeResponse } from '@robotyard/contracts';

/**
 * Where a document path lands, decided from the daemon's own answer.
 *
 * `/` is an entry, never a board: a fresh home goes to the onboarding, an
 * installation whose account is signed out goes to the local sign-in, and a
 * signed-in owner goes to the recommended surface — the welcome once the seat is
 * saved, the onboarding's Sheet before that (`signedInLanding`).
 *
 * `step` on the onboarding URL is a suggestion, not permission: the views decide
 * from daemon state which step is genuinely reachable (`onboarding-page.tsx`).
 */
const PROTECTED: ReadonlySet<string> = new Set(['/bots', '/setup/agent']);

export function entryRedirect(me: MeResponse, pathname: string): string | null {
  const user = me.user;
  if (pathname === '/') {
    if (user === null) return me.needsSetup ? '/onboarding' : '/login';
    // A signed-in owner is not decided here: the seat's own marker decides
    // between the welcome and the recommended Sheet (`signedInLanding`), and
    // only the entry page holds that read (criterion 32).
    return null;
  }
  if (PROTECTED.has(pathname) && user === null) return '/login';
  // A valid sign-in lands on the unfinished eligible step, decided from the
  // daemon's own state by the onboarding views: a complete flow immediately
  // reopens the same welcome conversation, an unfinished one resumes at the
  // step that is actually reachable.
  if (pathname === '/login' && user !== null) return '/onboarding';
  return null;
}

/**
 * Where a signed-in browser actually lands. Two durable facts decide it, and the
 * daemon answers them separately: `firstRun` (`/api/capabilities`: `false` from
 * the moment `timon.config.json` exists) and the seat's own `configured` marker.
 *
 * The installation write is not the seat saved: an unsaved seat lands on the
 * onboarding, which reopens the existing Sheet with the recommended view the
 * saved profile names — on every entry, not only through `/login`. The welcome
 * opens only once the seat itself is saved (criterion 32).
 */
export function signedInLanding(seen: { firstRun: boolean; seatConfigured: boolean }): '/bots' | '/onboarding' {
  return seen.firstRun || !seen.seatConfigured ? '/onboarding' : '/bots';
}

/**
 * What `/` shows, from the three reads it makes. A read that failed is an ERROR
 * with a retry — not the loading spinner it used to be (`undefined` either way),
 * and never the old bypass that read a failed seat as "not configured"
 * (criterion 32). Every other answer keeps the decision it already had.
 */
export type EntryState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'navigate'; to: '/onboarding' | '/login' | '/bots' };

export function entryState(input: {
  session: MeResponse | undefined;
  capabilities: { firstRun: boolean } | undefined;
  seat: { configured: boolean } | undefined;
  /** Any of the three reads came back refused or dropped. */
  failed: boolean;
}): EntryState {
  if (input.failed) return { kind: 'error' };
  if (input.session === undefined) return { kind: 'loading' };
  // A signed-out `/` is the sign-in or the onboarding, and nothing else.
  if (input.session.user === null) {
    return { kind: 'navigate', to: entryRedirect(input.session, '/') === '/login' ? '/login' : '/onboarding' };
  }
  if (input.capabilities === undefined) return { kind: 'loading' };
  // The welcome needs the seat's own marker, not the installation write.
  if (input.capabilities.firstRun === false && input.seat === undefined) return { kind: 'loading' };
  return {
    kind: 'navigate',
    to: signedInLanding({ firstRun: input.capabilities.firstRun, seatConfigured: input.seat?.configured === true }),
  };
}
