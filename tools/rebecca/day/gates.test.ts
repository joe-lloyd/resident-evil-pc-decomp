// node --test tools/rebecca/day/gates.test.ts
//
// Read the generated scripts and messages together to check which routes
// open and what clues the player sees before and after each change.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUT_FLAGS, CUTSCENES } from './cutscenes.ts';
import { EVENT_FLAGS } from './events.ts';
import { walks } from './rooms.ts';
import { BOOKS, ITEM_FLAG_BASE } from '../files/documents.ts';

const script = (room: string) => readFileSync(new URL(`./${room}/room.c`, import.meta.url), 'utf8');
const messages = (room: string) => readFileSync(new URL(`./${room}/room.msg.txt`, import.meta.url), 'utf8');
const procedure = (text: string, name: 'init' | 'main') => {
  const parts = text.split(/^\/\/ (?:init|main|event) procedure \d+$/m);
  return name === 'init' ? parts[1]! : parts[2]!;
};
/** The two branches of the top-level `if (test) { ... } else { ... }` that starts with `test`. */
function branches(text: string, test: string): [shut: string, open: string] {
  const at = text.indexOf(`\nif (${test}) {\n`);
  assert.ok(at >= 0, `no top-level if (${test})`);
  const end = text.indexOf('\n}\n', at + 1);
  const [shut, open] = text.slice(at, end).split('\n} else {\n');
  return [shut!, open ?? ''];
}
const message = (room: string, id: number) => new RegExp(`^${id - 128}: (.*)$`, 'm').exec(messages(room))?.[1];
const doorTo = (room: string) => new RegExp(`door_aot_set\\(\\d+, [^;]*${room}[^;]*\\);`);
/** Compare the clue without depending on where the room writer wraps it. */
function words(room: string, id: number): string {
  const text = message(room, id);
  assert.ok(text, `missing message ${id} in ${room}`);
  return text.replaceAll('\\p{0}', '').replaceAll('\\n', ' ').replaceAll('\\o', '"').trim();
}

function lineAt(room: string, text: string): string {
  const match = /SCE_MESSAGE, 129, (\d+),/.exec(text);
  assert.ok(match, `no examine message in ${room}`);
  return words(room, Number(match[1]));
}

function spot(init: string, step: string): string {
  const start = init.indexOf(`// ${step} (day/events.ts)`);
  assert.ok(start >= 0, `no event spot for ${step}`);
  return init.slice(start);
}

test('the platform side of the line gate stays shut until the gate is opened from the track, then both sides open', () => {
  const gate = EVENT_FLAGS.get('line-gate')!;
  const [shut, open] = branches(procedure(script('platform'), 'init'), `ck(FG_COMMON, ${gate}, 1)`);
  assert.doesNotMatch(shut, /door_aot_set/);
  const said = Number(/SCE_MESSAGE, 129, (\d+),/.exec(shut)![1]);
  assert.equal(message('platform', said), String.raw`\nThe gate to the line\ntrack. Its lock is worked\nfrom the track side.`);
  assert.match(open, doorTo('ROOM_516'));
  const [trackShut, trackOpen] = branches(procedure(script('line-track'), 'init'), `ck(FG_COMMON, ${gate}, 1)`);
  assert.doesNotMatch(trackShut, /door_aot_set/);
  assert.match(trackOpen, doorTo('ROOM_318'));
  assert.match(lineAt('line-track', trackShut), /electric release is by the STAFF ONLY sign/);
  assert.doesNotMatch(messages('line-track'), /line's dead/);
});

test('the skid road gate points to the chain hook beside it and to no tool, and stays shut from the tower side', () => {
  const skid = `ck(FG_COMMON, ${EVENT_FLAGS.get('skid-road')!}, 1)`;
  const init = procedure(script('depot'), 'init');
  const [shut, open] = branches(init, skid);
  assert.doesNotMatch(shut, /door_aot_set|SCE_USEITEM/);
  assert.match(lineAt('depot', shut), /No padlock.*chain.*hook on the gatepost/);
  assert.match(open, doorTo('ROOM_41C'));
  const [hook] = branches(spot(init, 'skid-road'), skid);
  assert.match(hook, /SCE_USEITEM, 129, 4, 0, \d+, 0, 1, 0\);/);
  const [towerShut, towerOpen] = branches(procedure(script('tower-foot'), 'init'), skid);
  assert.match(lineAt('tower-foot', towerShut), /Chained from the other side/);
  assert.match(towerOpen, doorTo('ROOM_414'));
});

