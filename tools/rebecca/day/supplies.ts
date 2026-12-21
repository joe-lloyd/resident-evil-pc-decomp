// Ammunition, herbs and first aid sprays through her day's kit rooms: RE1's
// own items with RE1's own pickup models, copied from the rooms of the
// player's game that hold them. Act 2 has six clips for twenty-seven larger
// enemies, some of which only come when a step brings them, with birds and
// snakes left to avoid. The optional summit detour also gives her a shotgun,
// loaded, and Bravo's helicopter a box of shells for it. She keeps her gear
// until the crawl. The cellar has five rounds and the wine store one herb.
// scripts.ts writes the pickups into the rooms' init scripts and rooms.ts
// gives each room the models it needs.
import { freeFloor, type Floor } from './foes.ts';
import { day } from '../plan/day.ts';
import { SAVES } from '../plan/saves.ts';

/** Item id, how many, its model (a room of the player's game and the slot in its item model table), and the byte RE1 gives each after 129. */
export const SUPPLY_KINDS = {
  clip: { id: 11, qty: 15, model: { from: 'Stage1/ROOM1020.RDT', index: 2 }, act: 0 },
  // Five loose handgun rounds for the single cellar zombie.
  rounds: { id: 11, qty: 5, model: { from: 'Stage1/ROOM1020.RDT', index: 2 }, act: 0 },
  greenHerb: { id: 68, qty: 1, model: { from: 'Stage1/ROOM1090.RDT', index: 0 }, act: 1 },
  redHerb: { id: 67, qty: 1, model: { from: 'Stage1/ROOM10C0.RDT', index: 1 }, act: 1 },
  spray: { id: 65, qty: 1, model: { from: 'Stage3/ROOM3090.RDT', index: 0 }, act: 0 },
  // Loaded with seven shells: RE1's own, from the room where it hangs on the wall.
  shotgun: { id: 3, qty: 7, model: { from: 'Stage1/ROOM1160.RDT', index: 0 }, act: 0 },
  shells: { id: 12, qty: 7, model: { from: 'Stage1/ROOM1020.RDT', index: 1 }, act: 0 },
  // A pack of three, as RE1 lays them by its typewriters.
  ribbons: { id: 47, qty: 3, model: { from: 'Stage3/ROOM30E0.RDT', index: 2 }, act: 0 },
} as const;
export type Supply = keyof typeof SUPPLY_KINDS;

const SPREAD: Record<string, readonly Supply[]> = {
  booth: ['greenHerb'],
  bunkhouse: ['clip', 'redHerb'],
  mess: ['greenHerb'],
  // The foreman's safe holds a box of handgun rounds (plan/day.ts).
  office: ['spray', 'clip'],
  workshop: ['clip'],
  depot: ['greenHerb'],
  sawmill: ['clip'],
  'tower-top': ['clip'],
  'quarry-office': ['greenHerb'],
  // The optional summit detour is the plan's reward: the shotgun, ammunition and a spray.
  mast: ['greenHerb', 'clip', 'spray', 'shotgun'],
  cottage: ['greenHerb'],
  'lower-station': ['clip'],
  // Bravo's helicopter carried shells for the team's shotgun.
  crash: ['clip', 'greenHerb', 'shells'],
  creek: ['greenHerb'],
  lodge: ['spray', 'redHerb'],
  kennels: ['greenHerb'],
  cellar: ['rounds'],
  wine: ['greenHerb'],
};

/**
 * The spread, and the ink ribbons each save room has (plan/saves.ts). The
 * cabin's are in its hand-written script, by its typewriter.
 */
export const SUPPLIES: Record<string, readonly Supply[]> = { ...SPREAD };
for (const s of SAVES) {
  const slug = day.places.find((p) => p.id === s.place)?.room ?? s.place;
  if (slug === 'lookout' || !s.ribbons) continue;
  SUPPLIES[slug] = [...(SUPPLIES[slug] ?? []), ...Array<Supply>(s.ribbons).fill('ribbons')];
}

/**
 * Room-item flags (FG_ITEM) for the supplies, in order: 180-229. Her other
 * rooms use 230-247 (240 the cabin's ink ribbons) and the save room 22; the rest of RE1's flags belong to
 * mansion rooms she never sees, and a new game sets them all.
 */
export const ITEM_FLAGS = Array.from({ length: 50 }, (_, i) => 180 + i);

