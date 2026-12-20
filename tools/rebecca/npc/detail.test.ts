import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { emdSections } from '../arms.ts';
import { findFile } from '../find-file.ts';
import { crowModel } from './crow.ts';
import { detailRebecca } from './detail.ts';
import { readMesh } from './emd.ts';

function modelPath(name: string) {
  try {
    return findFile(findFile(process.env.RE1_BASE ?? '/tmp/re1-pc', 'enemy'), name);
  } catch {
    return undefined;
  }
}
const model = modelPath('CHAR13.EMD');

test('the Rebecca experiment preserves animation, texture, weapon hands and valid TMD references', { skip: !model }, () => {
  const before = readFileSync(model!);
  const after = detailRebecca(before);
  const base = emdSections(before);
  const { mesh, tim } = emdSections(after);
  assert.deepEqual(after.subarray(0, mesh), before.subarray(0, base.mesh));
  assert.deepEqual(after.subarray(tim, -4), before.subarray(base.tim, -4));
  const source = readMesh(before.subarray(base.mesh, base.tim));
  const parts = readMesh(after.subarray(mesh, tim));
  assert.equal(parts.length, source.length);
  assert.equal(parts.flatMap(part => part.triangles).length, 965);
  assert.ok(parts[1]!.vertices.length > source[1]!.vertices.length);
  for (const i of [11, 14, 15]) {
    const triangles = (o: typeof parts[number]) => o.triangles.map(({ vertices, normals, uv, row }) => ({ vertices, normals, uv, row }));
    assert.deepEqual(triangles(parts[i]!), triangles(source[i]!));
  }
  for (const part of parts) {
    for (const t of part.triangles) {
      assert.ok(t.vertices.every(i => i < part.vertices.length));
      assert.ok(t.normals.every(i => i < part.normals.length));
      assert.ok(t.uv.every(([x, y]) => x < 256 && y < 256));
    }
  }
  assert.throws(() => detailRebecca(after), /original CHAR13/);
});

test('the summit crow uses the single-page TIM and spreads its wings for the flight pose', { skip: !modelPath('EM1005.EMD') }, () => {
  const bird = crowModel();
  assert.equal(bird.pixels.length, bird.width * bird.height);
  const span = (parts: typeof bird.flying) => Math.max(...parts.flatMap(p => p.vertices.map(v => Math.abs(v[2]!))));
  assert.ok(span(bird.flying) > 2 * span(bird.perched));
  assert.ok(bird.triangles.flat().every(t => t.uv.every(([x, y]) => x < bird.width && y < bird.height)));
});
