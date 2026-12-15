// Rebecca's day after the gorge as a list of jobs, and the order the
// playthrough (tests/playthrough.ts) may take them in. No game needed: the
// rules here are tested on their own (itinerary.test.ts).
import type { Slug, Zone } from './world.ts';

/** Item ids (rebecca/items/items.ts). */
export const ITEM = {
  beretta: 0x02,
  rangerKeys: 57, cutters: 28, officeKey: 58, workshopKey: 59, cog: 41, jerrycan: 31, diesel: 32, crank: 30,
  switchKey: 55, quarryKey: 60, dynamite: 42, operatorKey: 56, fuses: 39, crowbar: 43, gateKey: 52, cellarKey: 53, dogMeat: 36,
} as const;

export type Goal =
  /** Pick up the item `item` (or her file, `file`) lying in `room`. */
  | { id: string; needs: string[]; kind: 'take'; room: Slug; item?: number; file?: true }
  /** A puzzle of events.ts: at its spot, use `use` or press action; a row of switches presses `spots` in that order. */
  | { id: string; needs: string[]; kind: 'event'; room: Slug; use?: number; spots?: string[] }
  /** Open the locked way from `from` into `to` with the key in her bag, or with `use`, a second tool the lock takes. */
  | { id: string; needs: string[]; kind: 'unlock'; from: Slug; to: Slug; use?: number }
  /** Go into `room` from `from` and sit through its cutscene; with `gets`, it hands her that item. */
  | { id: string; needs: string[]; kind: 'scene'; room: Slug; from?: Slug; cut: string; gets?: number; zone?: Zone }
  /** Check the thing in `room` whose words start `text`; with `cut`, that starts a cutscene. */
  | { id: string; needs: string[]; kind: 'look'; room: Slug; text: string; cut?: string }
  /** Just get to `room`. */
  | { id: string; needs: string[]; kind: 'visit'; room: Slug; from?: Slug }
  /** Get to `room` and shoot down every enemy in it. */
  | { id: string; needs: string[]; kind: 'clear'; room: Slug };

