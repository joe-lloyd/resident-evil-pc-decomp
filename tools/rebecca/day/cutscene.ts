// How a cutscene of her day is described, and how it becomes RE1 script.
//
// RE1's cutscenes are event scripts (EVT): a room's main procedure starts one
// with evt_exec, and it runs a frame at a time beside the game, cutting the
// camera, walking people about, playing their animations and showing lines.
// docs/REBECCA_CUTSCENES.md says how to make one; day/cutscenes.ts holds them.
//
// A scene is a room, what starts it, the people in it and a list of beats.
// `compileScene` turns it into the lines it adds to the room's init and main
// procedures and its event procedure, in `rae asm` text. The recipe is the
// mansion save room's (ROOM1000): letterbox bars and her controls off at the
// start, both back and the camera free at the end.
import { EVENT_FLAGS } from './events.ts';
import type { Floor } from './foes.ts';
import type { Theme } from '../music/table.ts';

/** Her case's slots. */
const BAG_SLOTS = 6;

/**
 * The people of her day, and Chris at the end: RE1 character models
 * (docs/REBECCA_NPC.md). `double` is RE1's own Rebecca as a person, standing
 * in for her where she must sit: her own model has no sitting animation.
 */
export const PEOPLE = {
  hal: { entity: 34, name: 'Hal' },
  dana: { entity: 33, name: 'Dana' },
  chris: { entity: 32, name: 'Chris' },
  double: { entity: 35, name: 'Rebecca (her double)' },
} as const;
export type Person = keyof typeof PEOPLE;
export type Who = 'her' | Person;

/** A place on the floor, in game units; angle 0 faces +X, 1024 -Z, 2048 -X, 3072 +Z. */
export interface Spot {
  readonly x: number;
  readonly z: number;
  readonly angle?: number;
}
export type Rect = { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number };

/** An animation and the frame to hold, for someone standing still in it (a man lying dead is 4, 29). */
export type Pose = readonly [anim: number, frame: number];

export type Beat =
  /** Cut to one of the room's cameras. */
  | { readonly kind: 'cut'; readonly camera: number }
  /** Stand someone somewhere at once. */
  | { readonly kind: 'place'; readonly who: Who; readonly at: Spot }
  /** Walk (or run) someone to a spot; the scene waits until they get there. */
  | { readonly kind: 'walk'; readonly who: Who; readonly to: Spot; readonly run: boolean }
  /** Turn someone on the spot to face a point; the scene waits. */
  | { readonly kind: 'face'; readonly who: Who; readonly to: Spot }
  /** Play one of a person's animations; the scene waits for its end, unless it loops. */
  | { readonly kind: 'anim'; readonly who: Person; readonly anim: number; readonly loop: boolean }
  /** A line in the message box; the scene waits until the player closes it. A person's line has them gesture as they say it. */
  | { readonly kind: 'say'; readonly text: string; readonly by: Who }
  /** Wait, in frames (30 a second). */
  | { readonly kind: 'wait'; readonly frames: number }
  /** Fade the screen to black, or back. */
  | { readonly kind: 'fade'; readonly to: 'black' | 'clear' }
  /** Shake the screen, or stop. */
  | { readonly kind: 'shake'; readonly on: boolean }
  /** Take a person out of the room. */
  | { readonly kind: 'gone'; readonly who: Person }
  /** Hand her a key item lying in the room (by its plan step): the game's own pickup screen. */
  | { readonly kind: 'give'; readonly item: string; readonly full: string }
  /** Raw SCD commands, run as the scene reaches them (the yard's dog let go). */
  | { readonly kind: 'scd'; readonly lines: readonly string[] }
  /** Stand the next of the room's held enemies (a `holds` scene), in their slots' order, still held: a second pack stands the ones after the first's. */
  | { readonly kind: 'pack'; readonly at: readonly Spot[] }
  /** Send the held enemies at the nearest person in the room: the dog's behaviour 13 (Cerberus.cpp, a port addition). */
  | { readonly kind: 'attack' }
  /** Let the held enemies go: behaviour 12, the stalk, as the yard's dog is let go. */
  | { readonly kind: 'loose' }
  /** In a `use` scene: stand the live enemies the step takes away, in their slots' order, held. A dead one lies where it fell. */
  | { readonly kind: 'herd'; readonly at: readonly Spot[] }
  /** Run the herd straight ahead, the way each faces, for this many frames, then hold them: the dog's behaviour 14 (Cerberus.cpp, a port addition). */
  | { readonly kind: 'dash'; readonly frames: number }
  /** In a `use` scene: the step happens now, with its `done` line. What it takes away stays in sight until the scene ends. */
  | { readonly kind: 'happens' };

