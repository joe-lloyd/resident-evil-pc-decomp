// Write the scripts and messages of the rooms built with blender/kit.py from
// what their scenes record (renders/room.json: doors, things to check, any
// explicitly allowed entry thought). A door from A to B lands her where B's door
// back to A says to arrive; the hand-written rooms give their arrivals in
// BUILT_ARRIVALS. A door to a room not rendered yet is left out.
//
//   node tools/rebecca/day/scripts.ts
//
// Writes day/<slug>/room.c and room.msg.txt for every kit room. Edit the
// scene, not these files.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayRooms } from './rooms.ts';
import type { DayRoom } from './room.ts';
import { BOOKS, DOCUMENTS, ITEM_FLAG_BASE } from '../files/documents.ts';
import { FOES, foeLines, KILL_FLAGS, type Floor, type When } from './foes.ts';
import { SUPPLIES, supplyFlags, supplyLines, supplyModels } from './supplies.ts';
import { mapIn, mapLines, mapModels } from '../maps/pickups.ts';
import { KEY_ITEM_FLAGS, KEY_ITEMS, keyItemLines, keyItemModels, sameModel, type ItemSpot } from '../items/items.ts';
import { EVENT_FLAGS, EVENTS, eventsIn, giveModels, GIVE_FLAGS, itemModelSlots, keyItem, MARK_FLAGS } from './events.ts';
import { day } from '../plan/day.ts';
import { CUES } from '../plan/music.ts';
import { musicSwitches, musicTable, type StateWrite } from '../music/table.ts';
import { compileScene, type Compiled, type Cutscene, type RoomContext } from './cutscene.ts';
import { CUT_FLAGS, scenesIn } from './cutscenes.ts';
import { reachableFloor, walkableBy, type RoomJson } from './walkable.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Standalone entry thoughts need a named story reason. None are allowed. */
export const ENTRY_THOUGHT_ALLOWLIST: Readonly<Record<string, string>> = {};


type Zone = { x0: number; z0: number; x1: number; z1: number };
type Arrive = { x: number; z: number; angle: number };
interface KitDoor {
  to: string;
  zone: Zone;
  arrive: Arrive;
  /** False when the scene asks for a door that opens, such as stairs between two outdoor rooms. */
  walk?: boolean;
  /** False when a walk between outdoor rooms goes through a gate she opens with the action button. */
  touch?: boolean;
}
interface KitJson {
  doors?: KitDoor[];
  checks?: { zone: Zone; text: string }[];
  /** A save room's typewriter and item box, and where the box's lid goes (kit.Room.save_room). */
  saves?: { typewriter: Zone; box: Zone; lid: { x: number; y: number; z: number; angle: number } } | null;
  entry?: string | null;
  bounds: Zone;
  walls: Floor['walls'];
  voids?: Zone[];
  items?: ItemSpot[];
  spots?: { step: string; zone: Zone }[];
}

/**
 * Where she arrives in `slug`: `at` as the scene gave it, or, where the
 * room's walls (with the floor probe's, blender reb.py) hold that spot, the
 * nearest spot they leave her, clear of the room's doors: a door that put
 * her inside a wall left her stuck there, or pushed her through it.
 */
export function onFloor(slug: string, at: Arrive): Arrive {
  const file = path.join(here, slug, 'renders', 'room.json');
  if (!existsSync(file)) return at;
  const json = JSON.parse(readFileSync(file, 'utf8')) as RoomJson;
  const can = walkableBy(json);
  if (can(at.x, at.z)) return at;
  const zones = (json.doors ?? []).map((d) => d.zone);
  const clear = (x: number, z: number) => can(x, z) && !zones.some((r) => x > r.x0 - 400 && x < r.x1 + 400 && z > r.z0 - 400 && z < r.z1 + 400);
  for (let r = 85; r <= 1700; r += 85) {
    let best: Arrive | undefined;
    for (let k = 0; k < 32; k++) {
      const x = Math.round(at.x + r * Math.cos((k / 32) * 2 * Math.PI));
      const z = Math.round(at.z + r * Math.sin((k / 32) * 2 * Math.PI));
      if (clear(x, z) && !best) best = { x, z, angle: at.angle };
    }
    if (best) return best;
  }
  throw new Error(`${slug}: no floor within 1.7 m of the arrival at (${at.x}, ${at.z})`);
}

/** Where she stands in a hand-written room on arriving from a kit room, by that room's slug. */
const BUILT_ARRIVALS: Record<string, Record<string, Arrive>> = {
  // The yard (x 2-18 m, y 2-12.2 m): in from the forestry road at the west
  // edge, facing east; in from the woods at the north-east, where the drag
  // marks go into the trees, facing west. Both in the open: the old spots
  // were inside the room's collision, and she arrived stuck there.
  yard: {
    road: { x: 6120, z: 16600, angle: 0 },
    woods: { x: 28560, z: 10200, angle: 2048 },
  },
  // The bridge: on its far bank (y 15-18 m) from the gondola station, facing
  // back over the bridge; on its near bank from the flume's ride down.
  bridge: {
    platform: { x: 10200, z: 27710, angle: 1024 },
    flume: { x: 14450, z: 6800, angle: 3072 },
  },
};

/** Rooms of the original game a kit room leads into, and where she stands on arriving. */
const GAME_ROOMS: Record<string, { stage: number; room: number; arrive: Arrive }> = {
  // The mansion's 1F save room, up through a trapdoor in its floor: standing on
  // it (saveroom/hatch.py draws it there), facing Chris across the room.
  save: { stage: 0, room: 0, arrive: { x: 5200, z: 5600, angle: 443 } },
};

/**
 * A hand-written room's way that stays shut until a scene there has run:
 * its line (a message id of the room's own) until then, and the FG_ROOM bit
 * that marks the door written, so main writes it the moment the scene starts.
 */
interface ShutUntil {
  scene: string;
  blocked: number;
  bit: number;
}
/**
 * The hand-written rooms' doors into kit rooms: written into their room.c
 * between the KIT DOORS markers, with the kit room's arrival, and any
 * `shut` door's re-arming between the KIT DOORS MAIN markers. Aot ids above
 * the room's own.
 */
const BUILT_DOORS: Record<string, { to: string; id: number; zone: Zone; note: string; shut?: ShutUntil }[]> = {
  // The plan's 'dog' gate holds both ways out of the yard until the dog has
  // come round the cabin: the road's line sends her to the cabin
  // (yard/room.msg.txt 12), the woods' says she won't go in (10).
  yard: [
    { to: 'road', id: 11, zone: { x0: 3400, z0: 16320, x1: 4420, z1: 20400 }, note: 'West along the tyre tracks to the forestry road.', shut: { scene: 'cut-dog', blocked: 140, bit: 13 } },
    { to: 'woods', id: 12, zone: { x0: 29580, z0: 7650, x1: 30600, z1: 12750 }, note: 'East after the drag marks into the woods.', shut: { scene: 'cut-dog', blocked: 138, bit: 11 } },
  ],
  bridge: [
    { to: 'platform', id: 5, zone: { x0: 6800, z0: 29580, x1: 13600, z1: 30600 }, note: "On down to the gondola station, from the far bank's south edge." },
  ],
};

/**
 * RE1's door animations (DoorSystem.cpp's g_doorFileNameTable, indexed by
 * `type`), each with the direction, sound and handle bytes the shipped rooms
 * pair with it. Stairs, ladders and lifts take direction 0 going up and 1
 * coming down, as the main hall's stairs do.
 */
const ANIMS = {
  /** The walk down a dark path between outdoor rooms (PathWalk.cpp). */
  walk: { type: 48, variant: 0, sfx: 15, handle: 4 },
  /** The double timber gate: RE1's gate sounds open it and shut it behind her (ROOM_SFX_GATE_WALK). */
  gateWalk: { type: 48, variant: 1, sfx: 16, handle: 4 },
  millDoor: { type: 48, variant: 2, sfx: 16, handle: 4 },
  /** door00: the mansion's panelled door. */
  mansion: { type: 0, variant: 0, sfx: 0, handle: 4 },
  /** door07: a plank door with a Z brace. */
  plank: { type: 7, variant: 1, sfx: 0, handle: 1 },
  /** door15: a worn panel door. */
  panel: { type: 33, variant: 1, sfx: 0, handle: 1 },
  /** door08: a rusty riveted iron door. */
  rivets: { type: 8, variant: 0, sfx: 1, handle: 0 },
  /** door11: a rusty iron door with an X brace. */
  brace: { type: 11, variant: 0, sfx: 1, handle: 3 },
  /** door10: a grey steel door with a vent. */
  vent: { type: 10, variant: 0, sfx: 1, handle: 8 },
  /** door12: a grey steel panel door. */
  steel: { type: 12, variant: 0, sfx: 1, handle: 7 },
  /** lad01: a ladder, up and down. */
  ladderUp: { type: 27, variant: 0, sfx: 11, handle: 64 },
  ladderDown: { type: 27, variant: 1, sfx: 11, handle: 64 },
  /** ele02: an industrial lift, up and down. */
  liftUp: { type: 20, variant: 0, sfx: 14, handle: 64 },
  liftDown: { type: 20, variant: 1, sfx: 14, handle: 64 },
} as const;
type Anim = keyof typeof ANIMS;

/**
 * Which animation each door that opens plays, by the rooms it joins (either
 * way round). The hand-written rooms (the cabin, the shed, the yard) set
 * theirs in their own room.c.
 */
