import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRAME_H, FRAME_W } from './masks.ts';
import { project } from './day/floors.ts';
import { occluders, type Camera } from './occluders.ts';

// A camera 3 m up at the room's south edge, looking north and down at a floor 6 m deep.
const cam: Camera = { from: [5100, -5100, 0], to: [5100, 0, 10200], fov: 200 };
const floor = [{ x0: 3400, z0: 3400, x1: 6800, z1: 10200 }];
const anywhere = () => true;
// Her chest standing at the middle of the floor.
const chest = project(cam, [5100, -1300, 6800])!;
const at = Math.round(chest.y) * FRAME_W + Math.round(chest.x);
const frame = (d: number) => {
  const all = new Float32Array(FRAME_W * FRAME_H).fill(Infinity);
  all[at] = d;
  return all;
};

test('a surface between the camera and where she stands covers her', () => {
  const out = occluders(cam, frame(chest.z - 2000), floor, anywhere);
  assert.equal(out[at], Math.fround(chest.z - 2000));
});

test('a wall behind every spot she can stand is never drawn over her', () => {
  const out = occluders(cam, frame(40000), floor, anywhere);
  assert.equal(out[at], Infinity);
});

test('the floor, and a board lying on it, are not in front of her', () => {
  // A plank 10 cm high just in front of where she stands.
  const plank = project(cam, [5100, -170, 5100])!;
  const i = Math.round(plank.y) * FRAME_W + Math.round(plank.x);
  const all = new Float32Array(FRAME_W * FRAME_H).fill(Infinity);
  all[i] = plank.z;
  assert.equal(occluders(cam, all, floor, anywhere)[i], Infinity);
});

test('a crate a metre high in front of her covers her', () => {
  const crate = project(cam, [5100, -1700, 5100])!;
  const i = Math.round(crate.y) * FRAME_W + Math.round(crate.x);
  const all = new Float32Array(FRAME_W * FRAME_H).fill(Infinity);
  all[i] = crate.z;
  assert.equal(occluders(cam, all, floor, anywhere)[i], Math.fround(crate.z));
});

test('nothing covers her where she cannot stand', () => {
  const out = occluders(cam, frame(chest.z - 2000), floor, () => false);
  assert.equal(out[at], Infinity);
});

test('a pocket closed off behind a wall is not somewhere she can stand', async () => {
  const { standableIn } = await import('./occluders.ts');
  // A room 6 m square with a wall right across it at z 5100: she comes in at the south.
  const scene = {
    bounds: { x0: 0, z0: 0, x1: 10200, z1: 10200 },
    walls: [{ x0: 0, z0: 5000, x1: 10200, z1: 5200 }],
    doors: [{ arrive: { x: 5100, z: 1700 } }],
  };
  const can = standableIn(scene);
  assert.equal(can(5100, 2500), true);
  assert.equal(can(5100, 8500), false);
});

test('a low rim can hide a boot', () => {
  const rim = project(cam, [5100, -320, 5100])!;
  const i = Math.floor(rim.y) * FRAME_W + Math.floor(rim.x);
  const all = new Float32Array(FRAME_W * FRAME_H).fill(Infinity);
  all[i] = rim.z;
  assert.equal(occluders(cam, all, floor, anywhere)[i], Math.fround(rim.z));
});

test('a pitched view reaches her head off to the side of her feet', () => {
  const cell = [{ x0: 7915, x1: 8085, z0: 3315, z1: 3485 }];
  const head = project(cam, [8000, -2700, 3400])!;
  const i = Math.floor(head.y) * FRAME_W + Math.floor(head.x);
  const all = new Float32Array(FRAME_W * FRAME_H).fill(Infinity);
  all[i] = head.z - 400;
  assert.ok(Number.isFinite(occluders(cam, all, cell, anywhere)[i]));
  all[i] = head.z + 500;
  assert.equal(occluders(cam, all, cell, anywhere)[i], Infinity);
});

test('one boot can extend outside the hips and below the projected floor point', () => {
  const feet = project(cam, [5100, 0, 6800])!;
  const cell = [{ x0: 5015, x1: 5185, z0: 6715, z1: 6885 }];
  const pixel = (dx: number, dy: number) => Math.floor(feet.y + dy) * FRAME_W + Math.floor(feet.x + dx);
  const all = new Float32Array(FRAME_W * FRAME_H).fill(4000);
  const out = occluders(cam, all, cell, anywhere);
  assert.equal(out[pixel(-18, 8)], 4000);
  assert.equal(out[pixel(18, 8)], 4000);
  assert.equal(out[pixel(42, 8)], Infinity);
});
