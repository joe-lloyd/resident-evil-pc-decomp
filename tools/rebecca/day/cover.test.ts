// node --test tools/rebecca/day/cover.test.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildMasks, FRAME_H, FRAME_W, type MaskSprite } from '../masks.ts';
import { occluders, standableIn } from '../occluders.ts';
import { roomZones } from './camera-zones.ts';
import { cameraDepths, project, type FloorScene, type Rect } from './floors.ts';
import { coveredFloor } from './room.ts';
import { dayRooms } from './rooms.ts';

type Scene = FloorScene & { voids?: Rect[]; doors?: { arrive: { x: number; z: number } }[] };

/** The depth the game sorts each masked pixel at: of the sprites over it, the one cut for its depth (masks.ts). */
function sortDepths(mask: Float32Array, sprites: readonly MaskSprite[]): Float32Array {
  const out = new Float32Array(mask.length).fill(Infinity);
  for (const s of sprites) {
    for (let y = s.y; y < s.y + s.h; y++) {
      for (let x = s.x; x < s.x + s.w; x++) {
        const i = y * FRAME_W + x;
        const z = mask[i]!;
        if (Number.isFinite(z) && Math.abs(s.depth * 16 - z) < Math.abs(out[i]! - z)) out[i] = s.depth * 16;
      }
    }
  }
  return out;
}

/** A surface this much nearer or farther than a body is plainly in front of it or behind it. */
const CLEAR = 280;
/** Points down a body from boot to hair, three across; she shows wrong when three or more of them do. */
const HEIGHTS = [190, 550, 900, 1300, 1650, 1920, 2200, 2460, 2600];
const SHOWS = 3;

/**
 * Someone standing at (x, z), as the camera draws them: the points of the
 * body drawn though scenery stands in front of them, and the points a mask
 * is drawn over though nothing stands in front.
 */
function drawnWrong(cam: Scene['cameras'][number], surfaces: Float32Array, masks: Float32Array, x: number, z: number): { through: number; cut: number } {
  let through = 0;
  let cut = 0;
  for (const y of HEIGHTS) {
    const p = project(cam, [x, -y, z]);
    if (!p) continue;
    for (const side of [-1, 0, 1]) {
      const u = Math.floor(p.x + (side * (y > 2300 ? 118 : 185) * cam.fov) / p.z);
      const v = Math.floor(p.y);
      if (u < 0 || u >= FRAME_W || v < 0 || v >= FRAME_H) continue;
      const i = v * FRAME_W + u;
      const masked = masks[i]! < p.z;
      if (surfaces[i]! < p.z - CLEAR && !masked) through++;
      if (surfaces[i]! > p.z + CLEAR && masked) cut++;
    }
  }
  return { through, cut };
}

const dayDir = fileURLToPath(new URL('./', import.meta.url));
const blank = { width: FRAME_W, height: FRAME_H, rgb: new Uint8Array(FRAME_W * FRAME_H * 3) };

/** A room's views as the room build reads them (room.ts buildDayRoom), every surface for the cuts. */
function roomViews(slug: string) {
  const spec = dayRooms.find((r) => r.slug === slug)!;
  const renders = `${dayDir}${slug}/renders/`;
  const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as Scene;
  const surfaces = cameraDepths(renders, room.cameras, 'zall');
  const zones = roomZones({ ...room, walls: [...room.walls, ...(room.voids ?? [])] }, surfaces, spec.cameraHints, spec.cameraGap);
  const standable = standableIn(room);
  const cells: [x: number, z: number][] = [];
  for (let z = room.bounds.z0 + 85; z < room.bounds.z1; z += 340) {
    for (let x = room.bounds.x0 + 85; x < room.bounds.x1; x += 340) if (standable(x, z)) cells.push([x, z]);
  }
  /** How one view draws someone standing at (x, z), with the masks the room build cuts for it. */
  const view = (camera: number) => {
    const cam = room.cameras[camera]!;
    const covered = coveredFloor(spec, zones, camera);
    const mask = occluders(cam, surfaces[camera]!, [room.bounds], (x, z) => standable(x, z) && covered(x, z));
    const sorted = sortDepths(mask, buildMasks(blank, mask).sprites);
    return (x: number, z: number) => drawnWrong(cam, surfaces[camera]!, sorted, x, z);
  };
  return { cells, zones, view };
}

const read = new Map<string, ReturnType<typeof roomViews>>();
/** Reading a room is slow, so each is read once. */
function viewsOf(slug: string) {
  if (!read.has(slug)) read.set(slug, roomViews(slug));
  return read.get(slug)!;
}

