// Her patch, RBP1: how to build REB/ from the player's own game files.
// Nothing of Capcom's is in it. Each file of REB/ is a run of operations:
// copy bytes from one of the player's files, or add bytes of ours. Every file
// it reads and writes carries its SHA-256, so a patch applied to another
// release of the game stops instead of writing wrong files.
//
// Little-endian throughout:
//   "RBP1"  u32 basis count  u32 output count
//   basis:  u16 path length, path (UTF-8, '/' between folders, under the USA tree,
//           matched without regard to case), u64 size, 32-byte SHA-256
//   output: u16 path length, path (under REB/), u64 size, 32-byte SHA-256,
//           u32 op count, then each op:
//             0 copy: u32 basis index, u64 offset, u32 length
//             1 add:  u32 length, the bytes
// tools/asset_migrator/src/core/RebPatch.cpp reads the same format.
import { createHash } from 'node:crypto';

export interface Basis {
  readonly path: string;
  readonly size: number;
  readonly sha256: Uint8Array;
}

export type Op = { readonly kind: 'copy'; readonly basis: number; readonly offset: number; readonly length: number } | { readonly kind: 'add'; readonly bytes: Uint8Array };

export interface Output {
  readonly path: string;
  readonly size: number;
  readonly sha256: Uint8Array;
  readonly ops: readonly Op[];
}

export interface Patch {
  readonly bases: readonly Basis[];
  readonly outputs: readonly Output[];
}

const MAGIC = [0x52, 0x42, 0x50, 0x31]; // "RBP1"

export const sha256 = (bytes: Uint8Array): Uint8Array => new Uint8Array(createHash('sha256').update(bytes).digest());

class Writer {
  private chunks: Uint8Array[] = [];
  private bytes(b: Uint8Array): void {
    this.chunks.push(b);
  }
  u8(n: number): void {
    this.bytes(Uint8Array.of(n));
  }
  u16(n: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, n, true);
    this.bytes(b);
  }
  u32(n: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n, true);
    this.bytes(b);
  }
  u64(n: number): void {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
    this.bytes(b);
  }
  raw(b: Uint8Array): void {
    this.bytes(b);
  }
  text(s: string): void {
    const b = new TextEncoder().encode(s);
    if (b.length > 0xffff) throw new Error(`path too long: ${s}`);
    this.u16(b.length);
    this.bytes(b);
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of this.chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

class Reader {
  private at = 0;
  private readonly buf: Uint8Array;
  private readonly view: DataView;
  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  private need(n: number): number {
    if (this.at + n > this.buf.length) throw new Error('the patch ends early');
    const at = this.at;
    this.at += n;
    return at;
  }
  u8(): number {
    return this.view.getUint8(this.need(1));
  }
  u16(): number {
    return this.view.getUint16(this.need(2), true);
  }
  u32(): number {
    return this.view.getUint32(this.need(4), true);
  }
  u64(): number {
    return Number(this.view.getBigUint64(this.need(8), true));
  }
  raw(n: number): Uint8Array {
    const at = this.need(n);
    return this.buf.subarray(at, at + n);
  }
  text(): string {
    return new TextDecoder().decode(this.raw(this.u16()));
  }
  end(): boolean {
    return this.at === this.buf.length;
  }
}

export function encode(p: Patch): Uint8Array {
  const w = new Writer();
  w.raw(Uint8Array.from(MAGIC));
  w.u32(p.bases.length);
  w.u32(p.outputs.length);
  for (const b of p.bases) {
    w.text(b.path);
    w.u64(b.size);
    w.raw(b.sha256);
  }
  for (const o of p.outputs) {
    w.text(o.path);
    w.u64(o.size);
    w.raw(o.sha256);
    w.u32(o.ops.length);
    for (const op of o.ops) {
      if (op.kind === 'copy') {
        w.u8(0);
        w.u32(op.basis);
        w.u64(op.offset);
        w.u32(op.length);
      } else {
        w.u8(1);
        w.u32(op.bytes.length);
        w.raw(op.bytes);
      }
    }
  }
  return w.done();
}

/** A path the patch may name: relative, '/' between parts, none empty, "." or "..", no '\\' or ':'. */
export const safePath = (p: string) => p.length > 0 && p.length <= 512 && !/[\\:]/.test(p) && p.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

export function decode(buf: Uint8Array): Patch {
  const r = new Reader(buf);
  if (MAGIC.some((m, i) => buf[i] !== m)) throw new Error('not an RBP1 patch');
  r.raw(4);
  const nb = r.u32();
  const no = r.u32();
  const bases: Basis[] = [];
  for (let i = 0; i < nb; i++) {
    const b = { path: r.text(), size: r.u64(), sha256: r.raw(32).slice() };
    if (!safePath(b.path)) throw new Error(`a game file path that reaches outside its folder: ${b.path}`);
    bases.push(b);
  }
  const outputs: Output[] = [];
  for (let i = 0; i < no; i++) {
    const path = r.text();
    if (!safePath(path)) throw new Error(`an output path that reaches outside REB: ${path}`);
    const size = r.u64();
    const hash = r.raw(32).slice();
    const n = r.u32();
    const ops: Op[] = [];
    for (let k = 0; k < n; k++) {
      const kind = r.u8();
      if (kind === 0) ops.push({ kind: 'copy', basis: r.u32(), offset: r.u64(), length: r.u32() });
      else if (kind === 1) ops.push({ kind: 'add', bytes: r.raw(r.u32()).slice() });
      else throw new Error(`${path}: unknown op ${kind}`);
    }
    outputs.push({ path, size, sha256: hash, ops });
  }
  if (!r.end()) throw new Error('bytes after the last output');
  return { bases, outputs };
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** One output's bytes from its ops and the bases' contents; throws when a hash disagrees. */
export function applyOutput(o: Output, read: (basis: number) => Uint8Array): Uint8Array {
  const out = new Uint8Array(o.size);
  let at = 0;
  for (const op of o.ops) {
    const piece = op.kind === 'add' ? op.bytes : read(op.basis).subarray(op.offset, op.offset + op.length);
    if (op.kind === 'copy' && piece.length !== op.length) throw new Error(`${o.path}: a copy runs past its file's end`);
    if (at + piece.length > out.length) throw new Error(`${o.path}: longer than its size`);
    out.set(piece, at);
    at += piece.length;
  }
  if (at !== out.length) throw new Error(`${o.path}: shorter than its size`);
  if (!same(sha256(out), o.sha256)) throw new Error(`${o.path}: its SHA-256 does not match`);
  return out;
}

/** Whether a basis file is the one the patch was made from. */
export const basisMatches = (b: Basis, bytes: Uint8Array) => bytes.length === b.size && same(sha256(bytes), b.sha256);
