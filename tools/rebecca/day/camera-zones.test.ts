// node --test tools/rebecca/day/camera-zones.test.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { badness, cameraDepths, type FloorScene, type Rect } from './floors.ts';
import { GAP, inQuad, quadsOf, roomZones, type Quad } from './camera-zones.ts';
import { dayRooms } from './rooms.ts';

// A long room, a camera at each end looking in: each shows the half nearest it.
const scene: FloorScene = {
  cameras: [
    { from: [-9000, -5000, 4000], to: [5000, -1200, 4000], fov: 200 },
    { from: [29000, -5000, 4000], to: [15000, -1200, 4000], fov: 200 },
  ],
  walls: [],
  bounds: { x0: 0, z0: 0, x1: 20000, z1: 8000 },
};

/** What check_camera_switch does each frame (Room.cpp): the first trigger of the live camera's group she stands in cuts to its camera. */
function walk(zones: readonly (readonly Quad[])[], camera: number, path: readonly [number, number][]): number[] {
  const seen: number[] = [];
  for (const [x, z] of path) {
    const to = zones.findIndex((quads, c) => c !== camera && quads.some((q) => inQuad(q, x, z)));
    if (to >= 0) camera = to;
    seen.push(camera);
  }
  return seen;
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
  const { zones } = roomZones(booth, [], floor === 'auto' ? undefined : floor);
  const door: [number, number] = [5185, 4930];
  const phone: [number, number] = [6250, 4590];
  const box: [number, number] = [5143, 3396];
  assert.deepEqual(walk(zones, 0, [door, phone, box, phone]), [1, 1, 0, 1]);
});

test('a step back and forth at the border does not flip the camera', () => {
  const { zones } = roomZones(scene, [undefined, undefined]);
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

/**
 * Spots where the tagged props are clear but a wall, cliff, tank or trunk hid
 * her from the camera that used to hold there, and spots no camera showed her
 * on until a view was added for them (seen.ts, camera-search.ts).
 */
const HIDING_SPOTS: readonly (readonly [slug: string, points: readonly (readonly [number, number])[]])[] = [
  ['platform', [[18335, 3915], [24710, 3875], [26135, 8940], [25500, 6000], [24500, 10000]]],
  ['depot', [[4900, 6900], [8295, 11025], [12945, 11025], [15615, 8065], [13940, 9690]]],
  ['logging-road', [[4675, 12665], [17425, 16745], [7055, 10115], [28475, 17255]]],
  ['mess', [[9775, 4845]]],
  ['sawmill', [[19465, 9775], [20315, 12155], [6500, 9840]]],
  ['tower-foot', [[15385, 15215], [30175, 11305], [6545, 9265], [30005, 13345]]],
  ['tower-stairs', [[6262, 9832], [11532, 8472], [9492, 5922]]],
  ['tower-top', [[9265, 5525], [5525, 9435], [15045, 10285]]],
  ['quarry', [[14025, 7735], [20315, 11305], [14025, 4335]]],
  ['mine-entrance', [[19380, 4845]]],
  ['summit-trail', [[3315, 13005], [14365, 13175], [10625, 3825], [28985, 14195]]],
  ['mast', [[20655, 11815], [16575, 11985], [19465, 5185], [22865, 21675]]],
  ['lower-yard', [[18020, 4845], [13770, 11305]]],
  ['crash', [[26095, 9775], [13005, 9775]]],
  ['estate-wall', [[26095, 21420]]],
  ['kennels', [[9095, 16065], [8925, 18785], [7565, 21165], [7395, 13005], [24565, 17255]]],
  ['yard', [[20995, 14365], [4335, 14195], [7990, 18090], [7650, 18600], [7990, 19110]]],
  ['road', [[28645, 9775]]],
  ['east-path', [[26775, 7395], [5355, 11815]]],
  ['den', [[7905, 15555], [23375, 9265]]],
  ['camp-yard', [[10795, 25075], [11815, 16405]]],
  ['pond', [[6715, 3995], [9860, 6460]]],
  ['crawl', [[3740, 8840], [12155, 7225], [12155, 5695]]],
  ['cellar', [[14705, 5865], [9605, 3655]]],
];

for (const [slug, points] of HIDING_SPOTS) {
  const renders = fileURLToPath(new URL(`./${slug}/renders/`, import.meta.url));
  const spec = dayRooms.find((r) => r.slug === slug)!;
  const room = JSON.parse(readFileSync(renders + 'room.json', 'utf8')) as FloorScene & { voids?: Rect[] };
  const assets = room.cameras.every((_, i) => existsSync(renders + `cam${i}.zall.png`));
  test(`${slug} keeps the player in view where the scenery can hide her`, { skip: !assets && 'needs the private room renders' }, () => {
    const scene = { ...room, walls: [...room.walls, ...(room.voids ?? [])] };
    const depths = cameraDepths(renders, scene.cameras, spec.cameraDepth);
    // Every surface, whatever the room's cuts were chosen from: that is what hides her in the game.
    const surfaces = cameraDepths(renders, scene.cameras, 'zall');
    const { holds } = roomZones(scene, depths, spec.cameraFloor === 'auto' ? spec.cameraHints : spec.cameraFloor);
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
        assert.ok(badness(scene, cam, x, z, surfaces[cam]) < 1.5, `view ${cam} loses her at ${x},${z}`);
      }
    }
    // The close view of the head saw still has floor of its own, along the far side of the carriage.
    if (slug === 'sawmill') assert.ok(holds(4, 6500, 9840), 'nothing cuts to the close view of the head saw');
  });
}
