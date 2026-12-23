// What a room's trigger quads are drawn from, sites (sites.ts) and patches
// (patches.ts), and the drawing.
import type { FloorScene } from './floors.ts';
import { around, grown, holdsPoint, type Patch } from './patches.ts';
import { clip, mergeConvex, quadsOf, type Point, type Quad } from './quads.ts';
import { holds, type Site } from './sites.ts';

export interface Layout {
  /** Dead band between the triggers either side of a border, in game units. */
  readonly gap: number;
  readonly sites: readonly Site[];
  readonly patches: readonly Patch[];
}

export interface Zones {
  /** Trigger quads per camera: standing in one cuts to that camera. */
  readonly zones: readonly (readonly Quad[])[];
  /** Whether camera `cam` can be the one on screen with her at (x, z): its trigger, or the gap round it. */
  readonly holds: (cam: number, x: number, z: number) => boolean;
}

/** Triggers reach past the floor's edge, so the edge is covered whatever the walls. */
const OVERHANG = 3000;

/** The scale of (u, v): the middle of the floor is (0, 0) and its longer side runs from -1 to 1. */
export function frameOf({ bounds }: Pick<FloorScene, 'bounds'>): { cx: number; cz: number; s: number; norm: (x: number, z: number) => [number, number] } {
  const cx = (bounds.x0 + bounds.x1) / 2;
  const cz = (bounds.z0 + bounds.z1) / 2;
  const s = Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0) / 2 || 1;
  return { cx, cz, s, norm: (x, z) => [(x - cx) / s, (z - cz) / s] };
}

export const rectQuad = (r: { x0: number; z0: number; x1: number; z1: number }): Quad => [[r.x0, r.z0], [r.x0, r.z1], [r.x1, r.z1], [r.x1, r.z0]];

export function drawn(scene: Pick<FloorScene, 'bounds' | 'cameras'>, { gap: gapUnits, sites, patches }: Layout): Zones {
  const { bounds } = scene;
  const { cx, cz, s, norm } = frameOf(scene);
  const gap = gapUnits / s;
  // Each site's trigger: the floor's box, pulled back gap / 2 from every border with another camera.
  const box: Point[] = [
    [Math.max(0, bounds.x0 - OVERHANG), Math.max(0, bounds.z0 - OVERHANG)],
    [Math.max(0, bounds.x0 - OVERHANG), bounds.z1 + OVERHANG],
    [bounds.x1 + OVERHANG, bounds.z1 + OVERHANG],
    [bounds.x1 + OVERHANG, Math.max(0, bounds.z0 - OVERHANG)],
  ];
  const polys: Point[][][] = scene.cameras.map(() => []);
  for (const k of sites) {
    let poly = box;
    for (const j of sites) {
      if (j === k) continue;
      // side(k, j) >= gap / 2 in game units, or >= 0 against the camera's own other sites: a*x + b*z >= c.
      const da = k.w[0] - j.w[0];
      const db = k.w[1] - j.w[1];
      const dd = k.w[2] - j.w[2];
      const g = Math.hypot(da, db) || 1e-9;
      poly = clip(poly, da / s, db / s, (da * cx + db * cz) / s - dd + (j.camera === k.camera ? 0 : (g * gap) / 2));
      if (poly.length < 3) break;
    }
    if (poly.length >= 3) polys[k.camera]!.push(poly);
  }
  // A patch takes its floor, and the gap round it, out of every camera's.
  const rings = patches.map((p) => ({ ...p, ring: grown(p.area, gapUnits) }));
  const zones = polys.map((list, camera) => [
    ...patches.filter((p) => p.camera === camera).map((p) => rectQuad(p.area)),
    ...mergeConvex(rings.reduce((left, p) => left.flatMap((poly) => around(poly, p.ring)), mergeConvex(list))).flatMap(quadsOf),
  ]);
  return {
    zones,
    holds: (cam, x, z) => {
      const patch = rings.find((p) => holdsPoint(p.ring, [x, z]));
      if (patch && (patch.camera === cam || holdsPoint(patch.area, [x, z]))) return patch.camera === cam;
      const [u, v] = norm(x, z);
      return sites.some((k) => k.camera === cam && holds(sites, k, u, v, gap / 2));
    },
  };
}
