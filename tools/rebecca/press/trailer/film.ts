// Film the trailer's play: runs across a room's cameras, and fights.
//
//   RE1_LAB_GAME_DIR='D:\Games\RE1-trailer' PORT=7852 RE1_FILM_CRF=14 \
//     node film.ts <work dir>/films quarry:run tunnel:fight:drain dog ...
//
// <room>:run runs her across the floor of every camera that sees her well,
// with the enemies gone. <room>:fight[:<events>] sets the events done, puts
// her where a camera has both her and an enemy, and she shoots. dog is the
// yard's Cerberus, from its cutscene on. Each is <work dir>/films/<name>.mp4;
// tests/cutscenes.ts --record films the scenes into the same folder.
//
// The game folder is a copy of the lab's with junctions to USA and REB and
// Width=2560, Height=1920 in its config.ini. Every take is the game's own
// picture; the camera, the room and what the enemies do are never touched.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fetch, finishFilm, open, startFilm } from '../../../harness/lab.ts';
import { headingTo, settle } from '../../../harness/flows.ts';
import { Key } from '../../../harness/link.ts';
import { Bank, messageOnScreen, type GameState } from '../../../harness/state.ts';
import { read, walkable, type Json, type Rect } from '../../../harness/tests/floor.ts';
import { CUT_FLAGS } from '../../day/cutscenes.ts';
import { EVENT_FLAGS } from '../../day/events.ts';
import { dayRooms } from '../../day/rooms.ts';
import { logFilms } from './film-log.ts';

type Point = readonly [number, number];
type Vec = readonly [number, number, number];
interface Camera { from: Vec; to: Vec; fov: number }
interface Scene extends Json { cameras: Camera[] }
interface Room { slug: string; stage: number; room: number }
interface Seen { at: Point; camera: number; size: number }

const HER_HEIGHT = 2700;
const LETTERBOX = 0x10000;
const HER_CONTROLS = 0x100;
const DOG_FLAG = 200;
/** The room-item flag the yard's cutscene wants clear (day/cutscenes.ts, cut-dog). */
const DOG_SCENE_ITEM = 242;
const BERETTA = 2;

const [outDir, ...wanted] = process.argv.slice(2);
if (!outDir || !wanted.length) throw new Error('usage: film.ts <folder> <room>:run | <room>:fight[:<event>,...] | dog ...');
mkdirSync(outDir, { recursive: true });

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

/** How tall somebody standing there is on the 320x240 picture, 0 when any of them is off it. */
function sizeOn(camera: Camera | undefined, [x, z]: Point): number {
  if (!camera) return 0;
  const ahead = unit(minus(camera.to, camera.from));
  const right = unit(cross([0, 1, 0], ahead));
  const down = cross(ahead, right);
  const project = (y: number) => {
    const d = minus([x, y, z], camera.from);
    const depth = dot(d, ahead);
    return depth < 200 ? undefined : { x: 160 + (camera.fov * dot(d, right)) / depth, y: 120 + (camera.fov * dot(d, down)) / depth };
  };
  const head = project(-HER_HEIGHT);
  const feet = project(0);
  const on = head && feet && feet.x > 30 && feet.x < 290 && head.y > 14 && feet.y < 232;
  return on ? Math.min(120, feet.y - head.y) : 0;
}

const near = (r: Rect, [x, z]: Point) => x > r.x0 - 500 && x < r.x1 + 500 && z > r.z0 - 500 && z < r.z1 + 500;
const doorsOf = (scene: Scene) => (scene.doors ?? []).map((d) => d.zone);
const floorOf = (scene: Scene): Point[] => walkable(scene, doorsOf(scene)).filter((c) => !doorsOf(scene).some((d) => near(d, c)));
const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const alive = (s: GameState) => s.enemies.filter((e) => e.hp > 0 && e.type < 32);

