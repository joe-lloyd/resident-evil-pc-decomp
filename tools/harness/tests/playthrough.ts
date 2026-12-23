// Play Rebecca's whole day from a new game to the save room, the way a
// player would and with nothing set by hand: no flags, no items given, no
// jumps between rooms. God mode (--god) keeps her alive and kills what she
// hits, so the run is about the route, not the fights.
//
// Act 1 is day.ts's stretches. From the gorge on, each job of the day is a
// goal (itinerary.ts); Jev picks the next among those whose needs are done, and she
// walks there through the doors the room scripts have (world.ts). Every room
// change is checked against the door she took, and every state line for a
// jump no walk makes: those are the glitches this run is for.
//
//   TYPESAFE_API_KEY=$(ssh vault get typesafe-api-key) OVERLAY=<REB build folder> \
//     RE1_LAB_GAME_DIR='D:\Games\RE1-files' RE1_LAB_REPO_DIR='C:\Users\joell\Tools\re1-files' PORT=7811 \
//     node tools/harness/tests/playthrough.ts [--quarter <1-4>] [--from <checkpoint.json>] [--way <name>]
//
// --quarter plays one quarter of the day (itinerary.ts QUARTERS) and stops: four can run
// side by side, each on its own PORT. The first starts from a new game. A
// later one starts from --from, or else the last quarter's end in SNAPS if a
// run saved one, or else from Act 1's end (day.ts ACT1_END) set up with what
// the earlier quarters' jobs give (their flags, keys and items): a start made
// up from the plan, which the report marks as such. Every run saves a checkpoint to SNAPS
// (default OUT/snaps) after each job and at its end, so the quarters stitch:
// each one's start is the one before's end.
//
// --way plays one of the plan's other ways (WAYS) from --from, a checkpoint
// saved just before it, and checks what that way must do.
//
// Without TYPESAFE_API_KEY the next goal is the nearest. RECORD=<name>
// films it, from her first moment of play (lab.ts startFilm). --overlay draws what blocks her, the doors and the zones
// on the picture (docs/TEST_MODE.md).
import path from 'node:path';
import { fetch, finishFilm, open, startFilm } from '../lab.ts';
import { DiedError, ROUNDS_OF, StuckError, approach, check, fight, goTo, inControl, settle, useDoor, useDoorZones, useFightBack, useItem, useReading } from '../flows.ts';
import { choice } from '../jev.ts';
import { Key, type GameLink } from '../link.ts';
import { Bank, flag, screen, type GameState } from '../state.ts';
import { ACT1_END, CROW, STRETCHES, reach, stretchNames } from '../day.ts';
import { Run } from '../scenario.ts';
import { load, restore, save, take, type Checkpoint } from '../checkpoint.ts';
import { existsSync, mkdirSync } from 'node:fs';
import { doorTarget, loadWorld, route, slugAt, type Door, type Pickup, type Slug, type Zone } from '../world.ts';
import { CUT_FLAGS, scenesIn } from '../../rebecca/day/cutscenes.ts';
import { EVENTS, EVENT_FLAGS, MARK_FLAGS } from '../../rebecca/day/events.ts';
import { DOCUMENTS } from '../../rebecca/files/documents.ts';
import { read } from './floor.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { DAY, GOALS, ITEM, quarterGoals, readyGoals, type Goal } from '../itinerary.ts';

const dayRoomOf = (slug: string) => {
  const r = dayRooms.find((x) => x.slug === slug);
  if (!r) throw new Error(`no room ${slug}`);
  return r;
};

const world = loadWorld();
/**
 * The ways a worked thing opens (events.ts `opens`): shut until its flag is
 * raised, and from the far side too where it is worked from one side only
 * (`behind`: the line gate's release, the skid road's chain, the adit's
 * boards). The room scripts keep a door there all along and show the
 * blocked line instead (day/scripts.ts), so world.ts reads them as open.
 */
const EVENT_WAYS = EVENTS.flatMap((e) => {
  if (!e.opens) return [];
  const from = e.opens.from ?? e.room;
  const flag = EVENT_FLAGS.get(e.step)!;
  return [{ from, to: e.opens.to, flag }, ...(e.opens.behind ? [{ from: e.opens.to, to: from, flag }] : [])];
});
const ADDER = 10;
/**
 * She stops to fight only what comes this close: god mode keeps her alive, and
 * a dog pacing a far corner (the woods' second) would hold her for minutes.
 */
const FIGHT_BACK = 2500;
/** FG_ITEM flags from 230 are her files (files/documents.ts). */
const isFile = (p: Pickup) => p.flag >= 230 && p.flag < 240;


// ---------------------------------------------------------------------------
// The plan's other ways, each played on its own (--way) from the checkpoint
// named in its comment, saved by a run of the day just before it
// ---------------------------------------------------------------------------

/** RE1's three zombie ids: the camp's loggers wear all three (rebecca/npc/zombies.ts). */
const ZOMBIES = [0, 1, 17];
const DOG = 2;
interface Press { spot: string; before: number; after: number }
/** What a way's run saw: the end, her health at each switch, and the live enemies in each room it visited. */
interface Seen { end: GameState; presses: readonly Press[]; arrivals: ReadonlyMap<string, readonly number[]> }
interface Way {
  /** Its jobs: in place of the day's of the same id, or new. */
  goals: Goal[];
  /** Enemies she does not shoot, as the way needs them alive. */
  spare?: number[];
  /** It hurts her, so god mode is off while she works its switches. */
  hurt?: true;
  /** What went wrong, read from what the run saw. */
  checks: (seen: Seen) => string[];
}
const seenThere = (seen: Seen, visit: string, types: readonly number[]) => seen.arrivals.get(visit)?.filter((t) => types.includes(t)).length ?? -1;
const unless = (ok: boolean, what: string) => (ok ? [] : [what]);
const lockOf = (from: Slug, to: Slug) => world.doors.find((d) => d.from === from && d.to === to)?.lock?.flag;

