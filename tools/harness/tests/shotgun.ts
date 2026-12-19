// The shotgun on the summit and the shells in Bravo's helicopter
// (rebecca/day/supplies.ts), in the game. In each room she is stood a few
// steps from the pickup, facing it, and takes it as a player does: action, then
// yes. Then she equips the shotgun, aims and fires one shell. Saves a picture
// of each pickup lying in its room, and of her firing.
//
//   PORT=7811 node tools/harness/tests/shotgun.ts [<outdir>]
//
// Needs the engine and the REB overlay deployed, with the day's room scripts
// written by day/scripts.ts. Exits 1 if a pickup is missing or cannot be
// taken, or the shotgun does not fire.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from '../lab.ts';
import { Key, type GameLink } from '../link.ts';
import { headingTo, settle } from '../flows.ts';
import { snapshot } from '../snapshot.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { SUPPLY_KINDS } from '../../rebecca/day/supplies.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const dayDir = path.join(here, '..', '..', 'rebecca', 'day');
const outDir = process.argv[2] ?? '/tmp/rebecca-shotgun-game';
/** How far from the pickup's middle she stands, toward the middle of the floor. */
const STEP = 700;

const pickups = [
  { slug: 'mast', kind: 'shotgun' },
  { slug: 'crash', kind: 'shells' },
] as const;

/** The pickup's middle, from the item_aot_set its room script carries for the item. */
function pickupAt(slug: string, item: number): { x: number; z: number } {
  const script = readFileSync(path.join(dayDir, slug, 'room.c'), 'utf8');
  const m = new RegExp(`item_aot_set\\(\\d+, (\\d+), (\\d+), (\\d+), (\\d+), ${item}, `).exec(script);
  if (!m) throw new Error(`${slug}/room.c has no pickup for item ${item} (run day/scripts.ts)`);
  const [x, z, w, d] = m.slice(1).map(Number) as [number, number, number, number];
  return { x: x + w / 2, z: z + d / 2 };
}

/** A spot STEP from `at` toward the middle of the room's floor. */
function standBy(slug: string, at: { x: number; z: number }): { x: number; z: number } {
  const b = (JSON.parse(readFileSync(path.join(dayDir, slug, 'renders', 'room.json'), 'utf8')) as { bounds: { x0: number; z0: number; x1: number; z1: number } }).bounds;
  const mx = (b.x0 + b.x1) / 2 - at.x;
  const mz = (b.z0 + b.z1) / 2 - at.z;
  const len = Math.hypot(mx, mz) || 1;
  return { x: Math.round(at.x + (mx / len) * STEP), z: Math.round(at.z + (mz / len) * STEP) };
}

/** Take what lies in front of her: action shows it, action again takes it. */
async function take(link: GameLink): Promise<void> {
  await link.tap(Key.action, 3);
  await link.frames(40);
  await link.tap(Key.action, 3);
  await link.frames(40);
  await settle(link);
}

const failed: string[] = [];
const bySlug = new Map(dayRooms.map((r) => [r.slug, r]));
const first = bySlug.get(pickups[0].slug)!;
const session = await open(Number(process.env.PORT ?? 7811), `--mode REB --boot rebecca:${first.stage}:${first.room}`);
const link = session.link;
try {
  await link.waitFor((s) => s.play, 'gameplay', 120_000);
  await link.god(true);
  for (const p of pickups) {
    const room = bySlug.get(p.slug)!;
    let s = await settle(link);
    if (s.stage !== room.stage || s.room !== room.room) {
      await link.room(room.stage, room.room);
      s = await settle(link);
    }
    const spec = SUPPLY_KINDS[p.kind];
    const at = pickupAt(p.slug, spec.id);
    const stand = standBy(p.slug, at);
    await link.place(stand.x, stand.z, headingTo(stand.x, stand.z, at.x, at.z));
    await link.frames(30);
    await snapshot(link, outDir, `${p.slug}-${p.kind}-lying`);
    const before = (await link.state()).items.filter((it) => it.id === spec.id).length;
    await take(link);
    const after = (await link.state()).items.filter((it) => it.id === spec.id);
    const ok = after.length > before && after.some((it) => it.qty === spec.qty);
    if (!ok) failed.push(`${p.slug}: no ${p.kind} (${spec.qty}) in her case after taking it`);
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${p.slug}: ${p.kind}`);
    await snapshot(link, outDir, `${p.slug}-${p.kind}-taken`);
  }
  const s = await link.state();
  const slot = s.items.findIndex((it) => it.id === SUPPLY_KINDS.shotgun.id);
  if (slot >= 0) {
    await link.equip(slot + 1);
    await link.frames(30);
    await link.down(Key.aim);
    await link.frames(30);
    await link.tap(Key.action, 2);
    await link.frames(6);
    await snapshot(link, outDir, 'shotgun-fire');
    await link.release();
    await link.frames(40);
    const left = (await link.state()).items[slot]?.qty;
    if (left !== SUPPLY_KINDS.shotgun.qty - 1) failed.push(`the shotgun holds ${left} after one shot, not ${SUPPLY_KINDS.shotgun.qty - 1}`);
    console.log(`${left === SUPPLY_KINDS.shotgun.qty - 1 ? 'ok  ' : 'FAIL'}  shotgun fires: ${left} left`);
  }
} finally {
  session.end();
}
console.log(failed.length ? `failed: ${failed.join('; ')}` : 'the shotgun and the shells are taken where they lie, and the shotgun fires');
process.exit(failed.length ? 1 : 0);
