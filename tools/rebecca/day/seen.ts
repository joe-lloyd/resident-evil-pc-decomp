// Can the player see her wherever she can walk? For each cell of the floor she
// can reach from a door (walkable.ts reachableFloor), every camera the room's
// switch zones can leave on screen there (camera-zones.ts holds) is scored
// against every surface it draws (floors.ts badness on cam<N>.zall.png).
//
//   node tools/rebecca/day/seen.ts [--map] [--renders <dir>] [slug ...]
//
// A cell is shown well when each camera that can be on screen there shows
// her; cut badly when one of them does not but another camera of the room
// would; and unseen when no camera of the room shows her. --map draws each
// room, X across and Z down, one character for three cells: the camera's
// digit, '!' cut badly, '#' unseen. --renders reads one room's room.json and
// renders from <dir> (render.ts --preview writes them to /tmp/reb-preview/<slug>).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roomZones } from './camera-zones.ts';
import { badness, cameraDepths, type FloorScene } from './floors.ts';
import { dayRooms } from './rooms.ts';
import { CELL, reachableFloor, readScript, type RoomJson } from './walkable.ts';

/** Worse than this, she is not properly seen: off screen, hidden, or a speck (floors.ts badness). */
export const LOST = 2;

export type Shown = 'well' | 'cut-badly' | 'unseen';

export interface Spot {
  readonly x: number;
  readonly z: number;
  readonly shown: Shown;
  /** The camera that shows her here: one the zones leave on screen, or for a lost cell the room's best. */
  readonly camera: number;
}

export interface Seen {
  readonly slug: string;
  readonly cameras: number;
  readonly spots: readonly Spot[];
}

const here = path.dirname(fileURLToPath(import.meta.url));

function spotAt(scene: FloorScene, depths: readonly (Float32Array | undefined)[], held: readonly number[], at: { x: number; z: number }): Spot {
  const bad = scene.cameras.map((_, c) => badness(scene, c, at.x, at.z, depths[c]));
  const worst = held.reduce((w, c) => (bad[c]! > bad[w]! ? c : w), held[0] ?? 0);
  const best = bad.indexOf(Math.min(...bad));
  if (held.length && bad[worst]! <= LOST) return { ...at, shown: 'well', camera: held[0]! };
  return { ...at, shown: bad[best]! <= LOST ? 'cut-badly' : 'unseen', camera: best };
}

/** Every cell of the floor she can reach in `slug`, `step` apart, and how the room's cameras show her there. */
export function seenFloor(slug: string, renders = path.join(here, slug, 'renders'), step = CELL): Seen {
  const spec = dayRooms.find((r) => r.slug === slug);
  if (!spec) throw new Error(`no day room ${slug}`);
  const json = JSON.parse(readFileSync(path.join(renders, 'room.json'), 'utf8')) as RoomJson & FloorScene;
  const scene: FloorScene = { ...json, walls: [...json.walls, ...(json.voids ?? [])] };
  const zall = cameraDepths(renders, scene.cameras, 'zall');
  const zones = roomZones(scene, cameraDepths(renders, scene.cameras, spec.cameraDepth), spec.cameraFloor === 'auto' ? spec.cameraHints : spec.cameraFloor);
  const reach = reachableFloor(json, readScript(slug));
  const spots: Spot[] = [];
  const b = json.bounds;
  for (let z = b.z0 + step / 2; z < b.z1; z += step) {
    for (let x = b.x0 + step / 2; x < b.x1; x += step) {
      if (!reach(x, z)) continue;
      const held = scene.cameras.map((_, c) => c).filter((c) => zones.holds(c, x, z));
      spots.push(spotAt(scene, zall, held, { x, z }));
    }
  }
  return { slug, cameras: scene.cameras.length, spots };
}

const MARK: Record<Exclude<Shown, 'well'>, string> = { 'cut-badly': '!', unseen: '#' };

function drawMap(seen: Seen, step: number): string {
  const xs = [...new Set(seen.spots.map((s) => s.x))].sort((a, b) => a - b);
  const zs = [...new Set(seen.spots.map((s) => s.z))].sort((a, b) => a - b);
  const at = new Map(seen.spots.map((s) => [`${s.x},${s.z}`, s]));
  const rows: string[] = [];
  for (let z = zs[0]!; z <= zs.at(-1)!; z += step) {
    let row = '';
    for (let x = xs[0]!; x <= xs.at(-1)!; x += step) {
      const s = at.get(`${x},${z}`);
      row += s ? (s.shown === 'well' ? String(s.camera) : MARK[s.shown]) : ' ';
    }
    rows.push(row);
  }
  return `${seen.slug}: x ${xs[0]}..${xs.at(-1)} across, z ${zs[0]}..${zs.at(-1)} down, ${step} units a character\n${rows.join('\n')}`;
}

function summary(seen: Seen): string {
  const n = seen.spots.length;
  const pct = (shown: Shown) => {
    const k = seen.spots.filter((s) => s.shown === shown).length;
    return `${String(k).padStart(5)} (${((100 * k) / Math.max(1, n)).toFixed(1).padStart(4)}%)`;
  };
  return `${seen.slug.padEnd(14)} cameras ${String(seen.cameras).padStart(2)}  cells ${String(n).padStart(6)}  cut badly ${pct('cut-badly')}  unseen ${pct('unseen')}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const map = args.includes('--map');
  const at = args.indexOf('--renders');
  const renders = at >= 0 ? args[at + 1] : undefined;
  const slugs = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  for (const spec of dayRooms.filter((r) => !slugs.length || slugs.includes(r.slug))) {
    const seen = seenFloor(spec.slug, renders);
    if (map) console.log(drawMap({ ...seen, spots: seen.spots.filter((s) => Math.round((s.x - seen.spots[0]!.x) / CELL) % 3 === 0 && Math.round((s.z - seen.spots[0]!.z) / CELL) % 3 === 0) }, CELL * 3));
    console.log(summary(seen));
  }
}
