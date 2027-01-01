// node --test tools/rebecca/bganim.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Image } from '../harness/image.ts';
import { ambientTicks, animFileName, buildAnim, stillPatch } from './bganim.ts';

const W = 320;
const H = 240;

function frame(paint?: (x: number, y: number) => [number, number, number] | undefined): Image {
  const rgb = new Uint8Array(W * H * 3).fill(64);
  if (paint) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const c = paint(x, y);
        if (c) rgb.set(c, (y * W + x) * 3);
      }
    }
  }
  return { width: W, height: H, rgb };
}

/** A flame: a bright box at (100..110, 40..60) whose colour depends on the frame. */
const flame = (k: number) => frame((x, y) => (x >= 100 && x < 110 && y >= 40 && y < 60 ? [255, 120 + k * 40, 0] : undefined));

function parse(file: Uint8Array) {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let p = 4;
  const layers = [];
  const count = v.getUint16(p, true);
  p += 2;
  for (let i = 0; i < count; i++) {
    const head = { bank: file[p]!, bit: file[p + 1]!, value: file[p + 2]!, ticks: file[p + 3]!, frames: v.getUint16(p + 4, true) };
    p += 6;
    const frames = [];
    for (let f = 0; f < head.frames; f++) {
      const rects = [];
      const n = v.getUint16(p, true);
      p += 2;
      for (let r = 0; r < n; r++) {
        const rect = { x: v.getUint16(p, true), y: v.getUint16(p + 2, true), w: v.getUint16(p + 4, true), h: v.getUint16(p + 6, true) };
        p += 8;
        const first = v.getUint16(p, true);
        p += rect.w * rect.h * 2;
        rects.push({ ...rect, first });
      }
      frames.push(rects);
    }
    layers.push({ ...head, frames });
  }
  const clears = [];
  const clearCount = v.getUint16(p, true);
  p += 2;
  for (let i = 0; i < clearCount; i++) {
    const n = v.getUint16(p + 4, true);
    const rects = Array.from({ length: n }, (_, r) => [0, 2, 4, 6].map((k) => v.getUint16(p + 6 + r * 8 + k, true)));
    clears.push({ bank: file[p]!, bit: file[p + 1]!, value: file[p + 2]!, rects });
    p += 6 + n * 8;
  }
  assert.equal(p, file.length, 'the file ends after its last clear');
  return { magic: String.fromCharCode(...file.subarray(0, 4)), layers, clears };
}

test('a swing keeps the same period inside a longer light cycle and respects a slower authored pace', () => {
  const door = ambientTicks('kennels', { frames: 16, ticks: 3 });
  const handset = ambientTicks('booth', { frames: 64, ticks: 3 });
  assert.equal(16 * door, (64 / 4) * handset);
  assert.ok(16 * door / 30 >= 4);
  assert.equal(ambientTicks('kennels', { frames: 16, ticks: 12 }), 12);
  assert.ok(ambientTicks('creek', { frames: 16, ticks: 3 }) < door);
  assert.equal(ambientTicks('pond', { frames: 16, ticks: 3 }), ambientTicks('sawmill', { frames: 16, ticks: 3 }));
});

test('a looping animation stores only the tiles that move, and nothing for a frame like the base', () => {
  const file = buildAnim(flame(0), [{ frames: [flame(0), flame(1), flame(2)], ticks: 4 }])!;
  const { magic, layers } = parse(file);
  assert.equal(magic, 'RBA1');
  assert.equal(layers.length, 1);
  const [l] = layers;
  assert.deepEqual([l!.bank, l!.ticks, l!.frames.length], [0xff, 4, 3]);
  // x 100..110 is inside tile 6 (96..112); y 40..60 spans tiles 2 and 3 (32..64).
  assert.deepEqual(l!.frames.map((rects) => rects.map(({ x, y, w, h }) => ({ x, y, w, h }))), [
    [],
    [{ x: 96, y: 32, w: 16, h: 32 }],
    [{ x: 96, y: 32, w: 16, h: 32 }],
  ]);
});

test('a rare flicker over the whole picture costs only its own frames', () => {
  const dim = frame(() => [48, 48, 48]);
  const { layers } = parse(buildAnim(frame(), [{ frames: [frame(), frame(), dim, frame()], ticks: 3 }])!);
  assert.deepEqual(layers[0]!.frames.map((rects) => rects.length), [0, 0, 1, 0]);
  assert.deepEqual(layers[0]!.frames[2]!.map(({ x, y, w, h }) => ({ x, y, w, h })), [{ x: 0, y: 0, w: 320, h: 240 }]);
});

