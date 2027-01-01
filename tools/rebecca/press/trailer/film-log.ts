// What the game did on every frame of a film, one JSON line each, for cut.py:
// the sounds it played, so they can be laid back under the pictures, and
// where the film's own frames start in the game's count.
import { createWriteStream } from 'node:fs';
import type { GameLink } from '../../../harness/link.ts';
import type { GameState, Reply } from '../../../harness/state.ts';

const line = (s: GameState) => ({ f: s.frame, cam: s.camera, it: s.items.map((i) => [i.id, i.qty]), snd: s.sound });

/** Log every frame to `file`; the function returned marks a film as finished. */
export function logFilms(link: GameLink, file: string): (film: string) => void {
  const out = createWriteStream(file);
  const write = (o: object) => out.write(`${JSON.stringify(o)}\n`);
  link.listeners.add((r: Reply) => {
    if (r.t === 'state') write(line(r.state));
    else if (r.t === 'ack' && r.cmd === 'film') write({ ack: 'film', ok: r.ok, f: r.frame });
  });
  return (film) => write({ end: film });
}
