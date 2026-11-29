import { queryOptions } from '@tanstack/react-query';

import { missionDraftKeys, type LiveTurn } from './use-mission-stream.ts';

/** Nothing said yet in the open turn. */
export const EMPTY_TURN: LiveTurn = { text: '', done: false };

/**
 * One streamed fragment folded into the open turn: `append` adds to what the
 * agent already said, `replace` rewrites it (the dialects differ), and an empty
 * fragment changes nothing. Kept pure so the stream's contract has a test.
 */
export function mergeDelta(current: LiveTurn | undefined, payload: unknown): LiveTurn {
  const body = payload as { text?: unknown; mode?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text : '';
  if (text === '') return current ?? EMPTY_TURN;
  const previous = current ?? EMPTY_TURN;
  return { text: body?.mode === 'replace' ? text : previous.text + text, done: false };
}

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
