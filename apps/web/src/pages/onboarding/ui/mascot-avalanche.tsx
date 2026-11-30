/**
 * The splash's mascot heap: heads pour in from both sides, pile up against each
 * edge, and can be grabbed and thrown. "Continue" scatters them.
 *
 * The heads are `robot-heads` — the product's mascot since the decision of
 * 2026-11-30: twelve looks, the library's four shapes cycling and its states
 * held, drawn on a 2D canvas. The cast is drawn off screen, rasterised once per
 * look, and the frame loop paints bitmaps — no React re-render per frame.
 * Physics is the pure `avalanche.ts`.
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
/** The cast gets a few frames to paint before it is copied; then it is unmounted. */
const CAST_FRAMES = 4;

export type MascotAvalancheHandle = {
  /** "Continue": everyone is flung off screen. */
  scatter: () => void;
};

/**
 * The head's own square, copied out of the library's canvas. That canvas is larger
 * than the head's box — the ears, the antenna's glow and a hop draw past it — so
 * the box region is taken, not the top-left corner: a centred head in the bitmap
 * is what the scene's contact ellipse measures.
 */
function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement | null {
  if (!source.width || !source.height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = BITMAP;
  canvas.height = BITMAP;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const box = source.parentElement?.clientWidth ?? 0;
  const cssWidth = Number.parseFloat(source.style.width);
  if (box > 0 && cssWidth > 0) {
    const scale = source.width / cssWidth;
    const x = Math.abs(Number.parseFloat(source.style.left) || 0) * scale;
    const y = Math.abs(Number.parseFloat(source.style.top) || 0) * scale;
    const side = box * scale;
    try {
      ctx.drawImage(source, x, y, side, side, 0, 0, BITMAP, BITMAP);
      return canvas;
    } catch {
      return null;
    }
  }
  try {
    ctx.drawImage(source, 0, 0, BITMAP, BITMAP);
  } catch {
    return null;
  }
  return canvas;
}

function paint(
  ctx: CanvasRenderingContext2D,
  world: Avalanche,
  bitmaps: readonly (HTMLCanvasElement | null)[],
  dpr: number,
  w: number,
  h: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  for (const b of drawOrder(world)) {
    const bitmap = bitmaps[b.look];
    if (!bitmap) continue;
    const sy = Math.max(0.7, Math.min(1.25, b.sq));
    const sx = 1 / Math.sqrt(sy);
    ctx.save();
    // Squash from the head's base, so a landing presses it into the heap.
    ctx.translate(b.x, b.y + b.vb + b.boff);
    ctx.rotate(b.lean);
    ctx.scale(sx, sy);
    ctx.drawImage(bitmap, -b.size / 2, -b.vb - b.oy - b.size / 2, b.size, b.size);
    ctx.restore();
  }
}

export const MascotAvalanche = forwardRef<MascotAvalancheHandle, { className?: string }>(function MascotAvalanche(
  { className },
  ref,
): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const castRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const worldRef = useRef<Avalanche | null>(null);
  const [bitmaps, setBitmaps] = useState<readonly (HTMLCanvasElement | null)[] | null>(null);
  const [casting, setCasting] = useState(true);
  const reduced = usePrefersReducedMotion();
  const looks = useMemo(() => avalancheLooks(), []);

  useImperativeHandle(ref, () => ({
    scatter: () => {
      if (worldRef.current) scatter(worldRef.current);
    },
  }), []);

  // Rasterise the cast once, then unmount it: the scene needs bitmaps, not a hundred live canvases.
  useEffect(() => {
    let alive = true;
    let frame = 0;
    let passed = 0;
    const copy = (): void => {
      if (!alive) return;
      passed += 1;
      if (passed < CAST_FRAMES) {
        frame = requestAnimationFrame(copy);
        return;
      }
      setBitmaps(castRefs.current.map((source) => (source === null ? null : copyCanvas(source))));
      setCasting(false);
    };
    frame = requestAnimationFrame(copy);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!bitmaps || !canvas || !ctx) return undefined;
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

    const drawn = bitmaps;
    let raf = 0;
    let prev = performance.now();
    const frame = (now: number): void => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const n = Math.max(2, Math.ceil(dt / SUBSTEP));
      for (let k = 0; k < n; k += 1) stepAvalanche(world, dt / n);
      paint(ctx, world, drawn, dpr, w, h);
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
  }, [bitmaps, looks]);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className={className} />
      {casting && (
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
            />
          ))}
        </div>
      )}
    </>
  );
});
