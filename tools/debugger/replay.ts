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

export async function* records(file: string): AsyncGenerator<TraceRecord> {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    if (line) yield JSON.parse(line) as TraceRecord;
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

/** A harness line that says something went wrong. */
export const PROBLEM = /FAILED|stuck|not done|glitch|scene cut|Error|rejected|timed out|failed at/;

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
}

export async function scan(file: string): Promise<Scan> {
  let m0: number | undefined;
  let last = 0;
  let recording: number | undefined;
  const clocks: Scan['clocks'] = [];
  const switches: number[] = [];
  const rooms: Scan['rooms'] = [];
  const goals: Scan['goals'] = [];
  const problems: Scan['problems'] = [];
  let prev: GameState | undefined;
  /** Game frame and trace seconds of each state, for lines that name a frame. */
  const frames: [number, number][] = [];
  for await (const r of records(file)) {
    m0 ??= r.m;
    last = r.m;
    const t = (r.m - m0) / 1000;
    if (r.note?.recording) recording = r.m;
    if (r.note?.clock) clocks.push({ m: r.m, ...r.note.clock });
    if (r.say) {
      const text = r.say.trim();
      if (/\bgoal: /.test(text)) goals.push({ t, text: text.replace(/^\[\d+s\]\s*/, '') });
      if (PROBLEM.test(text)) problems.push({ t, text });
    }
    const s = stateOf(r);
    if (!s) continue;
    frames.push([s.frame, t]);
    if (prev && prev.play && s.play && prev.stage === s.stage && prev.room === s.room && prev.camera !== s.camera) switches.push(t);
    if (s.play && (!rooms.length || rooms.at(-1)!.stage !== s.stage || rooms.at(-1)!.room !== s.room)) rooms.push({ t, stage: s.stage, room: s.room });
    prev = s;
  }
  if (m0 === undefined) throw new Error(`${file} is empty`);
  // The run reports its glitches and scene cuts at the end, by game frame
  // ("glitch: ridge f443: ..."): put each at that frame.
  const atFrame = (f: number) => frames.find(([frame]) => frame >= f)?.[1];
  const placed = problems.map((p) => {
    const f = / f(\d+):/.exec(p.text);
    return { t: (f && atFrame(Number(f[1]))) ?? p.t, text: p.text };
  });
  placed.sort((a, b) => a.t - b.t);
  return { m0, last, recording, clocks, switches, rooms, goals, problems: placed };
}
