// The trace-to-video fit (align.ts), on a made-up run: no game needed.
//   node --test tools/debugger/align.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitCuts } from './align.ts';

/** A seeded generator, so a failure repeats. */
function random(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

test('finds the offset and drift from cuts that are missing, extra and a frame off', () => {
  const r = random(7);
  const events = Array.from({ length: 400 }, () => r() * 3600).sort((a, b) => a - b);
  const rate = 1.00004;
  const offset = 4.2;
  // A quarter of the switches look alike and cut invisibly; menus, doors and
  // messages make 300 cuts of their own; each real cut lands up to a frame late.
  const cuts = [
    ...events.filter(() => r() > 0.25).map((e) => rate * e + offset + r() / 30),
    ...Array.from({ length: 300 }, () => r() * 3600),
  ];
  const fit = fitCuts(events, cuts, offset + 6);
  assert.ok(Math.abs(fit.offset - (offset + 1 / 60)) < 0.02, `offset ${fit.offset}`);
  assert.ok(Math.abs(fit.rate - rate) < 1e-5, `rate ${fit.rate}`);
  assert.ok(fit.matched >= 0.7 * events.length, `matched ${fit.matched}`);
  assert.ok(fit.median < 1 / 30, `median ${fit.median}`);
});
