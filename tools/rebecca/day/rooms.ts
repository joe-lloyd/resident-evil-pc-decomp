// The rooms of Rebecca's day, in the order she reaches them. Each room's
// scene, renders, script and messages are in its folder under day/; room.ts
// builds it. Room ids come from the free slots in stages 2 to 4 (Stage3 to
// Stage5 files); docs/REBECCA_DAY.md has the plan.
import { supplyModels } from './supplies.ts';
import { MAP_MODEL, mapModels } from '../maps/pickups.ts';
import type { CameraFloor } from './camera-zones.ts';
import type { DayRoom, Hour } from './room.ts';

/**
 * The mountain trail from the ridge down to the ranger station, early
 * morning. Its walkable strip and cameras are the ones the trail has always
 * had, and so is the cut between them at Z 8000.
 */
export const trail: DayRoom = {
  slug: 'trail',
  stage: 2,
  room: 0x12,
  donor: 'Stage3/ROOM3000.RDT',
  // Low sun from the east through the trunks; sky; the mist's grey.
  ambient: [1050, 1000, 980],
  lights: [
    { x: 30000, y: -6000, z: 6000, rgb: [85, 72, 55], radius: 40000 },
    { x: 3500, y: -8000, z: 8000, rgb: [45, 50, 62], radius: 30000 },
    { x: 3500, y: -2000, z: 15000, rgb: [30, 32, 34], radius: 12000 },
  ],
  cameraFloor: [
    { x0: 0, z0: 0, x1: 9000, z1: 8000 }, // camera 0: the top half, from behind the top
    { x0: 0, z0: 8000, x1: 9000, z1: 22000 }, // camera 1: the lower half, from beyond the foot
  ],
};

/** The ridge: the clearing on the mountain top where the game opens, at dawn. */
export const ridge: DayRoom = {
  slug: 'ridge',
  stage: 2,
  room: 0x13,
  donor: 'Stage3/ROOM3000.RDT',
  // Dawn: a cool sky over a low warm sun.
  ambient: [1100, 1000, 1050],
  lights: [
    { x: 7000, y: -8000, z: 4000, rgb: [80, 62, 52], radius: 12000 },
    { x: 7000, y: -7000, z: 9000, rgb: [70, 58, 54], radius: 12000 },
    { x: 7000, y: -9000, z: 6500, rgb: [40, 42, 55], radius: 16000 },
  ],
  cameraFloor: 'auto',
};

/** Where a new game stands: on the ridge, near the edge, facing out over the valley (+Z is angle 0xC00). */
export const dayStart = { stage: ridge.stage, room: ridge.room, x: 7000, z: 8800, angle: 0xc00 } as const;

/** The ranger's lookout, inside: the log cabin by the yard, in the morning (game units = metres * 1700). */
export const lookout: DayRoom = {
  slug: 'lookout',
  stage: 2,
  room: 0x14,
  donor: 'Stage3/ROOM3000.RDT',
  // Indoors in the morning: the oil lamp, sun through the broken east window, a dim fill.
  ambient: [900, 850, 800],
  lights: [
    { x: 8075, y: -1615, z: 6494, rgb: [120, 80, 45], radius: 9000 },
    { x: 11730, y: -2550, z: 5100, rgb: [80, 74, 64], radius: 10000 },
    { x: 7650, y: -3570, z: 7140, rgb: [45, 46, 52], radius: 14000 },
  ],
  cameraFloor: 'auto',
  itemModels: [
    { from: 'Stage3/ROOM3090.RDT', index: 0 }, // F-Aid Spray
    { from: 'Stage1/ROOM1130.RDT', index: 0 }, // Small Key, as the shed key
    { from: 'Stage3/ROOM30E0.RDT', index: 2 }, // Ink Ribbon, by the typewriter
    MAP_MODEL, // the Trail Map, on the desk (maps/pickups.ts)
  ],
};

/**
 * The ranger station's yard, outside the lookout: the cabin, the shed, the
 * truck and its winch, and the pine down across the trail (game units =
 * metres * 1700).
 */
