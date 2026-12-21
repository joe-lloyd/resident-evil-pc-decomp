import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFile } from '../find-file.ts';
import { crowModel } from './crow.ts';

function modelPath(name: string) {
  try {
    return findFile(findFile(process.env.RE1_BASE ?? '/tmp/re1-pc', 'enemy'), name);
  } catch {
    return undefined;
  }
}

test('the summit crow uses the single-page TIM and spreads its wings for the flight pose', { skip: !modelPath('EM1005.EMD') }, () => {
  const bird = crowModel();
  assert.equal(bird.pixels.length, bird.width * bird.height);
  const span = (parts: typeof bird.flying) => Math.max(...parts.flatMap(p => p.vertices.map(v => Math.abs(v[2]!))));
  assert.ok(span(bird.flying) > 2 * span(bird.perched));
  assert.ok(bird.triangles.flat().every(t => t.uv.every(([x, y]) => x < bird.width && y < bird.height)));
});
