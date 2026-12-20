import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collisionOutline } from './public/collision.js';
const box = (xMin, zMin, xMax, zMax) => ({ kind: 'box', xMin, zMin, xMax, zMax });
const sorted = (lines) => lines.map((line) => line.join(',')).sort();

test('touching, overlapping and duplicate records produce a single outer rectangle without seams', () => {
  const records = [box(0, 0, 2, 4), box(2, 0, 4, 4), box(1, 1, 3, 3), box(0, 0, 2, 4)];
  const copy = structuredClone(records);
  assert.deepEqual(
    sorted(collisionOutline(records)),
    sorted([
      [0, 0, 4, 0],
      [0, 4, 4, 4],
      [0, 0, 0, 4],
      [4, 0, 4, 4],
    ]),
  );
  assert.deepEqual(records, copy);
});

test('a concave barrier retains its corner rather than filling its bounding box', () => {
  assert.deepEqual(
    sorted(collisionOutline([box(-2, -2, 0, 2), box(0, -2, 2, 0)])),
    sorted([
      [-2, -2, 2, -2],
      [-2, 2, 0, 2],
      [0, 0, 2, 0],
      [-2, -2, -2, 2],
      [0, 0, 0, 2],
      [2, -2, 2, 0],
    ]),
  );
});

test('holes and disconnected barriers survive merging; circles are left for their own renderer', () => {
  const lines = collisionOutline([
    box(0, 0, 4, 1),
    box(0, 3, 4, 4),
    box(0, 1, 1, 3),
    box(3, 1, 4, 3),
    box(10, 10, 11, 11),
    { ...box(20, 20, 22, 22), kind: 'circle' },
  ]);
  assert.equal(lines.length, 12);
  assert.ok(sorted(lines).includes('1,1,3,1'));
  assert.ok(sorted(lines).includes('1,1,1,3'));
  assert.ok(sorted(lines).includes('10,10,11,10'));
  assert.ok(lines.every((line) => line.every((n) => n < 20)));
  assert.deepEqual(collisionOutline([]), []);
});

test('hundreds of small wall tiles reduce to four edges', () => {
  const tiles = Array.from({ length: 200 }, (_, i) => box(i, 0, i + 1, 10));
  assert.equal(collisionOutline(tiles).length, 4);
});
