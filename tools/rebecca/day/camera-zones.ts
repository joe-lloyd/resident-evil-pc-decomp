// The camera switch zones of a room, drawn the way RE1 draws its own: a few
// convex quads per camera with straight borders, and a gap between the
// trigger into a camera and the trigger back out of it, so a step back and
// forth at a border never flips between two cameras.
//
// RE1's 154 rooms have 2 trigger quads per camera and a gap of 123 to 399
// units between the two triggers of a border (half of them in that range).
// The rectangles floors.ts used to give the switch table had 43 per camera
// and no gap.
//
// How: every cell of the floor gets the cameras that show her well there
// (floors.ts badness). Each camera's area is a site with a linear score,
// fitted so the best-scoring site's camera shows her, with GAP to spare at
// every border. The borders between sites are then straight lines, and each
// site's area, pulled back GAP / 2 from them, is a convex polygon: the
// trigger quads. Once triggered, a camera holds until she is GAP / 2 past
// the border, inside the next camera's trigger.
//
// A share of the floor does not say how a room plays, so the fit is then
// walked (room-walks.ts): its borders are nudged, and a camera given a
// rectangle of its own where they cannot reach (patches.ts), for as long as
// that loses her on fewer frames. Slow, so a room keeps what came of it
// (cuts.ts), which is also where a room's zones are asked for.
import { badness, floorCells, type FloorScene, type Rect } from './floors.ts';
import { IN_VIEW } from './hiding-spots.ts';
import { drawn, frameOf, type Layout, type Zones } from './layout.ts';
import { boxOf, fitted, grown, holdsPoint } from './patches.ts';
import type { Point } from './quads.ts';
import { tollOf, walkToll, type Cut, type Step, type Walk } from './room-walks.ts';
import { copy, holds, mostWanted, nudged, score, side, splitOff, triggersOf, worstHeld, type Site } from './sites.ts';

/** A fixed area needs this view of a prop even if other cameras also show the player. */
type CameraArea = Rect & { readonly fixed?: boolean };
export type CameraFloor = readonly (CameraArea | readonly CameraArea[])[];

/** Dead band between the triggers either side of a border, in game units. */
export const GAP = 400;
const CELL = 425;
/** A camera shows her well enough at badness up to this (floors.ts: 0 is centred, whole and in plain view; 1.5 is a screen corner). */
const GOOD = 1.2;
/** Or, where no camera is that good, within this of the best one. */
const SLACK = 0.4;
/** A camera's area apart from its main one needs this many cells to be a site of its own. */
const MIN_SITE = 6;
/** An area is cut into compact pieces of about this many cells, at most MAX_PIECES, to start the fit from. */
const PIECE_CELLS = 220;
const MAX_PIECES = 4;

/** The middles of k compact pieces of a set of points: k-means from points spread farthest apart. */
function pieces(pts: [number, number][], k: number): [number, number][] {
  const mids: [number, number][] = [pts[0]!];
  while (mids.length < k) {
    let far = pts[0]!;
    let farD = -1;
    for (const p of pts) {
      const d = Math.min(...mids.map((m) => (m[0] - p[0]) ** 2 + (m[1] - p[1]) ** 2));
      if (d > farD) [far, farD] = [p, d];
    }
    mids.push(far);
  }
  for (let round = 0; round < 12; round++) {
    const sum = mids.map(() => [0, 0, 0]);
    for (const p of pts) {
      let best = 0;
      mids.forEach((m, i) => {
        if ((m[0] - p[0]) ** 2 + (m[1] - p[1]) ** 2 < (mids[best]![0] - p[0]) ** 2 + (mids[best]![1] - p[1]) ** 2) best = i;
      });
      sum[best]![0] += p[0]; sum[best]![1] += p[1]; sum[best]![2]++;
    }
    sum.forEach((s, i) => { if (s[2]) mids[i] = [s[0]! / s[2], s[1]! / s[2]]; });
  }
  return mids;
}

