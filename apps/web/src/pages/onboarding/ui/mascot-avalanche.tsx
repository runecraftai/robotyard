/**
 * The splash's mascot heap: heads pour in from both sides, pile up against each
 * edge, and can be grabbed and thrown. "Continue" scatters them.
 *
 * The heads are `robot-heads` — the product's mascot since the decision of
 * 2026-11-30: twelve looks, the library's four shapes cycling and its states
 * held, drawn on a 2D canvas. The cast is mounted off screen and drawn from
 * every frame, so the library's own animation (idle breathing, the held states)
 * stays visible in the heap: nothing is frozen into a single bitmap.
 *
 * The splash's 3D/2D switch is a paint style of this same 2D renderer — a depth
 * shadow behind each head, or flat heads — never a second renderer and never
 * WebGL. Physics is the pure `avalanche.ts`.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement } from 'react';
import { RobotHead } from 'robot-heads';

import {
  avalancheLooks,
  bodyAt,
  buildAvalanche,
  dragTo,
  drawOrder,
  grab,
  MASCOT_HEAD_SIZE,
  release,
  resizeAvalanche,
  scatter,
  stepAvalanche,
  type Avalanche,
} from './avalanche';
import { usePrefersReducedMotion } from '../../../shared/ui/reduced-motion.ts';

/** The bitmap each head is rasterised into. One copy per look, reused at any size the scene picks. */
const BITMAP = 240;
/** Physics substep: small enough that a fast fall never skips through a head. */
const SUBSTEP = 0.008;
/** A window dragged to a new size fires dozens of resizes: the heaps are laid out once it stops. */
const RELAYOUT_MS = 120;
/** The cast gets a few frames to paint before it is drawn from; it stays mounted after that. */
const CAST_FRAMES = 4;

/** The splash's style switch: depth, or flat — the same 2D canvas either way. */
export type MascotStyle = '3d' | '2d';

export type MascotAvalancheHandle = {
  /** "Continue": everyone is flung off screen. */
  scatter: () => void;
};

/** The region of a live head canvas that holds the head's own box. */
type Source = { canvas: HTMLCanvasElement; x: number; y: number; side: number };

/**
 * The head's own square inside the library's canvas. That canvas is larger than
 * the head's box — the ears, the antenna's glow and a hop draw past it — so the
 * box region is taken, not the top-left corner: a centred head is what the
 * scene's contact ellipse measures.
 */
function sourceOf(source: HTMLCanvasElement): Source | null {
  if (!source.width || !source.height) return null;
  const box = source.parentElement?.clientWidth ?? 0;
  const cssWidth = Number.parseFloat(source.style.width);
  if (box > 0 && cssWidth > 0) {
    const scale = source.width / cssWidth;
    return {
      canvas: source,
      x: Math.abs(Number.parseFloat(source.style.left) || 0) * scale,
      y: Math.abs(Number.parseFloat(source.style.top) || 0) * scale,
      side: box * scale,
    };
  }
  return { canvas: source, x: 0, y: 0, side: source.width };
}

function paint(
  ctx: CanvasRenderingContext2D,
  world: Avalanche,
  sources: readonly (Source | null)[],
  style: MascotStyle,
  dpr: number,
  w: number,
  h: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  for (const b of drawOrder(world)) {
    const source = sources[b.look];
    if (!source) continue;
    const sy = Math.max(0.7, Math.min(1.25, b.sq));
    const sx = 1 / Math.sqrt(sy);
    const left = -b.size / 2;
    const top = -b.vb - b.oy - b.size / 2;
    ctx.save();
    // Squash from the head's base, so a landing presses it into the heap.
    ctx.translate(b.x, b.y + b.vb + b.boff);
    ctx.rotate(b.lean);
    ctx.scale(sx, sy);
    // 3D: a soft offset copy behind the head reads as depth. 2D draws it flat.
    if (style === '3d') {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.drawImage(source.canvas, source.x, source.y, source.side, source.side,
        left + b.size * 0.05, top + b.size * 0.07, b.size, b.size);
      ctx.restore();
    }
    ctx.drawImage(source.canvas, source.x, source.y, source.side, source.side, left, top, b.size, b.size);
    ctx.restore();
  }
}

