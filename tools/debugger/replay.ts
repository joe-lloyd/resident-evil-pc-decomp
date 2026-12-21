// Read a run's trace (tools/harness/trace.ts) back: the records in order, and
// one pass over them for what film.ts needs before it draws anything.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseReply, type GameState } from '../harness/state.ts';

export interface TraceRecord {
  readonly m: number;
  readonly game?: string;
  readonly sent?: string;
  readonly say?: string;
  readonly level?: string;
  readonly note?: { recording?: string; port?: number; clock?: { remote: number; before: number; after: number } };
}

/** The trace's records in order; `when` moves a record (by its index in the file) to the time it holds. */
export async function* records(file: string, when?: ReadonlyMap<number, number>): AsyncGenerator<TraceRecord> {
  let index = 0;
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    if (!line) continue;
    const r = JSON.parse(line) as TraceRecord;
    const m = when?.get(index++);
    yield m === undefined ? r : { ...r, m };
  }
}

/** The state in a game line, or undefined for any other reply or a line that does not parse. */
export function stateOf(r: TraceRecord): GameState | undefined {
  if (!r.game) return undefined;
  try {
    const reply = parseReply(r.game);
    return reply.t === 'state' ? reply.state : undefined;
  } catch {
    return undefined;
  }
}

/** Read faster than this per game frame, a state was waiting to be read: the game makes one every 16 to 33 ms. */
const BUNCHED_MS = 4;
/**
 * A bunch after a shorter wait is the game's own: a slow frame (a camera's
 * background loading) and the frames it then catches up, which the picture
 * shows as late as they were read. Spreading those back put camera switches
 * further from their cuts in the whole-day run, 37 of 49 of them.
 */
const STALL_MS = 1000;

/**
 * When the game sent each state, from when the harness read it (`m`) and its
 * game frame. The trace stamps a line as the harness reads it, and while the
 * harness is busy with something that does not yield (loading a room's
 * shapes, planning a path), the game's lines wait in the socket and are read
 * all at once: 730 frames in 45 ms after a 25-second wait in the whole-day
 * run of 21 December 2026. Each bunch read after a wait of a second or more
 * is spread back over its wait by frame, between the last state read on time
 * before it and the first after it.
 */
export function retime(states: readonly { m: number; frame: number }[]): number[] {
  const t = states.map((s) => s.m);
  const bunched = (i: number) => {
    const frames = states[i]!.frame - states[i - 1]!.frame;
    return frames > 0 && states[i]!.m - states[i - 1]!.m < BUNCHED_MS * frames;
  };
  for (let i = 1; i < states.length; i++) {
    if (!bunched(i)) continue;
    const first = i - 1;
    let last = i;
    while (last + 1 < states.length && bunched(last + 1)) last++;
    i = last;
    const a = states[first - 1];
    const b = states[last + 1];
    if (!a || !b || b.frame <= a.frame || states[first]!.m - a.m < STALL_MS) continue;
    const perFrame = (b.m - a.m) / (b.frame - a.frame);
    for (let k = first; k <= last; k++) t[k] = a.m + (states[k]!.frame - a.frame) * perFrame;
  }
  return t;
}

/** A harness line that says something went wrong. */
export const PROBLEM = /FAILED|stuck|not done|did not open|glitch|scene cut|Error|rejected|timed out|failed at/;

export interface Scan {
  /** The first record's time: trace seconds count from here. */
  readonly m0: number;
  readonly last: number;
  /** When the run asked for the recording, and the game machine's clock readings. */
  readonly recording?: number;
  readonly clocks: { m: number; remote: number; before: number; after: number }[];
  /** Trace seconds of each camera switch inside a room, in play. */
  readonly switches: number[];
  /** Trace seconds of each room she entered, by room. */
  readonly rooms: { t: number; stage: number; room: number }[];
  /** What the harness printed: goals and problems, in trace seconds. */
  readonly goals: { t: number; text: string }[];
  readonly problems: { t: number; text: string }[];
  /** The states read late (retime), moved to when the game sent them: record index to trace time (ms). */
  readonly when: ReadonlyMap<number, number>;
}

export async function scan(file: string): Promise<Scan> {
  let m0: number | undefined;
  let last = 0;
  let recording: number | undefined;
  const clocks: Scan['clocks'] = [];
  const goals: Scan['goals'] = [];
  const problems: Scan['problems'] = [];
  /** Each state's record index, read time and frame; and which of them switch camera or enter a room. */
  const states: { index: number; m: number; frame: number }[] = [];
  const switchAt: number[] = [];
  const roomAt: { at: number; stage: number; room: number }[] = [];
  /** When each goal's latest attempt began, by goal: a "not done" belongs there, not where it is printed. */
  const tried = new Map<string, number>();
  let prev: GameState | undefined;
  let index = -1;
  for await (const r of records(file)) {
    index++;
    m0 ??= r.m;
    last = r.m;
    const t = (r.m - m0) / 1000;
    if (r.note?.recording) recording = r.m;
    if (r.note?.clock) clocks.push({ m: r.m, ...r.note.clock });
    if (r.say) {
      const text = r.say.trim();
      const goal = /\bgoal: (\S+)/.exec(text);
      if (goal) {
        goals.push({ t, text: text.replace(/^\[\d+s\]\s*/, '') });
        tried.set(goal[1]!, t);
      }
      if (PROBLEM.test(text)) {
        const notDone = /\bnot done: (\S+)/.exec(text);
        problems.push({ t: (notDone && tried.get(notDone[1]!)) ?? t, text });
      }
    }
    const s = stateOf(r);
    if (!s) continue;
    if (prev && prev.play && s.play && prev.stage === s.stage && prev.room === s.room && prev.camera !== s.camera) switchAt.push(states.length);
    const lastRoom = roomAt.at(-1);
    if (s.play && (!lastRoom || lastRoom.stage !== s.stage || lastRoom.room !== s.room)) roomAt.push({ at: states.length, stage: s.stage, room: s.room });
    states.push({ index, m: r.m, frame: s.frame });
    prev = s;
  }
  if (m0 === undefined) throw new Error(`${file} is empty`);
  const sent = retime(states);
  const when = new Map<number, number>();
  states.forEach((s, i) => {
    if (Math.abs(sent[i]! - s.m) > 0.5) when.set(s.index, sent[i]!);
  });
  const secs = (i: number) => (sent[i]! - m0!) / 1000;
  // The run reports its glitches and scene cuts at the end, by game frame
  // ("glitch: ridge f443: ..."): put each at that frame.
  const atFrame = (f: number) => {
    const i = states.findIndex((s) => s.frame >= f);
    return i < 0 ? undefined : secs(i);
  };
  const placed = problems.map((p) => {
    const f = / f(\d+):/.exec(p.text);
    return { t: (f && atFrame(Number(f[1]))) ?? p.t, text: p.text };
  });
  placed.sort((a, b) => a.t - b.t);
  return {
    m0,
    last,
    recording,
    clocks,
    switches: switchAt.map(secs),
    rooms: roomAt.map((r) => ({ t: secs(r.at), stage: r.stage, room: r.room })),
    goals,
    problems: placed,
    when,
  };
}
