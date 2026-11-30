/**
 * The agent's mascot: a plush head whose face is a black visor where the eyes
 * are light — the source's drawing, built-in branch only.
 *
 * `AgentMascot` paints the head in plain SVG: the 3D characters seen flat
 * (`mascot-2d-data.ts`), cheap enough for a page of heads. `AgentMascotHost` is
 * what a screen mounts: it normalises the look and hands it to `AgentMascot3D`
 * unless the reader picked the 2D style or the browser has no WebGL2, in which
 * case the flat drawing stands in (and also stands in while three.js loads).
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactElement,
} from 'react';

import { DEFAULT_LOOK, isLookAccessory, isLookColor, isLookEyes, isLookShape, lookFurHex, type AgentLook } from './agent-look';
import { MascotAccessoryArt, MascotAccessoryIcon } from './mascot-accessories';
import { exprPoints, furOf, headLayout, isDrawableEyes, luma, ptsPath, shade, type MascotEyesKey } from './mascot-geometry';
import { startMascotMotion, type MascotMotion } from './mascot-motion';
import { isMascotState, stateExpression, type MascotState } from './mascot-states';
import { useMascot3D } from './mascot-style-pref';
import { usePrefersReducedMotion } from './reduced-motion';
import { AgentMascot3D } from './three/agent-mascot-3d';

export { usePrefersReducedMotion };

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export type AgentMascotProps = {
  shape?: AgentLook['shape'];
  color?: string;
  eyes?: MascotEyesKey;
  acc?: AgentLook['acc'];
  /** Edge of the square box, in CSS pixels. */
  size?: number;
  /** Moving eyes, blinks, states. Ignored under `prefers-reduced-motion`. */
  live?: boolean;
  state?: MascotState | null;
  /** Keeps the accessory inside the box instead of spilling past the bottom-right corner. */
  fit?: boolean;
  shadow?: boolean;
  /** Accessible name; absent: decorative. */
  label?: string | null;
  className?: string;
  /** One part alone, for the configurator's cells. */
  part?: MascotDrawnPart | null;
};

export type MascotDrawnPart = 'screen' | 'acc';

/** The inner ear: the ear's outline, shrunk about its centre and pushed outwards. */
function innerEar(c: readonly [number, number], out: number): string {
  const x = c[0] + out * 1.2;
  return `translate(${x.toFixed(2)} ${(c[1] + 0.6).toFixed(2)}) scale(.56) translate(${(-c[0]).toFixed(2)} ${(-c[1]).toFixed(2)})`;
}

/** A stable number from a React id: the fur's noise seed. */
function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 9973;
  return h % 97;
}

