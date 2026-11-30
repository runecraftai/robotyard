import { useEffect, useRef } from 'react';

import type { MissionEvent } from '@robotyard/contracts';
import { useQueryClient } from '@tanstack/react-query';

import { getMissionHistoryAfter } from '../api/get-mission-history.ts';
import { missionHistoryKeys } from '../api/get-mission-history-queries.ts';
import { EMPTY_TURN, missionDraftKeys, type LiveTurn } from '../api/live-turn-queries.ts';

import { mergeDelta } from './live-turn.ts';
import { mergeEvents } from './message-text.ts';

/** One stable identifier per tab, so a reload replaces its own stream instead of stacking. */
function clientId(): string {
  const existing = sessionStorage.getItem('robotyard-stream-client');
  if (existing !== null) return existing;
  const created = `web-${crypto.randomUUID()}`;
  sessionStorage.setItem('robotyard-stream-client', created);
  return created;
}

/** Reopen delays after a drop: a daemon restart takes a moment, a long outage is not hammered. */
const REOPEN_MIN_MS = 1_000;
const REOPEN_MAX_MS = 30_000;

/**
 * The one SSE subscription of the browser. It is a hook and not a request
 * function on purpose: the stream is the single data path exempt from TanStack
 * Query's fetch-and-cache model, and its whole job is to hand what arrives to
 * the query cache — persisted events merge into the history by id, partial text
 * into a transient entry — so a view never parses the stream itself.
 *
 * A drop is NOT the browser's to retry alone. EventSource stops for good at the
 * first non-200 answer, and the gateway answers `502 upstream_unavailable` while
 * the daemon is down (a restart, a crash): the connection is then closed here
 * and reopened with a growing delay, and every reopen after the first
 * reconciles through `GET /api/missions/:id?view=chat&after=<newest>` — or
 * re-reads the whole thread on `reset`. Nothing here resends a message.
 */
export function useMissionStream(missionId: string | null): void {
  const queryClient = useQueryClient();
  const client = useRef<string | null>(null);

  useEffect(() => {
    if (missionId === null) return;
    client.current ??= clientId();
    const query = new URLSearchParams({ client: client.current });
    const key = missionHistoryKeys.mission(missionId);
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delay = REOPEN_MIN_MS;
    let closed = false;
    let connectedBefore = false;

    /** The newest persisted event this tab holds: where a reconcile starts from. */
    const newestSeen = (): number => {
      const cached = queryClient.getQueryData<{ events?: MissionEvent[] }>(key);
      const ids = cached?.events?.map((event) => event.id) ?? [];
      return ids.length === 0 ? 0 : Math.max(...ids);
    };

    /** After a drop: ask the daemon for what arrived past `newestSeen()` and merge it by id. */
    const reconcile = async (): Promise<void> => {
      const after = newestSeen();
      try {
        const delta = await getMissionHistoryAfter(missionId, after);
        if (delta.reset === true) {
          // Too old to describe as a delta: the whole thread is re-read.
          await queryClient.invalidateQueries({ queryKey: key });
          return;
        }
        if (!Array.isArray(delta.events) || delta.events.length === 0) return;
        queryClient.setQueryData(
          key,
          (current: { events: MissionEvent[] } | undefined) =>
            current === undefined ? current : { ...current, events: mergeEvents(current.events, delta.events) },
        );
      } catch {
        // Still down: the next reopen tries again. Nothing is invented meanwhile.
      }
    };

    const open = (): void => {
      if (closed) return;
      const next = new EventSource(`/api/missions/${encodeURIComponent(missionId)}/stream?${query.toString()}`);
      source = next;

      const onEvent = (message: MessageEvent<string>) => {
        const body = JSON.parse(message.data) as { id?: unknown; type?: unknown; timestamp?: unknown; payload?: unknown };
        if (typeof body.id === 'number' && typeof body.type === 'string') {
          const event: MissionEvent = {
            id: body.id,
            type: body.type,
            timestamp: typeof body.timestamp === 'number' ? body.timestamp : Date.now(),
            payload: body.payload,
          };
          queryClient.setQueryData(
            missionHistoryKeys.mission(missionId),
            (current: { events: MissionEvent[] } | undefined) =>
              current === undefined ? current : { ...current, events: mergeEvents(current.events, [event]) },
          );
        }
        // The agent started speaking: the pending fragments are its answer now.
        if (body.type === 'assistant' || body.type === 'result') {
          queryClient.setQueryData(missionDraftKeys.live(missionId), EMPTY_TURN);
        }
      };

      const onDelta = (message: MessageEvent<string>) => {
        const body = JSON.parse(message.data) as { payload?: unknown };
        if ((body.payload as { text?: unknown } | null)?.text === undefined) return;
        queryClient.setQueryData(missionDraftKeys.live(missionId), (current: LiveTurn | undefined) =>
          mergeDelta(current, body.payload),
        );
      };

      const onComplete = () => {
        // The turn is persisted; the fragments give way to the reloaded history.
        queryClient.setQueryData(missionDraftKeys.live(missionId), EMPTY_TURN);
        void queryClient.invalidateQueries({ queryKey: missionHistoryKeys.mission(missionId) });
      };

      next.addEventListener('event', onEvent);
      next.addEventListener('event_delta', onDelta);
      next.addEventListener('mission_complete', onComplete);

      next.onopen = () => {
        delay = REOPEN_MIN_MS;
        // The first open is covered by the history query; a reopen catches up.
        if (connectedBefore) void reconcile();
        connectedBefore = true;
      };

      // The browser's own retry gives up on a non-200 (the gateway's 502 while the
      // daemon restarts), so the reopen is ours, with a bounded backoff.
      next.onerror = () => {
        next.close();
        if (source === next) source = null;
        if (closed) return;
        timer = setTimeout(open, delay);
        delay = Math.min(delay * 2, REOPEN_MAX_MS);
      };
    };

    open();
    return () => {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      source?.close();
    };
  }, [missionId, queryClient]);
}