export const yard: DayRoom = {
  slug: 'yard',
  stage: 2,
  room: 0x15,
  donor: 'Stage3/ROOM3000.RDT',
  // Morning sun from the south-east, sky from above, the hazard lights' glow.
  ambient: [1150, 1100, 1050],
  lights: [
    { x: 37400, y: -15300, z: 27200, rgb: [95, 85, 70], radius: 40000 },
    { x: 17000, y: -17000, z: 11900, rgb: [55, 62, 75], radius: 40000 },
    { x: 19550, y: -1700, z: 18360, rgb: [60, 35, 10], radius: 5100 },
  ],
  cameraFloor: 'auto',
  // Rocking back and forth on the border of views 0 and 4, her shorter
  // backward steps drift her about 500 units: the default 400 let it flip.
  cameraGap: 600,
  // The low view from the west edge is for the corner behind the truck. Left
  // to the fit, it takes the shed path as well, where the truck hides her.
  // The pocket south of the shed is camera 2's: camera 5 is behind the shed
  // there and cannot see her. Pinning it moves the fit's other borders, so
  // camera 4's new view keeps its patch north of the lookout by a pin too.
  cameraHints: [
    [],
    [],
    { x0: 7200, x1: 8800, z0: 17000, z1: 20740 },
    // At the crank she must see the whole pull. Camera 4 cuts off the pine.
    { x0: 18400, x1: 21700, z0: 16300, z1: 20400, fixed: true },
    { x0: 9700, x1: 14200, z0: 6300, z1: 8800 },
    { x0: 3400, x1: 9000, z0: 14500, z1: 20740 },
  ],
  itemModels: [{ own: 'cutters' }], // the bolt cutters (items/models.py)
};

/** The ranger's tool shed, off the yard: the winch's crank on the bench (game units = metres * 1700). */
export const shed: DayRoom = {
  slug: 'shed',
  stage: 2,
  room: 0x16,
  donor: 'Stage3/ROOM3000.RDT',
  // A bare bulb and daylight through the boards.
  ambient: [850, 800, 750],
  lights: [
    { x: 3910, y: -2550, z: 3570, rgb: [110, 85, 55], radius: 6000 },
    { x: 4250, y: -2380, z: 5440, rgb: [60, 58, 52], radius: 6000 },
    { x: 3910, y: -2720, z: 3570, rgb: [30, 32, 38], radius: 9000 },
  ],
  cameraFloor: 'auto',
  itemModels: [
    { from: 'Stage3/ROOM30A0.RDT', index: 1 }, // Hex Crank, as the winch's crank
    { own: 'jerrycan' }, // the jerrycan (items/models.py)
    { own: 'fuses' }, // the fuses (items/models.py)
  ],
};

/** The ravine bridge below the station: a plank footbridge over a gorge, adders in the grass (game units = metres * 1700). */
export const bridge: DayRoom = {
  slug: 'bridge',
  stage: 2,
  room: 0x17,
  donor: 'Stage3/ROOM3000.RDT',
  // Mid-morning: the sun high over the gorge, the sky, light off the far cliff.
  ambient: [1200, 1150, 1100],
  lights: [
    { x: 20400, y: -20400, z: 5100, rgb: [95, 88, 72], radius: 60000 },
    { x: 10200, y: -17000, z: 20400, rgb: [55, 62, 78], radius: 60000 },
    { x: 10200, y: 5100, z: 20400, rgb: [30, 34, 34], radius: 30000 },
  ],
  cameraFloor: 'auto',
};

/**
 * The rooms built with blender/kit.py, by their place in tools/rebecca/plan/day.ts:
 * slug (the place id), stage from 0, room id, the hour, and whether it is indoors.
 * The ids are the free slots: Stage3 0x18-0x1F, Stage4 and Stage5 above their
 * last room, Stage2's 4-byte stub files (0x13-0x1C) and its free 0x1D-0x1F,
 * Stage1's two stubs (0x10, 0x19) and free 0x1D-0x1F, and in Stage5 0x09, a
 * lab room the engine never special-cases. Stages 6 and 7 are left alone:
 * the engine takes them for the mansion (stage mod 5). In her mode her
 * files stand in for the game's (src/system/AssetPath.cpp).
 */