export function AgentMascot({
  shape = DEFAULT_LOOK.shape,
  color = DEFAULT_LOOK.color,
  eyes = DEFAULT_LOOK.eyes,
  acc = 'none',
  size = 96,
  live = false,
  state = null,
  fit = false,
  shadow = true,
  label = null,
  className,
  part = null,
}: AgentMascotProps): ReactElement {
  // SVG ids are document-wide: React's `:r1:` would break `url(#…)`.
  const id = `m${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const seed = seedOf(id);
  const reduced = usePrefersReducedMotion();
  const animated = live && !reduced;
  const base: MascotEyesKey = isDrawableEyes(eyes) ? eyes : DEFAULT_LOOK.eyes;
  const current: MascotState | null = isMascotState(state) ? state : null;
  const L = useMemo(() => headLayout(shape), [shape]);
  const shown = current ? stateExpression(current, base) : base;
  const eyePts = useMemo(() => exprPoints(shown, L.geo), [shown, L]);

  const fur = furOf(lookFurHex(color));
  const light = luma(fur) > 0.6;
  const s = L.visor;
  const earInner = shade(fur, light ? -0.38 : -0.5);

  const svgRef = useRef<SVGSVGElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const blinkRef = useRef<SVGGElement>(null);
  const lRef = useRef<SVGPathElement>(null);
  const rRef = useRef<SVGPathElement>(null);
  const mRef = useRef<SVGPathElement>(null);
  const motion = useRef<MascotMotion | null>(null);
  const latest = useRef({ base, current });
  latest.current = { base, current };

  useIsomorphicLayoutEffect(() => {
    if (!animated) return undefined;
    const svg = svgRef.current;
    const eyesG = eyesRef.current;
    const blink = blinkRef.current;
    const l = lRef.current;
    const r = rRef.current;
    const mid = mRef.current;
    if (!svg || !eyesG || !blink || !l || !r || !mid) return undefined;
    const engine = startMascotMotion({ svg, eyes: eyesG, blink, paths: { L: l, R: r, M: mid } }, L.geo, latest.current.base, latest.current.current);
    motion.current = engine;
    return () => {
      engine.dispose();
      motion.current = null;
      blink.removeAttribute('transform');
      blink.style.opacity = '';
      eyesG.removeAttribute('transform');
    };
  }, [animated, L]);
  useIsomorphicLayoutEffect(() => {
    motion.current?.setBase(base);
  }, [base]);
  useIsomorphicLayoutEffect(() => {
    motion.current?.setState(current);
  }, [current]);

  const blinkDelay = { '--ry-mascot-blink-delay': `${((seed % 5) * 0.7).toFixed(1)}s` } as CSSProperties;
  const whole = part === null;
  const viewBox = part === 'screen' ? `${s.x - 2} ${s.y - 2} ${s.w + 4} ${s.h + 4}` : '0 0 100 100';

  return (
    <svg
      ref={svgRef}
      className={className ? `ry-mascot ${className}` : 'ry-mascot'}
      viewBox={viewBox}
      width={size}
      height={size}
      style={blinkDelay}
      data-mascot=""
      data-shape={shape}
      data-acc={acc}
      data-expr={shown}
      data-live={animated ? '' : undefined}
      data-motion={reduced ? 'reduced' : 'full'}
      data-mascot-part={part ?? undefined}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <defs>
        <radialGradient id={`${id}g`} cx="38%" cy="26%" r="82%">
          <stop offset="0" stopColor={shade(fur, 0.26)} />
          <stop offset=".5" stopColor={fur} />
          <stop offset="1" stopColor={shade(fur, -0.34)} />
        </radialGradient>
        <radialGradient id={`${id}r`} cx="50%" cy="40%" r="70%">
          <stop offset="0" stopColor={shade(fur, 0.08)} />
          <stop offset="1" stopColor={shade(fur, -0.4)} />
        </radialGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".62" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".24" />
        </linearGradient>
        <pattern id={`${id}p`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform={`rotate(${(seed % 7) * 9 - 27})`}>
          <path
            d="M.6 1.2q.9 1 .5 2.6M3.4 .4q.8 1.1.3 2.5M2 3.6q.9 1 .4 2.2M4.9 3q.8 1.1.3 2.4"
            fill="none"
            stroke="#000"
            strokeOpacity={light ? 0.13 : 0.2}
            strokeWidth=".55"
            strokeLinecap="round"
          />
          <path
            d="M1.7 .3q.8 1 .4 2.3M4.3 2.1q.8 1 .4 2.2M.9 4.2q.7.9.3 1.7"
            fill="none"
            stroke="#fff"
            strokeOpacity={light ? 0.22 : 0.13}
            strokeWidth=".5"
            strokeLinecap="round"
          />
        </pattern>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#202024" />
          <stop offset=".45" stopColor="#09090a" />
          <stop offset="1" stopColor="#030303" />
        </linearGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".34" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}f`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves={1} seed={seed} />
          <feDisplacementMap in="SourceGraphic" scale="2.6" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id={`${id}e`} filterUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.3" result="b" />
          <feFlood floodColor="#ff9438" floodOpacity=".95" />
          <feComposite in2="b" operator="in" result="glow" />
          <feMerge>
            <feMergeNode in="glow" />
            <feMergeNode in="glow" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={`${id}a`} filterUnits="userSpaceOnUse" x="-10" y="-10" width="130" height="130">
          <feDropShadow dx="0" dy="1" stdDeviation=".7" floodColor="#000" floodOpacity=".38" />
        </filter>
        <clipPath id={`${id}c`}>
          <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} />
        </clipPath>
      </defs>
      {whole && shadow && <ellipse cx="50" cy={L.bottom + 2} rx={L.bottomWidth * 0.46} ry="3" fill="#000" opacity=".3" />}
      {part === 'acc' && (
        <g filter={`url(#${id}a)`} data-mascot-acc={acc}>
          <MascotAccessoryIcon acc={acc} />
        </g>
      )}
      {part !== 'acc' && (
        <g>
          {whole && (
            <g filter={`url(#${id}f)`}>
              <path d={L.earL} fill={`url(#${id}r)`} />
              <path d={L.earR} fill={`url(#${id}r)`} />
              <path d={L.earL} fill={earInner} opacity=".75" transform={innerEar(L.ears.L, -1)} />
              <path d={L.earR} fill={earInner} opacity=".75" transform={innerEar(L.ears.R, 1)} />
              <path d={L.body} fill={`url(#${id}g)`} data-mascot-body="" />
              <path d={L.body} fill={`url(#${id}p)`} />
              <path d={L.body} fill={`url(#${id}b)`} />
            </g>
          )}
          {whole && <rect x={s.x - 1.6} y={s.y - 1.6} width={s.w + 3.2} height={s.h + 3.2} rx={s.r + 1.6} fill={shade(fur, -0.45)} opacity=".45" />}
          <rect x={s.x - 0.7} y={s.y - 0.7} width={s.w + 1.4} height={s.h + 1.4} rx={s.r + 0.7} fill="#18181b" />
          <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} fill={`url(#${id}s)`} />
          <g clipPath={`url(#${id}c)`}>
            <g ref={eyesRef} className="ry-mascot-eyes">
              <g ref={blinkRef} className="ry-mascot-blink" fill="#fff1df" filter={`url(#${id}e)`}>
                <path ref={lRef} d={ptsPath(eyePts.L)} />
                <path ref={rRef} d={ptsPath(eyePts.R)} />
                <path ref={mRef} d={ptsPath(eyePts.M)} />
              </g>
            </g>
            <ellipse cx={s.x + s.w * 0.4} cy={s.y + s.h * 0.17} rx={s.w * 0.36} ry={s.h * 0.15} fill={`url(#${id}h)`} />
            <circle cx={s.x + s.w * 0.83} cy={s.y + s.h * 0.26} r={s.h * 0.05} fill="#fff" opacity=".55" />
          </g>
          {whole && acc !== 'none' && (
            <g filter={`url(#${id}a)`} data-mascot-acc={acc}>
              <MascotAccessoryArt acc={acc} layout={L} fit={fit} />
            </g>
          )}
        </g>
      )}
    </svg>
  );
}

