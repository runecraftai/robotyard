import { describe, expect, it } from 'vitest';

import { EMPTY_TURN } from '../api/live-turn-queries.ts';
import { mergeDelta } from './live-turn.ts';

/** The stream's delta frames, as the hook folds them into the open turn. */
describe('the streamed turn', () => {
  it('appends fragments in the dialects that stream by appending', () => {
    const first = mergeDelta(undefined, { text: 'Hel', mode: 'append' });
    const second = mergeDelta(first, { text: 'lo', mode: 'append' });

    expect(second).toEqual({ text: 'Hello', done: false });
  });

  it('replaces the turn when the dialect sends the whole answer again', () => {
    const streamed = mergeDelta(undefined, { text: 'Helo', mode: 'append' });
    const corrected = mergeDelta(streamed, { text: 'Hello', mode: 'replace' });

    expect(corrected).toEqual({ text: 'Hello', done: false });
  });

  it('ignores an empty fragment and keeps the turn as it was', () => {
    expect(mergeDelta(undefined, { text: '' })).toEqual(EMPTY_TURN);
    expect(mergeDelta({ text: 'kept', done: false }, {})).toEqual({ text: 'kept', done: false });
  });
});