export const cut = (camera: number): Beat => ({ kind: 'cut', camera });
export const place = (who: Who, at: Spot): Beat => ({ kind: 'place', who, at });
export const walk = (who: Who, to: Spot): Beat => ({ kind: 'walk', who, to, run: false });
export const run = (who: Who, to: Spot): Beat => ({ kind: 'walk', who, to, run: true });
export const face = (who: Who, to: Spot): Beat => ({ kind: 'face', who, to });
export const anim = (who: Person, n: number, loop = false): Beat => ({ kind: 'anim', who, anim: n, loop });
/** Her line: a thought plain, speech in quotes. */
export const say = (text: string): Beat => ({ kind: 'say', text, by: 'her' });
/** A person's line, in quotes. */
export const line = (by: Person, text: string): Beat => ({ kind: 'say', text, by });
export const wait = (frames: number): Beat => ({ kind: 'wait', frames });
export const fade = (to: 'black' | 'clear'): Beat => ({ kind: 'fade', to });
export const shake = (on: boolean): Beat => ({ kind: 'shake', on });
export const gone = (who: Person): Beat => ({ kind: 'gone', who });
export const give = (item: string, full: string): Beat => ({ kind: 'give', item, full });
export const scd = (...lines: string[]): Beat => ({ kind: 'scd', lines });
export const pack = (...at: Spot[]): Beat => ({ kind: 'pack', at });
export const attack = (): Beat => ({ kind: 'attack' });
export const loose = (): Beat => ({ kind: 'loose' });
export const herd = (...at: Spot[]): Beat => ({ kind: 'herd', at });
export const dash = (frames: number): Beat => ({ kind: 'dash', frames });
export const happens = (): Beat => ({ kind: 'happens' });

/** What starts a scene. It runs once: its flag is set as it starts. */
export type Trigger =
  /**
   * The first time she is in the room. Through its door from `from` (a room
   * slug), she starts at that door's arrival; without one (the ridge, where
   * her day starts) she stays where she is. An optional check provides a
   * reminder at the object after the scene. Only entry starts the scene.
   */
  | { readonly on: 'enter'; readonly from?: string; readonly check?: string }
  /** Pressing action at the scene's thing to examine: the room's check whose text starts with `check`. */
  | { readonly on: 'check'; readonly check: string }
  /** Walking into a part of the floor. */
  | { readonly on: 'zone'; readonly zone: Rect }
  /** A puzzle step of day/events.ts having happened, here. */
  | { readonly on: 'step'; readonly step: string }
  /** Using a puzzle step's item at its spot, here: the scene plays it, and the step happens at its `happens` beat. */
  | { readonly on: 'use'; readonly step: string };

/** Someone in the scene: where they stand until it runs, and, if they stay, where and how after. */
export interface Cast {
  readonly who: Person;
  readonly at: Spot;
  readonly pose?: Pose;
  readonly after?: Spot & { readonly pose?: Pose };
}

