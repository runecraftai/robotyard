import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate } from '@tanstack/react-router';

import { sessionQuery } from '../../session/index.ts';
import { capabilitiesQuery, mainAgentQuery, onboardingProfileQuery } from '../index.ts';
import { sheetEntry } from '../onboarding-profile.ts';

import { AgentStep } from './agent-step.tsx';
import { ReadFailure } from './onboarding-page.tsx';

/**
 * `/setup/agent` — Timon's fallback and recovery for the same main seat: the
 * same sheet, reachable when the Bots surface is not, with no second setup
 * system and no second agent.
 *
 * The recovery follows the first run's amended order (`onboarding-order.ts`)
 * like every other door: while the run is unfinished — the account, the service
 * choice or the provider still open — it sends the owner back to the onboarding
 * instead of letting this sheet skip a step.
 */
export function SetupAgentPage() {
  const navigate = useNavigate();
  const session = useQuery(sessionQuery());
  const signedIn = session.data?.user != null;
  const capabilities = useQuery(capabilitiesQuery(signedIn));
  const main = useQuery(mainAgentQuery(signedIn));
  const profile = useQuery(onboardingProfileQuery(signedIn));
  if (session.isPending || session.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading the main agent…</p>
      </section>
    );
  }
  if (session.data.user === null) return <Navigate to="/login" replace />;
  if (capabilities.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading the main agent…</p>
      </section>
    );
  }
  if (capabilities.data.firstRun) return <Navigate to="/onboarding" replace />;
  if (main.isPending || main.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading the main agent…</p>
      </section>
    );
  }
  if (main.data.configured) {
    return (
      <section className="ry-column">
        <h1 className="ry-title">{main.data.name ?? 'Your main agent'} is configured.</h1>
        <p className="ry-subtitle">Nothing is left to set up here.</p>
        <div className="ry-actions">
          <button type="button" className="ry-button" onClick={() => void navigate({ to: '/bots' })}>
            Open the conversation
          </button>
        </div>
      </section>
    );
  }
  // The recommendation comes from the saved profile: waiting for that read is
  // what keeps a configured owner from landing on Templates by default. A read
  // that FAILED is not one still loading: queries do not retry by themselves
  // (`main.tsx`), so it is said, with its own retry (criterion 32).
  const entry = sheetEntry({ answer: profile.data, failed: profile.isError });
  if (entry.kind === 'error') {
    return <ReadFailure what="profile" retrying={profile.isFetching} onRetry={() => void profile.refetch()} />;
  }
  if (entry.kind === 'loading') {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading your profile…</p>
      </section>
    );
  }
  return (
    <AgentStep
      mode="recovery"
      recommendedView={entry.view}
      onDone={() => void navigate({ to: '/bots' })}
    />
  );
}