export const MascotAvalanche = forwardRef<MascotAvalancheHandle, { className?: string; style?: MascotStyle }>(function MascotAvalanche(
  { className, style = '3d' },
  ref,
): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const castRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const worldRef = useRef<Avalanche | null>(null);
  const [sources, setSources] = useState<readonly (Source | null)[] | null>(null);
  // The switch changes the look, not the scene: the frame loop reads it, so the
  // heaps stay exactly where they are while it is repainted.
  const styleRef = useRef<MascotStyle>(style);
  styleRef.current = style;
  const reduced = usePrefersReducedMotion();
  const looks = useMemo(() => avalancheLooks(), []);

  useImperativeHandle(ref, () => ({
    scatter: () => {
      if (worldRef.current) scatter(worldRef.current);
    },
  }), []);

  // The cast paints for a few frames, then is drawn from live: the library's own
  // animation is what the heap shows, so it stays mounted — off screen, never
  // re-rendered by React.
  useEffect(() => {
    let alive = true;
    let frame = 0;
    let passed = 0;
    const settle = (): void => {
      if (!alive) return;
      passed += 1;
      if (passed < CAST_FRAMES) {
        frame = requestAnimationFrame(settle);
        return;
      }
      setSources(castRefs.current.map((source) => (source === null ? null : sourceOf(source))));
    };
    frame = requestAnimationFrame(settle);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!sources || !canvas || !ctx) return undefined;
    let dpr = 1;
    let w = 0;
    let h = 0;
    const measure = (): void => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };
    measure();
    const heads = looks.map((look) => MASCOT_HEAD_SIZE[look.shape]);
    let world = buildAvalanche({ width: w, height: h, looks: heads, still: reduced });
    worldRef.current = world;
    let relayout = 0;
    const resize = (): void => {
      measure();
      window.clearTimeout(relayout);
      relayout = window.setTimeout(() => {
        const next = resizeAvalanche(world, w, h, heads);
        if (next === world) return;
        // A mascot in hand is dropped with the old scene.
        world = next;
        worldRef.current = world;
        canvas.style.cursor = '';
      }, RELAYOUT_MS);
    };
    window.addEventListener('resize', resize);

    const point = (e: PointerEvent): { x: number; y: number; t: number } => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
    };
    const onDown = (e: PointerEvent): void => {
      const p = point(e);
      if (!grab(world, p.x, p.y, p.t)) return;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent): void => {
      const p = point(e);
      if (world.drag) dragTo(world, p.x, p.y, p.t);
      else canvas.style.cursor = world.floor && bodyAt(world, p.x, p.y) ? 'grab' : '';
    };
    const onUp = (): void => {
      if (!world.drag) return;
      release(world);
      canvas.style.cursor = '';
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    const drawn = sources;
    let raf = 0;
    let prev = performance.now();
    const frame = (now: number): void => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const n = Math.max(2, Math.ceil(dt / SUBSTEP));
      for (let k = 0; k < n; k += 1) stepAvalanche(world, dt / n);
      paint(ctx, world, drawn, styleRef.current, dpr, w, h);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(relayout);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      worldRef.current = null;
    };
    // The scene is built once per cast: a change of motion preference mid-avalanche keeps the heaps where they are.
  }, [sources, looks, reduced]);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className={className} />
      <div aria-hidden data-avalanche-cast className="ry-avalanche-cast">
        {looks.map((look, i) => (
          <RobotHead
            key={i}
            ref={(node) => {
              castRefs.current[i] = node;
            }}
            shape={look.shape}
            state={look.state}
            size={BITMAP}
            color={look.colour}
            antenna
            floorShadow={false}
            interactive={false}
            seed={i / 12}
          />
        ))}
      </div>
    </>
  );
});