function roomOf(slug: string): Room & { scene: Scene } {
  const room = dayRooms.find((r) => r.slug === slug);
  const scene = read(slug) as Scene | undefined;
  if (!room || !scene) throw new Error(`${slug} is no room with a scene`);
  return { slug, stage: room.stage, room: room.room, scene };
}

const port = Number(process.env.PORT ?? 7852);
const session = await open(port, '--mode REB --boot rebecca:2:19');
const { link } = session;
const filmed = logFilms(link, path.join(outDir, `log-${port}-${Date.now()}.jsonl`));

const inside = (s: GameState, r: Room) => s.stage === r.stage && s.room === r.room;
const enter = async (r: Room) => { await link.room(r.stage, r.room); return settle(link); };
const arm = async () => { await link.slot(0, BERETTA, 15); await link.equip(1); };
const enemiesDead = async (dead: boolean) => { for (let f = 186; f <= 254; f++) await link.setFlag(Bank.enemies, f, dead); };
/** God mode for a moment gives her health back without making her shots kill. */
const heal = async () => { await link.god(true); await link.frames(2); await link.god(false); };

async function take(name: string, play: () => Promise<void>): Promise<void> {
  const remote = `${process.env.RE1_LAB_GAME_DIR}\\${name}-${Date.now()}.mp4`;
  await link.film(startFilm(remote, port));
  await play();
  await link.film();
  filmed(name);
  finishFilm(port);
  fetch(remote, path.join(outDir!, `${name}.mp4`));
  console.log(`filmed ${name}`);
}

/** Stand her at each place for a moment, to see which camera has her and how big. */
async function look(r: Room & { scene: Scene }, places: readonly Point[]): Promise<Seen[]> {
  const seen: Seen[] = [];
  for (const at of places) {
    await link.place(at[0], at[1]);
    const s = await link.frames(3);
    if (!inside(s, r)) await enter(r);
    else seen.push({ at, camera: s.camera, size: sizeOn(r.scene.cameras[s.camera], at) });
  }
  return seen;
}

/** Whether she can run straight from one to the other. */
function straight(floor: ReadonlySet<string>, bounds: Rect, a: Point, b: Point): boolean {
  const steps = Math.ceil(apart(a, b) / 125);
  const cell = (v: number, from: number) => from + (Math.floor((v - from) / 250) + 0.5) * 250;
  return Array.from({ length: steps + 1 }, (_, i) => i / steps).every((k) =>
    floor.has(`${cell(a[0] + (b[0] - a[0]) * k, bounds.x0)},${cell(a[1] + (b[1] - a[1]) * k, bounds.z0)}`));
}

async function run(from: Point, to: Point, camera: number): Promise<void> {
  await link.place(from[0], from[1], headingTo(from[0], from[1], to[0], to[1]));
  await link.frames(6);
  await link.down(Key.run);
  await link.down(Key.up);
  for (let n = 0; n < 90; n += 5) {
    const s = await link.frames(5);
    if (s.camera !== camera || apart(from, [s.player.x, s.player.z]) > apart(from, to) - 300) break;
  }
  await link.release();
  await link.frames(4);
}

async function filmRuns(slug: string): Promise<void> {
  const r = roomOf(slug);
  await enemiesDead(true);
  await enter(r);
  await arm();
  const floor = floorOf(r.scene);
  const spread = Array.from({ length: 70 }, (_, k) => floor[Math.floor(((k * 0.618) % 1) * floor.length)]!);
  const seen = (await look(r, spread)).filter((p) => p.size > 22);
  const cells = new Set(floor.map((c) => c.join()));
  await take(`${slug}-run`, async () => {
    for (const camera of new Set(seen.map((p) => p.camera))) {
      const places = seen.filter((p) => p.camera === camera);
      const best = places.flatMap((a) => places.map((b) => ({ a, b, long: apart(a.at, b.at) })))
        .filter(({ a, b, long }) => long > 2200 && long < 8000 && straight(cells, r.scene.bounds, a.at, b.at))
        .sort((p, q) => q.a.size + q.b.size + q.b.size / 2 + q.long / 40 - (p.a.size + p.b.size + p.b.size / 2 + p.long / 40))[0];
      if (best) await run(best.a.at, best.b.at, camera);
      if (!inside(await link.state(), r)) await enter(r);
    }
  });
}