/** A look read from anywhere: each invalid field falls back to `base`, field by field. */
export function normalizeLook(value: Partial<AgentLook> | null | undefined, base: AgentLook = DEFAULT_LOOK): AgentLook {
  const v = value ?? {};
  return {
    shape: isLookShape(v.shape) ? v.shape : base.shape,
    color: isLookColor(v.color) ? (v.color.toLowerCase() as AgentLook['color']) : base.color,
    eyes: isLookEyes(v.eyes) ? v.eyes : base.eyes,
    acc: isLookAccessory(v.acc) ? v.acc : base.acc,
  };
}

export type AgentMascotHostProps = {
  /** Any value: what is not a valid look field falls back to `base`, field by field. */
  look?: Partial<AgentLook> | null;
  base?: AgentLook;
  size?: number;
  live?: boolean;
  state?: MascotState | null;
  fit?: boolean;
  shadow?: boolean;
  label?: string | null;
  /** One part alone (the configurator's cells), always the product's flat drawing. */
  part?: MascotDrawnPart | null;
};

/** One agent's mascot, painted by the product's drawing (3D when the style allows). */
export function AgentMascotHost({
  look,
  base = DEFAULT_LOOK,
  size = 96,
  live = false,
  state = null,
  fit = false,
  shadow = true,
  label = null,
  part = null,
}: AgentMascotHostProps): ReactElement {
  const reduced = usePrefersReducedMotion();
  const look3d = useMascot3D();
  const normal = useMemo(() => normalizeLook(look, base), [look, base]);
  const fur = lookFurHex(normal.color);
  const current = isMascotState(state) ? state : null;
  if (part !== null) {
    return <AgentMascot {...normal} color={fur} size={size} state={current} fit={fit} shadow={shadow} label={label} part={part} />;
  }
  if (look3d) {
    const flat = <AgentMascot {...normal} color={fur} size={size} state={current} shadow={shadow} />;
    return (
      <AgentMascot3D
        fallback={flat}
        {...normal}
        color={fur}
        size={size}
        live={live && !reduced}
        state={current}
        shadow={shadow}
        label={label}
      />
    );
  }
  return <AgentMascot {...normal} color={fur} size={size} live={live && !reduced} state={current} fit={fit} shadow={shadow} label={label} />;
}
