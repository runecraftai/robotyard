import { describe, expect, it } from 'vitest';

import { LANGUAGE_DWELL_MS, languageDwell } from './language.ts';

/** A timer double: `advance` decides when a dwell fires, `pending` counts the live ones. */
function fakeTimers() {
  let next = 0;
  const scheduled = new Map<number, { run: () => void; ms: number }>();
  return {
    timers: {
      set: (run: () => void, ms: number) => {
        next += 1;
        scheduled.set(next, { run, ms });
        return next;
      },
      clear: (handle: unknown) => {
        scheduled.delete(handle as number);
      },
    },
    advance(ms: number) {
      for (const [id, entry] of scheduled) {
        if (entry.ms === ms) {
          scheduled.delete(id);
          entry.run();
        }
      }
    },
    get pending() {
      return scheduled.size;
    },
    get delay() {
      return [...scheduled.values()][0]?.ms;
    },
  };
}

describe('the roller dwell', () => {
  it("applies a crossed language after the source's 120 ms, once", () => {
    const clock = fakeTimers();
    const applied: string[] = [];
    const dwell = languageDwell('en', (tag) => applied.push(tag), { timers: clock.timers });
    dwell.cross('fr');
    expect(applied).toEqual([]);
    expect(clock.delay).toBe(LANGUAGE_DWELL_MS);
    clock.advance(LANGUAGE_DWELL_MS);
    expect(applied).toEqual(['fr']);
    expect(clock.pending).toBe(0);
  });

  it('keeps only the still-current crossing when the roller moves on inside the dwell', () => {
    const clock = fakeTimers();
    const applied: string[] = [];
    const dwell = languageDwell('en', (tag) => applied.push(tag), { timers: clock.timers });
    dwell.cross('fr');
    dwell.cross('de');
    clock.advance(LANGUAGE_DWELL_MS);
    expect(applied).toEqual(['de']);
  });

  it('applies on rest immediately and never twice in a row', () => {
    const clock = fakeTimers();
    const applied: string[] = [];
    const dwell = languageDwell('en', (tag) => applied.push(tag), { timers: clock.timers });
    dwell.rest('ja');
    dwell.rest('ja');
    expect(applied).toEqual(['ja']);
    expect(clock.pending).toBe(0);
  });

  it('flushes a pending crossing when the reader leaves mid-dwell', () => {
    const clock = fakeTimers();
    const applied: string[] = [];
    const dwell = languageDwell('en', (tag) => applied.push(tag), { timers: clock.timers });
    dwell.cross('pl');
    dwell.flush();
    expect(applied).toEqual(['pl']);
    expect(clock.pending).toBe(0);
  });
});
