// node --test tools/rebecca/day/gates.test.ts
//
// Ways that open only once something has happened, read from the generated
// room scripts: the line gate from the platform side, the yard's trail into
// the woods until the dog has come, and the booth's phone once Hal is dead.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUT_FLAGS, CUTSCENES } from './cutscenes.ts';
import { EVENT_FLAGS } from './events.ts';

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

test("the yard's trail into the woods opens as cut-dog starts, the same visit, and the drag marks stop saying she won't go", () => {
  const dog = CUT_FLAGS.get('cut-dog')!;
  const yard = script('yard');
  const init = procedure(yard, 'init');
  const kitDoors = init.slice(init.indexOf('// KIT DOORS'));
  const [shut, open] = branches(kitDoors, `ck(FG_COMMON, ${dog}, 1)`);
  assert.doesNotMatch(shut, /door_aot_set/);
  const door = open.match(doorTo('ROOM_31A'))![0];
  const said = Number(/SCE_MESSAGE, 129, (\d+),/.exec(shut)![1]);
  assert.match(message('yard', said)!, /I'm not going in\\nthere\.$/);
  const main = procedure(yard, 'main');
  const scene = main.indexOf(`set(FG_COMMON, ${dog}, 0);\n    evt_exec(`);
  const rearm = main.indexOf(`if (ck(FG_COMMON, ${dog}, 0) && ck(FG_ROOM, `);
  assert.ok(scene >= 0 && rearm > scene, 'main writes the door after starting the scene, in the same pass');
  assert.ok(main.slice(rearm).includes(door));
  const refuses = (text: string) => [...text.matchAll(/aot_set\(10, [^;]*SCE_MESSAGE, 129, (\d+),/g)].map((m) => /not going in/.test(message('yard', Number(m[1]))!));
  assert.deepEqual(refuses(branches(init, `ck(FG_COMMON, ${dog}, 1)`).join('\n')), [true, false]);
  assert.deepEqual(refuses(main), [false]);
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
