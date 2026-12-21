// Write what a harness run sees to a JSON-lines file, each record stamped
// with this machine's clock (`m`, ms since the epoch): every line the game
// sends but pongs, every command sent to it but pings and state requests,
// everything the run prints, and notes such as when the recording started.
// tools/debugger/film.ts replays it through the dashboard beside the video.
//
// lab.ts open() starts one when RE1_TRACE names the file.
import { closeSync, openSync, writeSync } from 'node:fs';
import { format } from 'node:util';
import type { GameLink } from './link.ts';

export const now = (): number => performance.timeOrigin + performance.now();

let active: ((record: object) => void) | undefined;

/** Add a record to the running trace, if there is one. */
export function traceNote(note: object): void {
  active?.({ note });
}

const QUIET_IN = /^\{"t":"(pong"|ack","cmd":"state")/;
const QUIET_OUT = /^(ping|state)\b/;
/** Longer than this with nothing from the game is noted in the trace. */
const QUIET_MS = 2000;

/** Start tracing `link` and this process's console to `file`; returns the stop. */
export function trace(link: GameLink, file: string): () => void {
  const fd = openSync(file, 'w');
  const put = (record: object) => writeSync(fd, `${JSON.stringify({ m: now(), ...record })}\n`);
  // The game sends a line a frame: a wait of seconds means its lines were
  // held up on the way (the link, the tunnel) or the harness did not read.
  let heard: number | undefined;
  const fromGame = (line: string) => {
    const at = now();
    if (heard !== undefined && at - heard > QUIET_MS) put({ note: { quiet: Math.round(at - heard) } });
    heard = at;
    return QUIET_IN.test(line) || put({ game: line });
  };
  const toGame = (line: string) => QUIET_OUT.test(line) || put({ sent: line });
  link.lines.add(fromGame);
  link.sent.add(toGame);
  const original = { log: console.log, warn: console.warn, error: console.error };
  for (const name of ['log', 'warn', 'error'] as const) {
    console[name] = (...args: unknown[]) => {
      put({ say: format(...args), level: name });
      original[name](...args);
    };
  }
  active = put;
  return () => {
    if (active !== put) return;
    active = undefined;
    Object.assign(console, original);
    link.lines.delete(fromGame);
    link.sent.delete(toGame);
    closeSync(fd);
  };
}
