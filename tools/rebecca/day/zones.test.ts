// node --test tools/rebecca/day/zones.test.ts
//
// Where two of a room's zones overlap only the first in its table works, and a
// zone past the furniture works from nowhere (presses.ts). This holds every
// room's table (room.c, by aot id) to two rules: of all the ways she can stand
// and press at a thing, a quarter get that thing, and they are not all from
// one sliver of floor. tools/harness/tests/presses.ts presses them in the game.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pressable, pressesAt, rivals } from './presses.ts';
import { dayRooms } from './rooms.ts';
import { reachableFloor, readScript, walkableBy, type RoomJson } from './walkable.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The least floor to use a thing from, in squares of 60 units: about a boot print. */
const SLIVER = 30;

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
      // gone once taken.
      const before = rivals(aot, all).filter((o) => aot.pickup || !o.pickup);
      const presses = pressesAt(aot, before, (x, z) => can(x, z) && reach(x, z));
      const share = presses.own.length / Math.max(1, presses.all);
      const spots = new Set(presses.own.map((p) => `${p.x},${p.z}`)).size;
      if (share < 0.25) bad.push(`${slug}: ${aot.name} answers ${Math.round(100 * share)}% of the presses at it`);
      if (spots < SLIVER) bad.push(`${slug}: ${aot.name} answers from ${spots} spots of floor`);
    }
  }
  assert.deepEqual([...new Set(bad)], []);
});
