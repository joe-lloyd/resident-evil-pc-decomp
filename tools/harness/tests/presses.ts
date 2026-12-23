// Press the action button at every thing to examine, in the game: for each
// message a room's table opens (rebecca/day/presses.ts), stand her where the
// press should be its own, facing it, press once and check that message comes
// up. zones.test.ts works the same out from the files.
//
//   node tools/harness/tests/presses.ts [slug ...]      (default: every day room)
//
// The enemies are dead, since a bite takes the press. The pickups still lie
// there, so a check they cover everywhere is left out, and so is one that
// comes or goes with what has happened: puzzles.ts tries those.
// Needs the engine and the overlay deployed; exits 1 if any press fails.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from '../lab.ts';
import { settle } from '../flows.ts';
import { Key } from '../link.ts';
import { pressable, pressesAt, rivals, type Press } from '../../rebecca/day/presses.ts';
import { CUT_FLAGS } from '../../rebecca/day/cutscenes.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { reachableFloor, readScript, walkableBy, type RoomJson } from '../../rebecca/day/walkable.ts';
import { Bank } from '../state.ts';

const day = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'rebecca', 'day');
const only = process.argv.slice(2);
const rooms = dayRooms.filter((r) => !only.length || only.includes(r.slug));

/** The press nearest the middle of all of them. */
function middle(presses: readonly Press[]): Press {
  const x = presses.reduce((n, p) => n + p.x, 0) / presses.length;
  const z = presses.reduce((n, p) => n + p.z, 0) / presses.length;
  return presses.reduce((a, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(a.x - x, a.z - z) ? p : a));
}

const failures: string[] = [];
let pressed = 0;
const session = await open(Number(process.env.PORT ?? 7811), `--mode REB --boot rebecca:${rooms[0]!.stage}:${rooms[0]!.room}`);
const { link } = session;
try {
  await link.waitFor((s) => s.play, 'gameplay', 180_000);
  await link.god(true);
  for (const f of CUT_FLAGS.values()) await link.setFlag(Bank.common, f, true);
  for (let f = 186; f <= 254; f++) await link.setFlag(Bank.enemies, f, true);
  for (const spec of rooms) {
    const json = JSON.parse(readFileSync(path.join(day, spec.slug, 'renders', 'room.json'), 'utf8')) as RoomJson;
    const can = walkableBy(json);
    const reach = reachableFloor(json, readScript(spec.slug));
    const all = pressable(spec.slug);
    await link.room(spec.stage, spec.room);
    await settle(link);
    for (const id of new Set(all.filter((a) => a.message !== undefined && a.always).map((a) => a.id))) {
      const ways = all.filter((a) => a.id === id);
      const { own } = pressesAt(ways[0]!, rivals(ways[0]!, all), (x, z) => can(x, z) && reach(x, z));
      if (!own.length) continue;
      const at = middle(own);
      await link.place(at.x, at.z, (4096 - at.heading * 256) % 4096);
      await link.frames(8);
      await link.tap(Key.action, 3);
      const s = await link.frames(12);
      pressed++;
      const wanted = ways.flatMap((a) => a.message ?? []);
      const ok = wanted.includes(s.messageId);
      console.log(`${ok ? 'ok  ' : 'FAIL'}  ${spec.slug} ${ways[0]!.name} at (${at.x}, ${at.z}) facing ${at.heading}: message ${s.messageId}, wanted ${wanted.join(' or ')}${ok ? '' : `; camera ${s.camera}, flags ${s.msf.toString(16)}, she is at (${s.player.x}, ${s.player.z}) in ${s.stage}:${s.room}`}`);
      if (!ok) failures.push(`${spec.slug} ${ways[0]!.name}`);
      await settle(link);
    }
  }
} finally {
  session.end();
}
console.log(failures.length ? `FAIL: ${failures.length} of ${pressed} presses: ${failures.join(', ')}` : `PASS: ${pressed} presses`);
process.exit(failures.length ? 1 : 0);
