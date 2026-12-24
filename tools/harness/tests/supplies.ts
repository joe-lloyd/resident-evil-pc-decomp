// Take every supply of her day in the game, and cure the venom: for each
// round, herb, spray and ribbon a room's script lays (rebecca/day/supplies.ts)
// she stands where the press should be its own, takes it, and must have it.
// Then a snake in the depot bites until one bite poisons her, and a blue herb
// must cure it.
//
//   node tools/harness/tests/supplies.ts [slug ...]      (default: every room with supplies)
//
// Needs the engine and the overlay deployed; exits 1 if anything is not so.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from '../lab.ts';
import { settle, useItem } from '../flows.ts';
import { Key, type GameLink } from '../link.ts';
import { angleOf, middle, pressable, pressesAt, rivals } from '../../rebecca/day/presses.ts';
import { CUT_FLAGS } from '../../rebecca/day/cutscenes.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { SUPPLIES, SUPPLY_KINDS } from '../../rebecca/day/supplies.ts';
import { reachableFloor, readScript, walkableBy, type RoomJson } from '../../rebecca/day/walkable.ts';
import { Bank } from '../state.ts';

const day = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'rebecca', 'day');
const only = process.argv.slice(2);
const rooms = dayRooms.filter((r) => SUPPLIES[r.slug] && (!only.length || only.includes(r.slug)));
if (!rooms.length) throw new Error(`no room with supplies among ${only.join(', ')}`);
const kinds = new Set<number>(Object.values(SUPPLY_KINDS).map((k) => k.id));
const POISONED = 2; // PlayerEntity +0xDC, the byte the state calls cf
const failures: string[] = [];
const say = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) failures.push(what);
};

/** Her bag with nothing in it but the gun and the knife. */
async function emptyBag(link: GameLink): Promise<void> {
  for (let i = 2; i < 6; i++) await link.slot(i, 0, 0);
}

async function takeAll(link: GameLink): Promise<void> {
  for (const spec of rooms) {
    const json = JSON.parse(readFileSync(path.join(day, spec.slug, 'renders', 'room.json'), 'utf8')) as RoomJson;
    const can = walkableBy(json);
    const reach = reachableFloor(json, readScript(spec.slug));
    const all = pressable(spec.slug);
    await link.room(spec.stage, spec.room);
    await settle(link);
    const seen = new Set<number>();
    for (const aot of all.filter((a) => a.gives && kinds.has(a.gives.item))) {
      if (seen.has(aot.id)) continue;
      seen.add(aot.id);
      const { item, qty } = aot.gives!;
      const { own } = pressesAt(aot, rivals(aot, all), (x, z) => can(x, z) && reach(x, z));
      const at = middle(own);
      await emptyBag(link);
      await link.place(at.x, at.z, angleOf(at));
      await link.frames(10);
      for (let i = 0; i < 2; i++) {
        await link.tap(Key.action, 3);
        await link.frames(40);
      }
      const got = (await settle(link)).items.filter((it) => it.id === item).reduce((n, it) => n + it.qty, 0);
      say(got === qty, `${spec.slug}: item ${item}, ${got} of ${qty}`);
    }
  }
}

async function cureVenom(link: GameLink): Promise<void> {
  for (let f = 186; f <= 254; f++) await link.setFlag(Bank.enemies, f, false);
  const depot = dayRooms.find((r) => r.slug === 'depot')!;
  await link.room(depot.stage, depot.room);
  let s = await settle(link);
  // She stands still by one and lets it come: moved each time, it never bites. A bite in four poisons.
  let bites = 0;
  for (let i = 0; i < 60 && !(s.player.cf & POISONED); i++) {
    const snakes = s.enemies.filter((e) => e.type === 10 && e.hp > 0);
    const near = snakes.sort((a, b) => Math.hypot(a.x - s.player.x, a.z - s.player.z) - Math.hypot(b.x - s.player.x, b.z - s.player.z))[0];
    if (!near) break;
    if (Math.hypot(near.x - s.player.x, near.z - s.player.z) > 2000) await link.place(near.x + (i % 2 ? 1200 : -1200), near.z);
    const before = s.hurt;
    s = await link.frames(150);
    if (s.hurt > before) bites++;
    if (process.env.SHOW) console.log(`    at (${s.player.x}, ${s.player.z}) snake (${near.x}, ${near.z}) hp ${near.hp}, hurt ${s.hurt}, cf ${s.player.cf}`);
  }
  say((s.player.cf & POISONED) !== 0, `a snake poisons her (${bites} bites)`);
  // Out of their reach, with the herb in her bag.
  for (let f = 186; f <= 254; f++) await link.setFlag(Bank.enemies, f, true);
  await link.room(depot.stage, depot.room);
  s = await settle(link);
  say((s.player.cf & POISONED) !== 0, 'and it goes with her from room to room');
  await emptyBag(link);
  await link.slot(2, SUPPLY_KINDS.spray.id, 1);
  await link.slot(3, SUPPLY_KINDS.blueHerb.id, 1);
  s = await useItem(link, SUPPLY_KINDS.blueHerb.id);
  say((s.player.cf & POISONED) === 0 && !s.items.some((it) => it.id === SUPPLY_KINDS.blueHerb.id), 'a blue herb cures it and is used up');
}

const session = await open(Number(process.env.PORT ?? 7811), `--mode REB --boot rebecca:${rooms[0]!.stage}:${rooms[0]!.room}`);
try {
  const { link } = session;
  await link.waitFor((s) => s.play, 'gameplay', 180_000);
  await link.god(true);
  for (const f of CUT_FLAGS.values()) await link.setFlag(Bank.common, f, true);
  for (let f = 186; f <= 254; f++) await link.setFlag(Bank.enemies, f, true);
  await settle(link);
  await takeAll(link);
  await cureVenom(link);
} finally {
  session.end();
}
console.log(failures.length ? `FAIL: ${failures.join('; ')}` : 'PASS');
process.exit(failures.length ? 1 : 0);
