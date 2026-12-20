import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { overlayCommand } from './server.ts';
import { parseReply } from '../harness/state.ts';
const settings = { layers: 7, opacity: 30, colors: 0, mask: -1, action: -1, view: 42 };

test('game overlay switches encode all layers without requiring a screenshot', () => {
  assert.equal(overlayCommand(settings, 42), 'overlay 7 30 0 42 -1 -1');
  assert.equal(overlayCommand({ ...settings, layers: 0 }, 43), 'overlay 0 30 0 43 -1 -1');
  assert.equal(overlayCommand({ ...settings, mask: 0 }, 42), 'overlay 7 30 0 42 0 -1');
});
test('selected sprites and interaction areas cannot carry over to another camera', () => {
  assert.throws(() => overlayCommand({ ...settings, mask: 0 }, 43), /Camera changed/);
  assert.throws(() => overlayCommand({ ...settings, action: 31 }, 43), /Camera changed/);
  assert.throws(() => overlayCommand({ ...settings, action: 0, view: undefined }), /Camera changed/);
});
test('HTTP boundary rejects invalid layer bits, opacity, color and slot values', () => {
  for (const patch of [
    { layers: 64 },
    { layers: -1 },
    { opacity: 81 },
    { opacity: NaN },
    { colors: 3 },
    { mask: 128 },
    { action: 32 },
    { mask: 0.5 },
    { layers: '7' },
  ])
    assert.throws(() => overlayCommand({ ...settings, ...patch }, 42), /Invalid overlay/);
});
test('overlay capabilities are optional for old builds and parsed for the controller', () => {
  const fixture = JSON.parse(
    readFileSync(new URL('../harness/fixtures/feedback/20261018-140506/note.json', import.meta.url), 'utf8'),
  ).state;
  const old = parseReply(JSON.stringify(fixture));
  assert.equal(old.t === 'state' && old.state.overlay, undefined);
  const overlay = { version: 1, layers: 3, opacity: 35, colors: 2, mask: 7, action: -1 };
  const reply = parseReply(JSON.stringify({ ...fixture, overlay }));
  assert.deepEqual(reply.t === 'state' && reply.state.overlay, overlay);
  assert.throws(() => parseReply(JSON.stringify({ ...fixture, overlay: { ...overlay, layers: 'bad' } })), /layers: not a number/);
});