const WAYS: Record<string, Way> = {
  tower: {
    goals: [{ id: 'tower-down', needs: [], kind: 'visit', room: 'tower-foot', from: 'tower-stairs' }],
    checks: ({ end }) => unless(here(end) === 'tower-foot', 'the stairs should lead down to the tower foot'),
  },
  // after-empty-can: a wrong breaker first, then the order the sketch gives.
  shock: {
    goals: [{ id: 'line-on', needs: [], kind: 'event', room: 'switch', spots: ['breaker-1', 'breaker-5', 'breaker-4', 'breaker-3', 'breaker-2', 'breaker-1'] }],
    hurt: true,
    checks: ({ presses }) => [
      ...unless(presses[0] !== undefined && presses[0].before - presses[0].after === 12, `a wrong breaker should take 12 health: ${presses[0]?.before} to ${presses[0]?.after}`),
      ...unless(presses.slice(1).every((p) => p.after === p.before), 'a breaker in the right order hurt her'),
    ],
  },
  // after-cutters: the bell calls the loggers in, then the cutters on the workshop make no difference.
  bell: {
    goals: [
      { id: 'ring-bell', needs: [], kind: 'event', room: 'camp-yard' },
      { id: 'workshop-door', needs: ['ring-bell'], kind: 'unlock', from: 'camp-yard', to: 'workshop', use: ITEM.cutters },
      { id: 'bell-mess', needs: ['workshop-door'], kind: 'visit', room: 'mess' },
      { id: 'bell-yard', needs: ['bell-mess'], kind: 'visit', room: 'camp-yard', from: 'mess' },
    ],
    checks: (seen) => [
      ...unless(seenThere(seen, 'bell-mess', ZOMBIES) >= 2, `the bell should call loggers into the mess hall: ${seenThere(seen, 'bell-mess', ZOMBIES)} there`),
      ...unless(seenThere(seen, 'bell-yard', ZOMBIES) === 0, `the camp yard should be empty after the bell and the cut: ${seenThere(seen, 'bell-yard', ZOMBIES)} there`),
    ],
  },
  // after-cutters: the cutters on the workshop, no bell: the noise brings two loggers out.
  cutters: {
    goals: [
      { id: 'workshop-door', needs: [], kind: 'unlock', from: 'camp-yard', to: 'workshop', use: ITEM.cutters },
      { id: 'cut-mess', needs: ['workshop-door'], kind: 'visit', room: 'mess' },
      { id: 'cut-yard', needs: ['cut-mess'], kind: 'visit', room: 'camp-yard', from: 'mess' },
    ],
    checks: (seen) => [
      ...unless(seenThere(seen, 'cut-yard', ZOMBIES) >= 2, `the cut should bring two loggers into the camp yard: ${seenThere(seen, 'cut-yard', ZOMBIES)} there`),
      ...unless(seen.end.items.some((i) => i.id === ITEM.cutters && i.qty === 2), `the cutters should stay with two uses: ${JSON.stringify(seen.end.items)}`),
    ],
  },
  // after-diary: the crank winds the rockfall clear, and a dog waits on the way back out.
  crank: {
    goals: [
      { id: 'blast', needs: [], kind: 'event', room: 'mine-entrance', use: ITEM.crank },
      { id: 'crank-in', needs: ['blast'], kind: 'visit', room: 'tunnel' },
      { id: 'crank-out', needs: ['crank-in'], kind: 'visit', room: 'mine-entrance', from: 'tunnel' },
    ],
    checks: (seen) => [
      ...unless(flag(seen.end, Bank.common, MARK_FLAGS.get('rockfall-wound')!), 'the crank way should leave its mark'),
      ...unless(!has(seen.end, ITEM.crank), 'the crank should leave her case after its last use'),
      ...unless(seenThere(seen, 'crank-out', [DOG]) >= 1, `a dog should wait at the mine entrance: ${seenThere(seen, 'crank-out', [DOG])} there`),
    ],
  },
  // after-cut-depot: down the skid road to the tower foot and back, the road gate still chained.
  skid: {
    goals: [
      { id: 'skid-road', needs: [], kind: 'event', room: 'depot' },
      { id: 'skid-down', needs: ['skid-road'], kind: 'visit', room: 'tower-foot', from: 'depot' },
      { id: 'skid-up', needs: ['skid-down'], kind: 'visit', room: 'depot', from: 'tower-foot' },
    ],
    checks: ({ end }) => unless(!flag(end, Bank.locks, lockOf('road', 'washout')!), 'the road gate should still be chained'),
  },
  // after-drain: out of the drained gallery by the adit to the east path.
  adit: {
    goals: [
      { id: 'adit', needs: [], kind: 'event', room: 'gallery' },
      { id: 'adit-out', needs: ['adit'], kind: 'visit', room: 'east-path', from: 'gallery' },
    ],
    checks: () => [],
  },
  // after-open-gate: pen the pack with the dog meat, then down the hoist.
  meat: {
    goals: [
      { id: 'dog-meat', needs: [], kind: 'take', room: 'garden-shed', item: ITEM.dogMeat },
      { id: 'cellar-key', needs: [], kind: 'take', room: 'garden-shed', item: ITEM.cellarKey },
      { id: 'meat-kennels', needs: ['dog-meat', 'cellar-key'], kind: 'visit', room: 'kennels' },
      { id: 'pen-pack', needs: ['meat-kennels'], kind: 'event', room: 'kennels', use: ITEM.dogMeat },
      { id: 'hoist', needs: ['pen-pack'], kind: 'unlock', from: 'kennels', to: 'cellar' },
      { id: 'meat-down', needs: ['hoist'], kind: 'visit', room: 'cellar', from: 'kennels' },
    ],
    spare: [DOG],
    checks: (seen) => [
      ...unless(seenThere(seen, 'meat-kennels', [DOG]) >= 3, `the pack should be loose in the kennels: ${seenThere(seen, 'meat-kennels', [DOG])} dogs`),
      ...unless(!has(seen.end, ITEM.dogMeat) && !has(seen.end, ITEM.cellarKey), 'the meat and the cellar key should be spent'),
      ...unless(!has(seen.end, ITEM.crowbar), 'down the hoist, the crowbar should leave her case'),
    ],
  },
  // after-open-gate: no meat, the pack shot down in the kennels, then the hoist.
  kill: {
    goals: [
      { id: 'cellar-key', needs: [], kind: 'take', room: 'garden-shed', item: ITEM.cellarKey },
      { id: 'kill-pack', needs: [], kind: 'clear', room: 'kennels' },
      { id: 'hoist', needs: ['kill-pack', 'cellar-key'], kind: 'unlock', from: 'kennels', to: 'cellar' },
      { id: 'kill-down', needs: ['hoist'], kind: 'visit', room: 'cellar', from: 'kennels' },
    ],
    checks: (seen) => [
      ...unless(seenThere(seen, 'kill-pack', [DOG]) === 0, `the pack should be dead: ${seenThere(seen, 'kill-pack', [DOG])} dogs still standing`),
      ...unless(seenThere(seen, 'kill-down', [DOG]) >= 0, 'she should ride the hoist down to the cellar'),
      ...unless(!has(seen.end, ITEM.cellarKey), 'the cellar key should be spent'),
    ],
  },
  // after-open-gate: the crowbar on the coal chute's grate, and down.
  chute: {
    goals: [
      { id: 'coal-chute', needs: [], kind: 'unlock', from: 'back-garden', to: 'cellar' },
      { id: 'chute-down', needs: ['coal-chute'], kind: 'visit', room: 'cellar', from: 'back-garden' },
    ],
    checks: ({ end }) => unless(!has(end, ITEM.crowbar), 'the crowbar should leave her case'),
  },
};