const DOOR_STYLE: Record<string, Anim> = {
  'booth|platform': 'panel',
  'bunkhouse|camp-yard': 'plank',
  'camp-yard|mess': 'plank',
  'camp-yard|office': 'panel',
  'camp-yard|workshop': 'brace',
  'camp-yard|sawmill': 'millDoor',
  'pond|sawmill': 'gateWalk',
  'car|platform': 'steel',
  'generator|washout': 'brace',
  'generator|switch': 'brace',
  'line-track|switch': 'brace',
  'tower-foot|tower-stairs': 'plank',
  'cottage|east-path': 'panel',
  'quarry|quarry-office': 'rivets',
  'mine-entrance|tunnel': 'rivets',
  'junction|tunnel': 'rivets',
  'gallery|junction': 'rivets',
  'junction|mine-lift': 'rivets',
  'mine-office|tunnel': 'plank',
  'summit-trail|weather': 'steel',
  'lower-station|lower-yard': 'vent',
  'creek|lodge': 'panel',
  'back-garden|garden-shed': 'plank',
  'back-garden|cellar': 'plank',
  'cellar|wine': 'panel',
  'cellar|crawl': 'plank',
  // The old drainage adit: no door, a dark crawl out to the hillside.
  'east-path|gallery': 'walk',
};
/** The walks that go through a gate, by the rooms they join (either way round). */
const GATES = new Set(['camp-yard|depot', 'road|washout', 'line-track|platform', 'estate-wall|kennels']);
/** The ways up and down, by the direction she goes. */
const CLIMB: Record<string, Anim> = {
  'tower-stairs>tower-top': 'ladderUp',
  'tower-top>tower-stairs': 'ladderDown',
  'car>pylon': 'ladderDown',
  'pylon>car': 'ladderUp',
  'pylon>valley-path': 'ladderDown',
  'valley-path>pylon': 'ladderUp',
  'crawl>save': 'ladderUp',
  'mine-lift>summit-trail': 'liftUp',
  'summit-trail>mine-lift': 'liftDown',
  // The kennels' meat hoist, its cage down to the cellar and back.
  'kennels>cellar': 'liftDown',
  'cellar>kennels': 'liftUp',
};

/**
 * The plan's steps that open a way by using one key item on its lock. The
 * rest open by a scripted event (the blast, the pump, the gondola) and stay
 * open until those are written.
 */
const ITEM_LOCKS = new Set(['office-key', 'cut-depot', 'workshop-door', 'cut-chain', 'tower-door', 'switch-key', 'quarry-key', 'pry-lodge', 'open-gate', 'coal-chute', 'hoist']);

/**
 * The key item that opens the way from one room to the next, by the plan:
 * the item the link's gating step gives (the office key opens the office),
 * or the one that step needs (cutting the depot's padlock needs the bolt
 * cutters).
 */
function lockItem(from: string, to: string): number | undefined {
  const opens = day.links.find((l) => l.from === from && l.to === to)?.opens;
  if (!opens || !ITEM_LOCKS.has(opens)) return undefined;
  const step = day.steps.find((s) => s.id === opens);
  return (KEY_ITEMS.find((k) => k.step === opens) ?? KEY_ITEMS.find((k) => step?.needs.includes(k.step)))?.id;
}

/**
 * The lock bytes of a door the plan locks with a key item, on the side she
 * comes to it from: the item, and 0x80 with a lock flag of its own
 * (g_LocksFlags 40-59; door_try_enter raises it once she has used the
 * item, so it stays open). The yard's shed door has 60.
 */
export const LOCK_FLAGS = Array.from({ length: 20 }, (_, i) => 40 + i);
/** Each locked way's key item and lock flag, by `from>to`, numbered in the plan's order so other tools can know them. */
const LOCKS = new Map(
  day.links.flatMap((l) => {
    const item = lockItem(l.from, l.to);
    return item === undefined ? [] : [{ key: `${l.from}>${l.to}`, item, step: l.opens! }];
  }).map(({ key, item, step }, i) => {
    const flag = LOCK_FLAGS[i];
    if (flag === undefined) throw new Error(`no lock flag left for ${key}`);
    return [key, { item, flag, step }] as const;
  }),
);
const lockFor = (from: string, to: string) => LOCKS.get(`${from}>${to}`);
/**
 * The script test for a plan step being done, from the flag it raises: an
 * event's FG_COMMON flag or a lock's g_LocksFlags bit. ck(.., 0) is set.
 */
function stepTest(step: string, done: boolean): string {
  const mark = MARK_FLAGS.get(step);
  if (mark !== undefined) return `ck(FG_COMMON, ${mark}, ${done ? 0 : 1})`;
  const event = EVENT_FLAGS.get(step);
  if (event !== undefined) return `ck(FG_COMMON, ${event}, ${done ? 0 : 1})`;
  const lock = lockFlag(step);
  if (lock !== undefined) return `ck(FG_LOCK, ${lock}, ${done ? 0 : 1})`;
  throw new Error(`${step} raises no flag the room scripts can test`);
}
/** The test for a group of enemies a step brings (`after`) or takes away (`until`). */
const foeWhen = (w: When) => [w.after && stepTest(w.after, true), w.until && stepTest(w.until, false)].filter(Boolean).join(' && ');

/** The lock flag the plan's step raises by unlocking its way, if it is a key item on a lock. */
export const lockFlag = (step: string): number | undefined => [...LOCKS.values()].find((l) => l.step === step)?.flag;

/**
 * The locks she opens by using a tool on them, not with a key: on the side
 * the lock is on, the way stays shut until she uses the item from her case
 * there (a key turns as soon as she tries the door, RE1's own way, but bolt
 * cutters and a crowbar do not work by themselves), and from the far side it
 * stays shut until she has. What she says before, on doing it, and from the
 * far side.
 */
interface UseLock {
  look: string;
  done: string;
  behind: string;
  /** A second tool that opens it, with its own line, and the mark (MARK_FLAGS) it leaves: the cutters' noise. */
  orUse?: { item: string; done: string; mark?: string };
  /** A step that must be done before the tool works here, and her line until it is (the hoist, with the pack loose). */
  when?: { step: string; early: string };
}
const USE_LOCKS: Record<string, UseLock> = {
  'cut-depot': {
    look: "The fuel depot's padlocked.\nBolt cutters... Maybe in the ranger's truck.",
    done: 'The cutters bite through the shackle.\nThe padlock drops, and the gate swings free.',
    behind: 'The gate is padlocked from outside.',
  },
  'cut-chain': {
    look: 'A chain across the road.\nBolt cutters... Maybe in the ranger\'s truck.',
    done: 'I set the jaws on a link and lean on the handles.\nThe chain snaps and slides off the gate.',
    behind: 'The gate is chained shut from the road side.',
  },
  'pry-lodge': {
    look: "I could pry the hasp off.\nWe had a crowbar aboard the helicopter.",
    done: 'I get the crowbar under the hasp and heave.\nThe screws tear out of the frame.',
    behind: "It's padlocked from outside.",
  },
  'workshop-door': {
    look: 'Rusted. I could cut it with bolt cutters.\nA tag. WORKSHOP KEY IN OFFICE SAFE.',
    done: 'The workshop key turns. The padlock drops into my hand.',
    behind: "It's padlocked from the yard.",
    orUse: {
      item: 'cutters',
      done: 'The cutters bite through the rusted shackle. It cracks like a shot.\nThe noise rolls round the camp.',
      mark: 'workshop-cut',
    },
  },
  'coal-chute': {
    look: 'An iron grate over the coal chute, rusted into its frame.\nA crowbar would lift it.',
    done: 'I get the crowbar under the grate and heave.\nIt comes up with a shriek of iron. The chute drops into the dark.',
    behind: "The coal chute. Too steep to climb back up.",
  },
  hoist: {
    look: 'The meat hoist goes down to the cellar.\nA tag. CELLAR KEY IN GARDEN SHED.',
    done: 'The cellar key opens the padlock.\nI step into the cage and send it down.',
    behind: 'The hoist. It works from up at the kennels.',
    when: { step: 'pen-pack', early: "I can't use the hoist with them loose.\nIf I could bait that run... The garden shed might have feed." },
  },
};
const KEY_HINTS: Record<string, string> = {
  'office-key': "The office is locked. A note on the door.\nKey left with the cook.",
  'tower-door': "Forest Service padlock.\nI need the ranger's keys.",
  'switch-key': "The switch house. Locked.\nA tag on the door. KEY AT FIRE LOOKOUT.",
  'quarry-key': "Quarry office. Locked.\nSPARE KEY WITH HAL. His cottage is on the path back.",
  'open-gate': "The estate gate's locked.\nThe gardener lives by the creek. He'd have a key.",
};

const useLock = (from: string, to: string) => {
  const lock = lockFor(from, to);
  return lock && USE_LOCKS[lock.step] ? { ...lock, ...USE_LOCKS[lock.step]! } : undefined;
};

/**
 * Every lock and event that takes the item, as the test that it is done.
 * A tool leaves her case only once all of them are done, whichever way
 * each was done (the owner's ruling: tools are reused).
 */
