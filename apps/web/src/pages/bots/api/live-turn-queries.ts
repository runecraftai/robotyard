import { queryOptions } from '@tanstack/react-query';

/** The open turn's transient shape: what the agent is saying before it is persisted. */
export type LiveTurn = { text: string; done: boolean };

/** Nothing said yet in the open turn. */
export const EMPTY_TURN: LiveTurn = { text: '', done: false };

/**
 * Where the live fragments of the open turn live, beside the persisted history.
 * The keys are declared next to the factory that uses them, never in a view.
 */
export const missionDraftKeys = {
  live: (missionId: string) => ['bots', 'mission-live', missionId] as const,
};

/**
 * The open turn's fragments, held in the cache the stream hook writes to. The
 * view reads them through this factory, like any other server state, instead of
 * keeping a local mirror.
 */
export function liveTurnQuery(missionId: string | null) {
  return queryOptions({
    queryKey: missionDraftKeys.live(missionId ?? ''),
    queryFn: (): LiveTurn => EMPTY_TURN,
    enabled: missionId !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
}
