// node --test tools/rebecca/day/supplies.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GIVE_FLAGS } from './events.ts';
import { FOES, type Kind } from './foes.ts';
import { kitRooms } from './rooms.ts';
import { ITEM_FLAGS, SUPPLIES, SUPPLY_KINDS, supplyFlags, supplyLines, supplyModels } from './supplies.ts';
import { day } from '../plan/day.ts';
import type { Floor } from './foes.ts';

const floor: Floor = {
  bounds: { x0: 1700, z0: 1700, x1: 11900, z1: 8500 },
  walls: [],
  doors: [{ zone: { x0: 1700, z0: 4000, x1: 2700, z1: 6000 }, arrive: { x: 3400, z: 5100 } }],
};

test("a room's models: one per kind, in the order its pickups name them", () => {
  // The lodge's spray and red herb, the ink ribbons a save room has (plan/saves.ts), then the blue herb added later.
  assert.deepEqual(supplyModels('lodge'), [
    { from: 'Stage3/ROOM3090.RDT', index: 0 },
    { from: 'Stage1/ROOM10C0.RDT', index: 1 },
    { from: 'Stage3/ROOM30E0.RDT', index: 2 },
    { from: 'Stage3/ROOM30E0.RDT', index: 0 },
  ]);
  assert.deepEqual(supplyModels('nowhere'), []);
});

test('each pickup has its own flag, kept while the item is there, and the model slot of its kind', () => {
  const flags = [180, 181, 182, 209];
  const lines = supplyLines('lodge', floor, flags, 7);
  assert.deepEqual(flags, []);
  assert.equal(lines[0], 'if (ck(FG_ITEM, 180, 0)) {  // spray');
  assert.match(lines[1]!, /^ {4}item_aot_set\(7, \d+, \d+, 1200, 1200, 65, 1, 0, 255, .*, 180, 129, 0, 0\);$/);
  assert.match(lines[4]!, /^ {4}item_aot_set\(8, \d+, \d+, 1200, 1200, 67, 1, 1, 255, .*, 181, 129, 1, 0\);$/);
  assert.match(lines[7]!, /^ {4}item_aot_set\(9, \d+, \d+, 1200, 1200, 47, 3, 2, 255, .*, 182, 129, 0, 0\);$/);
  assert.match(lines[10]!, /^ {4}item_aot_set\(10, \d+, \d+, 1200, 1200, 69, 1, 3, 255, .*, 209, 129, 1, 0\);$/);
});

test('on a shotgun day a box of shells lies where the clip would, under the same flag', () => {
  assert.deepEqual(supplyModels('workshop').slice(-1), [{ from: 'Stage1/ROOM1020.RDT', index: 1 }]);
  const lines = supplyLines('workshop', floor, [188, 209], 2);
  assert.deepEqual(lines.slice(0, 7).map((l) => l.replace(/\d+, \d+, 1200, 1200/, 'AT').replace(/255, .*, 188/, 'THERE, 188')), [
    'if (ck(FG_ITEM, 188, 0)) {  // clip',
    '    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day',
    '        item_aot_set(2, AT, 12, 7, 2, THERE, 188, 129, 0, 0);',
    '    } else {',
    '        item_aot_set(2, AT, 11, 15, 0, THERE, 188, 129, 0, 0);',
    '    }',
    '}',
  ]);
});

test('a pickup lies only on floor she can walk to, not in a corner furniture walls off', () => {
  // As the mine office's desk and cot once shut its map and the lodge's ribbons away.
  const reachable = (x: number) => x < 7000;
  const lines = supplyLines('lodge', floor, [180, 181, 182, 209], 7, (x) => reachable(x));
  const xs = lines.flatMap((l) => {
    const m = /item_aot_set\(\d+, (\d+), \d+, (\d+),/.exec(l);
    return m ? [Number(m[1]) + Number(m[2]) / 2] : [];
  });
  assert.equal(xs.length, 4);
  assert.deepEqual(xs.filter((x) => !reachable(x)), []);
});

test('the flags stay clear of the rest of her day: 230-247, and the save room\'s 22', () => {
  assert.ok(ITEM_FLAGS.every((f) => f < 230 && f !== 22));
});


test('the optional summit supply step offers ammunition and a first aid spray', () => {
  const step = day.steps.find((s) => s.id === 'supplies')!;
  const slug = day.places.find((p) => p.id === step.at)!.room ?? step.at;
  assert.equal(step.kind, 'find');
  assert.ok(SUPPLIES[slug]!.includes('clip'));
  assert.ok(SUPPLIES[slug]!.includes('spray'));
});

test('a save made before the later supplies knows every pickup it had by the same flag', () => {
  const flags = supplyFlags();
  const given = new Map(kitRooms.map((r) => [r.slug, flags(r.slug)]));
  // As they were written before 24 December 2026: the booth's herb, the lodge's spray, red herb and ribbons, the cellar's rounds.
  assert.equal(given.get('booth')![0], 180);
  assert.deepEqual(given.get('lodge')!.slice(0, 3), [201, 202, 203]);
  assert.equal(given.get('cellar')![0], 205);
  const all = [...given.values()].flat();
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(all.filter((f) => [...GIVE_FLAGS.values()].includes(f)), []);
});

/** Pistol hits a kill takes on average: the engine's health rolls (Zombie.cpp, Cerberus.cpp, WebSpinner.cpp) over its damage, 9 or 20 (WeaponDamage.cpp). */
const HITS: Partial<Record<Kind, number>> = { zombie: 6.8, faller: 6.8, bucker: 6.8, rigger: 6.8, cerberus: 5.6, spinner: 5.2 };
const VENOMOUS: readonly Kind[] = ['adder', 'spinner'];
const slugOf = (p: (typeof day.places)[number]) => p.room ?? p.id;
const count = (slugs: readonly string[], kind: string) => slugs.reduce((n, slug) => n + (SUPPLIES[slug] ?? []).filter((k) => k === kind).length, 0);

test("the day's rounds come to about what killing every larger enemy takes, if she never misses", () => {
  const slugs = day.places.map(slugOf).filter((slug) => slug !== 'mast'); // an optional detour
  const rounds = 15 + count(slugs, 'clip') * SUPPLY_KINDS.clip.qty + count(slugs, 'rounds') * SUPPLY_KINDS.rounds.qty;
  // The yard's dog is in its hand-written script.
  const hits = HITS.cerberus! + Object.values(FOES).flat().reduce((n, [kind, many]) => n + (HITS[kind] ?? 0) * many, 0);
  assert.ok(rounds >= hits * 0.9 && rounds <= hits * 1.1, `${rounds} rounds for ${Math.round(hits)} hits`);
});

test('every act with something venomous has a blue herb: nothing else in the day cures it', () => {
  const dry = day.acts.filter((act) => {
    const places = day.places.filter((p) => p.act === act.n);
    // The bridge's three adders are in its hand-written script.
    const venom = places.some((p) => p.id === 'bridge' || (FOES[slugOf(p)] ?? []).some(([kind]) => VENOMOUS.includes(kind)));
    return venom && !count(places.map(slugOf), 'blueHerb');
  });
  assert.deepEqual(dry.map((a) => a.n), []);
});
