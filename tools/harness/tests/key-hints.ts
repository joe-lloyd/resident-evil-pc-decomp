// OVERLAY=<build folder> node tools/harness/tests/key-hints.ts
// Try each keyed door empty-handed, then give her the key without leaving
// the room. The hint must give way to the ordinary RE1 door on action.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CUT_FLAGS } from '../../rebecca/day/cutscenes.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { approach, settle, useDoor, useRoomData } from '../flows.ts';
import { open } from '../lab.ts';
import { Key } from '../link.ts';
import { snapshot } from '../snapshot.ts';
import { Bank, flag, messageOnScreen } from '../state.ts';
import { loadWorld } from '../world.ts';

const clues = {
  office: 'cook',
  'tower-stairs': "ranger's keys",
  switch: 'FIRE LOOKOUT',
  'quarry-office': 'SPARE KEY WITH HAL',
  kennels: 'gardener',
};
const overlay = process.env.OVERLAY;
if (!overlay) throw new Error('set OVERLAY to the REB build folder');
useRoomData([path.join(overlay, 'REB'), process.env.RE1_DATA ?? '/tmp/re1-pc']);
const { doors } = loadWorld();
const room = (slug: string) => dayRooms.find((r) => r.slug === slug)!;
const first = room('platform');
const session = await open(Number(process.env.PORT ?? 7801), `--mode REB --boot rebecca:${first.stage}:${first.room}`);
const { link } = session;
try {
  await link.waitFor((s) => s.play, 'gameplay', 120_000);
  await link.god(true);
  for (const f of CUT_FLAGS.values()) await link.setFlag(Bank.common, f, true);
  for (const [to, clue] of Object.entries(clues)) {
    const { from, lock, zone } = doors.find((d) => d.to === to && d.lock)!;
    assert.ok(lock && !lock.use);
    const { arrive } = doors.find((d) => d.from === to && d.to === from)!;
    const start = room(from);
    await link.setFlag(Bank.locks, lock.flag, false);
    await link.room(start.stage, start.room);
    await settle(link, (s) => s.stage === start.stage && s.room === start.room);
    await link.place(arrive.x, arrive.z, arrive.angle);
    await link.frames(10);
    await approach(link, zone);
    await link.tap(Key.action, 3);
    const shut = await link.frames(25);
    await snapshot(link, process.env.OUT ?? '/tmp/reb-key-hints', `hint-${from}`);
    assert.ok(messageOnScreen(shut) && !flag(shut, Bank.locks, lock.flag), `expected a locked door at ${from}`);
    const messages = readFileSync(new URL(`../../rebecca/day/${from}/room.msg.txt`, import.meta.url), 'utf8');
    const line = messages.split('\n').find((l) => l.startsWith(`${shut.messageId - 128}:`));
    assert.ok(line?.includes(clue), `expected a clue about ${clue} at ${from}, got ${line}`);
    await settle(link);
    await link.give(lock.item, 1);
    await link.frames(15);
    const opened = await useDoor(link, zone);
    assert.ok(opened.stage === room(to).stage && opened.room === room(to).room && flag(opened, Bank.locks, lock.flag), to);
    console.log(`ok  ${from} to ${to} showed "${clue}" and opened with the key`);
  }
} finally {
  session.end();
}
