import { useEffect, useRef, useState } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate } from '@tanstack/react-router';

import { ApiError } from '../../../shared/api/index.ts';
import { logoutMutation } from '../../login/index.ts';
import { mainAgentQuery, renameMainAgentMutation } from '../../onboarding/index.ts';
import { sessionQuery } from '../../session/index.ts';
import { missionHistoryQuery } from '../api/get-mission-history-queries.ts';
import { missionListKeys, missionListQuery } from '../api/list-missions-queries.ts';
import { sendMessageMutation } from '../api/send-message-queries.ts';
import { liveTurnQuery } from '../api/live-turn-queries.ts';
import { startWelcomeMutation } from '../api/start-welcome-queries.ts';

import { Composer } from './composer.tsx';
import { MessageList } from './message-list.tsx';
import { messagesOf } from './message-text.ts';
import { useMissionStream } from './use-mission-stream.ts';

/**
 * `/bots` — the main agent's welcome and conversation (Timon's `bots-page` and
 * `bots-welcome`, narrowed to the main seat). It shows the configured seat,
 * starts exactly one welcome mission when none exists, sends the owner's
 * message into that same mission, and reads the answer from the mission stream.
 *
 * A reload, a second tab and a sign-in again find the same mission through
 * `GET /api/missions?agent=`; the start route answers `200 resumed` for an open
 * one, so no second mission is ever created by reopening the page.
 */
export function BotsPage() {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery());
  const main = useQuery(mainAgentQuery(session.data?.user != null));
  const agent = main.data?.name ?? null;
  const missions = useQuery(missionListQuery(agent ?? '', agent !== null));
  const start = useMutation(startWelcomeMutation());
  const send = useMutation(sendMessageMutation());
  const logout = useMutation(logoutMutation());
  const rename = useMutation(renameMainAgentMutation());
  const [startedId, setStartedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const started = useRef(false);

  const rows = (missions.data?.missions ?? []).filter((mission) => mission.agent_name === agent);
  const latest = [...rows].sort(
    (a, b) => (b.last_event_at ?? b.started_at) - (a.last_event_at ?? a.started_at),
  )[0];
  const missionId = startedId ?? latest?.id ?? null;
  const history = useQuery(missionHistoryQuery(missionId));
  const live = useQuery(liveTurnQuery(missionId));
  useMissionStream(missionId);

  const configured = main.data?.configured === true;
  useEffect(() => {
    if (!configured || agent === null) return;
    if (missions.isPending || latest !== undefined || startedId !== null) return;
    if (started.current || start.isPending) return;
    started.current = true;
    start.mutate(
      { locale: 'en' },
      {
        onSuccess: (answer) => {
          setStartedId(answer.mission_id);
          void queryClient.invalidateQueries({ queryKey: missionListKeys.agent(agent) });
        },
        onError: (error) => {
          setFailure(startFailureText(error instanceof ApiError ? error.code : null));
        },
      },
    );
  }, [agent, configured, latest, missions.isPending, queryClient, start, startedId]);

  const onSend = async (text: string) => {
    if (missionId === null) return;
    setFailure(null);
    try {
      await send.mutateAsync({ missionId, text });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'send_failed';
      setFailure(sendFailureText(code));
      throw error;
    }
  };

  if (session.isPending || session.data === undefined) {
    return (
      <main className="ry-bots" aria-busy="true">
        <p className="ry-loading">Loading…</p>
      </main>
    );
  }

  // A protected page answers a signed-out browser with the sign-in: the main
  // seat's query is not even enabled in that state.
  if (session.data.user === null) {
    return <Navigate to="/login" replace />;
  }

  if (main.isPending || main.data === undefined) {
    return (
      <main className="ry-bots" aria-busy="true">
        <p className="ry-loading">Loading…</p>
      </main>
    );
  }

  if (!configured) {
    return (
      <main className="ry-bots">
        <div className="ry-screen">
          <div className="ry-column">
            <h1 className="ry-title">Your main agent is not configured yet</h1>
            <p className="ry-subtitle">
              {main.data?.named === true
                ? `${agent ?? 'The main agent'} is named. Its settings still have to be saved before its welcome can open.`
                : 'Name the existing main agent and pick the model it runs on; the welcome opens right after.'}
            </p>
            <div className="ry-actions">
              <Link className="ry-button" to="/setup/agent">
                Set up the main agent
              </Link>
              <Link className="ry-link-button" to="/onboarding">
                Back to onboarding
              </Link>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const messages = messagesOf(history.data?.events ?? []);
  const streaming = live.data?.text !== undefined && live.data.text !== '' ? true : history.data?.turn_active === true;

  return (
    <main className="ry-bots">
      <header className="ry-bots-header">
        <div>
          <h1 className="ry-bots-heading">{agent ?? 'Main agent'}</h1>
          <p className="ry-hint" style={{ margin: 0 }}>
            The main agent's welcome
          </p>
        </div>
        <div className="ry-actions" style={{ marginTop: 0 }}>
          <button
            type="button"
            className="ry-button-quiet"
            onClick={() => {
              const next = window.prompt('Rename the main agent', agent ?? '');
              if (next !== null && next.trim() !== '') void rename.mutateAsync({ name: next.trim() });
            }}
          >
            Rename
          </button>
          <button
            type="button"
            className="ry-button-quiet"
            onClick={() => {
              void logout.mutateAsync().then(() => {
                window.location.assign('/login');
              });
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      {failure !== null && (
        <p className="ry-banner" data-tone="error" role="status" aria-live="polite">
          {failure}
        </p>
      )}
      {start.error instanceof ApiError && start.error.code === 'chat_unavailable' && (
        <p className="ry-banner" data-tone="error" role="status" aria-live="polite" data-chat-unavailable>
          Your assistant cannot start yet: the selected provider could not be reached. Check that its account is
          connected, then try again.
        </p>
      )}

      <section className="ry-thread" aria-label={`Welcome from ${agent ?? 'the main agent'}`}>
        <MessageList messages={messages} live={live.data?.text ?? ''} streaming={streaming && start.error === null} />
      </section>

      <footer className="ry-composer">
        <Composer disabled={missionId === null} busy={send.isPending} onSend={onSend} />
      </footer>
    </main>
  );
}

function startFailureText(code: string | null): string {
  switch (code) {
    case 'chat_unavailable':
      return 'Your assistant cannot start yet: the selected provider could not be reached. Check that its account is connected, then try again.';
    case 'step_not_pending':
    case 'config_not_saved':
      return 'The welcome is not open yet: finish the main agent’s setup, then come back.';
    default:
      return 'The welcome could not start.';
  }
}

function sendFailureText(code: string): string {
  switch (code) {
    case 'turn_in_progress':
      return 'A turn is still running in this conversation: wait for it to finish, then send the same message.';
    case 'backend_exhausted':
    case 'rate_limited':
      return 'The selected provider has no quota left right now. The draft is kept; no other provider was contacted.';
    case 'mission_not_found':
    case 'mission_not_running':
      return 'This conversation is no longer open. Reload to find it again.';
    default:
      return 'The message could not be sent. The draft is kept.';
  }
}
