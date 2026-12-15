// node --test tools/harness/itinerary.test.ts
//
// The order the playthrough may take the day's jobs in, played out with no
// game: each job counts as done the moment it is picked. The picker puts side
// files and Pete's keeper log off for as long as anything else is ready, the
// way Jev prefers a job that unlocks others over a side file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, GOALS, quarterGoals, readyGoals, type Goal } from './itinerary.ts';

const sideLast = (ready: readonly Goal[]) => ready.find((g) => g.id !== 'keeper-log' && !(g.kind === 'take' && g.file)) ?? ready[0]!;

function play(pool: readonly Goal[], before: readonly string[] = []): string[] {
  const reached = new Set(before);
  const order: string[] = [];
  for (let undone = [...pool]; undone.length; undone = pool.filter((g) => !reached.has(g.id))) {
    const ready = readyGoals(undone, undone, (id) => reached.has(id));
    assert.ok(ready.length, `stuck after ${order.join(', ')}`);
    const g = sideLast(ready);
    reached.add(g.id);
    order.push(g.id);
  }
  return order;
}

test("the whole day takes Pete's log on its first pass through the valley and finishes straight from the pack loss to the credits", () => {
  const day = play(DAY);
  assert.equal(day.length, DAY.length);
  assert.ok(day.indexOf('keeper-log') < day.indexOf('kevin'), `the log after the crash: ${day.join(', ')}`);
  assert.deepEqual(day.slice(-3), ['leave-gear', 'sleep', 'credits']);
  const last = DAY.findIndex((g) => g.id === 'ride');
  const fourth = play(quarterGoals(4), DAY.slice(0, last).map((g) => g.id));
  assert.ok(fourth.indexOf('keeper-log') < fourth.indexOf('kevin'));
  assert.deepEqual(fourth.slice(-3), ['leave-gear', 'sleep', 'credits']);
});

test('the pack loss waits for a job she gave up on, and a way that plays the plan needs no keeper log to meet Kevin', () => {
  const byId = (id: string) => GOALS.find((g) => g.id === id)!;
  assert.deepEqual(readyGoals([byId('leave-gear')], [byId('leave-gear'), byId('keeper-log')], () => true), []);
  const kevin = byId('kevin');
  assert.deepEqual(readyGoals([kevin], [kevin, byId('keeper-log')], (id) => id === 'pylon-down'), [kevin]);
});