// ---------------------------------------------------------------------------
// Watching for glitches
// ---------------------------------------------------------------------------

/** Faster than this, in game units a frame, is no walk or run: running is about 110. */
const JUMP = 400;

/** A scene put her here by hand (a cutscene's place beat for her in this room): that jump is meant. */
const placedThere = (slug: Slug | undefined, x: number, z: number) =>
  slug !== undefined && scenesIn(slug).some((c) => c.beats.some((b) => b.kind === 'place' && b.who === 'her' && Math.hypot(b.at.x - x, b.at.z - z) < 300));

/** Reads every state line since the last look for jumps within a room and room changes no door explains. */
class Watch {
  private seen = 0;
  readonly glitches: string[] = [];
  /** Jumps while a scene had the controls: a scene may cut her to a new spot, so these are for a look, not failures. */
  readonly sceneCuts: string[] = [];
  private readonly link: GameLink;
  constructor(link: GameLink) {
    this.link = link;
  }

  /** Pass over the lines so far unread: the harness moved her itself (loading a checkpoint). */
  skip(): void {
    this.seen = this.link.history.length;
  }

  /** Look at the lines since the last call. `door` is the door she was going through, if any. */
  look(door?: Door): void {
    const h = this.link.history;
    for (let i = Math.max(1, this.seen); i < h.length; i++) {
      const a = h[i - 1]!;
      const b = h[i]!;
      if (!a.play || !b.play) continue;
      const from = slugAt(a.stage, a.room);
      const to = slugAt(b.stage, b.room);
      if (a.stage !== b.stage || a.room !== b.room) {
        const taken = world.doors.find((d) => d.from === from && d.to === to);
        if (!taken) this.note(b, `room ${from ?? label(a)} to ${to ?? label(b)} with no door between them`);
        else if (door && (door.from !== from || door.to !== to)) this.note(b, `went for ${door.from} > ${door.to}, came out ${from} > ${to}`);
        else {
          // Where the door put her, on her first frame in the room, before any scene walks her on.
          const off = Math.hypot(b.player.x - taken.arrive.x, b.player.z - taken.arrive.z);
          if (off > 1500) this.note(b, `came through ${from} > ${to} ${Math.round(off)} units from where the door puts her`);
        }
        continue;
      }
      const frames = Math.max(1, b.frame - a.frame);
      const moved = Math.hypot(b.player.x - a.player.x, b.player.z - a.player.z);
      if (moved / frames > JUMP && moved > 1500) {
        const what = `jumped ${Math.round(moved)} units in ${frames} frames, (${a.player.x}, ${a.player.z}) to (${b.player.x}, ${b.player.z})`;
        if (inControl(a) && inControl(b)) this.note(b, what);
        else if (!placedThere(from, b.player.x, b.player.z)) this.sceneCuts.push(`${from} f${b.frame}: ${what}`);
      }
    }
    this.seen = h.length;
  }

  private note(s: GameState, what: string): void {
    const line = `${slugAt(s.stage, s.room) ?? label(s)} f${s.frame}: ${what}`;
    console.log(`  GLITCH: ${line}`);
    this.glitches.push(line);
  }
}

const label = (s: { stage: number; room: number }) => `${s.stage}:${s.room.toString(16)}`;

// ---------------------------------------------------------------------------
// Getting about
// ---------------------------------------------------------------------------

const here = (s: GameState): Slug => {
  const slug = slugAt(s.stage, s.room);
  if (!slug) throw new StuckError(`she is in ${label(s)}, which is not a room of her day`, s);
  return slug;
};
const zoneOf = (r: { x0: number; z0: number; x1: number; z1: number }): Zone => ({ x: r.x0, z: r.z0, w: r.x1 - r.x0, d: r.z1 - r.z0 });
const has = (s: GameState, item: number) => s.items.some((it) => it.id === item);

class Player {
  /**
   * Doors that did not open, and when: shut until something changes (a flag
   * raised, an item got) or a minute passes, since a zombie in the doorway
   * stops a door as surely as a lock.
   */
  private closed = new Map<Door, number>();
  private progress = '';

  readonly run: Run;
  readonly watch: Watch;
  constructor(run: Run, watch: Watch) {
    this.run = run;
    this.watch = watch;
  }

  get link(): GameLink {
    return this.run.link;
  }

  /** Forget the closed doors once the flags or her bag have changed since they were closed. */
  private reopen(s: GameState): void {
    const now = [s.banks[Bank.common], s.banks[Bank.locks], s.items.map((i) => i.id).join(',')].join('|');
    if (now !== this.progress) this.closed.clear();
    this.progress = now;
    for (const [d, at] of this.closed) if (Date.now() - at > 60_000) this.closed.delete(d);
  }