const KIT_ROOMS: readonly (readonly [slug: string, stage: number, room: number, hour: Hour, inside: boolean])[] = [
  // Act 1: the gondola station.
  ['platform', 2, 0x18, 'morning', false],
  ['booth', 2, 0x19, 'morning', true],
  // Act 2, north: the woods and the logging camp, at noon under cloud.
  ['woods', 2, 0x1a, 'noon', false],
  ['den', 2, 0x1b, 'noon', false],
  ['logging-road', 2, 0x1c, 'noon', false],
  ['camp-gate', 2, 0x1d, 'noon', false],
  ['camp-yard', 2, 0x1e, 'noon', false],
  ['bunkhouse', 2, 0x1f, 'noon', true],
  ['office', 3, 0x12, 'noon', true],
  ['mess', 3, 0x13, 'noon', true],
  ['depot', 3, 0x14, 'noon', false],
  ['workshop', 3, 0x15, 'noon', true],
  ['sawmill', 3, 0x16, 'noon', true],
  ['pond', 3, 0x17, 'noon', false],
  ['flume', 3, 0x18, 'noon', false],
  // Act 2, west: the forestry road, the generator and the tower, in the afternoon.
  ['road', 3, 0x19, 'afternoon', false],
  ['washout', 3, 0x1a, 'afternoon', false],
  ['generator', 3, 0x1b, 'afternoon', true],
  ['tower-foot', 3, 0x1c, 'afternoon', false],
  ['tower-stairs', 3, 0x1d, 'afternoon', false],
  ['tower-top', 3, 0x1e, 'afternoon', false],
  ['switch', 3, 0x1f, 'afternoon', true],
  // Act 2, east: the cottage, the quarry and the mine; the summit above.
  ['line-track', 4, 0x16, 'afternoon', false],
  ['east-path', 4, 0x17, 'afternoon', false],
  ['cottage', 4, 0x18, 'afternoon', true],
  ['quarry', 4, 0x19, 'afternoon', false],
  ['quarry-office', 4, 0x1a, 'afternoon', true],
  ['mine-entrance', 4, 0x1b, 'afternoon', false],
  ['tunnel', 4, 0x1c, 'afternoon', true],
  ['mine-office', 4, 0x1d, 'afternoon', true],
  ['junction', 4, 0x1e, 'afternoon', true],
  ['gallery', 4, 0x1f, 'afternoon', true],
  ['mine-lift', 4, 0x09, 'afternoon', true],
  ['summit-trail', 1, 0x13, 'afternoon', false],
  ['weather', 1, 0x14, 'afternoon', true],
  ['mast', 1, 0x15, 'afternoon', false],
  // Act 3: down the mountain at dusk.
  ['car', 1, 0x16, 'dusk', true],
  ['pylon', 1, 0x17, 'dusk', false],
  ['valley-path', 1, 0x18, 'dusk', false],
  ['lower-yard', 1, 0x19, 'dusk', false],
  ['lower-station', 1, 0x1a, 'dusk', true],
  ['crash', 1, 0x1b, 'dusk', false],
  ['creek', 1, 0x1c, 'dusk', false],
  ['lodge', 1, 0x1d, 'dusk', true],
  ['estate-wall', 1, 0x1e, 'dusk', false],
  ['kennels', 1, 0x1f, 'night', false],
  // Act 4: the mansion at night.
  ['back-garden', 0, 0x10, 'night', false],
  ['garden-shed', 0, 0x19, 'night', true],
  ['cellar', 0, 0x1d, 'night', true],
  ['wine', 0, 0x1e, 'night', true],
  ['crawl', 0, 0x1f, 'night', true],
];

/**
 * Rooms whose cuts are chosen from every surface the render saw, not the
 * tagged props alone: walls, cliffs, tanks and trunks hide her there even
 * when the tagged props are clear. Each one is a room where the cuts this
 * gives lose her on less of the floor she can reach than the tagged depth did.
 */
