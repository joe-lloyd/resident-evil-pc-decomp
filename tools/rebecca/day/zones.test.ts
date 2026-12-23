// node --test tools/rebecca/day/zones.test.ts
//
// The action button takes the first zone in a room's table that it reaches: a
// door she stands in, or a thing her probe lands in, 600 units ahead of her
// (PlayerAnimations.cpp check_action_object). So where two zones overlap only
// one of them works, and a zone past the furniture works from nowhere. This
// holds every room's table (room.c, by aot id) to two rules: of all the ways
// she can stand and press at a thing, a quarter get that thing, and they are
// not all from one sliver of floor.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Rect } from './floors.ts';
import { dayRooms } from './rooms.ts';
import { reachableFloor, readScript, walkableBy, type RoomJson } from './walkable.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const REACH = 600;
const HEADINGS = Array.from({ length: 16 }, (_, k) => [REACH * Math.cos((k * Math.PI) / 8), REACH * Math.sin((k * Math.PI) / 8)] as const);
const STEP = 60;
/** The least floor to use a thing from, in STEP squares: about a boot print. */
const SLIVER = 30;

interface Aot {
  readonly id: number;
  readonly name: string;
  readonly pickup: boolean;
  /** It answers where she stands, not where her probe lands. */
  readonly underfoot: boolean;
  readonly zone: Rect;
}

/** The zones the action button can fire; the rest fire on touch or as an item is used. */
function pressable(slug: string): Aot[] {
  const text = readFileSync(path.join(here, slug, 'room.c'), 'utf8').replace(/\/\*.*?\*\//g, '');
  const init = text.slice(0, text.indexOf('// main procedure'));
  return [...init.matchAll(/\b(door_aot_set|item_aot_set|aot_set)\(([^)]*)\)/g)].flatMap((m) => {
    const a = m[2]!.split(',').map((t) => t.trim());
    const [id, x, z, w, d] = a.slice(0, 5).map(Number) as [number, number, number, number, number];
    const trigger = Number(m[1] === 'door_aot_set' ? a.at(-1) : m[1] === 'aot_set' ? a[6] : a[18]);
    if (!(trigger & 0x80)) return [];
    return [{ id, name: `${m[1]} ${id}`, pickup: m[1] === 'item_aot_set', underfoot: (trigger & 0x40) !== 0, zone: { x0: x, z0: z, x1: x + w, z1: z + d } }];
  });
}

const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const same = (p: Rect, q: Rect) => p.x0 === q.x0 && p.z0 === q.z0 && p.x1 === q.x1 && p.z1 === q.z1;

/** Of the ways she can stand and press at `aot`, the share that `before` leave to it, and the spots of floor those are from. */
function answered(aot: Aot, before: readonly Aot[], stands: (x: number, z: number) => boolean): { share: number; spots: number } {
  const { x0, z0, x1, z1 } = aot.zone;
  let presses = 0;
  let own = 0;
  let spots = 0;
  for (let x = x0 - REACH; x <= x1 + REACH; x += STEP) {
    for (let z = z0 - REACH; z <= z1 + REACH; z += STEP) {
      if (!stands(x, z)) continue;
      const already = own;
      for (const [dx, dz] of HEADINGS) {
        const hits = (o: Aot) => (o.underfoot ? inside(o.zone, x, z) : inside(o.zone, x + dx, z + dz));
        if (!hits(aot)) continue;
        presses++;
        if (!before.some(hits)) own++;
      }
      if (own > already) spots++;
    }
  }
  return { share: own / Math.max(1, presses), spots };
}

test('everything she can use answers a quarter of the ways she can press at it, from more than a sliver of floor', () => {
  const bad: string[] = [];
  for (const { slug } of dayRooms) {
    const record = path.join(here, slug, 'renders', 'room.json');
    if (!existsSync(record)) continue;
    const json = JSON.parse(readFileSync(record, 'utf8')) as RoomJson;
    const can = walkableBy(json);
    const reach = reachableFloor(json, readScript(slug));
    const all = pressable(slug);
    for (const aot of all) {
      // A pickup must work while it lies there, so it is held to every zone
      // before it. The rest are held to those that stay: a pickup over them is
      // gone once taken. A zone set again on the same floor is the other half
      // of a puzzle spot, its use and then its message.
      const before = all.filter((o) => o.id < aot.id && !same(o.zone, aot.zone) && (aot.pickup || !o.pickup));
      const { share, spots } = answered(aot, before, (x, z) => can(x, z) && reach(x, z));
      if (share < 0.25) bad.push(`${slug}: ${aot.name} answers ${Math.round(100 * share)}% of the presses at it`);
      if (spots < SLIVER) bad.push(`${slug}: ${aot.name} answers from ${spots} spots of floor`);
    }
  }
  assert.deepEqual([...new Set(bad)], []);
});
