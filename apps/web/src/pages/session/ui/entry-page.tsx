import { useQuery } from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';

import { capabilitiesQuery, mainAgentQuery } from '../../onboarding/index.ts';
import { sessionQuery } from '../api/get-session-queries.ts';
import { entryState } from '../landing.ts';

/**
 * `/` is an entry, not a board. The shell loads, the daemon answers who this
 * browser is, and the owner is taken to the onboarding, the local sign-in or the
 * main agent's welcome. Nothing else is rendered on the way.
 *
 * A read that fails is said, with one retry: `retry: false` is the client's
 * default, so a dropped or refused read used to leave the spinner up for good
 * with no way forward (criterion 32). The retry re-reads the same three answers,
 * and the landing that follows is the one the saved profile recommends.
 */
export function EntryPage() {
  const session = useQuery(sessionQuery());
  // Only a signed-in browser needs the first-run fact; a fresh home or a
  // signed-out one is decided from `/api/auth/me` alone.
  const capabilities = useQuery(capabilitiesQuery(session.data?.user != null));
  const seat = useQuery(mainAgentQuery(capabilities.data?.firstRun === false));
  const state = entryState({
    session: session.data,
    capabilities: capabilities.data,
    seat: seat.data,
    failed: session.isError || capabilities.isError || seat.isError,
  });

  const readAgain = (): void => {
    void session.refetch();
    void capabilities.refetch();
    void seat.refetch();
  };

  if (state.kind === 'error') {
    return (
      <section className="ry-column" data-entry-error>
        <h1 className="ry-title">RobotYard could not be opened.</h1>
        <p className="ry-subtitle">
          The daemon did not answer where to go. Nothing is lost: try again and your saved answer is the one that
          opens.
        </p>
        <div className="ry-actions">
          <button type="button" className="ry-button" data-entry-retry onClick={readAgain}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (state.kind === 'loading') {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Opening RobotYard…</p>
      </section>
    );
  }

  return <Navigate to={state.to} replace />;
}
