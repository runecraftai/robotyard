import type { MeResponse } from '@robotyard/contracts';

/**
 * Where a document path lands, decided from the daemon's own answer.
 *
 * `/` is an entry, never a board: a fresh home goes to the onboarding, an
 * installation whose account is signed out goes to the local sign-in, and a
 * signed-in owner goes to the main agent's welcome — once the first run is
 * finished (`signedInLanding`).
 *
 * `step` on the onboarding URL is a suggestion, not permission: the views decide
 * from daemon state which step is genuinely reachable (`onboarding-page.tsx`).
 */
const PROTECTED: ReadonlySet<string> = new Set(['/bots', '/setup/agent']);

export function entryRedirect(me: MeResponse, pathname: string): string | null {
  const user = me.user;
  if (pathname === '/') {
    if (user === null) return me.needsSetup ? '/onboarding' : '/login';
    return '/bots';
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
 * Where a signed-in browser actually lands. The welcome exists only once the
 * first run is finished, and `firstRun` is the daemon's fact for exactly that
 * (`/api/capabilities`: `false` from the moment `timon.config.json` exists).
 * While it is unfinished the owner lands on the onboarding, which resumes the
 * earliest unfinished step in the amended order (account, service, provider) —
 * never on `/bots`, and never past a step that is still open.
 */
export function signedInLanding(firstRun: boolean): '/bots' | '/onboarding' {
  return firstRun ? '/onboarding' : '/bots';
}