export interface Cutscene {
  /** Its tracker row (plan/todo.ts CUTSCENES), such as cut-phone. */
  readonly id: string;
  /** The room's slug (day/rooms.ts), or 'save' for the mansion's save room. */
  readonly room: string;
  readonly trigger: Trigger;
  /**
   * Story flags needed before an entry scene can start. Item flags clear when
   * taken. Until they are met, its people are not in the room either.
   */
  readonly requires?: readonly { readonly bank: 'FG_COMMON' | 'FG_ITEM'; readonly flag: number; readonly set: boolean }[];
  /**
   * The room's enemies wait for the scene instead of staying away until her
   * next visit: until it has run they are set held (behaviour 0x80, the
   * script's) and out of sight, and its beats stand them (pack) and let them
   * go (loose). Only init can set an enemy, so they are always set.
   */
  readonly holds?: boolean;
  readonly cast?: readonly Cast[];
  readonly beats: readonly Beat[];
  /** What examining the object says once the scene has run. */
  readonly after?: string;
  /**
   * A story flag after which the scene can no longer
   * start (Hal dead, the phone call too late). From then examining the thing
   * says the check's own line if the scene never ran, or `after` if it did.
   */
  readonly lapse?: { readonly bank: 'FG_COMMON'; readonly flag: number; readonly after: string };
}

/** What a room gives the compiler: its message ids, its free room-action ids and FG_ROOM bits. */
export interface RoomContext {
  /** Add a line to the room's messages; returns its id for message(). */
  readonly say: (text: string) => number;
  /** The room action and message for the object associated with the scene. */
  readonly check?: { readonly id: number; readonly zone: Rect; readonly message: number };
  /** A free room action id, for a zone trigger. */
  readonly freeAction: () => number;
  /** The room action and FG_ITEM flag of the key item lying in the room. */
  readonly itemAction: (step: string) => { id: number; flag: number } | undefined;
  /** A free FG_ROOM bit in word 0 (cleared as the room loads). */
  readonly freeBit: () => number;
  /** Where she arrives through the room's door from another room, by its slug. */
  readonly arrival: (from: string) => Spot | undefined;
  /** The room's floor, which every walk must keep to; RE1's own rooms have no records of it. */
  readonly floor?: Floor;
  /** The theme that scores the scene (music/table.ts themes), over the room's own music while it runs. */
  readonly theme?: Theme;
  /** What a `use` scene's step does as it happens, its line, and the enemies it takes away. */
  readonly step?: { readonly happen: readonly string[]; readonly done: number; readonly foes: readonly { readonly slot: number; readonly flag: number }[] };
}

/** How far a dog dashes in this many frames: 20 a frame faster each frame, up to 240 (cerberus_beh_dash). */
const dashed = (frames: number) => Array.from({ length: frames }, (_, i) => Math.min(20 * (i + 1), 240)).reduce((a, b) => a + b, 0);

/** How far a walker keeps from walls, gaps and doors: her body's reach. */
const CLEAR = 400;

/**
 * Whether a straight walk from `a` to `b` keeps to the floor: inside its
 * edge, clear of walls and gaps, and out of the doors, which would take her
 * out of the room. A walk is a straight line in the engine, and one that
 * meets a wall never arrives, so the scene would wait for ever.
 */
export function clearWalk(floor: Floor, a: Spot, b: Spot): boolean {
  const out = (r: Rect, x: number, z: number, pad: number) => x < r.x0 - pad || x > r.x1 + pad || z < r.z0 - pad || z > r.z1 + pad;
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 100));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    const fb = floor.bounds;
    if (x < fb.x0 + CLEAR || x > fb.x1 - CLEAR || z < fb.z0 + CLEAR || z > fb.z1 - CLEAR) return false;
    if (![...floor.walls, ...(floor.voids ?? [])].every((w) => out(w, x, z, CLEAR))) return false;
    // She may start in a door's reach, having just come in; she must not walk into one.
    if (i > 0 && !floor.doors.every((d) => out(d.zone, x, z, 0))) return false;
  }
  return true;
}

