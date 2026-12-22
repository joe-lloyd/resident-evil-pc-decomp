// node --test tools/harness/link.test.ts
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { GameLink } from './link.ts';

test('a command fails at once when the game goes away, however long a stall may last', async (t) => {
  const game = net.createServer((socket) => {
    socket.on('error', () => undefined);
    socket.on('data', (data) => {
      const ping = /^ping (\w+)/.exec(String(data));
      if (ping) socket.write(`{"t":"pong","token":"${ping[1]}","frame":1}\n`);
      else socket.destroy();
    });
  });
  t.after(() => game.close());
  await new Promise<void>((resolve) => game.listen(0, '127.0.0.1', resolve));
  const link = await GameLink.connect((game.address() as net.AddressInfo).port);
  const asked = performance.now();
  await assert.rejects(link.state(), /test link closed/);
  await link.closed;
  await assert.rejects(link.state(), /test link closed/); // asked after it went, as a crash report does
  assert.ok(performance.now() - asked < 1000);
});
