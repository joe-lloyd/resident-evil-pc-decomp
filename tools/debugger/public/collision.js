// Exact boundary of the UNION of rectangular collision records. Internal tile
// edges disappear; holes and disconnected barriers remain. Circles retain
// their original geometry and are drawn separately. This changes display only.
export function collisionOutline(shapes) {
  const boxes = shapes.filter((s) => s.kind === 'box' && s.xMax > s.xMin && s.zMax > s.zMin);
  if (!boxes.length) return [];
  const xs = [...new Set(boxes.flatMap((s) => [s.xMin, s.xMax]))].sort((a, b) => a - b);
  const zs = [...new Set(boxes.flatMap((s) => [s.zMin, s.zMax]))].sort((a, b) => a - b);
  const nx = xs.length,
    nz = zs.length;
  const xi = new Map(xs.map((x, i) => [x, i])),
    zi = new Map(zs.map((z, i) => [z, i]));
  const grid = new Int32Array(nx * nz);
  for (const b of boxes) {
    const x0 = xi.get(b.xMin),
      x1 = xi.get(b.xMax),
      z0 = zi.get(b.zMin),
      z1 = zi.get(b.zMax);
    grid[z0 * nx + x0]++;
    grid[z0 * nx + x1]--;
    grid[z1 * nx + x0]--;
    grid[z1 * nx + x1]++;
  }
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      const at = z * nx + x;
      grid[at] += (x ? grid[at - 1] : 0) + (z ? grid[at - nx] : 0) - (x && z ? grid[at - nx - 1] : 0);
    }
  const filled = (x, z) => x >= 0 && z >= 0 && x < nx - 1 && z < nz - 1 && grid[z * nx + x] > 0;
  const lines = new Map();
  const edge = (axis, fixed, lo, hi) => {
    const key = `${axis}:${fixed}`;
    if (!lines.has(key)) lines.set(key, { axis, fixed, runs: [] });
    lines.get(key).runs.push([lo, hi]);
  };
  for (let z = 0; z < nz - 1; z++)
    for (let x = 0; x < nx - 1; x++)
      if (filled(x, z)) {
        if (!filled(x, z - 1)) edge('x', zs[z], xs[x], xs[x + 1]);
        if (!filled(x, z + 1)) edge('x', zs[z + 1], xs[x], xs[x + 1]);
        if (!filled(x - 1, z)) edge('z', xs[x], zs[z], zs[z + 1]);
        if (!filled(x + 1, z)) edge('z', xs[x + 1], zs[z], zs[z + 1]);
      }
  const result = [];
  for (const { axis, fixed, runs } of lines.values()) {
    runs.sort((a, b) => a[0] - b[0]);
    let [lo, hi] = runs[0];
    const emit = () => result.push(axis === 'x' ? [lo, fixed, hi, fixed] : [fixed, lo, fixed, hi]);
    for (const [a, b] of runs.slice(1)) {
      if (a <= hi) hi = Math.max(hi, b);
      else {
        emit();
        lo = a;
        hi = b;
      }
    }
    emit();
  }
  return result;
}