/** Areas added where she is still lost, at most, and the share of the floor that may stay lost. */
const MAX_ADDED = 8;
const ENOUGH = 0.015;
/** A piece goes if the fit without it loses her on at most this much more of the floor. */
const PRUNE_COST = 0.002;

/** The largest group of cells that touch, corners included. */
function biggestCluster<T extends { x: number; z: number }>(cells: T[]): T[] {
  const key = (x: number, z: number) => `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
  const byKey = new Map(cells.map((c) => [key(c.x, c.z), c]));
  const seen = new Set<T>();
  let best: T[] = [];
  for (const start of cells) {
    if (seen.has(start)) continue;
    const group: T[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const c = stack.pop()!;
      group.push(c);
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const n = byKey.get(key(c.x + di * CELL, c.z + dj * CELL));
          if (n && !seen.has(n)) {
            seen.add(n);
            stack.push(n);
          }
        }
      }
    }
    if (group.length > best.length) best = group;
  }
  return best;
}

interface Cell {
  x: number;
  z: number;
  /** Cameras that show her well here. */
  ok: boolean[];
  best: number;
  /** A hand-drawn floor needs its own camera here. */
  fixed: boolean;
}

export function cellsOf(scene: FloorScene, depths: readonly (Float32Array | undefined)[], prefer?: CameraFloor): { cells: Cell[]; cols: number; rows: number; at: (Cell | undefined)[] } {
  const { bounds } = scene;
  const cols = Math.ceil((bounds.x1 - bounds.x0) / CELL);
  const rows = Math.ceil((bounds.z1 - bounds.z0) / CELL);
  const cells: Cell[] = [];
  const at: (Cell | undefined)[] = new Array(cols * rows);
  // floors.ts's choice, smoothed so a lone cell does not make an area of its own.
  const smooth = floorCells(scene, depths, CELL);
  const areas = prefer?.flatMap((floor, camera) => [floor].flat().map((rect) => ({ camera, rect })));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = bounds.x0 + (i + 0.5) * CELL;
      const z = bounds.z0 + (j + 0.5) * CELL;
      if (scene.walls.some((w) => x >= w.x0 && x < w.x1 && z >= w.z0 && z < w.z1)) continue;
      const bad = scene.cameras.map((_, c) => badness(scene, c, x, z, depths[c]));
      const given = areas?.find(({ rect: r }) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1);
      const best = given?.camera ?? (smooth.cam[j * cols + i]! >= 0 ? smooth.cam[j * cols + i]! : bad.indexOf(Math.min(...bad)));
      const limit = Math.max(GOOD, Math.min(...bad) + SLACK);
      const cell = { x, z, ok: bad.map((b, c) => c === best || (!given?.rect.fixed && b <= limit)), best, fixed: !!given?.rect.fixed };
      cells.push(cell);
      at[j * cols + i] = cell;
    }
  }
  return { cells, cols, rows, at };
}

/** One site per camera's largest area of cells it is best for, and one for each other area of MIN_SITE cells or more. */
function sitesOf(scene: FloorScene, grid: ReturnType<typeof cellsOf>, norm: (x: number, z: number) => [number, number]): Site[] {
  const { cols, rows, at } = grid;
  const seen = new Set<Cell>();
  const areas: { camera: number; cells: Cell[] }[] = [];
  for (let k = 0; k < at.length; k++) {
    const start = at[k];
    if (!start || seen.has(start)) continue;
    const area: Cell[] = [];
    const stack = [k];
    seen.add(start);
    while (stack.length) {
      const n = stack.pop()!;
      area.push(at[n]!);
      const i = n % cols;
      const j = Math.floor(n / cols);
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]] as const) {
        if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
        const c = at[b * cols + a];
        if (!c || seen.has(c) || c.best !== start.best) continue;
        seen.add(c);
        stack.push(b * cols + a);
      }
    }
    areas.push({ camera: start.best, cells: area });
  }
  areas.sort((a, b) => b.cells.length - a.cells.length);
  const sites: Site[] = [];
  const has = new Set<number>();
  for (const area of areas) {
    if (has.has(area.camera) && area.cells.length < MIN_SITE) continue;
    has.add(area.camera);
    // Start from the Voronoi split of compact pieces of the area: score 2 m.p - |m|^2.
    for (const [mu, mv] of pieces(area.cells.map((c) => norm(c.x, c.z)), Math.min(MAX_PIECES, Math.ceil(area.cells.length / PIECE_CELLS)))) {
      sites.push({ camera: area.camera, w: [2 * mu, 2 * mv, -(mu * mu + mv * mv)] });
    }
  }
  return sites;
}

export interface ZoneAsk {
  /** A hand-drawn camera floor (rooms.ts cameraFloor), which picks the camera where several would do. */
  readonly prefer?: CameraFloor;
  readonly gap?: number;
}

/** How her walks through a room and her standing anywhere in it look. */
export interface Walked {
  readonly walks: readonly Walk[];
  /** Undefined where she cannot get to. */
  readonly stand: (at: Point) => Step | undefined;
  /** Spots she has to be in view at: where a door puts her, and where a camera has lost her before (hiding-spots.ts). */
  readonly watched: readonly Step[];
}

export interface RoomZones extends Zones {
  readonly layout: Layout;
  /** Cells where the camera she can end up with does not show her well, with the camera. */
  readonly misses: readonly { x: number; z: number; camera: number }[];
  /** This layout with its borders moved, and patches added, to where walking the room loses her least. */
  readonly moved: (walked: Walked) => Layout;
}

/** What a frame of a walk that loses her counts against a cell of floor that does, as shares of each. */
const WALK_WORTH = 2;
/** What a camera that shows her poorly costs a cell, against one that loses her. */
const POORLY = 0.3;
/** How much more of the floor may lose her for the walks' sake, and how hard more than that is priced. */
const FLOOR_SPARE = 0.003;
const FLOOR_PRICE = 10;
/** What losing her at a spot she has to be in view at costs, against all of the floor. */
const WATCHED_PRICE = 0.02;
/** The share of its fitted floor each camera keeps, and what losing more than that costs against all of the floor: a view nothing cuts to is a view nobody sees. */
const KEEPS = 0.35;
const VIEW_PRICE = 3;
const NUDGE_ROUNDS = 2500;
/** Patches tried where walking the room still loses her, and what each has to save to stay. */
const PATCHES_TRIED = 16;
const PATCH_ROUNDS = 500;
const PATCH_WORTH = 0.002;

/** No camera on screen yet, so a trigger is any camera's. */
const NONE = -1;

/** A layout under trial; its gap is the room's. */
type Tried = Omit<Layout, 'gap'>;

/** The room's trigger quads. */
export function roomZones(scene: FloorScene, depths: readonly (Float32Array | undefined)[], { prefer, gap: gapUnits = GAP }: ZoneAsk = {}): RoomZones {
  const { s, norm } = frameOf(scene);
  const grid = cellsOf(scene, depths, prefer);
  const sites = sitesOf(scene, grid, norm);
  const gap = gapUnits / s;

  // Fit: a perceptron that wants each cell's top site to be a camera that
  // shows her, GAP / 2 clear of the border with every site that does not.
  const cells = grid.cells.map((c) => ({ ...c, uv: norm(c.x, c.z) }));
  const missed = () => {
    // Each site's borders with the other cameras' sites, as unit-normal lines: side() without the work.
    const lines = sites.map((k) =>
      sites.filter((j) => j.camera !== k.camera).map((j) => {
        const g = Math.hypot(k.w[0] - j.w[0], k.w[1] - j.w[1]) || 1e-9;
        return [(k.w[0] - j.w[0]) / g, (k.w[1] - j.w[1]) / g, (k.w[2] - j.w[2]) / g] as const;
      }),
    );
    return cells.filter((c) => sites.some((k, i) => !c.ok[k.camera] && lines[i]!.every((l) => l[0] * c.uv[0] + l[1] * c.uv[1] + l[2] >= -gap / 2)));
  };
  const fit = () => {
    let bestW = sites.map((k) => [...k.w] as Site['w']);
    let bestMiss = missed().length;
    for (let epoch = 0; epoch < 150 && bestMiss > 0; epoch++) {
      const rate = 0.05 / (1 + epoch / 20);
      for (const c of cells) {
        const [u, v] = c.uv;
        let t: Site | undefined;
        for (const k of sites) if (c.ok[k.camera] && (!t || score(k, u, v) > score(t, u, v))) t = k;
        if (!t) continue;
        for (const k of sites) {
          if (c.ok[k.camera] || side(t, k, u, v) >= gap) continue;
          t.w[0] += rate * u; t.w[1] += rate * v; t.w[2] += rate;
          k.w[0] -= rate * u; k.w[1] -= rate * v; k.w[2] -= rate;
        }
      }
      const miss = missed().length;
      if (miss < bestMiss) [bestMiss, bestW] = [miss, sites.map((k) => [...k.w] as Site['w'])];
    }
    sites.forEach((k, i) => (k.w = bestW[i]!));
  };
  fit();
  // One straight-edged area a camera can be too few: where she is still
  // lost, give the camera that shows that spot best an area of its own there,
  // and fit again. Each one is a quad or two more; one that does not help
  // is taken back out.
  let kept = { sites: copy(sites), lost: missed().length };
  for (let added = 0; added < MAX_ADDED && kept.lost > cells.length * ENOUGH; added++) {
    const cluster = biggestCluster(missed());
    sites.push(splitOff(sites, mostWanted(cluster), cluster, cells));
    fit();
    const lost = missed().length;
    if (lost < kept.lost) kept = { sites: copy(sites), lost };
    else sites.splice(0, sites.length, ...copy(kept.sites));
  }

  // Fewer pieces, fewer quads: drop each piece the fit does as well without.
  for (let i = sites.length - 1; i >= 0; i--) {
    const k = sites[i]!;
    if (sites.filter((j) => j.camera === k.camera).length < 2) continue;
    sites.splice(i, 1);
    fit();
    const lost = missed().length;
    if (lost <= kept.lost + cells.length * PRUNE_COST) kept = { sites: copy(sites), lost: Math.min(lost, kept.lost) };
    else sites.splice(0, sites.length, ...copy(kept.sites));
  }

  const moved = ({ walks, stand, watched }: Walked): Layout => {
    const floor = cells.flatMap((c) => {
      const step = stand([c.x, c.z]);
      if (!step) return [];
      const { bad, loses } = step;
      const pain = loses.map((_, cam) => (c.fixed ? Number(cam !== c.best) : loses[cam] ? 1 : c.ok[cam] ? 0 : POORLY));
      return [{ ...c, at: step.at, best: c.fixed ? c.best : bad.indexOf(Math.min(...bad)), pain }];
    });
    const spots = watched.map(({ at, bad }) => {
      const best = Math.min(...bad);
      return { at, uv: norm(...at), pain: bad.map((b) => Number(b >= IN_VIEW && best < IN_VIEW)) };
    });
    const placed = new Map<Pick<Step, 'at'>, readonly [number, number]>([...walks.flatMap((w) => w.out).map((step) => [step, norm(...step.at)] as const), ...floor.map((c) => [c, c.uv] as const)]);
    const cutBy = ({ sites, patches }: Tried): Cut => {
      const trigger = triggersOf(sites, gap / 2);
      const rings = patches.map((p) => ({ ...p, ring: grown(p.area, gapUnits) }));
      return (camera, step) => {
        for (const p of rings) if (holdsPoint(p.ring, step.at)) return holdsPoint(p.area, step.at) ? p.camera : camera;
        const [u, v] = placed.get(step) ?? norm(...step.at);
        return trigger(camera, u, v) ?? camera;
      };
    };
    const painOf = ({ sites, patches }: Tried) => {
      const worst = worstHeld(sites, gap / 2);
      const rings = patches.map((p) => ({ ...p, ring: grown(p.area, gapUnits) }));
      return (c: Pick<(typeof floor)[number], 'at' | 'pain'> & { uv: readonly [number, number] }) => {
        const on = rings.find((p) => holdsPoint(p.ring, c.at));
        const own = on ? c.pain[on.camera]! : 0;
        return on && holdsPoint(on.area, c.at) ? own : Math.max(own, worst(c.pain, ...c.uv));
      };
    };
    const lostFloor = (tried: Tried) => {
      const pain = painOf(tried);
      let sum = 0;
      for (const c of floor) sum += pain(c);
      return sum / floor.length;
    };
    /** Each camera's share of the floor: the cells whose trigger is its own. */
    const shares = (tried: Tried) => {
      const cut = cutBy(tried);
      const cells = scene.cameras.map(() => 0);
      for (const c of floor) {
        const camera = cut(NONE, c);
        if (camera !== NONE) cells[camera]!++;
      }
      return cells.map((n) => n / floor.length);
    };
    const fair = shares({ sites, patches: [] }).map((n) => n * KEEPS);
    const spare = lostFloor({ sites, patches: [] }) + FLOOR_SPARE;
    const cost = (tried: Tried) => {
      const share = lostFloor(tried);
      const pain = painOf(tried);
      const hidden = spots.reduce((n, c) => n + pain(c), 0);
      const shut = shares(tried).reduce((n, own, camera) => n + Math.max(0, fair[camera]! - own), 0);
      return share + Math.max(0, share - spare) * FLOOR_PRICE + hidden * WATCHED_PRICE + shut * VIEW_PRICE + WALK_WORTH * tollOf(walkToll(cutBy(tried), walks));
    };
    const lostSpots = (tried: Tried) => {
      const pain = painOf(tried);
      const spots: { x: number; z: number; best: number }[] = floor.filter((c) => pain(c) === 1);
      walkToll(cutBy(tried), walks, ({ at: [x, z], bad }) => spots.push({ x, z, best: bad.indexOf(Math.min(...bad)) }));
      return spots;
    };
    const nudge = nudged(sites, NUDGE_ROUNDS, (tried) => cost({ sites: tried, patches: [] }));
    let now: { layout: Tried; cost: number } = { layout: { sites: nudge.sites, patches: [] }, cost: nudge.cost };
    const hopeless = new Set<string>();
    const name = (c: { x: number; z: number }) => `${c.x},${c.z}`;
    for (let round = 0; round < PATCHES_TRIED; round++) {
      const cluster = biggestCluster(lostSpots(now.layout).filter((c) => !hopeless.has(name(c))));
      if (!cluster.length) break;
      const { sites: under, patches } = now.layout;
      const start = { camera: mostWanted(cluster), area: boxOf(cluster, CELL / 2) };
      const tried = fitted(start, patches, 2 * gapUnits, PATCH_ROUNDS, (p) => cost({ sites: under, patches: [...patches, p] }));
      if (tried.cost <= now.cost - PATCH_WORTH) now = { layout: { sites: under, patches: [...patches, tried.patch] }, cost: tried.cost };
      else for (const c of cluster) hopeless.add(name(c));
    }
    const { patches } = now.layout;
    if (!patches.length) return { gap: gapUnits, ...now.layout };
    return { gap: gapUnits, patches, sites: nudged(now.layout.sites, NUDGE_ROUNDS, (tried) => cost({ sites: tried, patches })).sites };
  };

  // What she gets: from any camera, the ones she can still be on at a cell
  // are those whose trigger she last crossed and has not left the hold of.
  const misses = cells.flatMap((c) => {
    const k = sites.find((k) => !c.ok[k.camera] && holds(sites, k, c.uv[0], c.uv[1], gap / 2));
    return k ? [{ x: c.x, z: c.z, camera: k.camera }] : [];
  });
  const layout: Layout = { gap: gapUnits, sites, patches: [] };
  return { ...drawn(scene, layout), layout, misses, moved };
}