test('the junction pump says what it still lacks in each state, and its lit-lamp hint comes and goes with the jerrycan', () => {
  const power = EVENT_FLAGS.get('generator-on')!;
  const drained = EVENT_FLAGS.get('drain')!;
  const junction = script('junction');
  const [flooded, dry] = branches(spot(procedure(junction, 'init'), 'drain'), `ck(FG_COMMON, ${drained}, 1)`);
  const [powered, dark] = flooded.split('\n    } else {\n');
  assert.ok(powered && dark);
  assert.ok(powered.includes(`\n    if (ck(FG_COMMON, ${power}, 0)) {\n`));
  const [canUse, hint] = powered.split('\n').slice(-2).map((l) => l.trim());
  assert.match(canUse!, /^aot_set\(\d+, [^;]*SCE_USEITEM, 1, 9, 0, 4, 0, 1, 0\);/);
  assert.match(lineAt('junction', hint!), /power lamp is lit.*float's split.*empty, sealed container/);
  assert.doesNotMatch(dark, /SCE_USEITEM/);
  assert.match(lineAt('junction', dark), /power lamp is dark.*needs the generator/);
  assert.doesNotMatch(dry, /SCE_USEITEM/);
  assert.equal(lineAt('junction', dry), 'The pump grinds on.');
  const main = procedure(junction, 'main');
  assert.match(main, new RegExp(`if \\(ck\\(FG_COMMON, ${power}, 0\\) && ck\\(FG_ROOM, (\\d+), 1\\)\\) \\{\\n        set\\(FG_ROOM, \\1, 0\\);\\n`));
  assert.ok(main.includes(`        ${canUse}\n        ${hint}\n    }`));
  assert.ok(main.includes('testitem(31)'));
  const drains = main.slice(main.indexOf(`set(FG_COMMON, ${drained}, 0);`));
  assert.match(drains, doorTo('ROOM_51F'));
  assert.ok(drains.includes(dry.split('\n').at(-1)!.trim()));
});

test("the dry generator says where its diesel comes from, and still leaves the empty can once it runs", () => {
  const on = EVENT_FLAGS.get('generator-on')!;
  const init = spot(procedure(script('generator'), 'init'), 'generator-on');
  const [dry] = branches(init, `ck(FG_COMMON, ${on}, 1)`);
  assert.match(dry, /SCE_USEITEM, 1, 9, 0, 5, 0, 1, 0\);/);
  assert.match(lineAt('generator', dry), /gauge is on E.*DIESEL ONLY.*LOGGING CAMP FUEL DEPOT/);
  assert.match(init, new RegExp(`\\nif \\(ck\\(FG_COMMON, ${on}, 0\\) && ck\\(FG_ITEM, 229, 0\\)\\) \\{[^\\n]*\\n    item_aot_set\\(\\d+, (?:\\d+, ){4}31, [^;]*, 229, 129, 0, 0\\);\\n\\}`));
});

