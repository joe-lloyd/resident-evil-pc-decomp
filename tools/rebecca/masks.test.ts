// node --test tools/rebecca/masks.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unpackPak } from '../harness/background.ts';
import { buildMasks, FRAME_H, FRAME_W, maskPakName, takenAway } from './masks.ts';

/** A frame with a red box from (100, 50) to (180, 130) at 8 m, the rest open. */
function scene() {
  const rgb = new Uint8Array(FRAME_W * FRAME_H * 3).fill(40);
  const depth = new Float32Array(FRAME_W * FRAME_H).fill(Infinity);
  for (let y = 50; y < 130; y++) {
    for (let x = 100; x < 180; x++) {
      depth[y * FRAME_W + x] = 8000;
      rgb.set([200, 30, 30], (y * FRAME_W + x) * 3);
    }
  }
  return { background: { width: FRAME_W, height: FRAME_H, rgb }, depth };
}

test('the sprites cover exactly the foreground tiles, at depth Z / 16', () => {
  const { background, depth } = scene();
  const { sprites, block, pak } = buildMasks(background, depth);
  const covered = new Set<number>();
  for (const s of sprites) for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) covered.add(y * FRAME_W + x);
  for (let y = 50; y < 130; y++) for (let x = 100; x < 180; x++) assert.ok(covered.has(y * FRAME_W + x), `(${x}, ${y}) uncovered`);
  assert.deepEqual([...new Set(sprites.map((s) => s.depth))], [500]);
  assert.equal(covered.size, 80 * 80);
  const b = new DataView(block.buffer);
  assert.equal(b.getInt32(0, true), 1);
  assert.equal(b.getUint16(4, true), sprites.length);
  assert.ok(pak && pak.length > 100);
});

test('a frame with nothing in front has an empty block and no pak', () => {
  const { background } = scene();
  const { block, pak } = buildMasks(background, new Float32Array(FRAME_W * FRAME_H).fill(Infinity));
  assert.deepEqual([...block], [0, 0, 0, 0]);
  assert.equal(pak, undefined);
});

test('pak names use the zero-based stage and the decimal room', () => {
  assert.equal(maskPakName(1, 3, 0), 'OSP01030.pak');
  assert.equal(maskPakName(2, 0x13, 1), 'OSP02191.pak');
});

test('interleaved near and far pixels survive the packed sprite table, with holes transparent', () => {
  const { background, depth } = scene();
  depth.fill(Infinity);
  for (const x0 of [100, 280]) {
    for (let y = 50; y < 62; y++) {
      for (let x = x0; x < x0 + 11; x++) {
        depth[y * FRAME_W + x] = [3200, 16000, Infinity][(x + y) % 3]!;
      }
    }
  }
  const { block, pak } = buildMasks(background, depth);
  assert.ok(pak);
  const pixels = unpackPak(pak, 544 + 256 * 256).subarray(544);
  const actual = new Float32Array(depth.length).fill(Infinity);
  const table = new DataView(block.buffer);
  const groups = table.getInt32(0, true);
  let p = 4 + 8 * groups;
  for (let g = 4; g < 4 + 8 * groups; g += 8) {
    for (let i = 0; i < table.getUint16(g, true); i++, p += 12) {
      assert.equal(block[p]! % 2, 0, '8 bpp texture starts on a whole VRAM word');
      const fx = table.getInt16(g + 4, true) + block[p + 2]!;
      const fy = table.getInt16(g + 6, true) + block[p + 3]!;
      for (let y = 0; y < table.getUint16(p + 10, true); y++) {
        for (let x = 0; x < table.getUint16(p + 8, true); x++) {
          if (!pixels[(block[p + 1]! + y) * 256 + block[p]! + x]) continue;
          const k = (fy + y) * FRAME_W + fx + x;
          assert.equal(actual[k], Infinity, 'drawn twice');
          actual[k] = table.getUint16(p + 4, true) * 16;
        }
      }
    }
  }
  assert.equal(p, block.length);
  assert.deepEqual(actual, depth);
});

test('a change of state takes a mask only from where the scenery has gone', () => {
  const { depth } = scene();
  // A wall behind it all; the box's left third goes, and something nearer comes before its right third.
  const before = depth.map((d) => Math.min(d, 20000));
  const after = before.slice();
  for (let y = 50; y < 130; y++) {
    after.fill(20000, y * FRAME_W + 90, y * FRAME_W + 125);
    after.fill(1000, y * FRAME_W + 155, y * FRAME_W + 190);
  }
  const row = takenAway(depth, before, after).slice(90 * FRAME_W + 90, 90 * FRAME_W + 190);
  assert.deepEqual(row, [...Array(10).fill(false), ...Array(25).fill(true), ...Array(65).fill(false)]);
});