  /** The way from where she is to `to`, through `via` last when given; undefined when every way is shut. */
  way(s: GameState, to: Slug, via?: Slug): Door[] | undefined {
    this.reopen(s);
    const shut = (d: Door) => {
      if (this.closed.has(d)) return true;
      // A key turns as she tries the door; a tool (cutters, crowbar) is a job of its own first.
      if (d.lock && !flag(s, Bank.locks, d.lock.flag) && (d.lock.use || !has(s, d.lock.item))) return true;
      // The far side of a tool's lock is shut until it is opened (scripts.ts USE_LOCKS behind).
      const far = world.doors.find((x) => x.lock?.use && x.from === d.to && x.to === d.from);
      if (far && !flag(s, Bank.locks, far.lock!.flag)) return true;
      return EVENT_WAYS.some((w) => w.from === d.from && w.to === d.to && !flag(s, Bank.common, w.flag));
    };
    if (!via) return route(world, here(s), to, shut);
    const last = world.doors.find((d) => d.from === via && d.to === to);
    if (!last) return undefined;
    const first = route(world, here(s), via, (d) => shut(d) || d.to === to);
    return first && [...first, last];
  }

  /** Walk to `to`, door by door. Returns false when she cannot get there now. */
  async goTo(to: Slug, via?: Slug): Promise<boolean> {
    for (let tries = 0; tries < 12; tries++) {
      let s = await settle(this.link);
      if (here(s) === to && !via) return true;
      if (here(s) === to && via) {
        // In the room already but the scene wants her coming in from `via`.
        const back = world.doors.find((d) => d.from === to && d.to === via);
        if (!back || !(await this.through(back))) return false;
        continue;
      }
      let way = this.way(s, to, via);
      if (!way?.length && this.closed.size) {
        // Shut only by doors that did not open a moment ago: try them again
        // for real rather than give up while they are marked shut.
        this.closed.clear();
        way = this.way(s, to, via);
      }
      if (!way?.length) return false;
      if (!(await this.through(way[0]!))) continue;
      s = await this.link.state();
      if (here(s) === to) return true;
    }
    return false;
  }

  /** Go through one door; false (and the door closed for now) when it did not take her. */
  async through(door: Door): Promise<boolean> {
    const before = await this.link.state();
    this.watch.look();
    const runPastPack = door.from === 'kennels' && door.to === 'back-garden' && before.player.weapon > 0;
    if (runPastPack) useFightBack(FIGHT_BACK, [...spared, DOG]);
    let s: GameState;
    try {
      s = await useDoor(this.link, doorTarget(door), door.touch ? 20_000 : 15_000);
    } catch (err) {
      if (!(err instanceof StuckError) || err instanceof DiedError) throw err;
      s = await settle(this.link);
    } finally {
      if (runPastPack) useFightBack(FIGHT_BACK, spared);
    }
    this.watch.look(door);
    const at = here(s);
    if (at === here(before)) {
      this.run.log(s, `the way to ${door.to} did not open`);
      this.closed.set(door, Date.now());
      return false;
    }
    if (at !== door.to) this.run.fail(`from ${door.from}, went for ${door.to}, came out in ${at}`);
    else this.run.log(s, `into ${at}`);
    // Fight back only with a weapon in hand.
    useFightBack(s.player.weapon > 0 ? FIGHT_BACK : 0, spared);
    await this.scavenge();
    return true;
  }

