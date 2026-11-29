import { queryOptions } from '@tanstack/react-query';

import { missionDraftKeys, type LiveTurn } from './use-mission-stream.ts';

/**
 * The open turn's fragments, held in the cache the stream hook writes to. The
 * view reads them through this factory, like any other server state, instead of
 * keeping a local mirror.
 */
export function liveTurnQuery(missionId: string | null) {
  return queryOptions({
    queryKey: missionDraftKeys.live(missionId ?? ''),
    queryFn: (): LiveTurn => ({ text: '', done: false }),
    enabled: missionId !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
}
