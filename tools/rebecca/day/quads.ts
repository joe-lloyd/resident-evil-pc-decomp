// The trigger quads of the camera switch table: cut from convex polygons, and
// tested against a point as the engine does.

export type Point = readonly [number, number];
/** Corners clockwise seen from above with Z up, as the engine's test reads them (Room.cpp is_entity_in_switch_zone). */
export type Quad = readonly [Point, Point, Point, Point];

/** The engine's own test of a point against a zone quad (Room.cpp is_entity_in_switch_zone), for the checks. */
export function inQuad(q: Quad, x: number, z: number): boolean {
  const [p0, p1, p2, p3] = q;
  const dx = x - p0[0];
  const dz = z - p0[1];
  if ((p1[0] - p0[0]) * dz > (p1[1] - p0[1]) * dx) return false;
  if ((p3[0] - p0[0]) * dz < (p3[1] - p0[1]) * dx) return false;
  const dx2 = x - p2[0];
  const dz2 = z - p2[1];
  if ((p1[0] - p2[0]) * dz2 < (p1[1] - p2[1]) * dx2) return false;
  if ((p3[0] - p2[0]) * dz2 > (p3[1] - p2[1]) * dx2) return false;
  return true;
}

/** The part of a convex polygon where a*x + b*z >= c. */
export function clip(poly: readonly Point[], a: number, b: number, c: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const fp = a * p[0] + b * p[1] - c;
    const fq = a * q[0] + b * q[1] - c;
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const area = (poly: readonly Point[]) => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
};

function hull(pts: readonly Point[]): Point[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const q of list) {
      while (out.length >= 2 && turn(out[out.length - 2]!, out[out.length - 1]!, q) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

/** A camera's pieces, side by side, merged wherever two make one convex polygon. */
export function mergeConvex(list: Point[][]): Point[][] {
  const out = [...list];
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length && !merged; j++) {
        const h = hull([...out[i]!, ...out[j]!]);
        if (area(h) <= (area(out[i]!) + area(out[j]!)) * 1.002 + 1) {
          out.splice(j, 1);
          out[i] = h;
          merged = true;
        }
      }
    }
  }
  return out;
}

/** A convex polygon as quads fanned from its first corner, clockwise with Z up; a last triangle repeats its far corner. */
export function quadsOf(poly: readonly Point[]): Quad[] {
  let pts = poly.map(([x, z]) => [Math.round(x), Math.round(z)] as Point);
  pts = pts.filter((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    return p[0] !== q[0] || p[1] !== q[1];
  });
  // Corners on a straight line between their neighbours, which clipping leaves, only cost quads.
  pts = pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length]!;
    const b = pts[(i + 1) % pts.length]!;
    const cross = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
    return Math.abs(cross) > Math.hypot(b[0] - a[0], b[1] - a[1]) * 2;
  });
  if (pts.length < 3) return [];
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    area += p[0] * q[1] - q[0] * p[1];
  }
  if (Math.abs(area) < 2) return [];
  if (area > 0) pts.reverse();
  const quads: Quad[] = [];
  for (let i = 1; i + 1 < pts.length; i += 2) {
    const c = pts[i + 2] ?? pts[i + 1]!;
    quads.push([pts[0]!, pts[i]!, pts[i + 1]!, c]);
  }
  return quads;
}
