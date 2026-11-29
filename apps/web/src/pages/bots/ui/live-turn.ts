import { EMPTY_TURN, type LiveTurn } from '../api/live-turn-queries.ts';

/**
 * One streamed fragment folded into the open turn: `append` adds to what the
 * agent already said, `replace` rewrites it (the dialects differ), and an empty
 * fragment changes nothing. Kept pure so the stream's contract has a test; the
 * cache entry itself belongs to the query factory beside the cache keys.
 */
export function mergeDelta(current: LiveTurn | undefined, payload: unknown): LiveTurn {
  const body = payload as { text?: unknown; mode?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text : '';
  if (text === '') return current ?? EMPTY_TURN;
  const previous = current ?? EMPTY_TURN;
  return { text: body?.mode === 'replace' ? text : previous.text + text, done: false };
}