const SURFACE_DEPTH_ROOMS: ReadonlySet<string> = new Set([
  'platform', 'depot',
  'logging-road', 'mess', 'sawmill', 'pond', 'flume',
  'tower-foot', 'tower-stairs', 'tower-top',
  'quarry', 'mine-entrance', 'summit-trail', 'mast',
  'lower-yard', 'crash', 'estate-wall', 'kennels', 'cellar', 'crawl',
]);

/** Rooms seen through a cage: the depth of the bars counts as hiding her, though she shows between them. */
const THROUGH_BARS: ReadonlySet<string> = new Set(['mine-lift']);

/** Areas a camera is given by hand, by room (camera-zones.ts CameraFloor). */
const CAMERA_HINTS: Readonly<Record<string, CameraFloor>> = {
  // The run from the pylon path to the lower station's door stays in the
  // long view from the north-west: the corner view cut in and out for 30 frames.
  'lower-yard': [{ x0: 24000, x1: 31280, z0: 9500, z1: 13500 }],
  // Entering along the fence, cut to the end of the tank before she turns
  // behind it. The gap is too narrow for the smoothed floor grid to keep.
  depot: [
    [], [],
    { x0: 4500, x1: 6500, z0: 8100, z1: 11560, fixed: true },
    [],
    { x0: 6500, x1: 8850, z0: 10200, z1: 11560, fixed: true },
  ],
  // The strip between the helicopter's tail and the burnt trees belongs to the
  // view from the south-east: the trunk with the cowl panel round it stands
  // in the view up the swath there. The burnt path out belongs to the view
  // into it, the one that shows her where it goes: left to the fit, the view
  // back at the helicopter takes all of it.
  crash: [
    [], [], [], [],
    { x0: 22400, x1: 26520, z0: 3400, z1: 10300, fixed: true },
    [],
    { x0: 26000, x1: 32300, z0: 11900, z1: 16660, fixed: true },
    [], [],
  ],
  // The close view of the head saw keeps the walk along the far side of the
  // carriage, where it shows her whole. Left to the fit, the corner views
  // take that floor and the close view is never cut to.
  sawmill: [
    [], [], [], [],
    { x0: 4500, x1: 10000, z0: 9500, z1: 11500, fixed: true },
    [], [], [],
  ],
  // The close view of the third run now holds the handler and the run's
  // floor. With the empty corner beyond the last run as well, what stands
  // in front of its floor is more than one mask texture takes (masks.ts),
  // so the corner goes to the view from over the yews.
  kennels: [
    [], [],
    [
      { x0: 3400, x1: 6200, z0: 18300, z1: 23800, fixed: true },
      // The yard before the last run's gate, where the high view over the
      // hoist shows her only at the edge of its frame.
      { x0: 7050, x1: 11000, z0: 17000, z1: 20500, fixed: true },
    ],
    [], [], [], [],
    // Inside the last run, look down from the hoist before the roof hides her.
    { x0: 6200, x1: 8900, z0: 20500, z1: 22000, fixed: true },
  ],
  // The north catwalk east of the corner belongs to the view along it from
  // past the north-west corner. Left to the fit, the view inside the cab
  // takes it, and sees her there only through the glass.
  'tower-top': [[], [], [], { x0: 7000, x1: 15810, z0: 4590, z1: 6290 }, [], []],
  // On the summit east of the mast's foot, the view from the ridge's south
  // end shows her. With the new low views the fit gave that floor to the
  // view from the trail in, which loses her there.
  mast: [[], [], [], { x0: 15500, x1: 17700, z0: 11000, z1: 13000, fixed: true }],
  // The north leg, up to the ladder, belongs to the view up it from the corner.
  crawl: [[], [], { x0: 10880, x1: 13600, z0: 1700, z1: 7480, fixed: true }],
};

/** The sawmill's floor inside its walls; the plank walk to the pond is east of it. */
const MILL_FLOOR = { x0: 1700, z0: 4420, x1: 23800, z1: 20740 } as const;

/** Half the side of the square of floor a view covers around a spot where an enemy waits. */
const WAITING = 500;

