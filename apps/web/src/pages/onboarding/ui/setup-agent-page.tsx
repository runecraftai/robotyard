import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate } from '@tanstack/react-router';

import { sessionQuery } from '../../session/index.ts';
import { mainAgentQuery } from '../index.ts';

import { AgentStep } from './agent-step.tsx';

/**
 * `/setup/agent` — Timon's fallback and recovery for the same main seat: the
 * same sheet, reachable when the Bots surface is not, with no second setup
 * system and no second agent.
 */
export function SetupAgentPage() {
  const navigate = useNavigate();
  const session = useQuery(sessionQuery());
  const main = useQuery(mainAgentQuery(session.data?.user != null));
  if (session.isPending || session.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading the main agent…</p>
      </section>
    );
  }
  if (session.data.user === null) return <Navigate to="/login" replace />;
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
  return <AgentStep mode="recovery" onDone={() => void navigate({ to: '/bots' })} />;
}