const yardWays = [
  { to: 'woods', room: 'ROOM_31A', says: /I'm not going in\\nthere\.$/ },
  { to: 'road', room: 'ROOM_419', says: /I'll try the cabin first\.$/ },
];
for (const way of yardWays) {
  test(`the yard's way to the ${way.to} waits for cut-dog, opens as it starts on the same visit, and stays open after`, () => {
    const dog = CUT_FLAGS.get('cut-dog')!;
    const yard = script('yard');
    const init = procedure(yard, 'init');
    const kitDoors = init.slice(init.indexOf('// KIT DOORS'));
    const at = kitDoors.indexOf(doorTo(way.room).exec(kitDoors)![0]);
    const [shut, open] = branches(kitDoors.slice(kitDoors.lastIndexOf('\nif (', at)), `ck(FG_COMMON, ${dog}, 1)`);
    assert.doesNotMatch(shut, /door_aot_set/);
    const door = open.match(doorTo(way.room))![0];
    const said = Number(/SCE_MESSAGE, 129, (\d+),/.exec(shut)![1]);
    assert.match(message('yard', said)!, way.says);
    const bit = Number(/set\(FG_ROOM, (\d+), 0\);/.exec(open)![1]);
    const main = procedure(yard, 'main');
    // The scene's start: its flag, the bars up (cutscene.ts), then its event.
    const scene = main.search(new RegExp(`set\\(FG_COMMON, ${dog}, 0\\);\\n(?:    set\\(FG_STATUS, 15, 0\\);\\n)?    evt_exec\\(`));
    const rearm = main.indexOf(`if (ck(FG_COMMON, ${dog}, 0) && ck(FG_ROOM, ${bit}, 1)) {\n    set(FG_ROOM, ${bit}, 0);\n    ${door}\n}`);
    assert.ok(scene >= 0 && rearm > scene, 'main writes the door after starting the scene, in the same pass');
  });
}

test("the yard's two dog-gated ways re-arm on bits of their own, and the way back from each is never shut", () => {
  const main = procedure(script('yard'), 'main');
  const bits = [...main.matchAll(/ck\(FG_COMMON, \d+, 0\) && ck\(FG_ROOM, (\d+), 1\)/g)].map((m) => Number(m[1]));
  assert.equal(new Set(bits).size, bits.length);
  for (const room of ['road', 'woods']) assert.match(procedure(script(room), 'init'), /^door_aot_set\(\d+, [^;]*ROOM_315[^;]*\);$/m);
});

test("the drag marks stop saying she won't go once the dog has come", () => {
  const dog = CUT_FLAGS.get('cut-dog')!;
  const yard = script('yard');
  const refuses = (text: string) => [...text.matchAll(/aot_set\(10, [^;]*SCE_MESSAGE, 129, (\d+),/g)].map((m) => /not going in/.test(message('yard', Number(m[1]))!));
  assert.deepEqual(refuses(branches(procedure(yard, 'init'), `ck(FG_COMMON, ${dog}, 1)`).join('\n')), [true, false]);
  assert.deepEqual(refuses(procedure(yard, 'main')), [false]);
});

test('the cabin box reminder plays once after the cutters enter the bag', () => {
  const yard = script('yard');
  const [box] = branches(procedure(yard, 'init'), 'ck(FG_ITEM, 246, 0)');
  const [withKeys, locked] = box.split('\n    } else {\n');
  assert.ok(withKeys && locked);
  assert.match(withKeys, /item_aot_set\(13, [^;]*, 246, 129, 0, 0\);/);
  assert.ok(withKeys.includes('set(FG_ROOM, 9, 0);'));
  assert.equal(yard.match(/set\(FG_ROOM, 9, 0\);/g)?.length, 1);
  const lockedSays = Number(/SCE_MESSAGE, 129, (\d+),/.exec(locked!)![1]);
  assert.equal(message('yard', lockedSays), String.raw`\nA toolbox, bolted into the\ntruck bed. Locked.\p{0}\nThe ranger will have had\nthe key on him.`);
  const main = procedure(yard, 'main');
  const [taken] = branches(main, 'ck(FG_ROOM, 9, 0) && ck(FG_ITEM, 246, 1)');
  assert.ok(taken.includes('set(FG_ROOM, 9, 1);'));
  assert.ok(taken.includes('set(FG_ROOM, 8, 0);'));
  assert.ok(taken.includes('setw(4, 0, 0);'));
  const [delayed] = branches(main, 'ck(FG_ROOM, 8, 0) && cmpw(0, 4, 1, 0)');
  assert.ok(delayed.includes('set(FG_ROOM, 8, 1);'));
  const says = Number(/message\((\d+), 255, 0\);/.exec(delayed)![1]);
  assert.equal(message('yard', says), String.raw`\nI should make room.\nI can leave what I don't\nneed in the cabin box.`);
  assert.equal(yard.split(`message(${says},`).length, 2);
});

test("no room script but the lower station's own pickup reads Pete's keeper log", () => {
  const log = `FG_ITEM, ${ITEM_FLAG_BASE + BOOKS.indexOf('keeper-log')},`;
  const readers = readdirSync(new URL('.', import.meta.url)).filter((room) => existsSync(new URL(`./${room}/room.c`, import.meta.url)) && script(room).includes(log));
  assert.deepEqual(readers, ['lower-station']);
  assert.doesNotMatch(readFileSync(new URL('../rooms/ROOM1000.c', import.meta.url), 'utf8'), new RegExp(log));
});

test('entering the booth starts one incoming call while Hal lives, and the handset never starts it', () => {
  const booth = script('booth');
  const hal = CUT_FLAGS.get('cut-hal')!;
  const called = CUT_FLAGS.get('cut-phone')!;
  const phone = CUTSCENES.find((c) => c.id === 'cut-phone')!;
  assert.deepEqual(phone.trigger, { on: 'enter', from: 'platform', check: 'The handset' });
  assert.equal(phone.lapse?.flag, hal);
  const init = procedure(booth, 'init');
  assert.doesNotMatch(init, /SCE_EVENT/);
  const main = procedure(booth, 'main');
  const [start] = branches(main, `ck(FG_COMMON, ${called}, 1) && ck(FG_STATUS, 15, 1) && ck(FG_COMMON, ${hal}, 1)`);
  assert.ok(start.includes(`set(FG_COMMON, ${called}, 0);`));
  assert.equal(main.match(/evt_exec\(/g)?.length, 1);
  assert.match(start, /evt_exec\(0, 9, 0\);/);
  const event = booth.split('// event procedure 0')[1]!;
  assert.match(event, /message\(\d+, 0, 0\);  \/\/ Hal[\s\S]*She walks to[\s\S]*message\(\d+, 0, 0\);  \/\/ her/);
  const [, dead] = branches(init, `ck(FG_COMMON, ${hal}, 1)`);
  const lines = [...dead.matchAll(/SCE_MESSAGE, 129, (\d+),/g)].map((m) => message('booth', Number(m[1])));
  assert.deepEqual(lines, [String.raw`\nThe handset is hanging off\nthe hook. The line's dead.`, String.raw`\nThe handset, back on its\nhook. The line's dead.`]);
  assert.match(dead, new RegExp(`^    if \\(ck\\(FG_COMMON, ${called}, 1\\)\\) \\{`, 'm'));
});

test("Hal's call and the handset's recap while he lives both say the mine pump needs the generator", () => {
  const booth = script('booth');
  const [alive] = branches(procedure(booth, 'init'), `ck(FG_COMMON, ${CUT_FLAGS.get('cut-hal')!}, 1)`);
  const [, recap] = alive.split('\n    } else {\n');
  assert.match(lineAt('booth', recap!), /Hal's in the mine.*key.*pump needs the generator/);
  assert.equal(lineAt('booth', booth.split('// event procedure 0')[1]!), lineAt('booth', recap!));
  const hal = [...booth.matchAll(/^message\((\d+), 0, 0\);  \/\/ Hal$/gm)]
    .map((m) => words('booth', Number(m[1]))).join(' ');
  assert.match(hal, /generator.*breakers to power the line/);
  assert.match(hal, /generator for the mine pump.*I've got the key/);
  assert.doesNotMatch(hal, /mine's flooded/);
});

test('the box in the booth has its own reach clear of the typewriter, handset and board', () => {
  const init = procedure(script('booth'), 'init');
  const zones = [...init.matchAll(/aot_set\(\d+, (\d+), (\d+), (\d+), (\d+), (SCE_\w+),/g)].map((m) => {
    const [x, z, w, d] = m.slice(1, 5).map(Number);
    return { type: m[5], x, z, right: x + w, bottom: z + d };
  });
  const box = zones.find((z) => z.type === 'SCE_ITEMBOX')!;
  assert.ok(box);
  assert.ok(zones.some((z) => z.type === 'SCE_TYPEWRITER'));
  for (const z of zones) {
    if (z !== box) assert.ok(z.right <= box.x || box.right <= z.x || z.bottom <= box.z || box.bottom <= z.z, z.type);
  }
});

test('the mill uses the same entrance in both directions and the forest keeps its own step clock', () => {
  function check(room: string, destination: string, walk: string, sound: number) {
    const record = script(room).split('\n').find(line => line.includes('door_aot_set(') && line.includes(destination));
    assert.ok(record, `missing ${room} to ${destination}`);
    const args = record.split(', ');
    assert.equal(walks[Number(args[5])], walk);
    assert.deepEqual(args.slice(6, 8).map(Number), [sound, 48]);
  }
  check('camp-yard', 'ROOM_416', 'walk-mill', 16);
  check('sawmill', 'ROOM_31E', 'walk-mill', 16);
  check('sawmill', 'ROOM_417', 'walk-gate', 16);
  check('pond', 'ROOM_416', 'walk-gate', 16);
  check('pond', 'ROOM_418', 'walk-forest', 15);
  const trail = JSON.parse(readFileSync(new URL('./walk-forest/renders/walk.json', import.meta.url), 'utf8'));
  assert.equal(trail.frames * trail.ticks, 4 * trail.stepTicks);
  assert.ok(trail.stepTicks >= 30);
  for (const slug of ['walk-gate', 'walk-mill']) {
    const door = JSON.parse(readFileSync(new URL(`./${slug}/renders/walk.json`, import.meta.url), 'utf8'));
    assert.ok(Math.floor(door.stepTicks / 2) >= door.frames * door.ticks, `${slug} would play a footstep`);
  }
});