/**
 * Supplies added after games of her day were saved take the flags after the
 * last one handed out in order (206), not a place in the order. A save keeps
 * each pickup taken by its flag number, so a flag handed out in order would
 * move every pickup after it. Event pickups count down from 229 (events.ts).
 */
export const LATE_FLAGS: Readonly<Record<string, number>> = { 'mast:shotgun': 207, 'crash:shells': 208 };

/** The item models a room needs for its supplies, in the slot order the pickups use. */
export function supplyModels(slug: string): { from: string; index: number }[] {
  return [...new Set(SUPPLIES[slug] ?? [])].map((k) => SUPPLY_KINDS[k].model);
}

const ZONE = 1200;
const APART = 1700;
/** A pickup lies this near a wall at most: she stands her radius (380) off the wall and reaches it. */
export const WALL_GAP = 450;
/** And this near a door's zone: the door comes first in the room's table and keeps its own. */
const DOOR_GAP = 600;

/**
 * Where each supply lies: free floor against a wall or the floor's edge,
 * as far from her arrivals as that allows, and apart from the others and
 * from any zone in `avoid`.
 */
export function spots(floor: Floor, count: number, avoid: readonly Floor['bounds'][] = [], stand: (x: number, z: number) => boolean = () => true): { x: number; z: number }[] {
  const b = floor.bounds;
  const clear = (p: { x: number; z: number }) =>
    avoid.every((r) => Math.max(r.x0 - p.x, p.x - r.x1, r.z0 - p.z, p.z - r.z1) >= ZONE / 2 + 200);
  // Free floor walled off by furniture is no use: only where she can walk to (`stand`).
  const free = freeFloor(floor, WALL_GAP, DOOR_GAP).filter((p) => clear(p) && stand(p.x, p.z));
  const edge = (p: { x: number; z: number }) =>
    Math.min(p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z, ...floor.walls.map((w) => Math.hypot(Math.max(w.x0 - p.x, 0, p.x - w.x1), Math.max(w.z0 - p.z, 0, p.z - w.z1))));
  const arrivals = floor.doors.map((d) => d.arrive);
  const chosen: { x: number; z: number }[] = [];
  for (let k = 0; k < count; k++) {
    const ok = free.filter((p) => chosen.every((c) => Math.hypot(c.x - p.x, c.z - p.z) >= APART));
    const near = Math.min(...ok.map(edge));
    const best = ok
      .filter((p) => edge(p) <= near + 340)
      .sort((p, q) => Math.min(...arrivals.map((a) => Math.hypot(a.x - q.x, a.z - q.z))) - Math.min(...arrivals.map((a) => Math.hypot(a.x - p.x, a.z - p.z))))[0];
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}

const word = (n: number) => `${n & 0xff}, ${(n >> 8) & 0xff}`;

/** The room's pickups, each kept once taken by its own flag; `flags` is consumed. aot ids count up from `id`. */
export function supplyLines(slug: string, floor: Floor, flags: number[], id: number, stand: (x: number, z: number) => boolean = () => true): string[] {
  const kinds = SUPPLIES[slug] ?? [];
  const models = supplyModels(slug);
  const at = spots(floor, kinds.length, [], stand);
  if (at.length < kinds.length) throw new Error(`${slug}: room for ${at.length} of ${kinds.length} supplies`);
  return kinds.flatMap((kind, i) => {
    const k = SUPPLY_KINDS[kind];
    const p = at[i]!;
    const late = LATE_FLAGS[`${slug}:${kind}`];
    const flag = late ?? flags.shift();
    if (flag === undefined) throw new Error(`${slug}: no item flag left`);
    if (late === undefined && Object.values(LATE_FLAGS).includes(flag)) throw new Error(`${slug}: the flags in order have reached ${flag}, a late supply's`);
    const slot = models.indexOf(k.model);
    const zone = `${p.x - ZONE / 2}, ${p.z - ZONE / 2}, ${ZONE}, ${ZONE}`;
    return [
      `if (ck(FG_ITEM, ${flag}, 0)) {  // ${kind}`,
      `    item_aot_set(${id++}, ${zone}, ${k.id}, ${k.qty}, ${slot}, 255, ${word(p.x)}, 0, 0, ${word(p.z)}, 0, 0, ${flag}, 129, ${k.act}, 0);`,
      '}',
    ];
  });
}
