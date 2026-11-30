/**
 * The parts mascot packs used to add. This build keeps the source's stock
 * branch only: no plugin slot is consulted, no pack is registered, and every
 * look wears one of the seven product skulls, the product eyes and the product
 * accessories. The exported names stay because the source's drawing code asks
 * them; each answers "not here", which is the same answer the source gave when
 * a pack left, so the classic skulls draw.
 */
export type MascotPartId = `${string}:${string}`;

/** The shape of a registered part, kept for the drawing code's branches (never produced here). */
export type PackPart = {
  type: 'shape' | 'color' | 'eyes' | 'acc';
  skull: { top: number; bottom: number; height: number; radius: number };
  left: readonly [number, number][];
  right?: readonly [number, number][];
  middle?: readonly [number, number][];
  blink?: boolean;
  svg: string;
  tilt?: number;
  hex: string;
};

export function isMascotPartId(value: unknown): value is MascotPartId {
  return typeof value === 'string' && /^[^:]+:.+$/.test(value);
}

export function mascotPartOf(..._args: unknown[]): PackPart | null {
  return null;
}

export function isRegisteredPart(..._args: unknown[]): boolean {
  return false;
}

export function mascotHeadOf(..._args: unknown[]): null {
  return null;
}

export function mascotPartIds(): MascotPartId[] {
  return [];
}

/** No registry, so nothing to re-render when one changes. */
export function useMascotPartsVersion(): number {
  return 0;
}
