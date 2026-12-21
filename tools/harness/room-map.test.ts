// node --test tools/harness/room-map.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planPath, type Shape } from './room-map.ts';

const box = (xMin: number, zMin: number, xMax: number, zMax: number): Shape => ({ kind: 'box', xMin, zMin, xMax, zMax });

// A door's zone often lies in the wall, so the goal's cell is blocked and the
// search runs out every cell it can reach before it settles for the nearest.
// Scanning the open cells at every step made that take 25 s in the crash site,
// with the game's lines piling up unread. A room that size takes 10 s with the
// scan and under half a second with the heap.
test('a goal inside the wall of a large room is planned to the nearest free cell in a moment', () => {
  const walls = [box(-1000, -1000, 0, 25000), box(30000, -1000, 31000, 25000), box(-1000, -1000, 31000, 0), box(-1000, 24000, 31000, 25000)];
  const started = performance.now();
  const path = planPath(walls, 2000, 12000, 30400, 12000);
  const ms = performance.now() - started;
  assert.deepEqual(path, [{ x: 29525, z: 11975 }]);
  assert.ok(ms < 3000, `planning took ${Math.round(ms)} ms`);
});