export interface Compiled {
  readonly init: string[];
  readonly main: string[];
  readonly event: string[];
}

/** Enemy slots the people take: after the room's foes (day/foes.ts counts up from 0), within the 8 RE1 rooms use. */
const PERSON_SLOTS = [6, 7] as const;
/**
 * FG_ROOM bit the people and the player raise when a walk, turn or animation
 * ends (anim_pose's and anim_play's last operand), as the mansion's events
 * use 62: word 1, which the engine clears every frame.
 */
const DONE_BIT = 62;
/** Gestures a person makes while talking, in turn: RE1's people share these (ROOM1000's talk). */
const TALK = [34, 33, 37, 35] as const;
/** Where a person who has left the room stands: far off every camera. */
const OUT_OF_SIGHT = -30000;
/** The idle loop in the people's built models (npc/people.ts swaps it into 0). */
const IDLE = 0;

const size = (z: Rect) => `${z.x0}, ${z.z0}, ${z.x1 - z.x0}, ${z.z1 - z.z0}`;

/** The slot each of the scene's people takes. */
export function slots(scene: Pick<Cutscene, 'cast'>): Map<Person, number> {
  const cast = scene.cast ?? [];
  if (cast.length > PERSON_SLOTS.length) throw new Error(`a scene can hold ${PERSON_SLOTS.length} people`);
  return new Map(cast.map((c, i) => [c.who, PERSON_SLOTS[i]!]));
}

/** The enemy() line that stands a person somewhere, in a pose or idle. */
function spawn(who: Person, slot: number, at: Spot, pose: Pose = [0, 0]): string {
  return `enemy(${PEOPLE[who].entity}, 0, 255, 1, 2, 0, 0, ${at.angle ?? 0}, 0, 0, ${at.x}, 0, ${at.z}, ${slot}, ${pose[0]}, ${pose[1]}, 0);  // ${PEOPLE[who].name}`;
}

/**
 * The scene as the lines it adds to its room. `event` is the index of its
 * event procedure in the room, `flag` its FG_COMMON flag.
 */