test('a later layer still covers an earlier one where its frame matches the base', () => {
  // The flame's tile, then a change of state over the same tile that puts it back as it was.
  const { layers } = parse(buildAnim(flame(0), [
    { frames: [flame(0), flame(1)], ticks: 4 },
    { frames: [flame(0), flame(2)], ticks: 4, when: { bank: 1, bit: 3, value: true } },
  ])!);
  assert.deepEqual(layers[1]!.frames.map((rects) => rects.map(({ x, y, w, h }) => ({ x, y, w, h }))), [
    [{ x: 96, y: 32, w: 16, h: 32 }],
    [{ x: 96, y: 32, w: 16, h: 32 }],
  ]);
});

test('a change of state is one frame shown while its flag is set', () => {
  const cleared = frame((x, y) => (x >= 200 && y >= 200 ? [10, 80, 10] : undefined));
  const { layers } = parse(buildAnim(frame(), [{ frames: [cleared], ticks: 0, when: { bank: 1, bit: 210, value: true } }])!);
  assert.deepEqual([layers[0]!.bank, layers[0]!.bit, layers[0]!.value, layers[0]!.ticks], [1, 210, 1, 0]);
  const rect = layers[0]!.frames[0]![0]!;
  assert.deepEqual([rect.x, rect.y, rect.w, rect.h], [192, 192, 128, 48]);
});

test('render noise under the change threshold is not an animation', () => {
  const noisy = frame((x, y) => ((x + y) % 7 === 0 ? [66, 66, 66] : undefined));
  assert.equal(buildAnim(frame(), [{ frames: [frame(), noisy], ticks: 3 }]), undefined);
});

test('the file name matches the engine: stage, room in decimal, camera', () => {
  assert.equal(animFileName(2, 20, 1), 'ANM02201.dat');
});

test('a change as it happens plays once, on a lock flag, from the moment it turns', () => {
  const half = frame((x, y) => (x >= 200 && x < 260 && y >= 200 ? [10, 80, 10] : undefined));
  const done = frame((x, y) => (x >= 200 && y >= 200 ? [10, 80, 10] : undefined));
  const { layers } = parse(buildAnim(frame(), [{ frames: [half, done], ticks: 5, when: { bank: 2, bit: 43, value: true }, once: true }])!);
  assert.deepEqual([layers[0]!.bank, layers[0]!.bit, layers[0]!.value, layers[0]!.ticks, layers[0]!.frames.length], [2, 43, 3, 5, 2]);
});

test('a lock flag past the bank is refused', () => {
  assert.throws(() => buildAnim(frame(), [{ frames: [flame(1)], ticks: 0, when: { bank: 2, bit: 64, value: true } }]), /out of range/);
});

test('where a change takes the scenery away, the file clears the masks while its flag stands', () => {
  const when = { bank: 1, bit: 112, value: true } as const;
  const at = (x: number, y: number) => (x >= 41 && x < 44 && y >= 7 && y < 12) || (x === 300 && y === 239);
  const pixels = Array.from({ length: W * H }, (_, i) => at(i % W, Math.floor(i / W)));
  const nothing = pixels.map(() => false);
  const file = buildAnim(frame(), [{ frames: [flame(0)], ticks: 0, when }], [{ when, pixels }, { when: { ...when, bit: 3 }, pixels: nothing }])!;
  assert.deepEqual(parse(file).clears, [{ bank: 1, bit: 112, value: 1, rects: [[41, 7, 3, 5], [300, 239, 1, 1]] }]);
});

test('a still patch holds the changed pixels alone, and always shows', () => {
  const laid = frame((x, y) => ((x >= 41 && x < 44 && y >= 7 && y < 12) || (x === 300 && y === 239) ? [10, 80, 10] : undefined));
  const { layers, clears } = parse(stillPatch(frame(), laid));
  assert.deepEqual([layers.length, layers[0]!.bank, layers[0]!.ticks, clears.length], [1, 0xff, 0, 0]);
  assert.deepEqual(layers[0]!.frames.map((f) => f.map(({ x, y, w, h }) => [x, y, w, h])), [[[41, 7, 3, 5], [300, 239, 1, 1]]]);
});