/** Her day after the gorge, in the plan's order (plan/day.ts); `needs` as the plan has them. */
export const GOALS: Goal[] = [
  // Act 1's end: what the gondola needs.
  { id: 'gondola-dead', needs: [], kind: 'visit', room: 'platform' },
  { id: 'duty-board', needs: ['gondola-dead'], kind: 'look', room: 'booth', text: 'The duty board' },
  { id: 'hal-phone', needs: ['gondola-dead'], kind: 'look', room: 'booth', text: 'The handset', cut: 'cut-phone' },
  // Act 2, north.
  { id: 'meet-partner', needs: [], kind: 'scene', room: 'woods', from: 'yard', cut: 'cut-partner' },
  { id: 'truck-keys', needs: ['meet-partner'], kind: 'scene', room: 'den', from: 'woods', cut: 'cut-den', gets: ITEM.rangerKeys },
  { id: 'cutters', needs: ['truck-keys'], kind: 'take', room: 'yard', item: ITEM.cutters },
  { id: 'quarantine', needs: [], kind: 'take', room: 'logging-road', file: true },
  { id: 'calendar', needs: [], kind: 'take', room: 'bunkhouse', file: true },
  { id: 'office-key', needs: [], kind: 'take', room: 'mess', item: ITEM.officeKey },
  { id: 'safe', needs: ['office-key', 'calendar'], kind: 'take', room: 'office', item: ITEM.workshopKey },
  { id: 'letters', needs: ['office-key'], kind: 'take', room: 'office', file: true },
  { id: 'mill-race', needs: [], kind: 'event', room: 'pond', use: ITEM.crank },
  { id: 'workshop-door', needs: ['safe'], kind: 'unlock', from: 'camp-yard', to: 'workshop' },
  { id: 'crane', needs: ['mill-race', 'workshop-door'], kind: 'event', room: 'workshop' },
  { id: 'cog', needs: ['crane'], kind: 'take', room: 'workshop', item: ITEM.cog },
  { id: 'cut-depot', needs: ['cutters'], kind: 'unlock', from: 'camp-yard', to: 'depot' },
  { id: 'jerrycan', needs: [], kind: 'take', room: 'shed', item: ITEM.jerrycan },
  { id: 'fuel', needs: ['cut-depot', 'jerrycan'], kind: 'event', room: 'depot', use: ITEM.jerrycan },
  // The filled can is left standing by the tank, to pick up.
  { id: 'diesel', needs: ['fuel'], kind: 'take', room: 'depot', item: ITEM.diesel },
  // Act 2, west.
  { id: 'cut-chain', needs: ['cutters'], kind: 'unlock', from: 'road', to: 'washout' },
  { id: 'generator-on', needs: ['cut-chain', 'diesel'], kind: 'event', room: 'generator', use: ITEM.diesel },
  { id: 'tower-door', needs: ['cut-chain', 'truck-keys'], kind: 'unlock', from: 'tower-foot', to: 'tower-stairs' },
  { id: 'tower-view', needs: ['tower-door'], kind: 'scene', room: 'tower-top', from: 'tower-stairs', cut: 'cut-tower' },
  { id: 'switch-key', needs: ['tower-view'], kind: 'take', room: 'tower-top', item: ITEM.switchKey },
  { id: 'walt-log', needs: ['tower-view'], kind: 'take', room: 'tower-top', file: true },
  // The breakers, from the top station outward: the wiring sketch and the road map's pylon numbers.
  { id: 'line-on', needs: ['switch-key', 'generator-on'], kind: 'event', room: 'switch', spots: ['breaker-5', 'breaker-4', 'breaker-3', 'breaker-2', 'breaker-1'] },
  { id: 'empty-can', needs: ['generator-on'], kind: 'take', room: 'generator', item: ITEM.jerrycan },
  // Act 2, east and the mine.
  { id: 'diary', needs: [], kind: 'take', room: 'cottage', file: true },
  { id: 'quarry-key', needs: [], kind: 'take', room: 'cottage', item: ITEM.quarryKey },
  { id: 'dynamite', needs: ['quarry-key'], kind: 'take', room: 'quarry-office', item: ITEM.dynamite },
  { id: 'rosters', needs: ['quarry-key'], kind: 'take', room: 'quarry-office', file: true },
  { id: 'blast', needs: ['dynamite'], kind: 'event', room: 'mine-entrance', use: ITEM.dynamite },
  { id: 'mine-map', needs: ['blast'], kind: 'take', room: 'mine-office', file: true },
  { id: 'drain', needs: ['blast', 'generator-on', 'empty-can'], kind: 'event', room: 'junction', use: ITEM.jerrycan },
  { id: 'mine-collapse', needs: ['drain'], kind: 'scene', room: 'gallery', from: 'junction', cut: 'cut-mine-collapse' },
  { id: 'op-key', needs: ['mine-collapse'], kind: 'scene', room: 'gallery', cut: 'cut-hal', gets: ITEM.operatorKey, zone: { x: 8000, z: 3400, w: 2000, d: 7300 } },
  { id: 'lift-up', needs: ['op-key'], kind: 'event', room: 'mine-lift' },
  { id: 'summit', needs: ['lift-up'], kind: 'visit', room: 'summit-trail', from: 'mine-lift' },
  // Act 2: the gondola.
  { id: 'fuses', needs: ['switch-key'], kind: 'take', room: 'switch', item: ITEM.fuses },
  { id: 'fit-cog', needs: ['cog', 'hal-phone'], kind: 'event', room: 'platform', use: ITEM.cog },
  { id: 'fit-fuse', needs: ['fuses', 'hal-phone'], kind: 'event', room: 'booth', use: ITEM.fuses },
  { id: 'gondola-runs', needs: ['fit-cog', 'fit-fuse', 'line-on', 'op-key'], kind: 'event', room: 'booth', use: ITEM.operatorKey },
  // Act 3.
  { id: 'ride', needs: ['gondola-runs'], kind: 'scene', room: 'car', from: 'platform', cut: 'cut-pylon' },
  { id: 'pylon-down', needs: ['ride'], kind: 'visit', room: 'valley-path', from: 'pylon' },
  { id: 'keeper-log', needs: ['pylon-down'], kind: 'take', room: 'lower-station', file: true },
  { id: 'kevin', needs: ['pylon-down'], kind: 'scene', room: 'crash', from: 'valley-path', cut: 'cut-kevin' },
  { id: 'crowbar', needs: ['kevin'], kind: 'take', room: 'crash', item: ITEM.crowbar },
  { id: 'kevins-ammo', needs: ['kevin'], kind: 'take', room: 'crash', item: 0x0b },
  { id: 'pry-lodge', needs: ['crowbar'], kind: 'unlock', from: 'creek', to: 'lodge' },
  { id: 'gate-key', needs: ['pry-lodge'], kind: 'take', room: 'lodge', item: ITEM.gateKey },
  { id: 'gardener-diary', needs: ['pry-lodge'], kind: 'take', room: 'lodge', file: true },
  { id: 'open-gate', needs: ['gate-key'], kind: 'unlock', from: 'estate-wall', to: 'kennels' },
  { id: 'cellar-key', needs: ['open-gate'], kind: 'take', room: 'garden-shed', item: ITEM.cellarKey },
  { id: 'dog-meat', needs: ['open-gate'], kind: 'take', room: 'garden-shed', item: ITEM.dogMeat },
  // The quiet way in: pen the pack with the meat, ride the meat hoist down.
  { id: 'pen-pack', needs: ['dog-meat'], kind: 'event', room: 'kennels', use: ITEM.dogMeat },
  { id: 'hoist', needs: ['pen-pack', 'cellar-key'], kind: 'unlock', from: 'kennels', to: 'cellar' },
  // Act 4.
  { id: 'push-rack', needs: ['hoist'], kind: 'event', room: 'cellar' },
  { id: 'leave-gear', needs: ['push-rack'], kind: 'scene', room: 'crawl', from: 'cellar', cut: 'cut-leave-gear', zone: { x: 10880, z: 6460, w: 2720, d: 1020 } },
  { id: 'sleep', needs: ['leave-gear'], kind: 'scene', room: 'save', from: 'crawl', cut: 'cut-sleep' },
  // Chris comes and goes (cut-sleep), then her credits roll in the same room.
  { id: 'credits', needs: ['sleep'], kind: 'scene', room: 'save', cut: 'cut-credits' },
];

