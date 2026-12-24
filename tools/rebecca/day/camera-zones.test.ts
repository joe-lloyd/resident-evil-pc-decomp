// node --test tools/rebecca/day/camera-zones.test.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { badness, cameraDepths, type FloorScene, type Rect } from './floors.ts';
import { GAP, roomZones } from './camera-zones.ts';
import { cutOf, keptCuts, specZones, type Cuts } from './cuts.ts';
import type { Zones } from './layout.ts';
import { HIDING_SPOTS, IN_VIEW } from './hiding-spots.ts';
import { around } from './patches.ts';
import { inQuad, quadsOf, type Quad } from './quads.ts';
import { nextCamera } from './room-walks.ts';
import { dayRooms } from './rooms.ts';
import type { RoomJson } from './walkable.ts';

// A long room, a camera at each end looking in: each shows the half nearest it.
const scene: FloorScene = {
  cameras: [
    { from: [-9000, -5000, 4000], to: [5000, -1200, 4000], fov: 200 },
    { from: [29000, -5000, 4000], to: [15000, -1200, 4000], fov: 200 },
  ],
  walls: [],
  bounds: { x0: 0, z0: 0, x1: 20000, z1: 8000 },
};

/** The camera on screen at each point of a path walked with `camera` live. */
function walk(cuts: Zones & Partial<Cuts>, camera: number, path: readonly (readonly [number, number])[]): number[] {
  const cut = cutOf({ arrivals: [], ...cuts });
  return path.map((at, i) => (camera = nextCamera(cut, camera, { at }, i ? { at: path[i - 1]!, frames: 1 } : undefined)));
}

test('quads come out clockwise with Z up, the way the engine tests them', () => {
  const [q] = quadsOf([[0, 0], [1000, 0], [1000, 1000], [0, 1000]]);
  assert.ok(q);
  assert.ok(inQuad(q, 500, 500));
  assert.ok(!inQuad(q, 1500, 500));
  // A triangle is a quad with its last corner repeated, and the test still holds.
  const [t] = quadsOf([[0, 0], [1000, 0], [0, 1000]]);
  assert.ok(t && inQuad(t, 200, 200) && !inQuad(t, 800, 800));
});

test('a two-camera room gets one quad a camera, each showing her', () => {
  const z = roomZones(scene, [undefined, undefined]);
  assert.deepEqual(z.zones.map((q) => q.length), [1, 1]);
  assert.equal(z.misses.length, 0);
});

test('the booth cuts from the phone to the box before she can open it', () => {
  const booth = JSON.parse(readFileSync(new URL('./booth/renders/room.json', import.meta.url), 'utf8')) as FloorScene;
  const floor = dayRooms.find((r) => r.slug === 'booth')!.cameraFloor;
  const zones = roomZones(booth, [], { prefer: floor === 'auto' ? undefined : floor });
  const door: [number, number] = [5185, 4930];
  const phone: [number, number] = [6250, 4590];
  const box: [number, number] = [5143, 3396];
  assert.deepEqual(walk(zones, 0, [door, phone, box, phone]), [1, 1, 0, 1]);
});

test('a step back and forth at the border does not flip the camera', () => {
  const zones = roomZones(scene, [undefined, undefined]);
  // Walk east from camera 0's end until the camera cuts, then sway either side of that spot.
  const east: [number, number][] = [];
  for (let x = 1000; x <= 19000; x += 50) east.push([x, 4000]);
  const seen = walk(zones, 0, east);
  const cut = east[seen.indexOf(1)]![0];
  const sway: [number, number][] = [];
  for (let k = 0; k < 20; k++) sway.push([cut - 150, 4000], [cut + 150, 4000]);
  const swayed = walk(zones, 1, sway);
  assert.ok(swayed.every((c) => c === 1), `flipped while swaying 150 either side of the cut at x ${cut}`);
  // Going back, the cut to camera 0 comes GAP or more before the cut that brought her here.
  const west = [...east].reverse();
  const back = walk(zones, 1, west);
  const cutBack = west[back.indexOf(0)]![0];
  assert.ok(cut - cutBack >= GAP - 50, `the two cuts are ${cut - cutBack} apart`);
});

test('a rectangle cut out of an area leaves the rest of it, and an area it misses alone', () => {
  const area = [[0, 0], [0, 1000], [1000, 1000], [1000, 0]] as const;
  const covers = (pieces: readonly Quad[], x: number, z: number) => pieces.some((q) => inQuad(q, x, z));
  const pieces = around(area, { x0: 400, z0: 400, x1: 600, z1: 600 }).flatMap(quadsOf);
  assert.deepEqual([[500, 500], [100, 500], [900, 500], [500, 100], [500, 900]].map(([x, z]) => covers(pieces, x!, z!)), [false, true, true, true, true]);
  assert.equal(around(area, { x0: 2000, z0: 0, x1: 3000, z1: 1000 }).length, 1);
});

test('every room keeps the zones its scene, its doors and the fitter give today (day/cuts.ts --write)', () => {
  const stale = dayRooms.filter((spec) => {
    const renders = fileURLToPath(new URL(`./${spec.slug}/renders/`, import.meta.url));
    const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as RoomJson & FloorScene;
    return !keptCuts(spec, { ...room, walls: [...room.walls, ...(room.voids ?? [])] }, renders);
  });
  assert.deepEqual(stale.map((r) => r.slug), []);
});