function usesOf(item: number): { step: string; test: string }[] {
  const out: { step: string; test: string }[] = [];
  for (const l of LOCKS.values()) {
    if (itemsAt(l.step).includes(item)) out.push({ step: l.step, test: `ck(FG_LOCK, ${l.flag}, 0)` });
  }
  for (const e of EVENTS) {
    if (itemsAt(e.step).includes(item)) out.push({ step: e.step, test: `ck(FG_COMMON, ${EVENT_FLAGS.get(e.step)}, 0)` });
  }
  return out;
}
/** The items a lock or an event takes, either way it is done. */
function itemsAt(step: string): number[] {
  const lock = [...LOCKS.values()].find((l) => l.step === step);
  const event = EVENTS.find((e) => e.step === step);
  const alt = USE_LOCKS[step]?.orUse;
  return [
    ...(lock ? [lock.item, ...(alt ? [keyItem(alt.item).id] : [])] : []),
    ...[event?.use, event?.orUse?.use].filter((u): u is string => !!u).map((u) => keyItem(u).id),
  ];
}
/**
 * Steps that make others needless once done. She is in the cellar by the
 * hoist or by the coal chute, and never goes back for the other way, so
 * its tool would ride in her case for the rest of the day.
 */
const MOOTS: Record<string, readonly string[]> = {
  hoist: ['coal-chute'],
  'coal-chute': ['hoist', 'pen-pack'],
};
/** How many times she uses the item from her case: at tool locks and at events (a key turned by trying a door is not used). */
function toolUseCount(item: number): number {
  return [...LOCKS.values()].filter((l) => USE_LOCKS[l.step] && (l.item === item || (USE_LOCKS[l.step]!.orUse && keyItem(USE_LOCKS[l.step]!.orUse!.item).id === item))).length
    + EVENTS.filter((e) => [e.use, e.orUse?.use].some((u) => u && keyItem(u).id === item)).length;
}

/**
 * Key items that wait for something before they are there to take: an
 * event in their room that reveals them, or a file she has read. The
 * foreman's safe opens once she has the calendar: she works out the date.
 */
const KEY_ITEM_GATES: Record<string, { event?: string; file?: string }> = {
  cog: { event: 'crane' },
  safe: { file: 'calendar' },
};

/** The lines that take the item out of her case once every other use of it is done; `self` is the use just made. */
function spendLines(item: number, self: string): string[] {
  const others = usesOf(item).filter((u) => u.step !== self).map((u) => u.test);
  const remove = [`if (item_ck(${item})) {`, `    remove_item(${item});`, '}'];
  return others.length ? [`if (${others.join(' && ')}) {`, ...remove.map((l) => `    ${l}`), '}'] : remove;
}
/**
 * What `step` leaves her no use for, as it is done, beyond the item she
 * used (`used`): the other item that does it (the crank, once the dynamite
 * has blasted the rockfall), and the items of the steps it makes needless
 * (MOOTS). Each leaves once its other uses are done too.
 */
function strandLines(step: string, used?: number): string[] {
  return [step, ...(MOOTS[step] ?? [])].flatMap((s) =>
    itemsAt(s).filter((item) => !(s === step && item === used)).flatMap((item) => spendLines(item, s)));
}

/** The door record's animation and lock bytes for a door from one room to another. */
function doorAnim(from: string, to: string, walk: boolean): string {
  const pair = [from, to].sort().join('|');
  const a = ANIMS[walk ? (GATES.has(pair) ? 'gateWalk' : 'walk') : (CLIMB[`${from}>${to}`] ?? DOOR_STYLE[pair] ?? 'mansion')];
  const lock = lockFor(from, to);
  return `${a.variant}, ${a.sfx}, ${a.type}, ${a.handle}, ${lock ? 0x80 | lock.flag : 0}`;
}

/** The door record's key operand: the plan's key item, or UNLOCKED. */
/** Where a held enemy stands until its scene stands it somewhere: far off every camera. */
const HELD_AWAY = -30000;

/** An enemy() line as a scene holds it: behaviour 0x80, the script's, and out of sight. */
export function heldFoe(line: string): string {
  const m = /^(\s*)enemy\(([^)]*)\);(.*)$/.exec(line);
  if (!m) return line;
  const a = m[2]!.split(',').map((v) => v.trim());
  if (a.length !== 17) throw new Error(`an enemy() with ${a.length} operands: ${line}`);
  a[1] = '128';
  a[10] = String(HELD_AWAY);
  a[12] = String(HELD_AWAY);
  return `${m[1]}enemy(${a.join(', ')});${m[3]} (held for its scene)`;
}

/**
 * A room's enemy() lines with its scenes: kept out by each scene that
 * greets her (`calm`) on a visit it can run, and held for one that holds
 * them. A scene can run while its flag is clear and every flag it needs is
 * as it needs it; the script has no "or", so each way it cannot is its own
 * branch.
 */
export function withScenes(slug: string, calm: readonly Cutscene[], holding: Cutscene | undefined, foes: readonly string[]): string[] {
  if (!foes.length) return [];
  const indent = (ls: readonly string[]) => ls.map((l) => `    ${l}`);
  const test = (r: NonNullable<Cutscene['requires']>[number], met: boolean) => `ck(${r.bank}, ${r.flag}, ${r.set === met ? 0 : 1})`;
  const flagOf = (sc: Cutscene) => {
    const f = CUT_FLAGS.get(sc.id);
    if (f === undefined) throw new Error(`${slug}: ${sc.id} has no flag`);
    return f;
  };
  let out = [...foes];
  if (holding) {
    const needs = (holding.requires ?? []).map((r) => test(r, true));
    const held = foes.map(heldFoe);
    const pending = needs.length ? [`if (${needs.join(' && ')}) {`, ...indent(held), '} else {', ...indent(foes), '}'] : held;
    out = [`// ${holding.id} (day/cutscenes.ts) holds them until it has run (FG_COMMON ${flagOf(holding)}).`, `if (ck(FG_COMMON, ${flagOf(holding)}, 1)) {`, ...indent(pending), '} else {', ...indent(foes), '}'];
  }
  if (calm.every((sc) => !sc.requires?.length)) {
    return calm.length ? [`if (${calm.map((sc) => `ck(FG_COMMON, ${flagOf(sc)}, 0)`).join(' && ')}) {`, ...indent(out), '}'] : out;
  }
  for (const sc of [...calm].reverse()) {
    // Present once it has run; else while any flag it needs is not yet as it needs it.
    let unmet: string[] = [];
    for (const r of [...(sc.requires ?? [])].reverse()) unmet = [`if (${test(r, false)}) {`, ...indent(out), ...(unmet.length ? ['} else {', ...indent(unmet)] : []), '}'];
    out = [`if (ck(FG_COMMON, ${flagOf(sc)}, 0)) {`, ...indent(out), ...(unmet.length ? ['} else {', ...indent(unmet)] : []), '}'];
  }
  return out;
}

const doorKey = (from: string, to: string) => {
  const lock = lockFor(from, to);
  return lock ? String(lock.item) : 'UNLOCKED';
};

/**
 * Common flags for "she has been here", one per kit room with a first
 * thought; the built rooms use 200-206 and the trail 159. 207-255 hold 49.
 * No kit room has a first thought now; the run 109-114 they once shared went
 * to the cutscenes (day/cutscenes.ts), and the events have 130-158
 * (day/events.ts).
 */
export const ENTRY_FLAGS = Array.from({ length: 49 }, (_, i) => 207 + i);
/**
 * How a door fires: a walk on touch; a door that opens on the action button
 * while she stands in its zone (0x40). Without 0x40 the engine tests the
 * point 600 units in front of her, which is past a zone against a wall when
 * she walks right up to the door (check_action_object).
 */
const TOUCH = 1;
const OPEN = 0x80 | 0x40 | 1;
/** Message text: lines this many characters at most, three lines to a page. */
const LINE = 26;
const PAGE_LINES = 3;

/** The hand-written rooms indoors; the kit rooms say so themselves. */
const BUILT_INSIDE = new Set(['lookout', 'shed']);
const isInside = (r: DayRoom) => ('inside' in r ? r.inside : BUILT_INSIDE.has(r.slug));

const roomName = (r: Pick<DayRoom, 'stage' | 'room'>) => `ROOM_${r.stage + 1}${r.room.toString(16).toUpperCase().padStart(2, '0')}`;

function readKit(slug: string): KitJson | undefined {
  const file = path.join(here, slug, 'renders', 'room.json');
  if (!existsSync(file)) return undefined;
  const json = JSON.parse(readFileSync(file, 'utf8')) as KitJson;
  if (json.entry && !ENTRY_THOUGHT_ALLOWLIST[slug]) throw new Error(`${slug}: entry thought is not allowed; use a check or cutscene`);
  return json.doors ? json : undefined;
}

/**
 * How much further than the scene drew it an action zone reaches on every
 * side (30 cm): the scenes draw a zone round the thing itself, and RE1's
 * own rooms let her set one off from a natural step or two away. The action
 * button probes 600 units in front of her (check_action_object), and she
 * stands her radius off whatever she faces, so a zone drawn tight round a
 * thing on a table or against a wall only worked from one spot.
 */
export const GROW = 510;

/**
 * Every zone the action button sets off, grown by GROW on each side but never
 * more than half way to another zone on that side, so where two things lie
 * close together each still has its own: the doors that open (not the walks
 * she leaves by on touch, which must not reach for her, and which nothing
 * grows into), the checks and the spots.
 */
