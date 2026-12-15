// Build REB/ from her patch and the player's USA tree. The asset migrator's
// Rebecca tab does the same for players (RebPatch.cpp); this one is for the
// repository's own checks.
//
//   node tools/rebecca/patch/apply.ts <USA dir> <patch .rbp> <out REB dir>
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { applyOutput, basisMatches, decode } from './format.ts';

/** The real path under `root` of a '/'-joined path, matching each part without regard to case. */
export function findInsensitive(root: string, rel: string): string | undefined {
  let at = root;
  for (const part of rel.split('/')) {
    if (!existsSync(at)) return undefined;
    const hit = readdirSync(at).find((n) => n.toLowerCase() === part.toLowerCase());
    if (!hit) return undefined;
    at = path.join(at, hit);
  }
  return at;
}

export function applyPatch(usaDir: string, patchBytes: Uint8Array, outDir: string): number {
  const patch = decode(patchBytes);
  const bases = patch.bases.map((b) => {
    const file = findInsensitive(usaDir, b.path);
    if (!file) throw new Error(`${b.path} is missing from the game folder`);
    const bytes = new Uint8Array(readFileSync(file));
    if (!basisMatches(b, bytes)) throw new Error(`${b.path} is not the file the patch was made from: a different release of the game?`);
    return bytes;
  });
  for (const o of patch.outputs) {
    const bytes = applyOutput(o, (i) => bases[i]!);
    const to = path.join(outDir, ...o.path.split('/'));
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, bytes);
  }
  return patch.outputs.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [usaDir, patchFile, outDir] = process.argv.slice(2);
  if (!usaDir || !patchFile || !outDir) throw new Error('usage: apply.ts <USA dir> <patch .rbp> <out REB dir>');
  console.log(`${applyPatch(usaDir, new Uint8Array(readFileSync(patchFile)), outDir)} files written to ${outDir}`);
}