/** Turn her to the nearest enemy and raise the gun. */
async function aim(s: GameState): Promise<void> {
  const [foe] = alive(s).sort((a, b) => apart([a.x, a.z], [s.player.x, s.player.z]) - apart([b.x, b.z], [s.player.x, s.player.z]));
  if (!foe) return;
  await link.release();
  await link.frames(2);
  await link.place(s.player.x, s.player.z, headingTo(s.player.x, s.player.z, foe.x, foe.z));
  await link.down(Key.aim);
  await link.frames(13);
}

async function shoot(r: Room, rounds: number): Promise<void> {
  for (let k = 0; k < rounds; k++) {
    const s = await link.state();
    if (!inside(s, r) || s.player.hp <= 0 || !alive(s).length) break;
    if (s.player.hp < 60) await heal();
    if (k % 2 === 0) await aim(s);
    await link.tap(Key.action, 2);
    await link.frames(20);
  }
  await link.release();
  await link.god(true);
  await link.frames(45);
  await link.god(false);
}

async function filmFights(slug: string, events: readonly string[]): Promise<void> {
  const r = roomOf(slug);
  for (const [step, flag] of EVENT_FLAGS) await link.setFlag(Bank.common, flag, events.includes(step));
  await enemiesDead(false);
  const foes = alive(await enter(r));
  const floor = floorOf(r.scene);
  const stands = foes.flatMap((foe) => {
    const ring = floor.filter((c) => apart(c, [foe.x, foe.z]) > 2200 && apart(c, [foe.x, foe.z]) < 4200);
    return ring.filter((_, i) => i % Math.ceil(ring.length / 10) === 0).map((at) => ({ at, foe }));
  });
  await link.god(true);
  const seen = await look(r, stands.map((p) => p.at));
  await link.god(false);
  const picks = seen.flatMap((p) => {
    const foe = stands.find((q) => q.at === p.at)!.foe;
    return [{ ...p, both: Math.min(p.size, sizeOn(r.scene.cameras[p.camera], [foe.x, foe.z])) }];
  }).sort((a, b) => b.both - a.both).slice(0, 4);
  await take(`${slug}-fight`, async () => {
    for (const pick of picks) {
      await enemiesDead(false);
      await enter(r);
      await arm();
      await link.place(pick.at[0], pick.at[1]);
      await shoot(r, 6);
    }
  });
}

async function filmDog(): Promise<void> {
  const yard = dayRooms.find((r) => r.slug === 'yard')!;
  await link.setFlag(Bank.common, CUT_FLAGS.get('cut-dog')!, false);
  await link.setFlag(Bank.roomItems, DOG_SCENE_ITEM, false);
  await link.setFlag(Bank.enemies, DOG_FLAG, false);
  await take('dog', async () => {
    await link.room(yard.stage, yard.room);
    for (let calm = 0; calm < 3; ) {
      const s = await link.frames(5);
      if (messageOnScreen(s)) { await link.frames(60); await link.tap(Key.action, 3); }
      calm = !messageOnScreen(s) && !(s.msf & LETTERBOX) && (s.messageFlags & HER_CONTROLS) ? calm + 1 : 0;
    }
    await arm();
    await shoot(yard, 9);
  });
}

try {
  await link.waitFor((s) => s.play, 'gameplay', 180_000);
  await settle(link);
  for (const flag of CUT_FLAGS.values()) await link.setFlag(Bank.common, flag, true);
  for (const spec of wanted) {
    const [slug, kind, events = ''] = spec.split(':');
    if (slug === 'dog') await filmDog();
    else if (kind === 'fight') await filmFights(slug!, events.split(','));
    else await filmRuns(slug!);
  }
} finally {
  session.end();
}
