// node --test tools/rebecca/patch/patch.test.ts
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyPatch } from './apply.ts';
import { makePatch } from './make.ts';
import { decode, encode, sha256 } from './format.ts';

/** A small seeded generator, so a failure repeats. */
function rng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return s % n;
  };
}

/** An output made of runs of the bases, edited, and bytes of its own. */
function mixed(r: (n: number) => number, bases: Uint8Array[]): Uint8Array {
  const parts: number[] = [];
  for (let k = 0, n = r(12); k < n; k++) {
    const b = bases[r(bases.length)]!;
    if (r(3) === 0 || b.length === 0) for (let i = 0, m = r(200); i < m; i++) parts.push(r(256));
    else {
      const from = r(b.length);
      const run = b.subarray(from, from + r(4000));
      for (const x of run) parts.push(r(97) === 0 ? r(256) : x);
    }
  }
  return Uint8Array.from(parts);
}

test('applying a patch to the files it was made from gives back every output, byte for byte', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const r = rng(seed);
    const dir = mkdtempSync(path.join(tmpdir(), 'rbp-'));
    try {
      const usa = path.join(dir, 'USA');
      const reb = path.join(dir, 'REB');
      const bases = Array.from({ length: 1 + r(4) }, () => Uint8Array.from({ length: r(6000) }, () => r(4)));
      bases.forEach((b, i) => {
        mkdirSync(path.join(usa, 'Stage1'), { recursive: true });
        writeFileSync(path.join(usa, 'Stage1', `ROOM${i}.RDT`), b);
      });
      const outs = Array.from({ length: 1 + r(4) }, () => mixed(r, bases));
      outs.forEach((o, i) => {
        mkdirSync(path.join(reb, 'stage1'), { recursive: true });
        writeFileSync(path.join(reb, 'stage1', `room${i}.rdt`), o);
      });
      const { bytes } = makePatch(usa, reb);
      const back = path.join(dir, 'out');
      applyPatch(usa, bytes, back);
      outs.forEach((o, i) => assert.deepEqual(new Uint8Array(readFileSync(path.join(back, 'stage1', `room${i}.rdt`))), o, `seed ${seed}, output ${i}`));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('a game file that differs from the one the patch was made from stops the patch', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rbp-'));
  try {
    const usa = path.join(dir, 'USA');
    const reb = path.join(dir, 'REB');
    mkdirSync(usa, { recursive: true });
    mkdirSync(reb, { recursive: true });
    const base = Uint8Array.from({ length: 4096 }, (_, i) => (i * 7) & 0xff);
    writeFileSync(path.join(usa, 'A.DAT'), base);
    writeFileSync(path.join(reb, 'A.DAT'), base.subarray(100, 3000));
    const { bytes } = makePatch(usa, reb);
    base[2000] ^= 1;
    writeFileSync(path.join(usa, 'A.DAT'), base);
    assert.throws(() => applyPatch(usa, bytes, path.join(dir, 'out')), /not the file the patch was made from/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a patch whose output reaches outside REB is refused before anything is written', () => {
  const bytes = encode({ bases: [], outputs: [{ path: '../../escaped.txt', size: 1, sha256: sha256(Uint8Array.of(7)), ops: [{ kind: 'add', bytes: Uint8Array.of(7) }] }] });
  assert.throws(() => decode(bytes), /reaches outside REB/);
});
