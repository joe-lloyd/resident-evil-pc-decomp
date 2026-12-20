// Shared, pure readings for both dashboard canvases and their tests.
export const actionKinds = {
  1: 'door',
  2: 'message',
  3: 'item',
  4: 'item',
  5: 'door',
  6: 'door',
  7: 'trigger',
  8: 'item box',
  9: 'event',
  10: 'trigger',
  11: 'effect',
  12: 'stairs',
  13: 'document',
  14: 'desk',
  15: 'map',
  16: 'typewriter',
  17: 'stairs',
};
export const interactions = (s) => [
  ...(s?.visual?.actions ?? []),
  ...(s?.visual?.objects ?? []).map((o) => [
    24 + o[0],
    -1,
    64,
    o[2] - o[5],
    o[4] - o[7],
    2 * o[5],
    2 * o[7],
    o[1],
    o[8],
    o[3],
    -1,
  ]),
];
export const actionColour = (a) =>
  a[1] === -1 ? '#ff8c83' : [1, 5, 6].includes(a[1]) ? '#f4bc60' : [3, 4, 13, 15].includes(a[1]) ? '#62e6b2' : '#bba0ff';
export const actionLabel = (a, names = {}) =>
  a[1] === -1
    ? `Prop #${a[0] - 24}${a[7] & 64 ? ' · climbable' : ''}${a[7] & 32 ? '' : ' · pushable'}${a[7] & 10 ? ' · intangible' : ''}`
    : `#${a[0]} ${actionKinds[a[1]] ?? `handler ${a[1]}`}${a[10] >= 0 ? ` · ${names[a[10]] ?? `item ${a[10]}`}` : ''}`;
export const worldPlayer = (p) => ({ ...p, x: p.x < 0 ? p.x + 65536 : p.x, z: p.z < 0 ? p.z + 65536 : p.z });
export function probe(player) {
  player = worldPlayer(player);
  const angle = (player.angle * Math.PI) / 2048;
  return { x: player.x + 600 * Math.cos(angle), z: player.z - 600 * Math.sin(angle) };
}
export function containsAction(a, player) {
  const p = a[2] & 64 ? worldPlayer(player) : probe(player);
  return p.x >= a[3] && p.x <= a[3] + a[5] && p.z >= a[4] && p.z <= a[4] + a[6];
}
export function project(cam, p) {
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const n = Math.hypot(...a);
    return n ? a.map((v) => v / n) : [0, 0, 0];
  };
  const f = norm(sub(cam.to, cam.from));
  const r = norm(cross(f, [0, -1, 0]));
  const u = cross(r, f);
  const d = sub(p, cam.from),
    z = dot(d, f);
  if (z <= 1) return null;
  return { x: 160 + (dot(d, r) * cam.fov) / z, y: 120 - (dot(d, u) * cam.fov) / z, z };
}
export function maskHit(mask, x, y) {
  x = Math.floor(x - mask.x);
  y = Math.floor(y - mask.y);
  if (x < 0 || y < 0 || x >= mask.w || y >= mask.h) return false;
  if (!mask.coverage) return true;
  for (let i = 0; i < mask.coverage.length; i += 3) {
    if (mask.coverage[i] === y && x >= mask.coverage[i + 1] && x < mask.coverage[i + 2]) return true;
  }
  return false;
}
export function polygonHit(points, x, y) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
