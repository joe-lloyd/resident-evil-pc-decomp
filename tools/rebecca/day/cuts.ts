// The camera switch zones each room is built with: camera-zones.ts's fit,
// walked, and a trigger of its own for each door that needs one. Working them
// out takes up to two minutes a room, so each room keeps its own in
// renders/cuts.json with a fingerprint of what they came from: the scene's
// record, its doors and zones, the depth of its pictures and the code that
// fits them. Where the fingerprint differs they are worked out again.
//
//   node tools/rebecca/day/cuts.ts [--write] [slug ...]
//
// Prints how each room's cameras do on the walks through it and over its
// floor. --write keeps the zones of the rooms whose fingerprint differs; it is
// heavy, so send it out with foreman and bring renders/cuts.json back.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellsOf, roomZones, type CameraFloor } from './camera-zones.ts';
import { cameraDepths, LOST, type FloorScene } from './floors.ts';
import { HIDING_SPOTS } from './hiding-spots.ts';
import { drawn, rectQuad, type Layout, type Zones } from './layout.ts';
import { grown } from './patches.ts';
import { inQuad, type Point, type Quad } from './quads.ts';
import { stepAt, tollOf, walksThrough, walkToll, type Cut, type Step, type Toll } from './room-walks.ts';
import { dayRooms } from './rooms.ts';
import { reachableFloor, readScript, type RoomJson, type Script } from './walkable.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

/** What a room asks of its cameras (room.ts DayRoom). */
export interface CameraSpec {
  readonly slug: string;
  readonly cameraFloor: CameraFloor | 'auto';
  readonly cameraDepth?: 'depth' | 'zall';
  readonly cameraHints?: CameraFloor;
  readonly cameraGap?: number;
  /** 'floor' leaves the zones as they fit the floor, not moved for the walks. */
  readonly cameraFit?: 'walks' | 'floor';
}

/**
 * A quad that cuts from the first camera alone, where a door puts her down in
 * the gap between two others: a room loads on its first camera and only a
 * trigger takes it off, so there it would stay on a view without her.
 */
export interface Arrival {
  readonly camera: number;
  readonly quad: Quad;
}

export interface Cuts extends Zones {
  readonly arrivals: readonly Arrival[];
}

interface Kept extends Layout {
  readonly from: string;
  readonly pictures: string;
  readonly arrivals: readonly Arrival[];
}

type Scene = RoomJson & FloorScene;

/** What check_camera_switch does each frame (Room.cpp): the first trigger of the live camera's group she stands in cuts to its camera. */
export function cutOf({ zones, arrivals }: Pick<Cuts, 'zones' | 'arrivals'>): Cut {
  return (camera, { at: [x, z] }) => {
    const to = zones.findIndex((quads, c) => c !== camera && quads.some((q) => inQuad(q, x, z)));
    if (to >= 0) return to;
    return (camera === 0 ? arrivals.find((a) => inQuad(a.quad, x, z))?.camera : undefined) ?? camera;
  };
}

/** How far each side of where a door puts her an arrival's trigger reaches. */
const LANDING = 300;

/** A trigger for each arrival the first camera would keep and lose her at. */
function arrivalsIn(z: Zones, starts: readonly Step[]): Arrival[] {
  const cut = cutOf({ ...z, arrivals: [] });
  return starts.flatMap((start): Arrival[] => {
    const [x, y] = start.at;
    if (cut(0, start) !== 0 || start.bad[0]! <= LOST) return [];
    const showing = start.bad.flatMap((b, c) => (c !== 0 && b <= LOST && z.holds(c, x, y) ? [c] : []));
    const camera = showing.sort((a, b) => start.bad[a]! - start.bad[b]!)[0];
    return camera === undefined ? [] : [{ camera, quad: rectQuad(grown({ x0: x, z0: y, x1: x, z1: y }, LANDING)) }];
  });
}

function withArrivals(z: Zones, arrivals: readonly Arrival[]): Cuts {
  const landing = (x: number, y: number) => arrivals.some((a) => inQuad(a.quad, x, y));
  return { zones: z.zones, arrivals, holds: (cam, x, y) => z.holds(cam, x, y) && !(cam === 0 && landing(x, y)) };
}

/** How a room's cameras do: what its walks cost, and the share of the floor she can reach that loses her for nothing. */
interface Report {
  readonly toll: Toll;
  readonly lostFloor: number;
}

/** Walks that lose her on no more than this share of their frames, over floor that does on no more than that, leave the room's fit as it is. */
const WELL = 0.01;
const doesWell = (r: Report) => tollOf(r.toll) <= WELL && r.lostFloor <= WELL;

const hidingIn = (slug: string) => HIDING_SPOTS[slug] ?? [];

function walkedRoom(spec: CameraSpec, room: Scene, renders: string, script: Script) {
  const surfaces = cameraDepths(renders, room.cameras, 'zall');
  const reach = reachableFloor(room, script);
  const stand = (at: Point) => (reach(...at) ? stepAt(room, surfaces, at) : undefined);
  const walks = walksThrough(room, script, surfaces);
  const floor = cellsOf(room, surfaces).cells.flatMap((c) => stand([c.x, c.z]) ?? []);
  const report = (z: Cuts): Report => ({
    toll: walkToll(cutOf(z), walks),
    lostFloor: floor.filter(({ at, loses }) => loses.some((lost, cam) => lost && z.holds(cam, ...at))).length / Math.max(1, floor.length),
  });
  const starts = script.arrivals.map((a) => stepAt(room, surfaces, [a.x, a.z]));
  const watched = [...starts, ...hidingIn(spec.slug).map((at) => stepAt(room, surfaces, at))];
  return { walks, stand, starts, watched, report };
}

