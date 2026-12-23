// Reading a trace back (replay.ts), on made-up runs: no game needed.
//   node --test tools/debugger/replay.test.ts
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { retime, scan } from './replay.ts';

const FRAME_MS = 1000 / 30;

test('spreads states read in a bunch after a stall back over the stall, by frame', () => {
  // 30 frames a second; the harness stalls for 25 s after frame 99 and then
  // reads frames 100-849 within 45 ms; frame 850 on comes on time again.
  const sent = (f: number) => 1_000 + f * FRAME_MS;
  const states = Array.from({ length: 900 }, (_, f) => ({ frame: f, m: f >= 100 && f < 850 ? sent(849) + 2 + (f - 100) * 0.06 : sent(f) }));
  const t = retime(states);
  for (const f of [0, 99, 850, 899]) assert.equal(t[f], states[f]!.m, `on-time frame ${f} kept`);
  for (const f of [100, 400, 849]) assert.ok(Math.abs(t[f]! - sent(f)) < FRAME_MS, `frame ${f} at ${t[f]}, sent ${sent(f)}`);
});

test('scan puts a failed try where it began and camera switches where the game made them', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'replay-'));
  const file = path.join(dir, 'trace.jsonl');
  const state = (frame: number, camera: number) =>
    JSON.stringify({
      t: 'state', frame, play: 1, god: 1, msf: '0', msf2: '0', title: 0, fmv: 0, dbg: 0, stage: 1, room: 31, cam: camera, cut: 0, charModel: 3,
      player: { id: 3, x: 0, y: 0, z: 0, angle: 0, hp: 88, maxHp: 88, weapon: 1, cf: 0 },
      items: [], enemies: [], banks: [], msg: { choice: 0, id: -1, flags: 0, menu: 0 },
    });
  const lines: object[] = [{ m: 0, note: { port: 7811 } }, { m: 10, say: '[0s] 21F hp 88/88 hurt 0 rounds 15 goal: pen-pack (event in kennels)' }];
  for (let f = 1; f <= 60; f++) lines.push({ m: 10 + f * FRAME_MS, game: state(f, 0) });
  // Stalled from frame 60: frames 61-120 come all at once, 5 s later; the camera switches at frame 90.
  for (let f = 61; f <= 120; f++) lines.push({ m: 7_000 + f * 0.05, game: state(f, f >= 90 ? 1 : 0) });
  for (let f = 121; f <= 150; f++) lines.push({ m: 10 + 60 * FRAME_MS + 5_000 + (f - 60) * FRAME_MS, game: state(f, 1) });
  lines.push({ m: 13_000, say: '[13s] 110 hp 88/88 hurt 12 rounds 15 not done: pen-pack (try 1); carrying 36' });
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return scan(file).then((sc) => {
    assert.deepEqual(sc.problems.map((p) => p.t), [0.01]);
    assert.equal(sc.switches.length, 1);
    // Frames 60-121 span the 5 s stall plus 61 frames: frame 90 is 30/61 of the way through.
    const from = 10 + 60 * FRAME_MS;
    const to = from + 5_000 + 61 * FRAME_MS;
    assert.ok(Math.abs(sc.switches[0]! * 1000 - (from + ((to - from) * 30) / 61)) < 1, `switch at ${sc.switches[0]}`);
  });
});

test('a run the game filmed is timed by its frames, however slowly the game ran', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'replay-'));
  const file = path.join(dir, 'trace.jsonl');
  const state = (frame: number, camera: number) =>
    JSON.stringify({
      t: 'state', frame, play: 1, god: 1, msf: '0', msf2: '0', title: 0, fmv: 0, dbg: 0, stage: 1, room: 31, cam: camera, cut: 0, charModel: 3,
      player: { id: 3, x: 0, y: 0, z: 0, angle: 0, hp: 88, maxHp: 88, weapon: 1, cf: 0 },
      items: [], enemies: [], banks: [], msg: { choice: 0, id: -1, flags: 0, menu: 0 },
    });
  // Filmed from frame 500. The game runs at half speed: 66 ms a frame.
  const lines: object[] = [{ m: 0, note: { port: 7811 } }, { m: 900, game: '{"t":"ack","cmd":"film","ok":1,"frame":500}' }];
  for (let f = 500; f <= 800; f++) lines.push({ m: 900 + (f - 500) * 66, game: state(f, f >= 650 ? 1 : 0) });
  lines.push({ m: 900 + 300 * 66 - 33, say: '[20s] 21F hp 88/88 goal: hoist (unlock in kennels)' });
  lines.sort((a, b) => (a as { m: number }).m - (b as { m: number }).m);
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return scan(file).then((sc) => {
    assert.equal(sc.filmed, true);
    assert.deepEqual(sc.switches, [5]);
    assert.ok(Math.abs(sc.goals[0]!.t - 299.5 / 30) < 0.001, `goal at ${sc.goals[0]!.t}`);
  });
});