export function compileScene(scene: Cutscene, event: number, flag: number, room: RoomContext): Compiled {
  const slot = slots(scene);
  const slotOf = (who: Person) => {
    const s = slot.get(who);
    if (s === undefined) throw new Error(`${scene.id}: ${who} is not in its cast`);
    return s;
  };
  const init: string[] = [`// ${scene.id} (day/cutscenes.ts): its people, and what starts it. FG_COMMON ${flag} once it has run.`];
  const main: string[] = [];
  const ev: string[] = [`// event procedure ${event}`, `// ${scene.id} (day/cutscenes.ts)`];

  // The people: as they are until the scene, once what it needs has
  // happened, and after it if they stay.
  const needs = (scene.requires ?? []).map((r) => `ck(${r.bank}, ${r.flag}, ${r.set ? 0 : 1})`);
  const idle: number[] = [];
  for (const c of scene.cast ?? []) {
    const s = slotOf(c.who);
    const before = needs.length ? [`    if (${needs.join(' && ')}) {`, `        ${spawn(c.who, s, c.at, c.pose)}`, '    }'] : [`    ${spawn(c.who, s, c.at, c.pose)}`];
    init.push(`if (ck(FG_COMMON, ${flag}, 1)) {`, ...before, ...(c.after ? ['} else {', `    ${spawn(c.who, s, c.after, c.after.pose)}`] : []), '}');
    if (!c.pose) idle.push(s);
  }
  // A person's first update clears its idle (npc_state0_init), so on the
  // second frame each idle one is given idle 9, which loops animation 0
  // (lookout/room.c): `armed` marks the first frame, `ready` that it is done.
  let ready: number | undefined;
  if (idle.length) {
    const armed = room.freeBit();
    ready = room.freeBit();
    main.push(
      `if (${[`ck(FG_COMMON, ${flag}, 1)`, ...needs, `ck(FG_ROOM, ${ready}, 1)`].join(' && ')}) {`,
      `    if (ck(FG_ROOM, ${armed}, 0)) {`,
      ...idle.map((s) => `        eml_state(0, ${s}, 2, 9, 0);`),
      `        set(FG_ROOM, ${ready}, 0);`,
      '    }',
      `    set(FG_ROOM, ${armed}, 0);`,
      '}',
    );
  }

  // What starts it. The room's main procedure starts it once (evt_exec), or
  // the engine does from a room action (SCE_EVENT), which the scene then takes
  // away so it can't start twice.
  const start = `evt_exec(0, 9, ${event});`;
  const begin: string[] = [`set(FG_COMMON, ${flag}, 0);`];
  const t = scene.trigger;
  switch (t.on) {
    case 'enter':
    case 'step': {
      const when = [`ck(FG_COMMON, ${flag}, 1)`, 'ck(FG_STATUS, 15, 1)', ...needs];
      if (scene.lapse) when.push(`ck(${scene.lapse.bank}, ${scene.lapse.flag}, 1)`);
      if (t.on === 'step') {
        const f = EVENT_FLAGS.get(t.step);
        if (f === undefined) throw new Error(`${scene.id}: no puzzle step ${t.step} in events.ts`);
        when.push(`ck(FG_COMMON, ${f}, 0)`);
      }
      // With people about, not before their idle is set: the scene would set them going first.
      if (ready !== undefined) when.push(`ck(FG_ROOM, ${ready}, 0)`);
      // An entry scene puts the bars up as it starts, not a frame later in its
      // event, so another scene of the room that could start on the same
      // frame (the tower's view and its radio) waits for this one to end.
      const bars = t.on === 'enter' ? ['    set(FG_STATUS, 15, 0);'] : [];
      main.push(`if (${when.join(' && ')}) {`, `    set(FG_COMMON, ${flag}, 0);`, ...bars, `    ${start}`, '}');
      break;
    }
    case 'check':
      break; // The action below starts it.
    case 'use':
      break; // The step's own block in main starts it (scripts.ts).
    case 'zone': {
      const id = room.freeAction();
      init.push(`if (ck(FG_COMMON, ${flag}, 1)) {`, `    aot_set(${id}, ${size(t.zone)}, SCE_EVENT, 1, 9, 0, ${event}, 0, 0, 0);`, '}');
      begin.push(`aot_reset(${id}, SCE_NONE, 129, 0, 0, 0);`);
      break;
    }
    default: {
      const never: never = t;
      throw new Error(`unknown trigger ${JSON.stringify(never)}`);
    }
  }

  // An entry scene can leave a reminder on an object without making it a
  // second trigger. The same story flag governs both the call and its recap.
  if ('check' in t && t.check !== undefined) {
    const c = room.check;
    if (!c) throw new Error(`${scene.id}: no check in ${scene.room} starts with "${t.check}"`);
    const check = (message: number) => `aot_set(${c.id}, ${size(c.zone)}, SCE_MESSAGE, 129, ${message}, 0, 255, 0, 0, 0);`;
    const thereafter = check(room.say(scene.after ?? '...'));
    const before = t.on === 'check'
      ? `aot_set(${c.id}, ${size(c.zone)}, SCE_EVENT, 129, 9, 0, ${event}, 0, 0, 0);`
      : check(c.message);
    const lines = (first: string, later: string) => [`if (ck(FG_COMMON, ${flag}, 1)) {`, `    ${first}`, '} else {', `    ${later}`, '}'];
    const live = lines(before, thereafter);
    const lapse = scene.lapse;
    if (lapse) {
      const lapsed = lines(check(c.message), check(room.say(lapse.after)));
      init.push(`if (ck(${lapse.bank}, ${lapse.flag}, 1)) {`, ...live.map((l) => `    ${l}`), '} else {', ...lapsed.map((l) => `    ${l}`), '}');
    } else init.push(...live);
    begin.push(thereafter);
  }

  // Its flag, the letterbox bars on (FG_STATUS 15: g_main_state_flags
  // 0x10000) and her controls off (FG_6 23: g_message_flags 0x100). A scene
  // a step starts waits for the step's own line to close first.
  if (t.on === 'step') ev.push('wait_voice();');
  // Stage 7 is no stage: her mode plays the group now (CmdFunctions.cpp cmd_room_bgm_state_set).
  if (room.theme) begin.push(`tbl37_set(7, ${room.theme.group}, ${room.theme.state});   // its theme`);
  ev.push('scd {', ...begin.map((l) => `    ${l}`), '    set(FG_STATUS, 15, 0);', '    set(FG_6, 23, 1);', '    return;', '}');

  // Where each walker is, as far as the scene knows, so each walk can be checked.
  const where = new Map<Who, Spot>((scene.cast ?? []).map((c) => [c.who, c.at]));
  if (t.on === 'enter' && t.from !== undefined) {
    const at = room.arrival(t.from);
    if (!at) throw new Error(`${scene.id}: ${scene.room} has no door from ${t.from}`);
    ev.push(`dir_set(0, 0, ${at.angle ?? 0}, 0, ${at.x}, 0, ${at.z});  // her, in from ${t.from}`);
    where.set('her', at);
  }

  const entity = (who: Who) => (who === 'her' ? 'set_entity(ENT_PLAYER, 0);' : `set_entity(ENT_ENEMY, ${slotOf(who)});`);
  const waitDone = ['do {', '    yield();', `} while (ck(FG_ROOM, ${DONE_BIT}, 1));`];
  const animBlock = (who: Who, ops: string[]) => [entity(who), 'anim_begin();', ...ops.map((o) => `    ${o}`), who === 'her' ? 'anim_end_release();' : 'anim_end();'];
  let talk = 0;
  let packed = 0;
  let herded: readonly Spot[] = [];
  const step = () => {
    if (t.on !== 'use' || !room.step) throw new Error(`${scene.id}: herd and happens need a scene that plays a step`);
    return room.step;
  };
  if (t.on === 'use' && scene.beats.filter((b) => b.kind === 'happens').length !== 1) throw new Error(`${scene.id}: a scene that plays a step makes it happen once`);
  for (const b of scene.beats) {
    switch (b.kind) {
      case 'cut':
        ev.push(`cutnext(${b.camera});`);
        break;
      case 'place':
        where.set(b.who, b.at);
        ev.push(
          b.who === 'her'
            ? `dir_set(0, 0, ${b.at.angle ?? 0}, 0, ${b.at.x}, 0, ${b.at.z});  // her`
            : `pos_set(${slotOf(b.who)}, 0, ${b.at.angle ?? 0}, 0, ${b.at.x}, 0, ${b.at.z});  // ${PEOPLE[b.who].name}`,
        );
        break;
      case 'walk': {
        const from = where.get(b.who);
        if (from && room.floor && !clearWalk(room.floor, from, b.to)) throw new Error(`${scene.id}: ${b.who === 'her' ? 'her' : PEOPLE[b.who].name + "'s"} walk from (${from.x}, ${from.z}) to (${b.to.x}, ${b.to.z}) leaves the floor or meets a wall`);
        where.set(b.who, b.to);
        // anim_pose behaviour 2 walks to the point, 3 runs (npc_scd_02, player_scd_behavior_02).
        ev.push(`// ${b.who === 'her' ? 'She' : PEOPLE[b.who].name} ${b.run ? 'runs' : 'walks'} to (${b.to.x}, ${b.to.z}).`, ...animBlock(b.who, [`anim_pose(${b.run ? 3 : 2}, ${b.to.x}, ${b.to.z}, ${DONE_BIT});`]), ...waitDone);
        break;
      }
      case 'face':
        ev.push(...animBlock(b.who, [`anim_pose(6, ${b.to.x}, ${b.to.z}, ${DONE_BIT});`]), ...waitDone);
        break;
      case 'anim':
        ev.push(...animBlock(b.who, [`anim_play(${b.anim}, ${DONE_BIT}, 0);`, ...(b.loop ? ['anim_flags(0, 16);'] : [])]), ...(b.loop ? [] : waitDone));
        break;
      case 'say': {
        const id = room.say(b.text);
        // Someone in the room gestures as they talk; a voice on the phone just talks.
        const talker = b.by !== 'her' && slot.has(b.by) ? b.by : undefined;
        if (talker) ev.push(...animBlock(talker, [`anim_play(${TALK[talk++ % TALK.length]}, 63, 0);`, 'anim_flags(0, 16);']));
        ev.push(`message(${id}, 0, 0);  // ${b.by === 'her' ? 'her' : PEOPLE[b.by].name}`, 'wait_voice();');
        if (talker) ev.push(...animBlock(talker, [`anim_play(${IDLE}, 63, 0);`, 'anim_flags(0, 16);']));
        break;
      }
      case 'wait':
        ev.push(`sleep(${b.frames});`);
        break;
      case 'fade':
        // The special room light (SCD 0x1C) as ROOM1000 fades for Rebecca's
        // treatment: a subtractive rect stepped 256 a frame. To black, hold
        // it; back, let it run below 0, where the engine stops drawing it.
        ev.push(...(b.to === 'black' ? ['timer_setup(2, 0, 1, 7, 0);', 'sleep(120);', 'timer_setup(2, 0, 0, 7, 0);'] : ['timer_setup(2, 0, 255, 7, 0);', 'sleep(150);', 'timer_setup(2, 0, 0, 7, 0);']));
        break;
      case 'shake':
        // FG_STATUS 62: g_main_state_flags2 bit 1, the screen shake.
        ev.push(`set(FG_STATUS, 62, ${b.on ? 0 : 1});`);
        break;
      case 'gone':
        // Out of the room: stood far outside every camera. Clearing the slot's
        // status instead leaves g_enemy_count one too high, and the next shot
        // reads a slot that isn't there (apply_weapon_damage).
        ev.push(`pos_set(${slotOf(b.who)}, 0, 0, 0, ${OUT_OF_SIGHT}, 0, ${OUT_OF_SIGHT});  // ${PEOPLE[b.who].name} leaves`);
        break;
      case 'give': {
        const pickup = room.itemAction(b.item);
        if (!pickup) throw new Error(`${scene.id}: no ${b.item} lies in ${scene.room}`);
        // Byte 7 is totalHeldItems. Keep give_item last: it returns 0, which
        // sends the SCD interpreter to an enclosing condition's fallback.
        ev.push(
          `// She takes the ${b.item} if she has room.`,
          'scd {',
          `    if (ck(FG_ITEM, ${pickup.flag}, 0)) {`,
          `        if (cmpb(7, 2, ${BAG_SLOTS})) {`,
          `            message(${room.say(b.full)}, 0, 0);`,
          '        } else {',
          '            set(FG_6, 23, 0);',
          `            give_item(${pickup.id}, 4, 129);`,
          '        }',
          '    }',
          '    return;',
          '}',
          'sleep(1);',
          'set(FG_6, 23, 1);',
          'wait_voice();',
        );
        break;
      }
      case 'scd':
        ev.push(...b.lines);
        break;
      case 'pack':
        if (!scene.holds) throw new Error(`${scene.id}: pack needs a scene that holds the room's enemies`);
        b.at.forEach((p, i) => ev.push(`pos_set(${packed + i}, 0, ${p.angle ?? 0}, 0, ${p.x}, 0, ${p.z});  // a held enemy`));
        packed += b.at.length;
        break;
      case 'attack':
        if (!packed) throw new Error(`${scene.id}: attack before pack`);
        // Behaviour 13: each runs at the nearest person and bites at them there.
        ev.push('scd {', ...Array.from({ length: packed }, (_, i) => `    eml_state(0, ${i}, 0, 13, 0);`), '    return;', '}');
        break;
      case 'loose':
        if (!packed) throw new Error(`${scene.id}: loose before pack`);
        // Behaviour 12 (cmd_enemy_prop_set sub-command 0), as cut-dog lets the yard's dog go.
        ev.push('scd {', ...Array.from({ length: packed }, (_, i) => `    eml_state(0, ${i}, 0, 12, 0);`), '    return;', '}');
        break;
      case 'herd': {
        const foes = step().foes;
        herded = b.at;
        if (b.at.length !== foes.length) throw new Error(`${scene.id}: herd names ${b.at.length} places for ${foes.length} enemies`);
        ev.push('scd {', ...foes.flatMap((f, i) => {
          const p = b.at[i]!;
          return [`    if (ck(FG_ENEMY, ${f.flag}, 1)) {`, `        eml_state(0, ${f.slot}, 0, 128, 0);`, `        pos_set(${f.slot}, 0, ${p.angle ?? 0}, 0, ${p.x}, 0, ${p.z});`, '    }'];
        }), '    return;', '}');
        break;
      }
      case 'dash': {
        if (!herded.length) throw new Error(`${scene.id}: dash before herd`);
        const far = dashed(b.frames);
        herded = herded.map((p) => {
          const turn = ((p.angle ?? 0) * Math.PI) / 2048;
          const to = { ...p, x: Math.round(p.x + Math.cos(turn) * far), z: Math.round(p.z - Math.sin(turn) * far) };
          if (room.floor && !clearWalk(room.floor, p, to)) throw new Error(`${scene.id}: the dash from (${p.x}, ${p.z}) to (${to.x}, ${to.z}) leaves the floor or meets a wall`);
          return to;
        });
        const send = (behaviour: number) => ['scd {', ...step().foes.flatMap((f) => [`    if (ck(FG_ENEMY, ${f.flag}, 1)) {`, `        eml_state(0, ${f.slot}, 0, ${behaviour}, 0);`, '    }']), '    return;', '}'];
        ev.push(...send(14), `sleep(${b.frames});`, ...send(128));
        break;
      }
      case 'happens':
        ev.push('scd {', ...step().happen.map((l) => `    ${l}`), '    return;', '}', `message(${step().done}, 0, 0);  // her`, 'wait_voice();');
        break;
      default: {
        const never: never = b;
        throw new Error(`unknown beat ${JSON.stringify(never)}`);
      }
    }
  }

  // The end: the people still here back to their idle, her back to standing,
  // then the bars off, the camera free to follow her and her controls back.
  const staying = (scene.cast ?? []).filter((c) => !c.after?.pose && !scene.beats.some((b) => b.kind === 'gone' && b.who === c.who));
  for (const c of staying) ev.push(...animBlock(c.who, ['anim_idle();']), `eml_state(0, ${slotOf(c.who)}, 2, 9, 0);`);
  ev.push(
    'set_entity(ENT_PLAYER, 0);',
    'anim_begin();',
    '    anim_idle();',
    'anim_end_release();',
    'scd {',
    // What the step took away, out of the room on the cut back to her.
    ...(t.on === 'use' ? step().foes.map((f) => `    eml_state(0, ${f.slot}, 3, 0, 0);`) : []),
    ...(room.theme ? ['    tbl37_set(7, 0, 255);   // the room\'s own music again'] : []),
    '    set(FG_STATUS, 15, 1);',
    '    cut_auto(0);',
    '    set(FG_6, 23, 0);',
    '    return;',
    '}',
    'return;',
  );
  return { init, main, event: ev };
}
