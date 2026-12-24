// The ways she can press at the things in a room. The action button takes the
// first zone in the room's table that it reaches: a door she stands in, or a
// thing her probe lands in, 600 units ahead of her (PlayerAnimations.cpp
// check_action_object).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Rect } from './floors.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const REACH = 600;
const HEADINGS = Array.from({ length: 16 }, (_, k) => [REACH * Math.cos((k * Math.PI) / 8), REACH * Math.sin((k * Math.PI) / 8)] as const);
const STEP = 60;

export interface Aot {
  readonly id: number;
  readonly name: string;
  readonly pickup: boolean;
  /** The item it gives and how many, if it is a pickup. */
  readonly gives: { readonly item: number; readonly qty: number } | undefined;
  /** The room message it opens, if that is what it does. */
  readonly message: number | undefined;
  /** It is in the table whatever has happened: not inside a test of the script's. */
  readonly always: boolean;
  /** It answers where she stands, not where her probe lands. */
  readonly underfoot: boolean;
  readonly zone: Rect;
}

/** The zones the action button can fire; the rest fire on touch or as an item is used. */
export function pressable(slug: string): Aot[] {
  const text = readFileSync(path.join(here, slug, 'room.c'), 'utf8').replace(/\/\*.*?\*\//g, '');
  const init = text.slice(0, text.indexOf('// main procedure'));
  return [...init.matchAll(/\b(door_aot_set|item_aot_set|aot_set)\(([^)]*)\)/g)].flatMap((m) => {
    const a = m[2]!.split(',').map((t) => t.trim());
    const [id, x, z, w, d] = a.slice(0, 5).map(Number) as [number, number, number, number, number];
    const trigger = Number(m[1] === 'door_aot_set' ? a.at(-1) : m[1] === 'aot_set' ? a[6] : a[18]);
    if (!(trigger & 0x80)) return [];
    return [{ id, name: `${m[1]} ${id}`, pickup: m[1] === 'item_aot_set', gives: m[1] === 'item_aot_set' ? { item: Number(a[5]), qty: Number(a[6]) } : undefined, message: a[5] === 'SCE_MESSAGE' ? Number(a[7]) : undefined, always: !/[ \t]$/.test(init.slice(0, m.index)), underfoot: (trigger & 0x40) !== 0, zone: { x0: x, z0: z, x1: x + w, z1: z + d } }];
  });
}

const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const same = (p: Rect, q: Rect) => p.x0 === q.x0 && p.z0 === q.z0 && p.x1 === q.x1 && p.z1 === q.z1;

/** A way to stand and press; `heading` is in sixteenths of a turn from +X toward +Z. */
export interface Press {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** What comes before `aot` in the table and can take a press from it: not a zone set again on the same floor, the other half of a puzzle spot, its use and then its message. */
export const rivals = (aot: Aot, all: readonly Aot[]): Aot[] => all.filter((o) => o.id < aot.id && !same(o.zone, aot.zone));

/** The ways she can stand and press at `aot`: how many, and those the zones of `before` leave to it. */
export function pressesAt(aot: Aot, before: readonly Aot[], stands: (x: number, z: number) => boolean): { all: number; own: Press[] } {
  const { x0, z0, x1, z1 } = aot.zone;
  let all = 0;
  const own: Press[] = [];
  for (let x = x0 - REACH; x <= x1 + REACH; x += STEP) {
    for (let z = z0 - REACH; z <= z1 + REACH; z += STEP) {
      if (!stands(x, z)) continue;
      for (const [heading, [dx, dz]] of HEADINGS.entries()) {
        const hits = (o: Aot) => (o.underfoot ? inside(o.zone, x, z) : inside(o.zone, x + dx, z + dz));
        if (!hits(aot)) continue;
        all++;
        if (!before.some(hits)) own.push({ x, z, heading });
      }
    }
  }
  return { all, own };
}

/** The press nearest the middle of all of them. */
export function middle(presses: readonly Press[]): Press {
  const x = presses.reduce((n, p) => n + p.x, 0) / presses.length;
  const z = presses.reduce((n, p) => n + p.z, 0) / presses.length;
  return presses.reduce((a, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(a.x - x, a.z - z) ? p : a));
}

/** The game angle she faces at a press: 0 faces +X, 0x400 -Z. */
export const angleOf = (p: Press) => (4096 - p.heading * 256) % 4096;
