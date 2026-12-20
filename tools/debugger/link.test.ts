import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { test } from 'node:test';
import { GameLink } from '../harness/link.ts';
import { parseReply } from '../harness/state.ts';

const fixture = JSON.parse(
  readFileSync(new URL('../harness/fixtures/feedback/20261018-140506/note.json', import.meta.url), 'utf8'),
).state;

test('capture latches the state at the ack even when the next frame arrives in the same TCP chunk', async () => {
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.startsWith('ping ')) socket.write(JSON.stringify({ t: 'pong', token: line.slice(5), frame: 99 }) + '\n');
        if (line.startsWith('shot '))
          socket.write(
            [
              { ...fixture, t: 'state', frame: 100 },
              { t: 'ack', cmd: 'shot', ok: 1, frame: 100 },
              { ...fixture, t: 'state', frame: 101 },
            ]
              .map((value) => JSON.stringify(value) + '\n')
              .join(''),
          );
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  const link = await GameLink.connect(port);
  try {
    const capture = await link.capture('ignored.bmp');
    assert.equal(capture.frame, 100);
    assert.equal(capture.state.frame, 100);
    assert.equal(link.latest!.frame, 101);
  } finally {
    link.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('inspector geometry is optional for older state lines, and malformed records are rejected', () => {
  const old = parseReply(JSON.stringify(fixture));
  assert.equal(old.t === 'state' && old.state.visual, undefined);
  const visual = {
    fileStage: 7,
    variant: 1,
    objects: [[0, 65, 2000, -500, 3000, 200, 500, 300, 1024]],
    view: 4,
    camera: { from: [0, -100, 0], to: [0, 0, 100], fov: 240, roll: 0 },
    masks: [[0, 1, 1, 16, 32, 0, 0, 16, 16, 100, 64, 0]],
    actions: [[0, 1, 129, 0, 0, 300, 400, 0, 0, 0, -1]],
  };
  const next = parseReply(JSON.stringify({ ...fixture, visual }));
  assert.deepEqual(next.t === 'state' && next.state.visual, visual);
  assert.throws(() => parseReply(JSON.stringify({ ...fixture, visual: { ...visual, masks: [[0, 1]] } })), /expected 12 numbers/);
});
