/**
 * The splash's mascot heap: heads pour in from both sides, pile up against each
 * edge, and can be grabbed and thrown. "Continue" scatters them.
 *
 * The source's renderer, kept as it is: the cast is drawn off screen (the 3D
 * head when the style and the browser allow it, the flat drawing otherwise),
 * rasterised once per look, and the frame loop paints bitmaps — no React
 * re-render per frame. Physics is the pure `avalanche.ts`; the turned views of
 * the 3D heads are `avalanche-view.ts`.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement } from 'react';

import { AgentMascotHost, usePrefersReducedMotion } from './mascot/agent-mascot';
import { lookFurHex } from './mascot/agent-look';
import { skullSize } from './mascot/mascot-geometry';
import { useMascot3D, type MascotStyle } from './mascot/mascot-style-pref';
import type { Mascot3DEngine } from './mascot/three/engine';
import { mascot3DEngine } from './mascot/three/tile';
import {
  avalancheLooks,
  bodyAt,
  buildAvalanche,
  dragTo,
  drawOrder,
  grab,
  release,
  resizeAvalanche,
  scatter,
  stepAvalanche,
  type Avalanche,
} from './avalanche';
import { createHeadAims, HEAD_VIEWS, updateHeadAims, type HeadAims } from './avalanche-view';

const BITMAP = 360;
/** Physics substep: small enough that a fast fall never skips through a head. */
const SUBSTEP = 0.008;
/** A window dragged to a new size fires dozens of resizes: the heaps are laid out once it stops. */
const RELAYOUT_MS = 120;

const VIEWS = HEAD_VIEWS.length;
/** Edge of a turned view's bitmap. */
const VIEW_PX = 176;
/** The on-screen size the views' fur detail is chosen for. */
const VIEW_CSS = 120;
/** The views wait this long after the 3D heads came in: the first landings keep the whole frame. */
const VIEW_DELAY_MS = 600;
/** Time spent rendering views per idle slice. */
const VIEW_SLICE_MS = 6;
const VIEW_PREP_MS = 30000;
const VIEW_SLOW_MS = 60;
const VIEW_SLOW_LIMIT = 3;

export type MascotAvalancheHandle = {
  /** "Continue": everyone is flung off screen. */
  scatter: () => void;
};

/** How long a 3D head may take to come: past it, the 2D head stays. */
const HEAD_WAIT_MS = 30000;

function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement | null {
  if (!source.width || !source.height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = BITMAP;
  canvas.height = BITMAP;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(source, 0, 0, BITMAP, BITMAP);
  } catch {
    return null;
  }
  return canvas;
}

/** A 3D head's canvas copied into a bitmap once the engine has drawn it (`data-drawn`), else null. */
async function copyHead(head: HTMLCanvasElement): Promise<HTMLCanvasElement | null> {
  const start = performance.now();
  while (head.dataset['drawn'] !== '3d') {
    if (performance.now() - start > HEAD_WAIT_MS || !head.isConnected) return null;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });
  }
  return copyCanvas(head);
}

async function rasterize(svg: SVGSVGElement): Promise<HTMLCanvasElement | null> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(BITMAP));
  clone.setAttribute('height', String(BITMAP));
  const markup = new XMLSerializer().serializeToString(clone);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = BITMAP;
  canvas.height = BITMAP;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, BITMAP, BITMAP);
  return canvas;
}

type Sprites = {
  fronts: readonly (HTMLCanvasElement | null)[];
  views: readonly (HTMLCanvasElement | null)[];
  turned: readonly boolean[];
};

