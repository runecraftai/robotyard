/**
 * "Mascot style": the 3D plush head by default, the flat 2D drawing on request.
 *
 * The first run offers the switch before any account exists, so the choice is a
 * scoped browser preference — one key of this origin, read once per page. It
 * grants no authority and is not a progress flag. Without WebGL2 the 3D choice
 * draws in 2D: the browser cannot render it.
 */
import { useSyncExternalStore } from 'react';

import { hasWebGL2 } from './three/tile';

export type MascotStyle = '3d' | '2d';

export const MASCOT_STYLES: readonly MascotStyle[] = ['3d', '2d'];

/** Browser key of the choice. */
export const MASCOT_STYLE_LOCAL_KEY = 'robotyard.mascot.style';

export function readMascotStyle(raw: unknown): MascotStyle {
  return raw === '2d' ? '2d' : '3d';
}

type Listener = () => void;
const listeners = new Set<Listener>();
let cached: MascotStyle | null = null;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function read(): MascotStyle {
  if (cached !== null) return cached;
  try {
    cached = readMascotStyle(storage()?.getItem(MASCOT_STYLE_LOCAL_KEY));
  } catch {
    cached = '3d';
  }
  return cached;
}

function subscribe(onChange: Listener): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function setMascotStyle(style: MascotStyle): void {
  cached = style;
  try {
    storage()?.setItem(MASCOT_STYLE_LOCAL_KEY, style);
  } catch {
    // A browser that refuses storage keeps the choice for this page only.
  }
  for (const listener of listeners) listener();
}

/** The choice as stored, and the setter: one external store, one subscription. */
export function useMascotStyle(): [MascotStyle, (style: MascotStyle) => void] {
  const style = useSyncExternalStore(subscribe, read, () => '3d' as MascotStyle);
  return [style, setMascotStyle];
}

/** Whether this browser can draw the 3D head at all. */
export function useWebGL2(): boolean {
  return useSyncExternalStore(subscribe, hasWebGL2, () => false);
}

/** The 3D style applies only when the reader picked it AND the browser can draw it. */
export function useMascot3D(): boolean {
  const [style] = useMascotStyle();
  const webgl = useWebGL2();
  return style === '3d' && webgl;
}

/** Forgets the page's cached choice, so the next read starts from storage again. */
export function resetMascotStylePrefForTests(): void {
  cached = null;
}
