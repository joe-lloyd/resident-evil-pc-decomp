// Ammunition, herbs and first aid sprays through her day's kit rooms: RE1's
// own items with RE1's own pickup models, copied from the rooms of the
// player's game that hold them. docs/REBECCA_BALANCE.md has what the engine's
// own health and damage make of them: rounds for most of the larger enemies
// but not all, and a blue herb by each nest of snakes or spiders, whose venom
// nothing else cures. On a shotgun day (SHOTGUN_DAY) shells lie where the
// rounds would.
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
  blueHerb: { id: 69, qty: 1, model: { from: 'Stage3/ROOM30E0.RDT', index: 0 }, act: 1 },
  redHerb: { id: 67, qty: 1, model: { from: 'Stage1/ROOM10C0.RDT', index: 1 }, act: 1 },
  spray: { id: 65, qty: 1, model: { from: 'Stage3/ROOM3090.RDT', index: 0 }, act: 0 },
  // A pack of three, as RE1 lays them by its typewriters.
  ribbons: { id: 47, qty: 3, model: { from: 'Stage3/ROOM30E0.RDT', index: 2 }, act: 0 },
} as const;
export type Supply = keyof typeof SUPPLY_KINDS;

/**
 * The FG_COMMON flag of a day played with the shotgun in place of the
 * Beretta, which finishing her day unlocks. The engine raises it as the game
 * begins (src/game/Bonus.cpp bonus_grant_start_weapons).
 */
export const SHOTGUN_DAY = 129;

/** What lies there on a shotgun day in place of rounds: RE1's box of seven shells for a clip, three for the loose ones. */
const SHELLS = { id: 12, model: { from: 'Stage1/ROOM1020.RDT', index: 1 }, for: new Map<Supply, number>([['clip', 7], ['rounds', 3]]) };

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
  // The optional summit detour is the plan's reward: ammunition and a spray.
  mast: ['greenHerb', 'clip', 'spray'],
  cottage: ['greenHerb'],
  'lower-station': ['clip'],
  crash: ['clip', 'greenHerb'],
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
 * What was added once people had saves (24 December 2026). A save knows a
 * pickup by its flag, so these come last in their room and take flags after
 * all the others' (supplyFlags).
 */
const LATER: Record<string, readonly Supply[]> = {
  // Before the yard's dog, the first of the larger enemies.
  booth: ['clip'],
  // Venom: the bridge's snakes behind her, the depot's, the washout's, and
  // the mine's spiders on the way in and out.
  platform: ['blueHerb'],
  // The camp yard and the mess hall have no room for a pickup's model beside
  // their loggers', so their rounds lie at the gate and in the depot.
  depot: ['blueHerb', 'clip'],
  generator: ['blueHerb'],
  'mine-office': ['blueHerb'],
  junction: ['blueHerb', 'clip'],
  lodge: ['blueHerb'],
  'quarry-office': ['clip'],
  woods: ['clip', 'greenHerb'],
  'tower-foot': ['greenHerb'],
  'camp-gate': ['greenHerb', 'clip'],
  workshop: ['redHerb'],
  sawmill: ['greenHerb'],
  gallery: ['greenHerb'],
};
const EARLIER = new Map(Object.entries(SUPPLIES).map(([slug, kinds]) => [slug, kinds.length]));
for (const [slug, kinds] of Object.entries(LATER)) SUPPLIES[slug] = [...(SUPPLIES[slug] ?? []), ...kinds];

/**
 * Room-item flags (FG_ITEM) for the supplies, in order: 180-229. Her other
 * rooms use 230-247 (240 the cabin's ink ribbons) and the save room 22; the rest of RE1's flags belong to
 * mansion rooms she never sees, and a new game sets them all.
 */
export const ITEM_FLAGS = Array.from({ length: 50 }, (_, i) => 180 + i);

/** Hands out each room's pickup flags, asked room by room in the order they are written: first those every save knows, then LATER's. */
export function supplyFlags(): (slug: string) => number[] {
  const first = [...EARLIER.values()].reduce((a, b) => a + b, 0);
  const known = ITEM_FLAGS.slice(0, first);
  const later = ITEM_FLAGS.slice(first);
  return (slug) => [...known.splice(0, EARLIER.get(slug) ?? 0), ...later.splice(0, LATER[slug]?.length ?? 0)];
}

/** The item models a room needs for its supplies, in the slot order the pickups use. */
export function supplyModels(slug: string): { from: string; index: number }[] {
  const kinds = [...new Set(SUPPLIES[slug] ?? [])];
  return [...kinds.map((k) => SUPPLY_KINDS[k].model), ...(kinds.some((k) => SHELLS.for.has(k)) ? [SHELLS.model] : [])];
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
    const flag = flags.shift();
    if (flag === undefined) throw new Error(`${slug}: no item flag left`);
    const aot = id++;
    const zone = `${p.x - ZONE / 2}, ${p.z - ZONE / 2}, ${ZONE}, ${ZONE}`;
    const lay = (item: number, qty: number, model: (typeof models)[number]) =>
      `item_aot_set(${aot}, ${zone}, ${item}, ${qty}, ${models.indexOf(model)}, 255, ${word(p.x)}, 0, 0, ${word(p.z)}, 0, 0, ${flag}, 129, ${k.act}, 0);`;
    const shells = SHELLS.for.get(kind);
    const own = lay(k.id, k.qty, k.model);
    return [
      `if (ck(FG_ITEM, ${flag}, 0)) {  // ${kind}`,
      ...(shells === undefined
        ? [`    ${own}`]
        : [`    if (ck(FG_COMMON, ${SHOTGUN_DAY}, 0)) {  // a shotgun day`, `        ${lay(SHELLS.id, shells, SHELLS.model)}`, '    } else {', `        ${own}`, '    }']),
      '}',
    ];
  });
}
