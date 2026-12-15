// Encode a file as copies from the player's files and bytes of ours: the
// blocks of each basis file, every BLOCK bytes, go in an index by hash; the
// output is scanned with a rolling hash of the same width, and each hit is
// checked byte for byte and grown both ways. What no basis holds stays ours.
import type { Op } from './format.ts';

/** The width of a match worth a copy: shorter runs cost more to describe than to add. */
export const BLOCK = 32;
const BASE = 0x01000193;
/** How many places a block's hash may point at before more are dropped: runs of one byte repeat endlessly. */
const PER_KEY = 8;

/** BASE to the BLOCK-1, for taking the oldest byte out of the rolling hash. */
const TOP = (() => {
  let p = 1;
  for (let i = 1; i < BLOCK; i++) p = Math.imul(p, BASE);
  return p;
})();

function hashAt(b: Uint8Array, at: number): number {
  let h = 0;
  for (let i = 0; i < BLOCK; i++) h = (Math.imul(h, BASE) + b[at + i]!) | 0;
  return h;
}

const roll = (h: number, out: number, inb: number) => (Math.imul((h - Math.imul(out, TOP)) | 0, BASE) + inb) | 0;

export class Index {
  private readonly at = new Map<number, number[]>();
  readonly files: Uint8Array[] = [];
  readonly ids: number[] = [];

  /** Add a basis file under its index in the patch. */
  add(id: number, bytes: Uint8Array): void {
    const f = this.files.push(bytes) - 1;
    this.ids.push(id);
    for (let o = 0; o + BLOCK <= bytes.length; o += BLOCK) {
      const h = hashAt(bytes, o);
      const list = this.at.get(h);
      if (!list) this.at.set(h, [f * 2 ** 32 + o]);
      else if (list.length < PER_KEY) list.push(f * 2 ** 32 + o);
    }
  }

  /** The longest match for out[p..] among the places this hash points at, grown back to `floor`. */
  best(out: Uint8Array, p: number, h: number, floor: number): { file: number; from: number; start: number; end: number } | undefined {
    const list = this.at.get(h);
    if (!list) return undefined;
    let best: { file: number; from: number; start: number; end: number } | undefined;
    for (const packed of list) {
      const file = Math.floor(packed / 2 ** 32);
      const o = packed % 2 ** 32;
      const b = this.files[file]!;
      let n = 0;
      while (p + n < out.length && o + n < b.length && out[p + n] === b[o + n]) n++;
      if (n < BLOCK) continue;
      let back = 0;
      while (p - back > floor && o - back > 0 && out[p - back - 1] === b[o - back - 1]) back++;
      if (!best || n + back > best.end - best.start) best = { file, from: o - back, start: p - back, end: p + n };
    }
    return best;
  }
}

/** The ops that make `out`, copying from what `index` holds wherever a BLOCK or more matches. */
export function encodeFile(out: Uint8Array, index: Index): Op[] {
  const ops: Op[] = [];
  let lit = 0; // where the bytes of ours not yet written begin
  let p = 0;
  let h = out.length >= BLOCK ? hashAt(out, 0) : 0;
  while (p + BLOCK <= out.length) {
    const m = index.best(out, p, h, lit);
    if (m) {
      if (m.start > lit) ops.push({ kind: 'add', bytes: out.slice(lit, m.start) });
      ops.push({ kind: 'copy', basis: index.ids[m.file]!, offset: m.from, length: m.end - m.start });
      lit = p = m.end;
      if (p + BLOCK <= out.length) h = hashAt(out, p);
      continue;
    }
    if (p + BLOCK < out.length) h = roll(h, out[p]!, out[p + BLOCK]!);
    p++;
  }
  if (lit < out.length) ops.push({ kind: 'add', bytes: out.slice(lit) });
  return ops;
}