function worked(spec: CameraSpec, room: Scene, renders: string, script: Script): Layout & { arrivals: Arrival[] } {
  const { walks, stand, starts, watched, report } = walkedRoom(spec, room, renders, script);
  const prefer = spec.cameraFloor === 'auto' ? spec.cameraHints : spec.cameraFloor;
  const fit = roomZones(room, cameraDepths(renders, room.cameras, spec.cameraDepth), { prefer, gap: spec.cameraGap });
  const arrivals = arrivalsIn(fit, starts);
  if (spec.cameraFit === 'floor' || doesWell(report(withArrivals(fit, arrivals)))) return { ...fit.layout, arrivals };
  const layout = fit.moved({ walks, stand, watched });
  return { ...layout, arrivals: arrivalsIn(drawn(room, layout), starts) };
}

const sha = (parts: readonly (string | Uint8Array)[]) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex').slice(0, 16);
const CODE = ['camera-zones.ts', 'cuts.ts', 'floors.ts', 'layout.ts', 'patches.ts', 'quads.ts', 'room-walks.ts', 'sites.ts'];
const code = sha(CODE.map((f) => readFileSync(path.join(here, f))));

function fingerprint(spec: CameraSpec, room: Scene, script: Script): string {
  const { cameras, bounds, walls, exits, exit } = room;
  const asked = [spec.cameraFloor, spec.cameraDepth, spec.cameraHints, spec.cameraGap, spec.cameraFit, hidingIn(spec.slug)];
  const places = [script.arrivals.map((a) => [a.x, a.z]), script.zones.map((z) => z.zone)];
  return sha([code, JSON.stringify([cameras, bounds, walls, exits, exit, asked, places])]);
}

/** The depth pictures' own fingerprint; undefined without them (they are private), when what a room kept has to do. */
function picturesOf(room: Scene, renders: string): string | undefined {
  const files = room.cameras.flatMap((_, i) => ['zall', 'depth'].map((kind) => path.join(renders, `cam${i}.${kind}.png`))).filter((f) => existsSync(f));
  return files.length ? sha(files.map((f) => readFileSync(f))) : undefined;
}

/** The kept zones as JSON, a site, a patch or an arrival to a line. */
const oneARow = (kept: Kept) => `${JSON.stringify(kept, undefined, 1).replace(/\n {3,}/g, ' ').replace(/\n {2}(?=[\]}])/g, ' ')}\n`;

/** What the room at `renders` kept, unless it came from something else than is there now. */
export function keptCuts(spec: CameraSpec, room: Scene, renders: string, script = readScript(spec.slug)): Kept | undefined {
  const file = path.join(renders, 'cuts.json');
  if (!existsSync(file)) return undefined;
  const kept = JSON.parse(readFileSync(file, 'utf8')) as Kept;
  const pictures = picturesOf(room, renders) ?? kept.pictures;
  return kept.from === fingerprint(spec, room, script) && kept.pictures === pictures ? kept : undefined;
}

/** A room's zones: `room` is its record with the voids among its walls, `renders` where its pictures are. */
export function specZones(spec: CameraSpec, room: Scene, renders: string): Cuts {
  const script = readScript(spec.slug);
  const kept = keptCuts(spec, room, renders, script);
  if (!kept) console.warn(`${spec.slug}: working its camera zones out again, which is slow; day/cuts.ts --write keeps them`);
  const { arrivals, ...layout } = kept ?? worked(spec, room, renders, script);
  return withArrivals(drawn(room, layout), arrivals);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const want = args.filter((a) => a !== '--write');
  for (const spec of dayRooms.filter((r) => !want.length || want.includes(r.slug))) {
    const renders = path.join(here, spec.slug, 'renders');
    const json = JSON.parse(readFileSync(path.join(renders, 'room.json'), 'utf8')) as Scene;
    const room = { ...json, walls: [...json.walls, ...(json.voids ?? [])] };
    const script = readScript(spec.slug);
    if (args.includes('--write') && !keptCuts(spec, room, renders, script)) {
      const { gap, sites, patches, arrivals } = worked(spec, room, renders, script);
      const kept: Kept = { from: fingerprint(spec, room, script), pictures: picturesOf(room, renders) ?? '', gap, sites, patches, arrivals };
      writeFileSync(path.join(renders, 'cuts.json'), oneARow(kept));
    }
    const cuts = specZones(spec, room, renders);
    const { toll, lostFloor } = walkedRoom(spec, room, renders, script).report(cuts);
    const share = (n: number) => `${(100 * n).toFixed(1).padStart(5)}%`;
    console.log(`${spec.slug.padEnd(14)} walks lose her ${share(toll.lost / Math.max(1, toll.steps))}  flashes ${String(toll.flashes).padStart(3)}  floor loses her ${share(lostFloor)}  quads ${cuts.zones.map((q) => q.length).join('/')}`);
  }
}