/**
 * Side files the whole day takes on its first pass, before the job each is
 * listed under: the plan does not need them, so a way's run, which plays the
 * plan's needs, leaves them be. Pete's keeper log comes off the valley path,
 * so she takes it before going on to the crash.
 */
const FIRST_PASS: Readonly<Record<string, readonly string[]>> = { kevin: ['keeper-log'] };

/** The whole day's jobs: the plan's needs, with the first-pass sweeps added. */
export const DAY: Goal[] = GOALS.map((g) => {
  const before = FIRST_PASS[g.id];
  return before ? { ...g, needs: [...g.needs, ...before] } : g;
});

/**
 * Under the floor she leaves her pack, and the way up into the mansion is one
 * way: these come only once every other job is done, so every sweep is made
 * with her gear and the finish runs straight to the credits.
 */
const LAST = new Set(['leave-gear', 'sleep', 'credits']);

/**
 * The jobs she can take up now, of `left` (the undone ones she has not given
 * up on): their needs `met`, and the last stretch only once every job still
 * `undone`, given up on or not, is in it.
 */
export function readyGoals(left: readonly Goal[], undone: readonly Goal[], met: (id: string) => boolean): Goal[] {
  const lastOnly = undone.every((u) => LAST.has(u.id));
  return left.filter((g) => g.needs.every(met) && (!LAST.has(g.id) || lastOnly));
}

/** The day in four, each ending where the next begins: the first goal of each. */
const QUARTERS = ['gondola-dead', 'cut-depot', 'diary', 'ride'] as const;
/** The goals of quarter `q` (1-4). */
export function quarterGoals(q: number): Goal[] {
  const at = (id: string | undefined) => (id ? DAY.findIndex((g) => g.id === id) : DAY.length);
  return DAY.slice(at(QUARTERS[q - 1]), at(QUARTERS[q]));
}
