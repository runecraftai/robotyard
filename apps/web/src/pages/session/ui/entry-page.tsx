import { useQuery } from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';

import { sessionQuery } from '../api/get-session-queries.ts';
import { entryRedirect } from '../landing.ts';

/**
 * `/` is an entry, not a board. The shell loads, the daemon answers who this
 * browser is, and the owner is taken to the onboarding, the local sign-in or the
 * main agent's welcome. Nothing else is rendered on the way.
 */
export function EntryPage() {
  const session = useQuery(sessionQuery());
  if (session.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Opening RobotYard…</p>
      </section>
    );
  }
  const target = entryRedirect(session.data, '/') ?? '/onboarding';
  return <Navigate to={target} replace />;
}