/** The floor an enemy waits on at (x, z), where room.c puts him, until she draws him off it. */
const waiting = (x: number, z: number) => ({ x0: x - WAITING, z0: z - WAITING, x1: x + WAITING, z1: z + WAITING });
const BEHIND_SAW = { x0: 7400, z0: 4960, x1: 9700, z1: 6600 } as const;

/** Floor a camera's masks also cover for whoever else stands there, by room and camera (room.ts coveredFloor). */
const CAMERA_COVER: Readonly<Record<string, DayRoom['cameraCover']>> = {
  // Each of these views looks across at an enemy waiting on floor it does not
  // hold, behind scenery it would otherwise not mask: the faller past the
  // mess tables, the buckers and the rigger among the mill's machines, the
  // crows on the tower and at the estate wall.
  mess: { 0: [waiting(5800, 13280)] },
  'tower-stairs': { 1: [waiting(5007, 8407)] },
  'tower-top': { 2: [waiting(14810, 6990)] },
  'estate-wall': { 6: [waiting(27900, 18465)] },
  // The dogs do not wait: each is running as she comes in. The quarry's
  // crosses the floor behind the concrete blocks before he reaches her.
  quarry: { 2: [{ x0: 10400, z0: 1700, x1: 24800, z1: 9000 }] },
  // The kennels' third starts in his run, behind its fence posts and doghouse
  // as the view from inside the back gate sees them. The other runs as well
  // are more than that view's masks hold without cutting her (masks.ts).
  kennels: { 0: [{ x0: 5300, z0: 14500, x1: 9900, z1: 17500 }] },
  // The faller starts on the road north of the log truck and walks round it
  // to her. The view along the truck holds her south of it and looks across
  // the load at that road, and past the cab at its east end.
  'logging-road': {
    1: [
      { x0: 2100, z0: 7480, x1: 31900, z1: 11400 },
      { x0: 24300, z0: 11400, x1: 31900, z1: 18000 },
    ],
  },
  sawmill: {
    2: [{ x0: 14200, z0: 17900, x1: 16500, z1: 20240 }],
    4: [BEHIND_SAW, { x0: 15200, z0: 4960, x1: 18540, z1: 6900 }],
    5: [BEHIND_SAW],
    // The two views from the plank walk look back at the mill's east wall. They
    // hold her outside it, so left alone they mask none of it, and the buckers
    // and the rigger inside are drawn over the wall.
    6: [MILL_FLOOR],
    7: [MILL_FLOOR],
  },
};

export const kitRooms: readonly DayRoom[] = KIT_ROOMS.map(([slug, stage, room, hour, inside]) => ({
  slug,
  stage,
  room,
  donor: 'Stage3/ROOM3000.RDT',
  hour,
  inside,
  cameraDepth: SURFACE_DEPTH_ROOMS.has(slug) ? 'zall' : 'depth',
  cameraHints: CAMERA_HINTS[slug],
  cameraFit: THROUGH_BARS.has(slug) ? 'floor' : 'walks',
  cameraCover: CAMERA_COVER[slug],
  // Coming back from the phone, cut to the north wall before she can open the box.
  cameraFloor: slug === 'booth' ? [
    [
      { x0: 1700, x1: 3700, z0: 1700, z1: 6120 },
      { x0: 3700, x1: 5550, z0: 1700, z1: 3600, fixed: true },
    ],
    [
      { x0: 5550, x1: 7140, z0: 1700, z1: 3600 },
      { x0: 3700, x1: 7140, z0: 3600, z1: 6120 },
    ],
  ] : 'auto',
  // The supplies', then the room's map's (maps/pickups.ts).
  itemModels: [...supplyModels(slug), ...mapModels(slug)],
}));

export const dayRooms: readonly DayRoom[] = [ridge, trail, lookout, yard, shed, bridge, ...kitRooms];

/**
 * The walks between outdoor rooms, by number: a door whose door type is the
 * walk (0x30) plays walk number its first door byte gives (PathWalk.cpp).
 */
export const walks: readonly string[] = ['walk-forest', 'walk-gate', 'walk-mill'];