export function generous<K extends { doors?: { zone: Zone }[]; checks?: { zone: Zone }[]; spots?: { zone: Zone }[]; saves?: KitJson['saves'] }>(kit: K, touches: (d: NonNullable<K['doors']>[number]) => boolean): K {
  const doors = kit.doors ?? [];
  const zones = [...doors.filter((d) => !touches(d)), ...(kit.checks ?? []), ...(kit.spots ?? [])].map((z) => z.zone);
  const fixed = doors.filter(touches).map((d) => d.zone);
  // Item-use regions can be active even with a save prompt in front of
  // them. Keep them out of the box and typewriter when expanding them.
  const spotLimits = kit.saves ? [...fixed, kit.saves.typewriter, kit.saves.box] : fixed;
  const grow = (z: Zone, limits = fixed): Zone => {
    // How far one side of z may move out: GROW, or half the gap to a zone
    // on that side of its middle (all of the gap to a touch zone), and not
    // at all toward a zone it already meets.
    const reach = (gapTo: (o: Zone) => number, ahead: (o: Zone) => boolean) =>
      Math.max(0, Math.min(GROW, ...zones.filter((o) => o !== z && ahead(o)).map((o) => Math.floor(gapTo(o) / 2)), ...limits.filter(ahead).map(gapTo)));
    const alongZ = (o: Zone) => o.z1 > z.z0 - GROW && o.z0 < z.z1 + GROW;
    const alongX = (o: Zone) => o.x1 > z.x0 - GROW && o.x0 < z.x1 + GROW;
    return {
      x0: Math.max(0, z.x0 - reach((o) => z.x0 - o.x1, (o) => alongZ(o) && o.x0 + o.x1 < z.x0 + z.x1)),
      x1: z.x1 + reach((o) => o.x0 - z.x1, (o) => alongZ(o) && o.x0 + o.x1 > z.x0 + z.x1),
      z0: Math.max(0, z.z0 - reach((o) => z.z0 - o.z1, (o) => alongX(o) && o.z0 + o.z1 < z.z0 + z.z1)),
      z1: z.z1 + reach((o) => o.z0 - z.z1, (o) => alongX(o) && o.z0 + o.z1 > z.z0 + z.z1),
    };
  };
  return {
    ...kit,
    doors: kit.doors?.map((d) => (touches(d) ? d : { ...d, zone: grow(d.zone) })),
    checks: kit.checks?.map((c) => ({ ...c, zone: grow(c.zone) })),
    spots: kit.spots?.map((sp) => ({ ...sp, zone: grow(sp.zone, spotLimits) })),
  };
}

/** Wrap a page's words to LINE characters, and spill past PAGE_LINES onto more pages. */
export function pages(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const lines: string[] = [];
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && (line + ' ' + word).length > LINE) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
    // Pages of PAGE_LINES; a last page of one line borrows one from the page before.
    const sizes: number[] = [];
    for (let left = lines.length; left > 0; left -= PAGE_LINES) sizes.push(Math.min(PAGE_LINES, left));
    if (sizes.length > 1 && sizes.at(-1) === 1 && sizes.at(-2) === PAGE_LINES) {
      sizes[sizes.length - 2]! -= 1;
      sizes[sizes.length - 1]! += 1;
    }
    let at = 0;
    for (const n of sizes) {
      out.push(lines.slice(at, at + n).join('\\n'));
      at += n;
    }
  }
  return out;
}

