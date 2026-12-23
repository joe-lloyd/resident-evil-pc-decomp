// Rectangles of floor a camera has to itself in the middle of another's: the
// straight borders between sites (sites.ts) run right across a camera's floor,
// so a corner behind one hut or tank cannot be cut out with them.
import type { Rect } from './floors.ts';
import { clip, type Point } from './quads.ts';
import { dice } from './sites.ts';

export interface Patch {
  readonly camera: number;
  readonly area: Rect;
}

export const grown = (r: Rect, by: number): Rect => ({ x0: r.x0 - by, z0: r.z0 - by, x1: r.x1 + by, z1: r.z1 + by });
export const holdsPoint = (r: Rect, [x, z]: Point) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const meet = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

/** The parts of a convex polygon outside a rectangle: beyond its left and right sides, then above and below it between them. */
export function around(poly: readonly Point[], r: Rect): Point[][] {
  const middle = clip(clip(poly, 1, 0, r.x0), -1, 0, -r.x1);
  const shared = clip(clip(middle, 0, 1, r.z0), 0, -1, -r.z1);
  if (shared.length < 3) return [[...poly]];
  return [clip(poly, -1, 0, -r.x0), clip(poly, 1, 0, r.x1), clip(middle, 0, -1, -r.z0), clip(middle, 0, 1, r.z1)].filter((p) => p.length >= 3);
}

/** The bounding box of some spots, `margin` past them, in whole game units: a room file holds no others. */
export function boxOf(spots: readonly { x: number; z: number }[], margin: number): Rect {
  const xs = spots.map((c) => c.x);
  const zs = spots.map((c) => c.z);
  const box = grown({ x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) }, margin);
  return { x0: Math.round(box.x0), z0: Math.round(box.z0), x1: Math.round(box.x1), z1: Math.round(box.z1) };
}

const SIDES = ['x0', 'z0', 'x1', 'z1'] as const;
/** The furthest a side of a patch is moved at once, and the least a patch may measure. */
const SHIFT = 1200;
const LEAST = 400;

/** A patch with its sides moved, one at a time, wherever that lowers the cost; a patch may not come within `apart` of another. */
export function fitted(from: Patch, others: readonly Patch[], apart: number, rounds: number, cost: (p: Patch) => number): { patch: Patch; cost: number } {
  const roll = dice(2);
  const fits = ({ area }: Patch) => area.x1 - area.x0 >= LEAST && area.z1 - area.z0 >= LEAST && !others.some((o) => meet(grown(area, apart), o.area));
  let patch = from;
  let least = fits(from) ? cost(from) : Infinity;
  for (let round = 0; round < rounds; round++) {
    const side = SIDES[Math.floor(roll() * SIDES.length)]!;
    const next = { ...patch, area: { ...patch.area, [side]: Math.round(patch.area[side] + (roll() * 2 - 1) * SHIFT * (1 - round / rounds)) } };
    if (!fits(next)) continue;
    const paid = cost(next);
    if (paid < least) [patch, least] = [next, paid];
  }
  return { patch, cost: least };
}
