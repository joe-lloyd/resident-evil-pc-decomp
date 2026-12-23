// The areas a room's floor is split into, one or more a camera. Each is a site
// with a linear score, and the best score takes the floor, so every border is
// a straight line. Positions are (u, v), the floor scaled to be 2 across.

export interface Site {
  camera: number;
  /** Score a*u + b*v + d. */
  w: [number, number, number];
}

export const score = (s: Site, u: number, v: number) => s.w[0] * u + s.w[1] * v + s.w[2];
export const copy = (sites: readonly Site[]): Site[] => sites.map((k) => ({ camera: k.camera, w: [...k.w] }));

/** Signed distance from the k|j border, positive on k's side. */
export function side(k: Site, j: Site, u: number, v: number): number {
  const g = Math.hypot(k.w[0] - j.w[0], k.w[1] - j.w[1]) || 1e-9;
  return (score(k, u, v) - score(j, u, v)) / g;
}

/** Whether camera `cam`'s site k holds at (u, v): no other camera's site is `gap` past its border with k. */
export const holds = (sites: readonly Site[], k: Site, u: number, v: number, gap: number) => sites.every((j) => j.camera === k.camera || side(k, j, u, v) >= -gap);

/** Sites' areas ready to be asked about many points: each is the lines a*u + b*v + c >= 0 that bound it, three numbers a line. */
interface Bounds {
  readonly camera: number;
  readonly lines: Float64Array;
}

/** The area of each site inside its borders with the sites `back` gives a distance for, each border moved that far toward it. */
function boundsOf(sites: readonly Site[], back: (k: Site, j: Site) => number | undefined): Bounds[] {
  return sites.map((k) => {
    const lines: number[] = [];
    for (const j of sites) {
      const by = j === k ? undefined : back(k, j);
      if (by === undefined) continue;
      const g = Math.hypot(k.w[0] - j.w[0], k.w[1] - j.w[1]) || 1e-9;
      lines.push((k.w[0] - j.w[0]) / g, (k.w[1] - j.w[1]) / g, (k.w[2] - j.w[2]) / g - by);
    }
    return { camera: k.camera, lines: Float64Array.from(lines) };
  });
}

function within({ lines }: Bounds, u: number, v: number): boolean {
  for (let i = 0; i < lines.length; i += 3) if (lines[i]! * u + lines[i + 1]! * v + lines[i + 2]! < 0) return false;
  return true;
}

/** Which other camera's trigger (u, v) is in, lowest camera first as the switch table lists them. */
export function triggersOf(sites: readonly Site[], half: number): (camera: number, u: number, v: number) => number | undefined {
  const ranked = boundsOf(sites, (k, j) => (j.camera === k.camera ? 0 : half)).sort((a, b) => a.camera - b.camera);
  return (camera, u, v) => {
    for (const k of ranked) if (k.camera !== camera && within(k, u, v)) return k.camera;
    return undefined;
  };
}

/** The most any camera that can be on screen at (u, v) costs there, by `pain` per camera. */
export function worstHeld(sites: readonly Site[], half: number): (pain: readonly number[], u: number, v: number) => number {
  const held = boundsOf(sites, (k, j) => (j.camera === k.camera ? undefined : -half));
  return (pain, u, v) => {
    let worst = 0;
    for (const k of held) if (pain[k.camera]! > worst && within(k, u, v)) worst = pain[k.camera]!;
    return worst;
  };
}

/** A spot of floor and where it lies in (u, v). */
export interface Spot {
  readonly uv: readonly [number, number];
}

/** A site for `camera` over `cluster`: the one that wins there, but ahead of it beyond a line that cuts the spot off from the rest of that site's floor. */
export function splitOff<T extends Spot>(sites: readonly Site[], camera: number, cluster: readonly T[], cells: readonly T[]): Site {
  const mean = (list: readonly T[], i: 0 | 1) => list.reduce((a, c) => a + c.uv[i], 0) / list.length;
  const [u, v] = [mean(cluster, 0), mean(cluster, 1)];
  const top = sites.reduce((a, k) => (score(k, u, v) > score(a, u, v) ? k : a));
  const rest = cells.filter((c) => score(top, c.uv[0], c.uv[1]) >= Math.max(...sites.map((k) => score(k, c.uv[0], c.uv[1]))) && !cluster.includes(c));
  const [ru, rv] = rest.length ? [mean(rest, 0), mean(rest, 1)] : [u - 1, v];
  const nl = Math.hypot(u - ru, v - rv) || 1;
  const [nu, nv] = [(u - ru) / nl, (v - rv) / nl];
  const edge = Math.min(...cluster.map((c) => nu * c.uv[0] + nv * c.uv[1]));
  return { camera, w: [top.w[0] + nu, top.w[1] + nv, top.w[2] - edge] };
}

/** What most of a cluster's spots have as their best camera. */
export function mostWanted(cluster: readonly { best: number }[]): number {
  const votes = new Map<number, number>();
  for (const c of cluster) votes.set(c.best, (votes.get(c.best) ?? 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1])[0]![0];
}

/** The largest and smallest nudge of a border. */
const NUDGES = [0.12, 0.01] as const;

/** The same numbers every build (mulberry32). */
export function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The sites with their borders nudged, one site at a time and ever less, wherever that lowers the cost. */
export function nudged(from: readonly Site[], rounds: number, cost: (sites: readonly Site[]) => number): { sites: Site[]; cost: number } {
  const roll = dice(1);
  let sites = copy(from);
  let least = cost(sites);
  for (let round = 0; round < rounds && least > 0; round++) {
    const size = NUDGES[0] * (NUDGES[1] / NUDGES[0]) ** (round / rounds);
    const pick = Math.floor(roll() * sites.length);
    const next = copy(sites);
    next[pick]!.w = next[pick]!.w.map((v) => v + (roll() * 2 - 1) * size) as Site['w'];
    const paid = cost(next);
    if (paid < least) [sites, least] = [next, paid];
  }
  return { sites, cost: least };
}