/** A quote mark that opens speech is the font's opening quote (\\o); a plain one closes it. */
const quotes = (page: string) => page.replace(/(^|\\n| )"/g, '$1\\o');
const message = (n: number, text: string) => `${n}: ${pages(text).map((p) => `\\n${quotes(p)}`).join('\\p{0}')}`;

const size = (z: Zone) => `${z.x0}, ${z.z0}, ${z.x1 - z.x0}, ${z.z1 - z.z0}`;

/** The theme each scored cutscene plays (music/table.ts), as if every sketch were rendered. */
const THEMES = musicTable(CUES, day.places, dayRooms, () => true).themes;

/** Opcode 0x37 for each write: a room's music state, which it plays on her next way in. */
const stateLines = (writes: readonly StateWrite[]) => writes.map((w) => `tbl37_set(${w.stage}, ${w.room}, ${w.state});   // ${w.slug}`);

/**
 * Her music's switches (music/table.ts), on the rooms' own terms. The states
 * assume every sketch is rendered: a channel with no file has nothing to start.
 */
function musicLines() {
  const { steps, takeovers } = musicSwitches(CUES, musicTable(CUES, day.places, dayRooms, () => true));
  for (const st of steps) if (!EVENT_FLAGS.has(st.step)) throw new Error(`music switches at ${st.step}, which no room's script does (day/events.ts)`);
  for (const t of takeovers) if (!t.start.some((w) => w.slug === 'gallery')) throw new Error(`${t.cue} does not include the gallery where the floor scare starts`);
  return {
    /** What a step does to the music as it happens, in the room it happens in. */
    step(step: string, slug: string): string[] {
      const st = steps.find((x) => x.step === step);
      if (!st) return [];
      return [...stateLines(st.writes), ...st.now.filter((n) => n.slug === slug).map((n) => (n.on ? `bgm_play(${n.channel});` : `bgm_stop(${n.channel});`))];
    },
    /**
     * A room's init, before the engine picks the music (room_set runs it before
     * update_room_bgm): at the gallery scare, the takeover starts on
     * her first way in; where it ends, the rooms get their own music back.
     */
    init(slug: string, scareFlag: number | undefined): string[] {
      const out: string[] = [];
      for (const t of takeovers) {
        if (slug === 'gallery') {
          out.push(`// The floor is about to give way (day/cutscenes.ts): the mine plays ${t.cue} until she is out of it.`, `if (ck(FG_COMMON, ${scareFlag}, 1)) {`, ...stateLines(t.start).map((l) => `    ${l}`), '}');
        }
        if (t.ends.includes(slug)) {
          const scared = `ck(FG_COMMON, ${scareFlag}, 0)`;
          out.push(`// Out of the mine after the gallery scare: its rooms play their own music again, not ${t.cue}.`);
          if (t.back.step === undefined) out.push(`if (${scared}) {`, ...stateLines(t.back.after).map((l) => `    ${l}`), '}');
          else {
            const f = EVENT_FLAGS.get(t.back.step)!;
            out.push(`if (${scared} && ck(FG_COMMON, ${f}, 0)) {`, ...stateLines(t.back.after).map((l) => `    ${l}`), '}');
            out.push(`if (${scared} && ck(FG_COMMON, ${f}, 1)) {`, ...stateLines(t.back.before).map((l) => `    ${l}`), '}');
          }
        }
      }
      return out;
    },
  };
}

function main(): void {
  const bySlug = new Map(dayRooms.map((r) => [r.slug, r]));
  const kits = new Map(dayRooms.flatMap((r) => {
    const k = readKit(r.slug);
    return k ? [[r.slug, k] as const] : [];
  }));
  // Each kit room's first-thought flag, handed out in room order, so a room
  // can test another's visit.
  const entryFlags = new Map<string, number>();
  {
    const free = [...ENTRY_FLAGS];
    for (const [slug, kit] of kits) {
      if (!kit.entry) continue;
      const f = free.shift();
      if (f === undefined) throw new Error(`${slug}: no flag left for its first thought`);
      entryFlags.set(slug, f);
    }
  }
  const music = musicLines();
  const killFlags = [...KILL_FLAGS];
  const itemFlags = supplyFlags();
  const keyFlags = [...KEY_ITEM_FLAGS];
  for (const [slug, drawn] of kits) {
    const spec = bySlug.get(slug)!;
    // Between two outdoor rooms she walks the dark path and leaves on touch,
    // unless the scene asks for a door that opens; into or out of a
    // building a door opens, with the action button.
    const walks = (d: KitDoor) => {
      const target = bySlug.get(d.to);
      return d.walk !== false && !isInside(spec) && !GAME_ROOMS[d.to] && !(target && isInside(target));
    };
    // A locked way, or a gate the scene shuts (touch=False), opens with the
    // action button even between outdoor rooms.
    const touches = (d: KitDoor) => walks(d) && d.touch !== false && !lockFor(slug, d.to);
    const kit = generous(drawn, touches);
    const lines: string[] = [
      `// ${slug} (${roomName(spec).slice(5)}), written by day/scripts.ts from day/${slug}/scene.py: edit the scene, not this file.`,
      '// init procedure 0',
    ];
    let id = 0;
    const msgs = [kit.entry ?? '...'];
    /** Add a room message and return its id (0x80 + index). */
    const say = (text: string) => 128 + msgs.push(text) - 1;
    // A row of switches records its spots as <spot>-1, <spot>-2...
    const spotStep = (e: (typeof EVENTS)[number]) => (e.order ? `${e.order.spot}-1` : e.step);
    const events = eventsIn(slug).filter((e) => kit.spots?.some((sp) => sp.step === spotStep(e)));
    const spotOf = (step: string) => kit.spots!.find((sp) => sp.step === step)!.zone;
    /** The door an event opens, to write again the moment it happens. */
    const reopen = new Map<string, string>();
    /** The tool locks on this side of the room's doors, worked in main. */
    const toolUses: { flag: number; item: number; door: string; done: number; step: string; mark?: number }[] = [];
    /** Locks that wait for a key or for the pack to be penned. */
    const waiting: { flag: number; ready: string; lines: string[] }[] = [];
    for (const d of kit.doors ?? []) {
      const game = GAME_ROOMS[d.to];
      const target = bySlug.get(d.to) ?? (game && { slug: d.to, stage: game.stage, room: game.room });
      const drawnBack = kits.get(d.to)?.doors?.find((b) => b.to === slug)?.arrive ?? BUILT_ARRIVALS[d.to]?.[slug] ?? game?.arrive;
      const back = drawnBack && (game ? drawnBack : onFloor(d.to, drawnBack));
      if (!target || !back) {
        lines.push(`// To ${d.to}: not built yet.`);
        continue;
      }
      const walk = walks(d);
      lines.push(`// To ${d.to}.`);
      const touch = touches(d);
      const door = `door_aot_set(${id}, ${size(d.zone)}, ${doorAnim(slug, d.to, walk)}, ${roomName(target)}, ${back.x}, 0, ${back.z}, ${back.angle}, ${doorKey(slug, d.to)}, ${touch ? TOUCH : OPEN});`;
      // A way an event opens, here or from another room: what blocks it until the event's flag is set.
      const gate = EVENTS.find((e) => e.opens?.to === d.to && (e.opens.from ?? e.room) === slug && kits.get(e.room)?.spots?.some((sp) => sp.step === e.step));
      // A way an event in the next room opens only from there (the skid road's chain, the adit's boards).
      const shutBehind = EVENTS.find((e) => e.opens?.behind && e.opens.to === slug && (e.opens.from ?? e.room) === d.to && kits.get(e.room)?.spots?.some((sp) => sp.step === e.step));
      // A lock she opens with a tool: shut until she uses it here (USE_LOCKS),
      // and from the far side until she has.
      const tool = useLock(slug, d.to);
      const far = useLock(d.to, slug);
      if (tool) {
        const item = KEY_ITEMS.find((k) => k.id === tool.item)!;
        const alt = tool.orUse ? keyItem(tool.orUse.item) : undefined;
        const zone = size(d.zone);
        const useId = id + 1;
        const arms = [
          `aot_set(${useId}, ${zone}, SCE_USEITEM, 1, 9, 0, ${tool.item - 27}, 0, 1, 0);   // the ${item.name.toLowerCase()} can be used here`,
          // A second tool on the same zone: standing in both, either item's use bit is on (flag bank 9).
          ...(alt ? [`aot_set(${useId + 1}, ${zone}, SCE_USEITEM, 1, 9, 0, ${alt.id - 27}, 0, 1, 0);   // and the ${alt.name.toLowerCase()}`] : []),
        ];
        const ready = tool.when ? stepTest(tool.when.step, true) : undefined;
        const look = say(tool.look);
        lines.push(
          `// Shut until she uses the ${[item, alt].filter(Boolean).map((k) => k!.name.toLowerCase()).join(' or the ')} on it: FG_LOCK ${tool.flag} once she has.`,
          `if (ck(FG_LOCK, ${tool.flag}, 1)) {`,
          ...(ready
            ? [`    if (${ready}) {`, `        aot_set(${id}, ${zone}, SCE_MESSAGE, 129, ${look}, 0, 255, 0, 0, 0);`, ...arms.map((a) => `        ${a}`), '    } else {', `        aot_set(${id}, ${zone}, SCE_MESSAGE, 129, ${say(tool.when!.early)}, 0, 255, 0, 0, 0);`, '    }']
            : [`    aot_set(${id}, ${zone}, SCE_MESSAGE, 129, ${look}, 0, 255, 0, 0, 0);`, ...arms.map((a) => `    ${a}`)]),
          '} else {',
          `    ${door}`,
          '}',
        );
        if (ready) waiting.push({ flag: tool.flag, ready, lines: [`aot_set(${id}, ${zone}, SCE_MESSAGE, 129, ${look}, 0, 255, 0, 0, 0);`, ...arms] });
        toolUses.push({ flag: tool.flag, item: tool.item, door, done: say(tool.done), step: tool.step });
        if (alt) toolUses.push({ flag: tool.flag, item: alt.id, door, done: say(tool.orUse!.done), step: tool.step, mark: tool.orUse!.mark ? MARK_FLAGS.get(tool.orUse!.mark) : undefined });
        id += alt ? 3 : 2;
        continue;
      }
      if (shutBehind) {
        const f = EVENT_FLAGS.get(shutBehind.step)!;
        lines.push(`// Shut from this side until ${shutBehind.step} opens it from ${shutBehind.room} (FG_COMMON ${f}).`, `if (ck(FG_COMMON, ${f}, 1)) {`, `    aot_set(${id}, ${size(d.zone)}, SCE_MESSAGE, 129, ${say(shutBehind.opens!.behind!)}, 0, 255, 0, 0, 0);`, '} else {', `    ${door}`, '}');
        id++;
        continue;
      }
      const key = lockFor(slug, d.to);
      const clue = key && KEY_HINTS[key.step];
      if (key && clue) {
        const hint = say(clue);
        lines.push(
          `if (ck(FG_LOCK, ${key.flag}, 1)) {`,
          `    aot_set(${id}, ${size(d.zone)}, SCE_MESSAGE, 129, ${hint}, 0, 255, 0, 0, 0);`,
          '} else {', `    ${door}`, '}',
        );
        waiting.push({ flag: key.flag, ready: `item_ck(${key.item})`, lines: [door] });
      } else if (far) {
        lines.push(`// Shut from this side until she opens it from the other (FG_LOCK ${far.flag}).`, `if (ck(FG_LOCK, ${far.flag}, 1)) {`, `    aot_set(${id}, ${size(d.zone)}, SCE_MESSAGE, 129, ${say(far.behind)}, 0, 255, 0, 0, 0);`, '} else {', `    ${door}`, '}');
      } else if (gate?.opens) {
        const f = EVENT_FLAGS.get(gate.step)!;
        lines.push(`if (ck(FG_COMMON, ${f}, 1)) {`, `    aot_set(${id}, ${size(d.zone)}, SCE_MESSAGE, 129, ${say(gate.opens.blocked)}, 0, 255, 0, 0, 0);`, '} else {', `    ${door}`, '}');
        if (gate.room === slug) reopen.set(gate.step, door);
      } else {
        lines.push(door);
      }
      id++;
    }
    // The typewriter and the item box, as the mansion's save room has them
    // (ROOM1000): the engine runs both, ink ribbon and all. The box's lid is
    // object model 0, RE1's own (day/room.ts), which the engine swings open.
    if (kit.saves) {
      const { lid } = kit.saves;
      lines.push('// The typewriter and the item box, its lid on the body the scene paints.');
      lines.push(`aot_set(${id++}, ${size(kit.saves.typewriter)}, SCE_TYPEWRITER, 129, 0, 0, 0, 0, 0, 0);`);
      lines.push(`aot_set(${id++}, ${size(kit.saves.box)}, SCE_ITEMBOX, 129, 0, 0, 0, 0, 0, 0);`);
      lines.push(`obj(0, 17, 255, ${lid.x}, ${lid.y}, ${lid.z}, ${lid.angle}, ${Array(16).fill(0).join(', ')});`);
    }
    // The room's map, if the plan finds one here (maps/pickups.ts): before
    // the checks in the table, so where its zone meets one it is the map the
    // action button takes; clear of the doors, the checks and the spots as
    // far as the floor allows. Its model is after the supplies' (rooms.ts).
    // Things are placed clear of the zones as the scene drew them, not as
    // generous() grew them.
    const floor: Floor = { bounds: kit.bounds, walls: kit.walls, voids: kit.voids, doors: (drawn.doors ?? []).map((d) => ({ zone: d.zone, arrive: d.arrive })) };
    const others = [
      ...(drawn.doors ?? []).map((d) => d.zone),
      ...(kit.saves ? [kit.saves.typewriter, kit.saves.box] : []),
      ...(drawn.checks ?? []).map((c) => c.zone),
      ...(drawn.spots ?? []).map((sp) => sp.zone),
      ...(kit.items ?? []).map((it) => ({ x0: it.x - 900, z0: it.z - 900, x1: it.x + 900, z1: it.z + 900 })),
    ];
    // Only where she can walk to from the room's doors.
    const stand = reachableFloor(drawn as unknown as RoomJson, { arrivals: floor.doors.map((d) => ({ from: '', x: d.arrive.x, z: d.arrive.z })), zones: [] });
    const mapLine = mapLines(slug, floor, others, id, supplyModels(slug).length, stand);
    lines.push(...mapLine);
    if (mapLine.length) id++;
    const mapZone = (() => {
      const m = /item_aot_set\(\d+, (\d+), (\d+), (\d+), (\d+),/.exec(mapLine.join('\n'));
      return m ? { x0: +m[1]!, z0: +m[2]!, x1: +m[1]! + +m[3]!, z1: +m[2]! + +m[4]! } : undefined;
    })();
    // The key items, before the checks too: where a key item's zone meets a
    // check's (Hal's operator key on the ore cart), the action button takes
    // the key, and the check has its zone back once the key is taken. Their
    // models come after the supplies' and the map's (room.ts).
    const specSlots = supplyModels(slug).length + mapModels(slug).length;
    // A key item waits for what reveals it (KEY_ITEM_GATES): the event in
    // this room puts it there as it happens, or a file read elsewhere. A
    // tool is picked up with as many uses as it has (usesOf).
    const keyItems = keyItemLines(
      kit.items ?? [],
      keyFlags,
      id,
      specSlots,
      (step) => {
        const g = KEY_ITEM_GATES[step];
        // A room-item flag is set while the thing lies there and clears as she takes it: taken is 1.
        return g?.event ? stepTest(g.event, true) : g?.file ? `ck(FG_ITEM, ${ITEM_FLAG_BASE + BOOKS.indexOf(g.file as (typeof BOOKS)[number])}, 1)` : undefined;
      },
      (step) => Math.max(1, toolUseCount(keyItem(step).id)),
      (x, z) => onFloor(slug, { x, z, angle: 0 }),
    );
    lines.push(...keyItems.lines);
    id += kit.items?.length ?? 0;
    // The supplies, before the checks too: generous() grows a check toward
    // them, and a pickup comes first where they meet, while it lies there.
    // They keep off the map's floor: a wall to them.
    const mapWall = mapZone ? [{ ...mapZone, shape: 'box' as const }] : [];
    lines.push(...supplyLines(slug, { ...floor, walls: [...floor.walls, ...mapWall] }, itemFlags(slug), id, stand));
    id += SUPPLIES[slug]?.length ?? 0;
    // Scenes own the room action for their trigger or reminder.
    const scenes = scenesIn(slug);
    const sceneChecks = new Map<string, { id: number; zone: Zone; message: number }>();
    for (const c of kit.checks ?? []) {
      const scene = scenes.find((sc) => 'check' in sc.trigger && sc.trigger.check !== undefined && c.text.startsWith(sc.trigger.check));
      if (scene) {
        sceneChecks.set(scene.id, { id: id++, zone: c.zone, message: 128 + msgs.length });
        msgs.push(c.text);
        continue;
      }
      const doc = DOCUMENTS.find((d) => d.room === slug && c.text.startsWith(d.check));
      if (doc) {
        // A document is a file she picks up and reads (files/documents.ts):
        // item 0x5F + its slot, on the room's empty model slot (the last,
        // itemModelSlots), kept taken by its room-item flag.
        const flag = ITEM_FLAG_BASE + BOOKS.indexOf(doc.id as (typeof BOOKS)[number]);
        lines.push(`// ${doc.title}, a file.`);
        lines.push(`if (ck(FG_ITEM, ${flag}, 0)) {`);
        lines.push(`    item_aot_set(${id++}, ${size(c.zone)}, ${0x5f + doc.slot}, 1, ${itemModelSlots(spec.itemModels ?? [], kit.items ?? [], slug).length - 1}, 255, 0, 0, 0, 0, 0, 0, 0, 0, ${flag}, 129, 0, 0);`);
        lines.push('}');
        continue;
      }
      lines.push(`aot_set(${id++}, ${size(c.zone)}, SCE_MESSAGE, 129, ${128 + msgs.length}, 0, 255, 0, 0, 0);`);
      msgs.push(c.text);
    }
    // A scene she walks into or that greets her has nobody to fight in it:
    // the room's enemies come once it has run, or while what it needs has not
    // happened, so it cannot run on this visit. A scene that holds them has
    // them from the start, held for it.
    const calm = scenes.filter((sc) => !sc.holds && (sc.trigger.on === 'enter' || sc.trigger.on === 'zone'));
    const holding = scenes.filter((sc) => sc.holds);
    if (holding.length > 1) throw new Error(`${slug}: one scene can hold the room's enemies`);
    // The kill flags and slots of each enemy group, in foeLines' order, for
    // the events that take a group away (the bell, the pack).
    const groupFlags = (FOES[slug] ?? []).map(([, count]) => count);
    const roomKills = killFlags.slice(0, groupFlags.reduce((a, b) => a + b, 0));
    const leaving = (step: string) => {
      const out: { flag: number; slot: number }[] = [];
      let at = 0;
      for (const [kind, count, when] of FOES[slug] ?? []) {
        void kind;
        for (let k = 0; k < count; k++, at++) if (when?.until === step) out.push({ flag: roomKills[at]!, slot: at });
      }
      return out;
    };
    const foes = foeLines(slug, floor, killFlags, 0, foeWhen);
    lines.push(...withScenes(slug, calm, holding[0], foes));
    // The events (day/events.ts): their zones now, their working in main.
    const main: string[] = [];
    // FG_ROOM bits: an action pressed, or an item used and its line still to
    // come. Word 0 only, cleared when the room loads: the engine clears bits
    // 32-63 every frame (room_state_reset), and uses 0 and 29-31 itself.
    let bit = 12;
    const giveSlot0 = specSlots + keyItemModels(kit.items ?? []).length;
    /** What each step played by a scene of its own does as it happens (a `use` trigger). */
    const played = new Map<string, RoomContext['step']>();
    for (const e of events) {
      const f = EVENT_FLAGS.get(e.step)!;
      const player = scenes.findIndex((sc) => sc.trigger.on === 'use' && sc.trigger.step === e.step);
      if (player >= 0 && (!e.use || e.orUse || e.gives)) throw new Error(`${slug}: ${e.step} is played by ${scenes[player]!.id}, which only a step worked with one item can be`);
      // The enemies it takes away, out of the room the moment it happens
      // (status 0 empties the slot), and dead for good.
      const gone = leaving(e.step).flatMap((g) => [`eml_state(0, ${g.slot}, 3, 0, 0);`, `set(FG_ENEMY, ${g.flag}, 0);`]);
      if (e.order) {
        // A row of switches thrown in order (the breakers). Each raises its
        // FG_ROOM bit on the action button; main keeps the row's progress in
        // FG_ROOM bits of its own, which a new room clears. A wrong switch
        // undoes the row and hurts her (sys_multi 11, a port addition).
        const o = e.order;
        const n = o.sequence.length;
        const ids = o.sequence.map(() => id++);
        const zones = [...o.sequence].sort((a, b) => a - b).map((k) => size(spotOf(`${o.spot}-${k}`)));
        const press = zones.map(() => bit++);
        const prog = o.sequence.map(() => bit++);
        const [look, after, done, thrown, wrong] = [say(e.look), say(e.after), say(e.done), say(o.thrown), say(o.wrong)];
        const afterLines = ids.map((aid, i) => `aot_set(${aid}, ${zones[i]}, SCE_MESSAGE, 129, ${after}, 0, 255, 0, 0, 0);`);
        lines.push(`// ${e.step} (day/events.ts): ${n} switches thrown in the order ${o.sequence.join(', ')}; FG_COMMON ${f} once they are.`, `if (ck(FG_COMMON, ${f}, 1)) {`);
        ids.forEach((aid, i) => lines.push(`    aot_set(${aid}, ${zones[i]}, SCE_USEITEM, 129, 4, 0, ${press[i]}, 0, 1, 0);   // switch ${i + 1}: FG_ROOM ${press[i]}`));
        lines.push('} else {', ...afterLines.map((l) => `    ${l}`), '}');
        const need = (e.needs ?? []).map((nd) => `ck(FG_COMMON, ${EVENT_FLAGS.get(nd)}, 0)`).join(' && ');
        o.sequence.forEach((sw, k) => {
          const mine = prog[k]!;
          const prev = k === 0 ? '' : `ck(FG_ROOM, ${prog[k - 1]}, 0) && `;
          const right = k === n - 1
            ? [`set(FG_COMMON, ${f}, 0);`, ...afterLines, ...gone, ...music.step(e.step, slug), `message(${done}, 255, 0);`]
            : [`set(FG_ROOM, ${mine}, 0);`, `message(${thrown}, 255, 0);`];
          const wrongLines = [...prog.map((b) => `set(FG_ROOM, ${b}, 1);`), `sys_multi(11, ${o.hurt}, 0);   // the shock: ${o.hurt} health, never the last`, `message(${wrong}, 255, 0);`];
          const inner = [
            `if (${prev}ck(FG_ROOM, ${mine}, 1)) {`, ...right.map((l) => `    ${l}`),
            '} else {', `    if (ck(FG_ROOM, ${mine}, 0)) {`, `        message(${thrown}, 255, 0);`, '    } else {', ...wrongLines.map((l) => `        ${l}`), '    }', '}',
          ];
          // A wrong switch is a wrong switch even before the right ones before it: only the first switch thrown right starts the row.
          main.push(
            `if (ck(FG_COMMON, ${f}, 1) && ck(FG_ROOM, ${press[sw - 1]}, 0)) {   // switch ${sw}, thrown ${k + 1}${['st', 'nd', 'rd'][k] ?? 'th'}`,
            `    set(FG_ROOM, ${press[sw - 1]}, 1);`,
            ...(need ? [`    if (${need}) {`, ...inner.map((l) => `        ${l}`), '    } else {', `        message(${look}, 255, 0);`, '    }'] : inner.map((l) => `    ${l}`)),
            '}',
          );
        });
        continue;
      }
      const zone = size(spotOf(e.step));
      const [trigger, msgId] = [id++, id++];
      const look = say(e.look);
      const after = say(e.after);
      const done = say(e.done);
      const spotLine = (msg: number) => `aot_set(${msgId}, ${zone}, SCE_MESSAGE, 129, ${msg}, 0, 255, 0, 0, 0);`;
      const need = (e.needs ?? []).map((n) => `ck(FG_COMMON, ${EVENT_FLAGS.get(n)}, 0)`).join(' && ');
      const use = e.use ? keyItem(e.use).id : undefined;
      lines.push(`// ${e.step} (day/events.ts), FG_COMMON ${f} once it has happened.`, `if (ck(FG_COMMON, ${f}, 1)) {`);
      // An item can be used here only once what it needs has happened: the
      // engine takes some items out of her case as she uses them (the crank,
      // the jerrycan, the fuses), and a use that cannot work would lose them.
      const alt = e.orUse ? keyItem(e.orUse.use) : undefined;
      const altTrigger = alt ? id++ : 0;
      const arm = use === undefined ? '' : `aot_set(${trigger}, ${zone}, SCE_USEITEM, 1, 9, 0, ${use - 27}, 0, 1, 0);   // the ${keyItem(e.use!).name.toLowerCase()} can be used here`;
      const arms = [arm, ...(alt ? [`aot_set(${altTrigger}, ${zone}, SCE_USEITEM, 1, 9, 0, ${alt.id - 27}, 0, 1, 0);   // and the ${alt.name.toLowerCase()}`] : [])];
      if (use !== undefined) {
        // On entry and during the visit, enable the item and its ready message together.
        if (e.ready !== undefined) arms.push(spotLine(say(e.ready)));
        if (need) {
          lines.push(`    if (${need}) {`, ...arms.map((a) => `        ${a}`));
          if (e.ready !== undefined) lines.push('    } else {', `        ${spotLine(look)}`);
          lines.push('    }');
        } else {
          lines.push(...arms.map((a) => `    ${a}`));
        }
        if (e.ready === undefined) lines.push(`    ${spotLine(look)}`);
      } else {
        lines.push(`    aot_set(${trigger}, ${zone}, SCE_USEITEM, 129, 4, 0, ${bit}, 0, 1, 0);   // the action button here raises FG_ROOM ${bit}`);
      }
      // Its line after, once it has happened. Where it leaves an item, only
      // once that is taken: the line's zone is the pickup's, and the action
      // button takes the first of the two in the room's table.
      const afterLine = spotLine(after);
      const giveFlag = e.gives ? GIVE_FLAGS.get(e.gives)! : undefined;
      lines.push('} else {', ...(giveFlag === undefined ? [`    ${afterLine}`] : [`    if (ck(FG_ITEM, ${giveFlag}, 1)) {`, `        ${afterLine}`, '    }']), '}');
      // What happens: the flag, the way it opens, its spot's line after, then hers.
      const revealed = Object.entries(KEY_ITEM_GATES).filter(([, g]) => g.event === e.step).flatMap(([step]) => keyItems.pickups.get(step)?.split('\n') ?? []);
      const happen = [
        `set(FG_COMMON, ${f}, 0);`,
        ...gone,
        ...revealed,
        ...(reopen.has(e.step) ? [reopen.get(e.step)!] : []),
        ...(giveFlag === undefined ? [afterLine] : []),
        // The music it changes (plan/music.ts): the rooms' states, and here at once.
        ...music.step(e.step, slug),
        `message(${done}, 255, 0);`,
      ];
      if (player >= 0) {
        // The scene plays it: main only starts the scene, and the enemies go
        // for good as the step happens but leave the room at the scene's end.
        const foes = leaving(e.step);
        const taken = foes.map((g) => `set(FG_ENEMY, ${g.flag}, 0);`);
        played.set(e.step, { happen: [happen[0]!, ...taken, ...happen.slice(1 + gone.length, -1)], done, foes });
        happen.splice(0, happen.length, `set(FG_COMMON, ${CUT_FLAGS.get(scenes[player]!.id)}, 0);`, 'set(FG_STATUS, 15, 0);', `evt_exec(0, 9, ${player});`);
      }
      if (use !== undefined) {
        // The status screen is still closing on the frame she uses it, and a
        // message opened then is dropped: the line waits a second (setw
        // restarts the seconds counter, state word 4), as the yard's winch does.
        // A second item (orUse) is worked the same way, with its own line.
        for (const [item, line] of [[use, done], ...(alt ? [[alt.id, say(e.orUse!.done)]] : [])] as [number, number][]) {
        const pending = bit++;
        const armed = need ? bit++ : 0;
        const ownHappen = happen.map((l) => (l === `message(${done}, 255, 0);` ? `message(${line}, 255, 0);` : l));
        main.push(
          `if (ck(FG_COMMON, ${f}, 1)) {`,
          // What it needs may happen while she is in the room (the fuse, then the key).
          ...(need ? [`    if (${need} && ck(FG_ROOM, ${armed}, 1)) {`, `        set(FG_ROOM, ${armed}, 0);`, ...arms.map((a) => `        ${a}`), '    }'] : []),
          `    if (ck(FG_ROOM, ${pending}, 1) && testitem(${item})${player >= 0 ? ` && ck(FG_COMMON, ${CUT_FLAGS.get(scenes[player]!.id)}, 1)` : ''}) {`,
          `        set(FG_ROOM, ${pending}, 0);`,
          '        setw(4, 0, 0);',
          '    }',
          `    if (ck(FG_ROOM, ${pending}, 0) && cmpw(0, 4, 1, 0)) {`,
          // Using a crank puts her in the crank pose; this stands her back
          // up. It holds the script until the pose is done, which runs the
          // block again from the top: so before the pending flag clears.
          ...(item === 0x1e ? ['        sys_multi(7);'] : []),
          `        set(FG_ROOM, ${pending}, 1);`,
          // remove_item stops the script when she no longer has it; a tool
          // with uses left elsewhere stays in her case.
          ...spendLines(item, e.step).map((l) => `        ${l}`),
          ...strandLines(e.step, item).map((l) => `        ${l}`),
          ...(alt && item === alt.id && e.orUse!.mark ? [`        set(FG_COMMON, ${MARK_FLAGS.get(e.orUse!.mark)}, 0);`] : []),
          ...ownHappen.map((l) => `        ${l}`),
          '    }',
          '}',
        );
        }
      } else {
        const pressed = bit++;
        main.push(
          `if (ck(FG_COMMON, ${f}, 1) && ck(FG_ROOM, ${pressed}, 0)) {`,
          `    set(FG_ROOM, ${pressed}, 1);`,
          ...(need ? [`    if (${need}) {`, ...happen.map((l) => `        ${l}`), '    } else {', `        message(${look}, 255, 0);`, '    }'] : happen.map((l) => `    ${l}`)),
          '}',
        );
      }
      // It also happens once every enemy it takes away is dead (the pack shot, not penned).
      if (e.orAllDead) {
        const dead = leaving(e.step).map((g) => `ck(FG_ENEMY, ${g.flag}, 0)`);
        if (!dead.length) throw new Error(`${slug}: ${e.step} happens when its enemies are dead, and no group goes until it`);
        main.push(`if (ck(FG_COMMON, ${f}, 1) && ${dead.join(' && ')}) {`, `    set(FG_COMMON, ${f}, 0);`, ...strandLines(e.step).map((l) => `    ${l}`), `    ${afterLine}`, '}');
      }
      // What it leaves here to pick up, once it has happened: in the slot of
      // the spot's line, which it replaces until it is taken.
      if (e.gives) {
        const k = keyItem(e.gives);
        const gf = GIVE_FLAGS.get(e.gives)!;
        const slot = giveSlot0 + giveModels(slug).findIndex((m) => sameModel(m, k.model));
        const z = spotOf(e.step);
        const [x, zz] = [Math.round((z.x0 + z.x1) / 2), Math.round((z.z0 + z.z1) / 2)];
        const word = (n: number) => `${n & 0xff}, ${(n >> 8) & 0xff}`;
        const pick = `item_aot_set(${msgId}, ${zone}, ${k.id}, 1, ${slot}, 255, ${word(x)}, 0, 0, ${word(zz)}, 0, 0, ${gf}, 129, 0, 0);`;
        lines.push(`if (ck(FG_COMMON, ${f}, 0) && ck(FG_ITEM, ${gf}, 0)) {  // ${k.name.toLowerCase()}, left here`, `    ${pick}`, '}');
        main.push(`if (ck(FG_COMMON, ${f}, 0) && ck(FG_ITEM, ${gf}, 0) && ck(FG_ROOM, ${bit}, 1)) {`, `    set(FG_ROOM, ${bit}, 0);`, `    ${pick}`, '}');
        bit++;
      }
    }
    // Replace a locked-door hint once she has the key or has penned the pack.
    for (const w of waiting) {
      const armed = bit++;
      main.push(
        `if (ck(FG_LOCK, ${w.flag}, 1) && ${w.ready} && ck(FG_ROOM, ${armed}, 1)) {`,
        `    set(FG_ROOM, ${armed}, 0);`,
        ...w.lines.map((l) => `    ${l}`),
        '}',
      );
    }
    // A tool used on a lock: as with an event's item (above), her line waits
    // a second for the status screen to close. The way opens at once. The
    // item leaves her case once every lock it opens is open.
    for (const t of toolUses) {
      const pending = bit++;
      main.push(
        `if (ck(FG_LOCK, ${t.flag}, 1)) {`,
        `    if (ck(FG_ROOM, ${pending}, 1) && testitem(${t.item})) {`,
        `        set(FG_ROOM, ${pending}, 0);`,
        '        setw(4, 0, 0);',
        '    }',
        `    if (ck(FG_ROOM, ${pending}, 0) && cmpw(0, 4, 1, 0)) {`,
        `        set(FG_ROOM, ${pending}, 1);`,
        `        set(FG_LOCK, ${t.flag}, 0);`,
        ...(t.mark !== undefined ? [`        set(FG_COMMON, ${t.mark}, 0);`] : []),
        ...spendLines(t.item, t.step).map((l) => `        ${l}`),
        ...strandLines(t.step, t.item).map((l) => `        ${l}`),
        `        ${t.door}`,
        ...music.step(t.step, slug).map((l) => `        ${l}`),
        `        message(${t.done}, 255, 0);`,
        '    }',
        '}',
      );
    }
    const compiled: Compiled[] = scenes.map((sc, n) =>
      compileScene(sc, n, CUT_FLAGS.get(sc.id)!, { say, check: sceneChecks.get(sc.id), itemAction: (step) => keyItems.actions.get(step), freeAction: () => id++, freeBit: () => bit++, arrival: (from) => kit.doors?.find((d) => d.to === from)?.arrive, floor, theme: THEMES.get(sc.id), step: sc.trigger.on === 'use' ? played.get(sc.trigger.step) : undefined }),
    );
    for (const c of compiled) lines.push(...c.init);
    main.push(...compiled.flatMap((c) => c.main));
    // RE1's room action table has 24 slots.
    if (id > 24) throw new Error(`${slug}: ${id} room actions, the table has 24`);
    // Her line on taking the room's map: FG_ROOM marks the map as here when
    // the room loads, and main says the line the frame its flag clears.
    const mapHere = mapIn(slug);
    if (mapHere) {
      const b = bit++;
      lines.push(`if (ck(FG_ITEM, ${mapHere.flag}, 0)) {`, `    set(FG_ROOM, ${b}, 0);`, '}');
      main.push(`if (ck(FG_ROOM, ${b}, 0) && ck(FG_ITEM, ${mapHere.flag}, 1)) {`, `    set(FG_ROOM, ${b}, 1);`, `    message(${say(mapHere.found)}, 255, 0);`, '}');
    }
    if (bit > 29) throw new Error(`${slug}: its events need FG_ROOM bits up to ${bit - 1}, past the engine's from 29`);
    lines.push(...music.init(slug, CUT_FLAGS.get('cut-mine-collapse')));
    lines.push('return;', '', '// main procedure 0');
    const flag = entryFlags.get(slug);
    // A scene that greets her says her first thought itself.
    const greeted = scenes.some((sc) => sc.trigger.on === 'enter');
    if (flag !== undefined) {
      lines.push(`if (ck(FG_COMMON, ${flag}, 1)) {`, `    set(FG_COMMON, ${flag}, 0);`, ...(greeted ? [] : ['    message(128, 255, 0);']), '}');
    }
    lines.push(...main, 'return;', '');
    for (const c of compiled) lines.push(...c.event, '');
    writeFileSync(path.join(here, slug, 'room.c'), lines.join('\n'));
    writeFileSync(path.join(here, slug, 'room.msg.txt'), msgs.map((m, i) => message(i, m)).join('\n') + '\n');
    console.log(`${slug}: ${kit.doors?.length ?? 0} doors, ${kit.checks?.length ?? 0} checks${kit.saves ? ', a typewriter and a box' : ''}`);
  }
  // The hand-written rooms' ways into the kit rooms.
  for (const [slug, doors] of Object.entries(BUILT_DOORS)) {
    const file = path.join(here, slug, 'room.c');
    const text = readFileSync(file, 'utf8');
    const begin = '// KIT DOORS (day/scripts.ts writes these)';
    const end = '// END KIT DOORS';
    const lines = [begin];
    const rearm: string[] = [];
    for (const d of doors) {
      const target = bySlug.get(d.to)!;
      const drawn = kits.get(d.to)?.doors?.find((b) => b.to === slug)?.arrive;
      const arrive = drawn && onFloor(d.to, drawn);
      if (!arrive) {
        lines.push(`// To ${d.to}: not built yet.`);
        continue;
      }
      const walk = !isInside(bySlug.get(slug)!) && !isInside(target);
      const door = `door_aot_set(${d.id}, ${size(d.zone)}, ${doorAnim(slug, d.to, walk)}, ${roomName(target)}, ${arrive.x}, 0, ${arrive.z}, ${arrive.angle}, UNLOCKED, ${walk ? TOUCH : OPEN});`;
      lines.push(`// ${d.note}`);
      if (d.shut) {
        const { blocked, bit } = d.shut;
        const f = CUT_FLAGS.get(d.shut.scene);
        if (f === undefined) throw new Error(`${slug}: the way to ${d.to} waits for ${d.shut.scene}, which is no scene`);
        lines.push(
          `// Shut until ${d.shut.scene} has run (FG_COMMON ${f}); FG_ROOM ${bit} once the door is written.`,
          `if (ck(FG_COMMON, ${f}, 1)) {`, `    aot_set(${d.id}, ${size(d.zone)}, SCE_MESSAGE, 129, ${blocked}, 0, 255, 0, 0, 0);`, '} else {', `    ${door}`, `    set(FG_ROOM, ${bit}, 0);`, '}',
        );
        rearm.push(`// The way to ${d.to}, the moment ${d.shut.scene} starts.`, `if (ck(FG_COMMON, ${f}, 0) && ck(FG_ROOM, ${bit}, 1)) {`, `    set(FG_ROOM, ${bit}, 0);`, `    ${door}`, '}');
      } else lines.push(door);
    }
    lines.push(end);
    const at = text.indexOf(begin);
    let next = at >= 0 ? text.slice(0, at) + lines.join('\n') + text.slice(text.indexOf(end) + end.length) : text.replace('\nreturn;\n', `\n${lines.join('\n')}\nreturn;\n`);
    if (rearm.length || next.includes('// KIT DOORS MAIN (day/scripts.ts writes these)')) next = between(file, next, 'KIT DOORS MAIN', rearm);
    writeFileSync(file, next);
    console.log(`${slug}: ways into the kit rooms written`);
  }
  writeScriptedScenes();
}

/**
 * Rooms whose scripts are written by hand that hold scenes: the mansion's
 * save room, RE1's own (rooms/ROOM1000.c), and the ridge. Their scenes go
 * between markers in the script's init and main and after its last
 * procedure, and their lines after the room's own messages. `own` counts
 * those; `action` and `bit` are the first room action id and FG_ROOM bit the
 * script leaves free.
 */
const SCRIPTED: Record<string, { file: string; own: number; action: number; bit: number; arrive: Record<string, Arrive> }> = {
  save: { file: path.join(here, '..', 'rooms', 'ROOM1000'), own: 48, action: 9, bit: 12, arrive: { crawl: GAME_ROOMS.save!.arrive } },
  yard: { file: path.join(here, 'yard', 'room'), own: 15, action: 14, bit: 14, arrive: {} },
  ridge: { file: path.join(here, 'ridge', 'room'), own: 3, action: 3, bit: 0, arrive: {} },
};

function between(file: string, text: string, name: string, lines: readonly string[]): string {
  const begin = `// ${name} (day/scripts.ts writes these)`;
  const end = `// END ${name}`;
  const at = text.indexOf(begin);
  const stop = text.indexOf(end);
  if (at < 0 || stop < at) throw new Error(`${file} has no ${begin} ... ${end}`);
  return text.slice(0, at) + [begin, ...lines, end].join('\n') + text.slice(stop + end.length);
}

function writeScriptedScenes(): void {
  for (const [slug, room] of Object.entries(SCRIPTED)) {
    const script = `${room.file}.c`;
    const messages = `${room.file}.msg.txt`;
    const own = readFileSync(messages, 'utf8').split('\n').filter((l) => {
      const m = /^(\d+):/.exec(l);
      return m && Number(m[1]) < room.own;
    });
    if (own.length !== room.own) throw new Error(`${messages}: expected its own ${room.own} messages, found ${own.length}`);
    const msgs: string[] = [];
    const say = (text: string) => 128 + room.own + msgs.push(text) - 1;
    let action = room.action;
    let bit = room.bit;
    // A room with a scene record (renders/room.json) has its floor checked.
    const json = path.join(here, slug, 'renders', 'room.json');
    const kit = existsSync(json) ? (JSON.parse(readFileSync(json, 'utf8')) as KitJson) : undefined;
    const floor: Floor | undefined = kit && { bounds: kit.bounds, walls: kit.walls, voids: kit.voids, doors: [] };
    const compiled = scenesIn(slug).map((sc, n) =>
      compileScene(sc, n, CUT_FLAGS.get(sc.id)!, {
        say,
        freeAction: () => action++,
        freeBit: () => bit++,
        itemAction: () => undefined,
        arrival: (from) => room.arrive[from],
        floor,
        theme: THEMES.get(sc.id),
      }),
    );
    let text = readFileSync(script, 'utf8');
    text = between(script, text, 'CUTSCENES INIT', compiled.flatMap((c) => c.init));
    text = between(script, text, 'CUTSCENES MAIN', compiled.flatMap((c) => c.main));
    const events = '// CUTSCENE EVENTS (day/scripts.ts writes these, to the end of the file)';
    const at = text.indexOf(events);
    if (at < 0) throw new Error(`${script} has no ${events}`);
    text = text.slice(0, at) + [events, ...compiled.flatMap((c) => ['', ...c.event])].join('\n') + '\n';
    writeFileSync(script, text);
    writeFileSync(messages, [...own, ...msgs.map((m, i) => message(room.own + i, m))].join('\n') + '\n');
    console.log(`${slug}: ${compiled.length} scenes written into its hand-written script`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