  /** Low on rounds with a slot free: take a clip lying in this room, as a player would. */
  async scavenge(): Promise<void> {
    let s = await this.link.state();
    const gun = s.items[s.player.weapon - 1];
    if (!gun) return;
    const spare = ROUNDS_OF.get(gun.id);
    const ammo = s.items.filter((i) => i.id === spare).reduce((n, i) => n + i.qty, 0) + gun.qty;
    if (ammo >= (spare === ITEM.shells ? 14 : 30) || freeSlots(s) === 0) return;
    const clip = world.pickups.find((p) => p.room === here(s) && p.item === spare && flag(s, Bank.roomItems, p.flag));
    if (!clip) return;
    try {
      for (let i = 0; i < 3 && flag(s, Bank.roomItems, clip.flag); i++) s = await check(this.link, clip.zone);
      this.run.log(s, flag(s, Bank.roomItems, clip.flag) ? 'could not take the clip here' : `took a clip (${ammo} rounds before)`);
    } catch (err) {
      if (!(err instanceof StuckError) || err instanceof DiedError) throw err;
      this.run.log(err.state, `could not reach the clip: ${err.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

const pickupFor = (g: Extract<Goal, { kind: 'take' }>) =>
  world.pickups.find((p) => p.room === g.room && (g.file ? isFile(p) : p.item === g.item));

/** Whether the goal is done, read from the game. */
function done(s: GameState, g: Goal, reached: Set<string>): boolean {
  switch (g.kind) {
    case 'take': {
      const p = pickupFor(g);
      return p !== undefined && !flag(s, Bank.roomItems, p.flag);
    }
    case 'event':
      return flag(s, Bank.common, EVENT_FLAGS.get(g.id)!);
    case 'unlock': {
      const d = world.doors.find((x) => x.from === g.from && x.to === g.to)!;
      return d.lock !== undefined && flag(s, Bank.locks, d.lock.flag);
    }
    case 'scene':
      return flag(s, Bank.common, CUT_FLAGS.get(g.cut)!) && (g.gets === undefined || has(s, g.gets) || reached.has(g.id));
    case 'look':
      return g.cut ? flag(s, Bank.common, CUT_FLAGS.get(g.cut)!) : reached.has(g.id);
    case 'visit':
    case 'clear':
      return reached.has(g.id);
  }
}

// ---------------------------------------------------------------------------
// Her bag: six slots, three of them her gun, its clip and her knife at the start
// ---------------------------------------------------------------------------

/** Her guns and their rounds, which never go in the box. */
const ARMS = new Set([...ROUNDS_OF].flat());

/** What the rest of the day still needs from her bag: the items goals use, the keys of doors still locked, her gun. */
function needed(s: GameState, reached: Set<string>): Set<number> {
  const keep = new Set<number>(ARMS);
  for (const g of GOALS) {
    if (done(s, g, reached)) continue;
    if (g.kind === 'event' && g.use !== undefined) keep.add(g.use);
  }
  for (const d of world.doors) if (d.lock && !flag(s, Bank.locks, d.lock.flag)) keep.add(d.lock.item);
  return keep;
}

const freeSlots = (s: GameState) => s.items.filter((i) => i.id === 0).length;

/** The items a goal itself uses: an event's item, a lock's key. */
function wants(g: Goal): number[] {
  if (g.kind === 'event' && g.use !== undefined) return [g.use];
  if (g.kind === 'unlock') {
    const d = world.doors.find((x) => x.from === g.from && x.to === g.to);
    return d?.lock ? [d.lock.item] : [];
  }
  return [];
}

/** To the nearest item box, standing at it. */
async function toBox(p: Player): Promise<GameState> {
  const s = await p.link.state();
  const near = [...world.boxes].sort((a, b) => (p.way(s, a.room)?.length ?? 99) - (p.way(s, b.room)?.length ?? 99))[0]!;
  if (!(await p.goTo(near.room))) throw new StuckError(`no way to the item box in ${near.room}`, s);
  return approach(p.link, near.zone);
}

/**
 * Swap bag slot `bag` with box slot `box` at the box she stands at. The box
 * screen opens with her bag's cursor on its first slot and the box's on box
 * slot 0, whatever the box holds (MainMenu.cpp main_menu and the box states).
 * She picks the bag slot (an empty one takes from the box), steps the box's
 * cursor down to the slot, and action swaps them.
 */
async function pressAtBox(p: Player, bag: number, box: number): Promise<GameState> {
  await p.link.tap(Key.action, 3);
  await p.link.waitFor((st) => screen(st) === 'menu', 'the box screen', 20_000);
  await p.link.frames(30);
  // Each step of the box's list slides for 15 frames and drops a key pressed meanwhile.
  const keys = [...Array<number>(bag >> 1).fill(Key.down), ...(bag & 1 ? [Key.right] : []), Key.action, ...Array<number>(box).fill(Key.down), Key.action];
  for (const key of keys) {
    await p.link.tap(key, 3);
    await p.link.frames(22);
  }
  return settle(p.link);
}

/**
 * Swap bag slot `bag` with box slot `box`, and see that they were the ones
 * swapped: a stall of the game can swallow a step of a cursor, and what lies
 * under it goes in the box instead (her gun, once, for the rest of the day).
 */
async function swapAtBox(p: Player, bag: number, box: number): Promise<GameState> {
  const before = await p.link.state();
  const given = before.items[bag]!.id;
  const taken = before.box[box]!.id;
  let s = before;
  for (let i = 0; i < 6; i++) {
    const wrong = before.items.find((it) => it.id !== 0 && it.id !== given && !has(s, it.id));
    if (wrong) {
      p.run.log(s, `item ${wrong.id} went in the box by mistake: taking it back`);
      s = await pressAtBox(p, s.items.findIndex((it) => it.id === 0), s.box.findIndex((b) => b.id === wrong.id));
      if (ROUNDS_OF.has(wrong.id) && has(s, wrong.id)) s = await useItem(p.link, wrong.id);
    } else if (given ? !has(s, given) : has(s, taken)) {
      return s;
    } else {
      s = await pressAtBox(p, s.items.findIndex((it) => it.id === given), s.box.findIndex((b) => b.id === taken));
    }
  }
  throw new StuckError(`could not swap item ${given} for ${taken} at the item box`, s);
}

/**
 * Make a slot free, as a player does at the item box: put away something the
 * day no longer needs, or else something the job in hand (`keep`) does not.
 */
async function stash(p: Player, reached: Set<string>, keep: readonly number[]): Promise<void> {
  let s = await p.link.state();
  const later = needed(s, reached);
  const pick = (ok: (id: number) => boolean) => s.items.findIndex((i) => i.id !== 0 && !ARMS.has(i.id) && ok(i.id));
  let spare = pick((id) => !later.has(id));
  if (spare < 0) spare = pick((id) => !keep.includes(id));
  if (spare < 0) throw new StuckError(`her bag is full of things this job needs: ${s.items.map((i) => i.id).join(', ')}`, s);
  const id = s.items[spare]!.id;
  p.run.log(s, `bag full: to the item box to put away item ${id}`);
  s = await toBox(p);
  const empty = s.box.findIndex((b) => b.id === 0);
  if (empty < 0) throw new StuckError(s.box.length ? 'the item box is full' : 'the game does not report the item box: rebuild the exe', s);
  s = await swapAtBox(p, s.items.findIndex((i) => i.id === id), empty);
  p.run.log(s, `put item ${id} in the box`);
  // While she is at the box, everything else the day no longer needs goes in
  // too: a slot kept free now saves the next trip back (the switch key, the fuses).
  for (;;) {
    const more = s.items.findIndex((i) => i.id !== 0 && !ARMS.has(i.id) && !later.has(i.id));
    const room = s.box.findIndex((b) => b.id === 0);
    if (more < 0 || room < 0) break;
    const moreId = s.items[more]!.id;
    s = await swapAtBox(p, more, room);
    p.run.log(s, `put item ${moreId} in the box as well`);
  }
}

/** Take item `id` back out of the item box, making room first if her bag is full. */
async function fetchFromBox(p: Player, reached: Set<string>, id: number, keep: readonly number[]): Promise<void> {
  let s = await p.link.state();
  if (freeSlots(s) === 0) await stash(p, reached, keep);
  p.run.log(s, `to the item box for item ${id}`);
  s = await toBox(p);
  const at = s.box.findIndex((b) => b.id === id);
  if (at < 0) throw new StuckError(`item ${id} is not in the item box`, s);
  s = await swapAtBox(p, s.items.findIndex((i) => i.id === 0), at);
  p.run.log(s, `took item ${id} from the box`);
}

/**
 * Set the game up as if `earlier` were done, from Act 1 done: each job's
 * flag raised, what it gives in her bag (what does not fit, in the box), what
 * it uses spent, and her in the room of the last of them. A start made up
 * from the plan, for a quarter whose previous quarter has no saved end yet.
 */
async function setUpAfter(p: Player, earlier: Goal[], reached: Set<string>): Promise<GameState> {
  const { link } = p;
  let s = await settle(link);
  const bag = s.items.filter((i) => i.id !== 0).map((i) => ({ id: i.id, qty: i.qty }));
  const spend = (id: number) => {
    const i = bag.findIndex((b) => b.id === id);
    if (i >= 0 && --bag[i]!.qty <= 0) bag.splice(i, 1);
  };
  for (const g of earlier) {
    switch (g.kind) {
      case 'take': {
        const pick = pickupFor(g);
        if (!pick) throw new Error(`nothing to take in ${g.room} for ${g.id}`);
        await link.setFlag(Bank.roomItems, pick.flag, false);
        if (!g.file) bag.push({ id: pick.item, qty: pick.qty || 1 });
        break;
      }
      case 'event':
        await link.setFlag(Bank.common, EVENT_FLAGS.get(g.id)!, true);
        if (g.use !== undefined) spend(g.use);
        break;
      case 'unlock': {
        const d = world.doors.find((x) => x.from === g.from && x.to === g.to)!;
        if (!d.lock) break;
        await link.setFlag(Bank.locks, d.lock.flag, true);
        spend(d.lock.item);
        break;
      }
      case 'scene':
        await link.setFlag(Bank.common, CUT_FLAGS.get(g.cut)!, true);
        if (g.gets !== undefined) bag.push({ id: g.gets, qty: 1 });
        break;
      case 'look':
        if (g.cut) await link.setFlag(Bank.common, CUT_FLAGS.get(g.cut)!, true);
        break;
      case 'visit':
      case 'clear':
        break;
    }
    reached.add(g.id);
  }
  s = await link.state();
  let boxAt = 0;
  for (let i = 0; i < Math.max(bag.length, s.items.length); i++) {
    const it = bag[i];
    if (i < s.items.length) await link.slot(i, it?.id ?? 0, it?.qty ?? 0);
    else if (it) {
      while (s.box[boxAt] && s.box[boxAt]!.id !== 0) boxAt++;
      await link.boxSlot(boxAt++, it.id, it.qty);
    }
  }
  if (!bag.some((b) => b.id === ITEM.beretta)) await link.unequip();
  const last = earlier.at(-1)!;
  const into = world.doors.find((d) => d.to === roomFor(last))!;
  const room = into.to === 'save' ? { stage: 0, room: 0 } : dayRoomOf(into.to);
  await link.room(room.stage, room.room);
  await settle(link);
  await link.place(into.arrive.x, into.arrive.z, into.arrive.angle);
  return settle(link);
}

/** The room a goal is worked in. */
const roomFor = (g: Goal): Slug => (g.kind === 'unlock' ? g.from : g.room);

async function work(p: Player, g: Goal, reached: Set<string>): Promise<void> {
  const { link, run } = p;
  // What the job uses, back from the item box if she left it there.
  for (const id of wants(g)) {
    const now = await link.state();
    if (!has(now, id) && now.box.some((b) => b.id === id)) await fetchFromBox(p, reached, id, wants(g));
  }
  // A pickup, or a scene that hands her something, needs a free slot.
  if ((g.kind === 'take' && !g.file) || (g.kind === 'scene' && g.gets !== undefined)) {
    if (freeSlots(await link.state()) === 0) await stash(p, reached, wants(g));
  }
  const via = g.kind === 'scene' || g.kind === 'visit' ? g.from : undefined;
  if (!(await p.goTo(roomFor(g), via))) throw new StuckError(`no way to ${roomFor(g)}${via ? ` from ${via}` : ''}`, await link.state());
  let s = await settle(link);
  switch (g.kind) {
    case 'take': {
      const pick = pickupFor(g);
      if (!pick) throw new StuckError(`nothing to take in ${g.room} for ${g.id}`, s);
      for (let i = 0; i < 3 && !done(s, g, reached); i++) s = await check(link, pick.zone);
      // A gun picked up with nothing in her hands: equip it, as a player would.
      if (g.item === ITEM.beretta && s.player.weapon === 0 && has(s, ITEM.beretta)) s = await useItem(link, ITEM.beretta);
      break;
    }
    case 'event': {
      if (g.spots) {
        // A row of switches: each pressed once, in the goal's order. A way
        // that hurts her (WAYS) turns god mode off, which would heal it.
        if (way?.hurt) await link.god(false);
        for (const name of g.spots) {
          const z = read(g.room)?.spots?.find((sp) => sp.step === name)?.zone;
          if (!z) throw new StuckError(`${g.room} has no spot ${name} for ${g.id}`, s);
          s = await approach(link, zoneOf(z));
          const before = s.player.hp;
          await link.tap(Key.action, 3);
          await link.frames(30);
          s = await settle(link);
          presses.push({ spot: name, before, after: s.player.hp });
          run.log(s, `${name}: health ${before} to ${s.player.hp}`);
        }
        if (way?.hurt) await link.god(true);
        break;
      }
      const spot = read(g.room)?.spots?.find((sp) => sp.step === g.id)?.zone;
      if (!spot) throw new StuckError(`${g.room} has no spot for ${g.id}`, s);
      for (let i = 0; i < 3 && !done(s, g, reached); i++) {
        s = await approach(link, zoneOf(spot));
        if (here(s) !== g.room) {
          // Knocked out through a door on the way (a dog's hit at the
          // kennels' gate): back in before using anything, not here.
          run.log(s, `knocked out of ${g.room} into ${here(s)}: back in`);
          if (!(await p.goTo(g.room))) break;
          s = await settle(link);
          continue;
        }
        if (g.use !== undefined) {
          if (!has(s, g.use)) throw new StuckError(`${g.id} needs item ${g.use}, and she has none`, s);
          await useItem(link, g.use);
          // A room script acts a second after the status screen closes.
          await link.frames(90);
        } else {
          await link.tap(Key.action, 3);
          await link.frames(30);
        }
        s = await settle(link);
      }
      break;
    }
    case 'unlock': {
      const d = world.doors.find((x) => x.from === g.from && x.to === g.to)!;
      // Bolt cutters and a crowbar do not work by themselves: she uses them at the lock.
      if (d.lock?.use) {
        for (let i = 0; i < 3 && !done(s, g, reached); i++) {
          s = await approach(link, d.zone);
          const tool = g.use ?? d.lock.item;
          if (!has(s, tool)) throw new StuckError(`${g.id} needs item ${tool}, and she has none`, s);
          await useItem(link, tool);
          await link.frames(90);
          s = await settle(link);
        }
      }
      await p.through(d);
      s = await link.state();
      break;
    }
    case 'scene':
      if (g.zone) {
        // A scene she walks into takes the controls part way: stop walking and let it play.
        s = await goTo(link, run.dataDirs, g.zone.x + g.zone.w / 2, g.zone.z + g.zone.d / 2, { radius: 300 }).catch(async (err) => {
          if (!(err instanceof StuckError) || err instanceof DiedError) throw err;
          return link.state();
        });
      }
      s = await settle(link, undefined, 300_000);
      if (g.gets !== undefined && !has(s, g.gets)) {
        // The scene should have handed it over; else it lies there as a pickup.
        const lying = world.pickups.find((x) => x.room === g.room && x.item === g.gets);
        if (lying) {
          run.fail(`${g.cut} did not give her item ${g.gets}: picking it up instead`);
          for (let i = 0; i < 3 && !has(s, g.gets); i++) s = await check(link, lying.zone);
        }
      }
      reached.add(g.id);
      break;
    case 'look': {
      const c = read(g.room)?.checks?.find((x) => x.text.startsWith(g.text));
      if (!c) throw new StuckError(`${g.room} has nothing to check that says "${g.text}"`, s);
      s = await check(link, zoneOf(c.zone));
      s = await settle(link, undefined, 300_000);
      reached.add(g.id);
      break;
    }
    case 'visit':
      arrivals.set(g.id, s.enemies.filter((e) => e.hp > 0).map((e) => e.type));
      reached.add(g.id);
      break;
    case 'clear': {
      // Chasing one can take her out through a door, which ends the fight: back in until nothing stands.
      const standing = (st: GameState) => st.enemies.filter((e) => e.hp > 0 && e.type !== CROW && e.type !== ADDER).map((e) => e.type);
      let shots = 0;
      for (let i = 0; i < 5 && (slugAt(s.stage, s.room) !== g.room || standing(s).length > 0); i++) {
        if (slugAt(s.stage, s.room) !== g.room && !(await p.goTo(g.room))) throw new StuckError(`no way back to ${g.room}`, s);
        shots += await fight(link, { ignore: [CROW, ADDER] });
        s = await settle(link);
      }
      if (slugAt(s.stage, s.room) !== g.room) throw new StuckError(`the fight took her out of ${g.room}`, s);
      arrivals.set(g.id, standing(s));
      run.log(s, `cleared ${g.room} (${shots} shots, ${standing(s).length} standing)`);
      reached.add(g.id);
      break;
    }
  }
  p.watch.look();
}

/** The next goal: Jev's pick of the ready ones, or the nearest without a key. */
async function next(p: Player, s: GameState, ready: Goal[]): Promise<Goal> {
  const hops = (g: Goal) => p.way(s, roomFor(g))?.length ?? 99;
  const near = [...ready].sort((a, b) => hops(a) - hops(b));
  if (!process.env.TYPESAFE_API_KEY || near.length === 1) return near[0]!;
  const options = Object.fromEntries(near.slice(0, 6).map((g) => [g.id, `${g.kind} in ${roomFor(g)}, ${hops(g)} doors away`]));
  try {
    const a = await choice(
      { room: here(s), carrying: s.items.filter((i) => i.id).map((i) => i.id), hp: s.player.hp },
      'Rebecca is playing through a survival horror day. Pick the job she should do next: prefer the nearest, and a job that unlocks others over a side file.',
      options,
    );
    if (process.env.HARNESS_TRACE) console.log(`  jev: ${a.choice} (${a.confidence.toFixed(2)})`);
    return ready.find((g) => g.id === a.choice) ?? near[0]!;
  } catch (err) {
    console.log(`  jev: ${(err as Error).message}; taking the nearest`);
    return near[0]!;
  }
}

// ---------------------------------------------------------------------------

const overlay = process.env.OVERLAY;
if (!overlay) throw new Error('set OVERLAY to the REB build folder');
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const quarter = arg('--quarter') ? Number(arg('--quarter')) : undefined;
if (quarter !== undefined && !(quarter >= 1 && quarter <= 4)) throw new Error('--quarter is 1 to 4');
const fromFile = arg('--from');

const wayName = arg('--way');
const way = wayName === undefined ? undefined : WAYS[wayName];
if (wayName !== undefined && !way) throw new Error(`--way is one of ${Object.keys(WAYS).join(', ')}`);
if (way && !fromFile) throw new Error('--way needs --from, a checkpoint saved just before it');
/** What she does not shoot: crows and snakes, and what a way needs alive (the pack it pens). */
const spared = [CROW, ADDER, ...(way?.spare ?? [])];
/** The day's jobs, with a way's own in place of the ones they stand for. */
const goals: Goal[] = way ? [...GOALS.filter((g) => !way.goals.some((w) => w.id === g.id)), ...way.goals] : DAY;
const presses: Press[] = [];
const arrivals = new Map<string, number[]>();
useFightBack(FIGHT_BACK, spared);
useDoorZones((st) => world.doors.filter((d) => d.from === slugAt(st.stage, st.room)).map((d) => d.zone));
const session = await open(Number(process.env.PORT ?? 7811), `--mode REB --god --boot rebecca`);
const record = process.env.RECORD;
const remoteVideo = record ? `${process.env.RE1_LAB_GAME_DIR ?? 'D:\\Games\\RE1-decomp'}\\${record}.mp4` : undefined;
const filmTo = remoteVideo ? startFilm(remoteVideo, session.port) : undefined;
// Filmed, every line and page stays up for three seconds, so the film can be read.
if (record) useReading({ frames: 90, pages: (st) => DOCUMENTS.find((d) => d.room === slugAt(st.stage, st.room))?.pages.length ?? 0 });
const run = new Run(session.link, overlay);
const snaps = process.env.SNAPS ?? path.join(run.out, 'snaps');
mkdirSync(snaps, { recursive: true });
const watch = new Watch(session.link);
const player = new Player(run, watch);
const reached = new Set<string>();
const failed = new Map<string, number>();
/** Every try at each goal, never reset: the log's try numbers and the pictures' names. */
const tries = new Map<string, number>();
/** Fresh starts on the goals she gave up on, once nothing else is left: a door a zombie held may open later. */
let secondWinds = 3;
/** The jobs this run plays: a quarter's, or the whole day's. */
const pool = way ? way.goals : quarter ? quarterGoals(quarter) : DAY;
/** The start was made up from the plan, not saved from a game. */
let built = false;
const runName = way ? `the ${wayName} way` : quarter ? `quarter ${quarter}` : 'the day';
try {
  let s = await session.link.waitFor((st) => st.play, 'gameplay', 180_000);
  if (!s.god) run.fail('god mode is off: the exe is older than --god');
  if (args.includes('--overlay')) await session.link.overlay(2);
  if (filmTo) await session.link.film(filmTo);
  const previous = quarter && quarter > 1 ? path.join(snaps, `q${quarter - 1}-end.json`) : undefined;
  const startFrom = fromFile ?? (previous && existsSync(previous) ? previous : undefined);
  if (startFrom) {
    const cp: Checkpoint = load(startFrom);
    built = cp.built ?? false;
    for (const id of cp.reached) reached.add(id);
    s = await restore(session.link, cp);
    // Loading put her on her spot by hand: not a jump for the glitch watch.
    watch.skip();
    run.log(s, `${runName}: starting from ${startFrom}${built ? ' (made up from the plan)' : ''}`);
  } else if (quarter && quarter > 1) {
    // No saved end of the quarter before: straight to Act 1's end, then set
    // up as if the jobs before this quarter were done.
    built = true;
    await reach(session.link, ACT1_END);
    s = await setUpAfter(player, DAY.slice(0, DAY.indexOf(pool[0]!)), reached);
    watch.skip();
    run.log(s, `${runName}: set up as if Act 1 and the jobs before it were done (made up from the plan)`);
  } else {
    for (const name of stretchNames) {
      await STRETCHES[name]!.play(run);
      watch.look();
    }
  }
  const snapshot = (name: string, st: GameState) => save(path.join(snaps, `${name}.json`), { ...take(st, reached), ...(built ? { built } : {}) });
  // A job no longer needed: every job that needs it is done, another way
  // (the dog meat, once the pack is shot instead of penned).
  const moot = (st: GameState, g: Goal) => {
    const users = goals.filter((x) => x.needs.includes(g.id));
    return users.length > 0 && users.every((u) => done(st, u, reached));
  };
  for (;;) {
    s = await settle(session.link);
    const undone = pool.filter((g) => !done(s, g, reached) && !moot(s, g));
    const left = undone.filter((g) => (failed.get(g.id) ?? 0) < 2);
    // The pack loss and the way up wait until every other job is done,
    // counting the ones she has given up on for now (itinerary.ts LAST).
    const ready = readyGoals(left, undone, (n) => reached.has(n) || done(s, goals.find((x) => x.id === n)!, reached));
    if (!ready.length && failed.size && secondWinds-- > 0) {
      run.log(s, `trying again: ${[...failed.keys()].join(', ')}`);
      failed.clear();
      continue;
    }
    if (!left.length) break;
    if (!ready.length) {
      run.fail(`stuck: nothing left she can do; still to do ${undone.map((g) => g.id).join(', ')}`);
      break;
    }
    const g = await next(player, s, ready);
    const attempt = (tries.get(g.id) ?? 0) + 1;
    tries.set(g.id, attempt);
    run.log(s, `goal: ${g.id} (${g.kind} in ${roomFor(g)})`);
    try {
      await work(player, g, reached);
      s = await session.link.state();
      if (done(s, g, reached)) {
        reached.add(g.id);
        run.log(s, `done: ${g.id}`);
        snapshot(`after-${g.id}`, await settle(session.link));
      } else {
        failed.set(g.id, (failed.get(g.id) ?? 0) + 1);
        run.log(s, `not done: ${g.id} (try ${attempt}); carrying ${s.items.map((i) => i.id).join(', ')}`);
        await run.picture(`play-${g.id}-${attempt}`);
      }
    } catch (err) {
      if (!(err instanceof StuckError) || err instanceof DiedError) throw err;
      failed.set(g.id, (failed.get(g.id) ?? 0) + 1);
      run.log(err.state, `stuck on ${g.id} (try ${attempt}): ${err.message}`);
      await run.picture(`play-${g.id}-stuck-${attempt}`);
    }
  }
  // Done by her, done in the game another way (a second way the plan
  // allows), or no longer needed.
  s = await settle(session.link);
  const missing = pool.filter((g) => !reached.has(g.id) && !done(s, g, reached) && !moot(s, g));
  for (const g of missing) run.fail(`${runName} left ${g.id} undone`);
  if (way) for (const f of way.checks({ end: s, presses, arrivals })) run.fail(`${runName}: ${f}`);
  if (!missing.length && quarter) {
    snapshot(`q${quarter}-end`, await settle(session.link));
    run.log(s, `${runName} done: its end saved for the next quarter${built ? ' (its start was made up from the plan)' : ''}`);
  }
  for (const line of watch.glitches) run.fail(`glitch: ${line}`);
  for (const line of watch.sceneCuts) console.log(`  scene cut: ${line}`);
  await run.picture(quarter ? `play-q${quarter}-end` : 'play-end');
  run.finish();
} catch (err) {
  await run.crashed();
  throw err;
} finally {
  if (remoteVideo) {
    const local = path.join(run.out, `${record}.mp4`);
    // Gone or stopped, the game lets go of the pipe and ffmpeg finishes the film.
    await session.link.film().catch(() => undefined);
    session.end();
    finishFilm(session.port);
    fetch(remoteVideo, local);
    console.log(`video: ${local}`);
  }
  session.end();
}
