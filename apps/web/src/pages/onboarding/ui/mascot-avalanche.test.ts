/**
 * The opening avalanche's cast is the product's mascot, `robot-heads` 0.3.0:
 * twelve looks, the library's four outlines cycling and one head in three
 * holding a state (decision of 2026-11-30). These are the properties the canvas
 * relies on — it rasterises exactly this cast, measures each head with
 * `MASCOT_HEAD_SIZE`, and the physics still starts and scatters the same way.
 */
import { describe, expect, it } from 'vitest';

import { avalancheLooks, buildAvalanche, isSettled, MASCOT_HEAD_SIZE, scatter, seededRng } from './avalanche.ts';

/** The library's own outline order (`robotHeadShapes` at 0.3.0). */
const LIBRARY_SHAPES = ['rectangle', 'square', 'circle', 'hexagon'] as const;
/** The states one head in three holds. */
const HELD_STATES = ['idle', 'thinking', 'speaking'] as const;

describe('the avalanche cast is the robot-heads family', () => {
  const looks = avalancheLooks();

  it('draws twelve looks', () => {
    expect(looks).toHaveLength(12);
  });

  it("cycles the library's four outlines, three times each", () => {
    looks.forEach((look, i) => {
      expect(look.shape).toBe(LIBRARY_SHAPES[i % LIBRARY_SHAPES.length]);
    });
    for (const shape of LIBRARY_SHAPES) {
      expect(looks.filter((look) => look.shape === shape)).toHaveLength(3);
    }
  });

  it('holds a library state on one head in three', () => {
    looks.forEach((look, i) => {
      expect(look.state).toBe(HELD_STATES[i % HELD_STATES.length]);
    });
    for (const state of HELD_STATES) {
      expect(looks.filter((look) => look.state === state)).toHaveLength(4);
    }
  });

  it('wears a shell colour, cycling the bright six', () => {
    for (const look of looks) expect(look.colour).toMatch(/^#[0-9a-f]{6}$/);
    const colours = new Set(looks.map((look) => look.colour));
    expect(colours.size).toBe(6);
    expect(looks[0]?.colour).toBe(looks[6]?.colour);
  });

  it('measures a box for every shape the library draws', () => {
    for (const shape of LIBRARY_SHAPES) {
      expect(MASCOT_HEAD_SIZE[shape].h).toBeGreaterThan(0);
      expect(MASCOT_HEAD_SIZE[shape].bottom).toBe(92);
    }
    // Four different heads, not one box wearing four names.
    expect(new Set(LIBRARY_SHAPES.map((shape) => MASCOT_HEAD_SIZE[shape].h)).size).toBe(4);
  });
});

describe('the scene takes its heads from that cast', () => {
  const looks = avalancheLooks();
  const heads = looks.map((look) => MASCOT_HEAD_SIZE[look.shape]);

  it('wears only looks the cast has', () => {
    const world = buildAvalanche({ width: 1280, height: 768, looks: heads, rng: seededRng(7) });
    expect(world.bodies.length).toBeGreaterThan(0);
    for (const body of world.bodies) {
      expect(body.look).toBeGreaterThanOrEqual(0);
      expect(body.look).toBeLessThan(looks.length);
    }
  });

  it('reduced motion starts on the heaps: every head placed, nothing in the air', () => {
    const world = buildAvalanche({ width: 1280, height: 768, looks: heads, rng: seededRng(7), still: true });
    expect(world.bodies.every((body) => body.state === 'placed' && body.fly === null)).toBe(true);
    expect(isSettled(world)).toBe(true);
  });

  it('scatter empties the floor and flings every head that came in', () => {
    const world = buildAvalanche({ width: 1280, height: 768, looks: heads, rng: seededRng(7), still: true });
    scatter(world);
    expect(world.floor).toBe(false);
    expect(world.drag).toBeNull();
    for (const body of world.bodies) {
      expect(body.state).toBe('fall');
      expect(Math.hypot(body.vx, body.vy)).toBeGreaterThan(0);
    }
  });
});
