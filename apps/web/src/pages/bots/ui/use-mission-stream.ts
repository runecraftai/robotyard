import { useEffect, useRef } from 'react';

import type { MissionEvent } from '@robotyard/contracts';
import { useQueryClient } from '@tanstack/react-query';

import { missionHistoryKeys } from '../api/get-mission-history-queries.ts';

import { mergeEvents } from './message-text.ts';

/** Where the live fragments of the open turn live, beside the persisted history. */
export const missionDraftKeys = {
  live: (missionId: string) => ['bots', 'mission-live', missionId] as const,
};

export type LiveTurn = { text: string; done: boolean };

const EMPTY: LiveTurn = { text: '', done: false };

/** One stable identifier per tab, so a reload replaces its own stream instead of stacking. */
function clientId(): string {
  const existing = sessionStorage.getItem('robotyard-stream-client');
  if (existing !== null) return existing;
  const created = `web-${crypto.randomUUID()}`;
  sessionStorage.setItem('robotyard-stream-client', created);
  return created;
}

/**
 * The one SSE subscription of the browser. It is a hook and not a request
 * function on purpose: the stream is the single data path exempt from TanStack
 * Query's fetch-and-cache model, and its whole job is to hand what arrives to
 * the query cache — persisted events merge into the history by id, partial text
 * into a transient entry — so a view never parses the stream itself.
 *
 * Reconnection is the browser's: on a drop it reopens, the daemon replays its
 * tail, and `mergeEvents` keeps the ids unique. Nothing here resends a message.
 */
export function useMissionStream(missionId: string | null): void {
  const queryClient = useQueryClient();
  const client = useRef<string | null>(null);

  useEffect(() => {
    if (missionId === null) return;
    client.current ??= clientId();
    const query = new URLSearchParams({ client: client.current });
    const source = new EventSource(`/api/missions/${encodeURIComponent(missionId)}/stream?${query.toString()}`);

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
        queryClient.setQueryData(missionDraftKeys.live(missionId), EMPTY);
      }
    };

    const onDelta = (message: MessageEvent<string>) => {
      const body = JSON.parse(message.data) as { payload?: { text?: unknown; mode?: unknown } };
      const text = typeof body.payload?.text === 'string' ? body.payload.text : '';
      if (text === '') return;
      queryClient.setQueryData(missionDraftKeys.live(missionId), (current: LiveTurn | undefined) => {
        const prev = current ?? EMPTY;
        return { text: body.payload?.mode === 'replace' ? text : prev.text + text, done: false };
      });
    };

    const onComplete = () => {
      queryClient.setQueryData(missionDraftKeys.live(missionId), EMPTY);
      void queryClient.invalidateQueries({ queryKey: missionHistoryKeys.mission(missionId) });
    };

    source.addEventListener('event', onEvent);
    source.addEventListener('event_delta', onDelta);
    source.addEventListener('mission_complete', onComplete);
    return () => {
      source.removeEventListener('event', onEvent);
      source.removeEventListener('event_delta', onDelta);
      source.removeEventListener('mission_complete', onComplete);
      source.close();
    };
  }, [missionId, queryClient]);
}