test('every trigger corner is a whole number of game units, as a room file holds them', () => {
  const corners = dayRooms.flatMap((spec) => {
    const renders = fileURLToPath(new URL(`./${spec.slug}/renders/`, import.meta.url));
    const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as RoomJson & FloorScene;
    const { zones, arrivals } = specZones(spec, { ...room, walls: [...room.walls, ...(room.voids ?? [])] }, renders);
    return [...zones.flat(), ...arrivals.map((a) => a.quad)].flat(2);
  });
  assert.deepEqual(corners.filter((n) => !Number.isInteger(n)), []);
});

/** The path a frame at a time: the points are seven frames apart. */
const framesOf = (path: readonly (readonly [number, number])[]) =>
  path.flatMap(([x, z], i): [number, number][] => {
    const [fx, fz] = path[i - 1] ?? [x, z];
    return i ? Array.from({ length: 7 }, (_, k): [number, number] => [fx + ((x - fx) * (k + 1)) / 7, fz + ((z - fz) * (k + 1)) / 7]) : [[x, z]];
  });

/** Where she was, seven frames apart, when the cameras lost her in the film of 23 December 2026, and the camera on screen as each run began. */
const FILMED: readonly (readonly [slug: string, what: string, camera: number, path: readonly (readonly [number, number])[]])[] = [
  ['quarry', 'between the granite blocks', 5, [[11227, 13852], [11596, 13400], [11946, 12971], [12296, 12542], [12665, 12090], [13077, 11674], [13480, 11290], [13756, 11266], [14340, 11299], [14894, 11335], [15448, 11360], [16032, 11337], [16616, 11341], [17166, 11409], [17696, 11582], [18276, 11643], [18860, 11686], [19414, 11695], [19968, 11746], [20552, 11755], [21130, 11856], [21648, 12060], [22166, 12264], [22712, 12479]]],
  ['tower-foot', 'to the locked door and the keys', 2, [[13465, 13330], [13039, 13425], [12485, 13430], [11901, 13430], [11317, 13430], [10763, 13430], [10256, 13430], [10076, 13221], [9918, 12797], [9943, 12183], [9943, 12183]]],
  ['lower-station', 'in from the yard', 0, [[3230, 5270], [3230, 5270], [3760, 5270], [4291, 5270]]],
  ['lower-yard', 'to the station door', 0, [[20920, 12471], [22379, 12441], [23842, 12351], [24807, 12284], [25436, 12243], [26841, 11853], [28266, 11538], [29666, 11118], [30702, 10808], [31067, 10758]]],
  ['sawmill', 'past the board stack to the pond door', 0, [[13737, 15462], [14027, 15438], [14606, 15369], [15160, 15352], [15714, 15335], [16298, 15317], [16882, 15299], [17436, 15282], [17990, 15265], [18574, 15247], [19158, 15229], [19712, 15212]]],
  ['bunkhouse', 'beside the bunk', 0, [[14542, 5633]]],
];

/** A view worse than this has her head hidden or off the screen (floors.ts badness); up to it, a block may hide her legs. */
const HEADLESS = 2.5;
/** Frames she may be out of sight before a cut to a better view: a quarter of a second. */
const BLINK = 7;

for (const [slug, what, camera, path] of FILMED) {
  const renders = fileURLToPath(new URL(`./${slug}/renders/`, import.meta.url));
  const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as RoomJson & FloorScene;
  const assets = room.cameras.every((_, i) => existsSync(renders + `cam${i}.zall.png`));
  test(`${slug}: the camera keeps her in view ${what}`, { skip: !assets && 'needs the private room renders' }, () => {
    const scene = { ...room, walls: [...room.walls, ...(room.voids ?? [])] };
    const surfaces = cameraDepths(renders, scene.cameras, 'zall');
    const steps = framesOf(path);
    const live = walk(specZones(dayRooms.find((r) => r.slug === slug)!, scene, renders), camera, steps);
    let hidden = 0;
    const lost = steps.filter(([x, z], i) => {
      hidden = badness(scene, live[i]!, x, z, surfaces[live[i]!]) > HEADLESS ? hidden + 1 : 0;
      return hidden > BLINK;
    });
    assert.deepEqual(lost, []);
  });
}

for (const [slug, points] of Object.entries(HIDING_SPOTS)) {
  const renders = fileURLToPath(new URL(`./${slug}/renders/`, import.meta.url));
  const spec = dayRooms.find((r) => r.slug === slug)!;
  const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as FloorScene & { voids?: Rect[] };
  const assets = room.cameras.every((_, i) => existsSync(renders + `cam${i}.zall.png`));
  test(`${slug} keeps the player in view where the scenery can hide her`, { skip: !assets && 'needs the private room renders' }, () => {
    const scene = { ...room, walls: [...room.walls, ...(room.voids ?? [])] };
    const surfaces = cameraDepths(renders, scene.cameras, 'zall');
    const { holds } = specZones(spec, scene, renders);
    // Trace the turn from the drums into the narrow lane behind the tank.
    const samples: (readonly [number, number])[] = [...points];
    if (slug === 'depot') {
      for (let z = 8400; z <= 10800; z += 100) samples.push([5350, z]);
      for (let x = 5450; x <= 8200; x += 100) samples.push([x, 10750]);
    }
    for (const [x, z] of samples) {
      // In a switch gap either neighbour can be live, depending on the approach.
      const views = scene.cameras.map((_, i) => i).filter((i) => holds(i, x, z));
      assert.ok(views.length, `no view at ${x},${z}`);
      for (const cam of views) {
        assert.ok(badness(scene, cam, x, z, surfaces[cam]) < IN_VIEW, `view ${cam} loses her at ${x},${z}`);
      }
    }
    // The close view of the head saw still has floor of its own, along the far side of the carriage.
    if (slug === 'sawmill') assert.ok(holds(4, 6500, 9840), 'nothing cuts to the close view of the head saw');
  });
}
