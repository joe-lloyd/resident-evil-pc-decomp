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

const renders = fileURLToPath(new URL('./sawmill/renders/', import.meta.url));
const spec = dayRooms.find((r) => r.slug === 'sawmill')!;
const assets = existsSync(renders + 'room.json') && existsSync(renders + 'cam6.zall.png');

test('from the plank walk the mill wall hides whoever is inside the sawmill, and nobody in front of it', { skip: !assets && 'needs the private room renders' }, () => {
  const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as Scene;
  const surfaces = cameraDepths(renders, room.cameras, 'zall');
  const zones = roomZones({ ...room, walls: [...room.walls, ...(room.voids ?? [])] }, surfaces, spec.cameraHints);
  const standable = standableIn(room);
  const blank = { width: FRAME_W, height: FRAME_H, rgb: new Uint8Array(FRAME_W * FRAME_H * 3) };
  // The mill's east wall is at x 23800; the plank walk runs east of it to the pond gate.
  const inside = (x: number) => x < 23800;
  for (const camera of [6, 7]) {
    const cam = room.cameras[camera]!;
    const covered = coveredFloor(spec, zones, camera);
    const mask = occluders(cam, surfaces[camera]!, [room.bounds], (x, z) => standable(x, z) && covered(x, z));
    const sorted = sortDepths(mask, buildMasks(blank, mask).sprites);
    const through: string[] = [];
    const cut: string[] = [];
    for (let z = room.bounds.z0 + 85; z < room.bounds.z1; z += 340) {
      for (let x = room.bounds.x0 + 85; x < room.bounds.x1; x += 340) {
        if (!standable(x, z)) continue;
        const wrong = drawnWrong(cam, surfaces[camera]!, sorted, x, z);
        if (inside(x) && wrong.through >= SHOWS) through.push(`${x},${z}`);
        if (wrong.cut >= SHOWS) cut.push(`${x},${z}`);
      }
    }
    assert.deepEqual(through, [], `view ${camera} draws someone inside the mill over the scenery in front of them`);
    assert.deepEqual(cut, [], `view ${camera} draws scenery over someone standing in front of it`);
  }
});