const rendered = (slug: string, camera: number) => existsSync(`${dayDir}${slug}/renders/room.json`) && existsSync(`${dayDir}${slug}/renders/cam${camera}.zall.png`);
const spots = (cells: readonly (readonly [number, number])[]) => cells.map(([x, z]) => `${x},${z}`);

test('from the plank walk the mill wall hides whoever is inside the sawmill, and nobody in front of it', { skip: !rendered('sawmill', 6) && 'needs the private room renders' }, () => {
  const { cells, view } = viewsOf('sawmill');
  // The mill's east wall is at x 23800; the plank walk runs east of it to the pond gate.
  const inside = (x: number) => x < 23800;
  for (const camera of [6, 7]) {
    const wrong = view(camera);
    const through = cells.filter(([x, z]) => inside(x) && wrong(x, z).through >= SHOWS);
    const cut = cells.filter(([x, z]) => wrong(x, z).cut >= SHOWS);
    assert.deepEqual(spots(through), [], `view ${camera} draws someone inside the mill over the scenery in front of them`);
    assert.deepEqual(spots(cut), [], `view ${camera} draws scenery over someone standing in front of it`);
  }
});

/** He shifts this far from his spot, at most, before he comes for her. */
const NEARBY = 680;
const around = (x: number, z: number): Rect => ({ x0: x - NEARBY, z0: z - NEARBY, x1: x + NEARBY, z1: z + NEARBY });

/**
 * Views that look across at an enemy on floor they do not hold, with scenery
 * in front of him: the room, the view, where room.c puts him, and the floor
 * he keeps to while she stands elsewhere. The dogs run from the first frame.
 */
const ACROSS: readonly (readonly [slug: string, camera: number, x: number, z: number, keeps: Rect])[] = [
  ['mess', 0, 5800, 13280, around(5800, 13280)],
  ['sawmill', 2, 16000, 19740, { x0: 14400, z0: 18100, x1: 16680, z1: 20420 }],
  ['sawmill', 4, 9200, 5460, { x0: 7600, z0: 4780, x1: 9880, z1: 6500 }],
  ['sawmill', 4, 18040, 5460, { x0: 15400, z0: 4780, x1: 18720, z1: 6800 }],
  ['sawmill', 5, 9200, 5460, { x0: 7600, z0: 4780, x1: 9880, z1: 6500 }],
  ['tower-stairs', 1, 5007, 8407, around(5007, 8407)],
  ['tower-top', 2, 14810, 6990, around(14810, 6990)],
  ['estate-wall', 6, 27900, 18465, around(27900, 18465)],
  ['quarry', 2, 15320, 2740, { x0: 10600, z0: 2300, x1: 24500, z1: 8900 }],
  ['kennels', 0, 6480, 16000, { x0: 5500, z0: 14900, x1: 9700, z1: 17200 }],
  ['logging-road', 1, 18040, 8180, { x0: 6000, z0: 7900, x1: 31500, z1: 11000 }],
];

test('an enemy on floor a view does not hold is behind the scenery in front of him, where the room puts him and where he keeps to', { skip: !ACROSS.every(([slug, camera]) => rendered(slug, camera)) && 'needs the private room renders' }, () => {
  for (const [slug, camera, x, z, keeps] of ACROSS) {
    const script = readFileSync(`${dayDir}${slug}/room.c`, 'utf8');
    assert.match(script, new RegExp(`enemy\\((?:[^,)]+,){10} ${x}, 0, ${z},`), `${slug}: no enemy starts at ${x}, ${z}`);
    const { cells, zones, view } = viewsOf(slug);
    const wrong = view(camera);
    const his = cells.filter(([cx, cz]) => cx >= keeps.x0 && cx <= keeps.x1 && cz >= keeps.z0 && cz <= keeps.z1);
    const held = cells.filter(([cx, cz]) => zones.holds(camera, cx, cz));
    assert.ok(his.length > 0 && held.length > 0, `${slug} view ${camera} has floor of his and floor of her own`);
    assert.equal(wrong(x, z).through, 0, `${slug} view ${camera} draws him over the scenery in front of him`);
    assert.deepEqual(spots(his.filter(([cx, cz]) => wrong(cx, cz).through >= SHOWS)), [], `${slug} view ${camera} draws him over the scenery once he moves`);
    assert.deepEqual(spots(held.filter(([cx, cz]) => wrong(cx, cz).cut >= SHOWS)), [], `${slug} view ${camera} draws scenery over her on its own floor`);
  }
});
