import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMasks, patchMasks, maskCoverage } from './scene.ts';
import { encodeTim8 } from '../rebecca/maps/tim.ts';
import { containsAction, probe, maskHit, project, interactions, actionLabel } from './public/geometry.js';

function room() {
  const b = new Uint8Array(512),
    v = new DataView(b.buffer);
  b[1] = 2;
  v.setUint32(0x94, 256, true);
  v.setUint32(0x94 + 44, 400, true);
  v.setUint32(256, 2, true);
  v.setUint16(260, 2, true);
  v.setUint16(262, 0x7800, true);
  v.setInt16(264, -10, true);
  v.setInt16(266, 12, true);
  v.setUint16(268, 1, true);
  v.setUint16(270, 0x7800, true);
  for (const [at, flags] of [
    [276, 0xc0],
    [288, 0x20c0],
    [296, 0xc0],
  ]) {
    b[at] = 0;
    b[at + 1] = 0;
    b[at + 2] = 20;
    b[at + 3] = 5;
    v.setUint16(at + 4, 123, true);
    v.setUint16(at + 6, flags, true);
    if (!(flags & 0xf000)) {
      v.setUint16(at + 8, 4, true);
      v.setUint16(at + 10, 2, true);
    }
  }
  return b;
}

test('reads signed group origins, explicit and compact sprites, preserving group ids', () => {
  const { masks } = parseMasks(room(), 0);
  assert.equal(masks.length, 3);
  assert.equal(masks[0].x, 10);
  assert.equal(masks[0].y, 17);
  assert.equal(masks[1].w, 16);
  assert.equal(masks[2].group, 2);
});

test('exports removed sprites and changed depths without mutating other room bytes or camera pointers', () => {
  const input = room(),
    copy = input.slice();
  const output = patchMasks(input, 0, [
    { slot: 0, active: 0, depth: 123 },
    { slot: 2, active: 1, depth: 450 },
  ]);
  assert.deepEqual(input, copy);
  const { masks } = parseMasks(output, 0);
  assert.equal(masks.length, 2);
  assert.equal(masks[0].group, 1);
  assert.equal(masks[1].group, 2);
  assert.equal(masks[1].depth, 450);
  assert.deepEqual(output.slice(0x94 + 4, input.length), input.slice(0x94 + 4));
  assert.equal(parseMasks(output, 1).masks.length, 0);
  assert.throws(() => patchMasks(input, 0, [{ slot: 9, active: 0, depth: 12 }]), /invalid mask edit/);
  assert.throws(() => patchMasks(input, 0, [{ slot: 0, active: 1, depth: 65536 }]), /invalid mask edit/);
});

test('coverage follows the palette transparency, including opaque black and holes', () => {
  const clut = new Uint16Array(256);
  clut[1] = 0x8000;
  clut[2] = 0x7fff;
  const tim = encodeTim8({ width: 4, height: 2, clut, pixels: Uint8Array.of(0, 1, 2, 0, 1, 0, 0, 2) });
  const m = { ...parseMasks(room(), 0).masks[0], x: 0, y: 0 };
  m.coverage = maskCoverage(tim, m);
  assert.deepEqual(m.coverage, [0, 1, 3, 1, 0, 1, 1, 3, 4]);
  assert.equal(maskHit(m, 0, 0), false);
  assert.equal(maskHit(m, 1, 0), true);
});

test('the 600 unit facing probe and actual-position flag use different interaction points', () => {
  const player = { x: 100, z: 200, angle: 0 };
  const a = [0, 1, 1, 650, 150, 100, 100, 0, 0, 0, -1];
  assert.deepEqual(probe(player), { x: 700, z: 200 });
  assert.equal(containsAction(a, player), true);
  assert.equal(containsAction([...a.slice(0, 2), 65, ...a.slice(3)], player), false);
  assert.equal(containsAction(a, { ...player, angle: 2048 }), false);
});

test('camera projection centres its target and rejects points behind the camera', () => {
  const cam = { from: [0, -100, 0], to: [0, 0, 100], fov: 160 };
  const p = project(cam, [0, 0, 100]);
  assert.equal(p.x, 160);
  assert.equal(p.y, 120);
  assert.equal(project(cam, [0, -200, -100]), null);
});

test('mask export stays ahead of the sound body/model scratch arena', () => {
  const input = room(),
    v = new DataView(input.buffer);
  v.setUint32(0x90, 440, true);
  input.fill(0xaa, 440);
  const output = patchMasks(input, 0, [{ slot: 0, active: 0, depth: 123 }]);
  const ov = new DataView(output.buffer),
    mask = ov.getUint32(0x94, true),
    vb = ov.getUint32(0x90, true);
  assert.ok(mask >= 440 && mask < vb);
  assert.deepEqual(output.slice(vb), input.slice(440));
  assert.equal(parseMasks(output, 0).masks.length, 2);
  v.setUint32(0x48, 450, true);
  assert.throws(() => patchMasks(input, 0, []), /unsupported RDT layout/);
});

test('room props keep their live footprints and flags separate from AOT handler ids', () => {
  const areas = interactions({
    visual: { actions: [[0, 1, 1, 0, 0, 100, 100]], objects: [[0, 65, 2000, -500, 3000, 200, 500, 300, 1024]] },
  });
  assert.equal(areas.length, 2);
  assert.deepEqual(areas[1], [24, -1, 64, 1800, 2700, 400, 600, 65, 1024, -500, -1]);
  assert.match(actionLabel(areas[1]), /Prop #0.*climbable.*pushable/);
});
