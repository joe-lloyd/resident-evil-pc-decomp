// Make her patch (format.ts) from a built overlay and the game files it was
// built from, so a player can build the same overlay from their own copy.
//
//   node tools/rebecca/patch/make.ts <USA dir> <REB dir> <out .rbp>
//
// <REB dir> is build.ts's output folder's REB/. Each of its files is matched
// against every file of the USA tree with the same extension. It prints, per
// file, how many of its bytes are ours (added, not copied), largest first,
// for a look at what the patch carries.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Index, encodeFile } from './delta.ts';
import { encode, sha256, type Basis, type Output } from './format.ts';

/** Every file under `dir`, as '/'-joined paths relative to it, sorted. */
export function filesUnder(dir: string, under = ''): string[] {
  return readdirSync(path.join(dir, under))
    .flatMap((name) => {
      const rel = under ? `${under}/${name}` : name;
      return statSync(path.join(dir, rel)).isDirectory() ? filesUnder(dir, rel) : [rel];
    })
    .sort();
}

const ext = (p: string) => path.extname(p).toLowerCase();

export function makePatch(usaDir: string, rebDir: string, log: (line: string) => void = () => {}): { bytes: Uint8Array; ours: Map<string, number> } {
  const usa = filesUnder(usaDir);
  const outs = filesUnder(rebDir);
  const bases: Basis[] = [];
  const baseOf = new Map<string, number>();
  const outputs: Output[] = [];
  const ours = new Map<string, number>();
  for (const e of [...new Set(outs.map(ext))].sort()) {
    const index = new Index();
    for (const rel of usa.filter((u) => ext(u) === e)) {
      const bytes = new Uint8Array(readFileSync(path.join(usaDir, rel)));
      if (!baseOf.has(rel)) baseOf.set(rel, bases.push({ path: rel, size: bytes.length, sha256: sha256(bytes) }) - 1);
      index.add(baseOf.get(rel)!, bytes);
    }
    for (const rel of outs.filter((o) => ext(o) === e)) {
      const bytes = new Uint8Array(readFileSync(path.join(rebDir, rel)));
      const ops = encodeFile(bytes, index);
      outputs.push({ path: rel, size: bytes.length, sha256: sha256(bytes), ops });
      ours.set(rel, ops.reduce((n, op) => n + (op.kind === 'add' ? op.bytes.length : 0), 0));
    }
    log(`${e || '(none)'}: ${outs.filter((o) => ext(o) === e).length} files`);
  }
  // Only the bases some copy reads go into the patch, renumbered in order.
  const used = [...new Set(outputs.flatMap((o) => o.ops.flatMap((op) => (op.kind === 'copy' ? [op.basis] : []))))].sort((a, b) => a - b);
  const renumber = new Map(used.map((b, i) => [b, i]));
  const patch = {
    bases: used.map((b) => bases[b]!),
    outputs: outputs.map((o) => ({ ...o, ops: o.ops.map((op) => (op.kind === 'copy' ? { ...op, basis: renumber.get(op.basis)! } : op)) })),
  };
  return { bytes: encode(patch), ours };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [usaDir, rebDir, outFile] = process.argv.slice(2);
  if (!usaDir || !rebDir || !outFile) throw new Error('usage: make.ts <USA dir> <REB dir> <out .rbp>');
  const { bytes, ours } = makePatch(usaDir, rebDir, (l) => console.log(l));
  writeFileSync(outFile, bytes);
  const total = [...ours.values()].reduce((a, b) => a + b, 0);
  console.log(`${outFile}: ${bytes.length} bytes, ${ours.size} files, ${total} bytes of ours`);
  for (const [rel, n] of [...ours].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ${String(n).padStart(10)}  ${rel}`);
}