function paint(ctx: CanvasRenderingContext2D, world: Avalanche, sprites: Sprites, aims: HeadAims | null, dpr: number, w: number, h: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  for (const b of drawOrder(world)) {
    const view = aims && sprites.turned[b.look] ? (aims.view[b.index] ?? 0) : 0;
    const bitmap = (view > 0 ? sprites.views[b.look * VIEWS + view] : null) ?? sprites.fronts[b.look];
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
  const castRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<Avalanche | null>(null);
  const bitmaps = useRef<(HTMLCanvasElement | null)[]>([]);
  const views = useRef<(HTMLCanvasElement | null)[]>([]);
  const turned = useRef<boolean[]>([]);
  const [ready, setReady] = useState(false);
  /** The style whose bitmaps are all drawn: the cast is mounted while it differs from the one shown. */
  const [drawn, setDrawn] = useState<MascotStyle | null>(null);
  const style: MascotStyle = useMascot3D() ? '3d' : '2d';
  const reduced = usePrefersReducedMotion();
  const looks = useMemo(() => avalancheLooks(), []);
  const turning = useRef(false);
  turning.current = style === '3d' && !reduced;

  useImperativeHandle(ref, () => ({
    scatter: () => {
      if (worldRef.current) scatter(worldRef.current);
    },
  }), []);

  // Rasterise the cast a frame after it mounted, again at each change of style.
  useEffect(() => {
    let alive = true;
    const frame = requestAnimationFrame(() => {
      const cells = Array.from(castRef.current?.querySelectorAll<HTMLElement>('[data-avalanche-look]') ?? []);
      if (cells.length === 0) return;
      const next: (HTMLCanvasElement | null)[] = [];
      const next3d: boolean[] = [];
      const heads: Promise<void>[] = [];
      void Promise.all(cells.map(async (cell, i) => {
        const svg = cell.querySelector('svg');
        const head = cell.querySelector('canvas');
        next[i] = svg ? await rasterize(svg).catch(() => null) : null;
        // The 3D head replaces it when it comes; the frame loop reads the array.
        if (head) {
          heads.push(copyHead(head).then((bitmap) => {
            if (alive && bitmap) {
              next[i] = bitmap;
              next3d[i] = true;
            }
          }).catch(() => undefined));
        }
      })).finally(() => {
        if (!alive) return;
        // The whole set at once: a scene already falling never shows a gap between two styles.
        bitmaps.current = next;
        turned.current = next3d;
        setReady(true);
        setDrawn(null);
        void Promise.all(heads).then(() => {
          if (alive) setDrawn(style);
        });
      });
    });
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [style]);

  // In 3D, once every head is in: the turned views, rendered a few at a time while the browser is idle.
  useEffect(() => {
    if (drawn !== '3d' || reduced) return undefined;
    const jobs: number[] = [];
    for (let v = 1; v < VIEWS; v += 1) {
      for (let i = 0; i < looks.length; i += 1) if (turned.current[i] && !views.current[i * VIEWS + v]) jobs.push(i * VIEWS + v);
    }
    if (jobs.length === 0) return undefined;
    let alive = true;
    let timer = 0;
    let idle = 0;
    let slow = 0;
    let engine: Mascot3DEngine | null = null;
    const started = performance.now();
    const later = (): void => {
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(work, { timeout: 400 });
      else timer = window.setTimeout(work, 40);
    };
    function work(deadline?: IdleDeadline): void {
      if (!alive || !engine) return;
      const until = performance.now() + VIEW_SLICE_MS;
      do {
        const slot = jobs.shift();
        if (slot === undefined) return;
        const look = looks[Math.floor(slot / VIEWS)];
        const pose = HEAD_VIEWS[slot % VIEWS];
        const canvas = document.createElement('canvas');
        canvas.width = VIEW_PX;
        canvas.height = VIEW_PX;
        const ctx = canvas.getContext('2d');
        if (!look || !pose || !ctx) continue;
        const t0 = performance.now();
        if (!engine.snapshot({ shape: look.shape, acc: look.acc, hex: lookFurHex(look.color), eyes: look.eyes }, pose, ctx, VIEW_CSS)) {
          jobs.unshift(slot);
          break;
        }
        views.current[slot] = canvas;
        if (performance.now() - t0 > VIEW_SLOW_MS) {
          slow += 1;
          if (slow >= VIEW_SLOW_LIMIT) return;
        }
      } while (performance.now() < until && (deadline?.timeRemaining() ?? 0) > 1);
      if (jobs.length > 0 && performance.now() - started < VIEW_PREP_MS) later();
    }
    timer = window.setTimeout(() => {
      void mascot3DEngine().then((e) => {
        engine = e;
        if (alive && e) later();
      });
    }, VIEW_DELAY_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
    };
  }, [drawn, reduced, looks]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ready || !canvas || !ctx) return undefined;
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
    const heads = looks.map((look) => skullSize(look.shape));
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

    let aims = createHeadAims(world.bodies.length);
    const sprites: Sprites = { fronts: [], views: [], turned: [] };
    let raf = 0;
    let prev = performance.now();
    const frame = (now: number): void => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const n = Math.max(2, Math.ceil(dt / SUBSTEP));
      for (let k = 0; k < n; k += 1) stepAvalanche(world, dt / n);
      if (aims.view.length !== world.bodies.length) aims = createHeadAims(world.bodies.length);
      const turn = turning.current;
      if (turn) updateHeadAims(world, aims, dt, false);
      sprites.fronts = bitmaps.current;
      sprites.views = views.current;
      sprites.turned = turned.current;
      paint(ctx, world, sprites, turn ? aims : null, dpr, w, h);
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
    // The scene is built once: a change of motion preference mid-avalanche keeps the heaps where they are.
  }, [ready, looks]);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className={className} />
      {drawn !== style && (
        <div key={style} ref={castRef} aria-hidden data-avalanche-cast={style} className="ry-avalanche-cast">
          {looks.map((look, i) => (
            <div key={i} data-avalanche-look="">
              <AgentMascotHost look={look} size={200} fit shadow={false} />
            </div>
          ))}
        </div>
      )}
    </>
  );
});
