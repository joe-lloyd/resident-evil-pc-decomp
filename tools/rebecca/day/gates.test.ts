// node --test tools/rebecca/day/gates.test.ts
//
// Ways that open only once something has happened, read from the generated
// room scripts: the line gate from the platform side, the yard's ways into
// the woods and down the road until the dog has come, and the booth's phone
// once Hal is dead; and Pete's keeper log, which gates nothing.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUT_FLAGS, CUTSCENES } from './cutscenes.ts';
import { EVENT_FLAGS } from './events.ts';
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
    const scene = main.indexOf(`set(FG_COMMON, ${dog}, 0);\n    evt_exec(`);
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

test('the booth phone can ring only until Hal is dead; after, its line is a dead one, called or not', () => {
  const phone = CUTSCENES.find((c) => c.id === 'cut-phone')!;
  const hal = CUT_FLAGS.get('cut-hal')!;
  const called = CUT_FLAGS.get('cut-phone')!;
  assert.equal(phone.lapse?.flag, hal);
  const [alive, dead] = branches(procedure(script('booth'), 'init'), `ck(FG_COMMON, ${hal}, 1)`);
  assert.match(alive, /SCE_EVENT/);
  assert.doesNotMatch(dead, /SCE_EVENT/);
  const lines = [...dead.matchAll(/SCE_MESSAGE, 129, (\d+),/g)].map((m) => message('booth', Number(m[1])));
  assert.deepEqual(lines, [String.raw`\nThe handset is hanging off\nthe hook. The line's dead.`, String.raw`\nThe handset, back on its\nhook. The line's dead.`]);
  assert.match(dead, new RegExp(`^    if \\(ck\\(FG_COMMON, ${called}, 1\\)\\) \\{`, 'm'));
  assert.doesNotMatch(script('booth'), new RegExp(`set\\(FG_COMMON, ${called}, 0\\);[\\s\\S]*set\\(FG_COMMON, ${called}, 0\\);`));
});
