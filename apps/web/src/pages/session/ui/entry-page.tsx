import { useQuery } from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';

import { capabilitiesQuery, mainAgentQuery } from '../../onboarding/index.ts';
import { sessionQuery } from '../api/get-session-queries.ts';
import { entryRedirect, signedInLanding } from '../landing.ts';

/**
 * `/` is an entry, not a board. The shell loads, the daemon answers who this
 * browser is, and the owner is taken to the onboarding, the local sign-in or the
 * main agent's welcome. Nothing else is rendered on the way.
 */
export function EntryPage() {
  const session = useQuery(sessionQuery());
  // Only a signed-in browser needs the first-run fact; a fresh home or a
  // signed-out one is decided from `/api/auth/me` alone.
  const capabilities = useQuery(capabilitiesQuery(session.data?.user != null));
  const seat = useQuery(mainAgentQuery(capabilities.data?.firstRun === false));
  if (session.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Opening RobotYard…</p>
      </section>
    );
  }
  if (session.data.user === null) {
    return <Navigate to={entryRedirect(session.data, '/') ?? '/onboarding'} replace />;
  }
  if (capabilities.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Opening RobotYard…</p>
      </section>
    );
  }
  // The welcome needs the seat's own marker, not the installation write: a
  // written configuration with an unsaved seat must reach the Sheet with the
  // saved profile's recommendation, exactly as `/login` does (criterion 32).
  if (capabilities.data.firstRun === false && seat.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Opening RobotYard…</p>
      </section>
    );
  }
  return (
    <Navigate
      to={signedInLanding({ firstRun: capabilities.data.firstRun, seatConfigured: seat.data?.configured === true })}
      replace
    />
  );
}
