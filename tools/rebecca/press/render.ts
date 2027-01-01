// Render the key art on the Blender machine and bring it back.
//
//   foreman run blender --on jellybingus --card 8 -- bash -c 'RE1_BLENDER_HOST=$FOREMAN_MACHINE node tools/rebecca/press/render.ts <out dir> [--draft]'
//
// Runs hero.py over the ridge's own scene with the shots in shots.json.
// --draft renders a third of the size in under a minute, to judge framing.
// Then: python3 tools/rebecca/press/compose.py <out dir> <fonts dir> <kit dir>
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exe, host, remote, remoteTail, root, ssh } from '../day/blender-host.ts';

interface Shot {
  readonly name: string;
  readonly size: readonly [number, number];
  readonly samples: number;
  readonly her: { readonly pose: string };
}

const SCENE = 'ridge';
const DRAFT = { scale: 1 / 3, samples: 64 };
const here = path.dirname(fileURLToPath(import.meta.url));
const draft = process.argv.includes('--draft');
const out = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!out) throw new Error('usage: render.ts <out dir> [--draft]');

const shots = (JSON.parse(readFileSync(path.join(here, 'shots.json'), 'utf8')) as Shot[]).map((s) =>
  draft ? { ...s, size: s.size.map((n) => Math.round(n * DRAFT.scale)), samples: DRAFT.samples } : s);
const work = `${root}\\press-${SCENE}`;
const copy = (...args: string[]) => execFileSync('scp', ['-q', '-r', '-o', 'BatchMode=yes', ...args]);
const tmp = mkdtempSync(path.join(tmpdir(), 'reb-press-'));
try {
  execFileSync(process.execPath, [path.join(here, 'model.ts'), path.join(tmp, 'model'), ...new Set(shots.map((s) => s.her.pose))]);
  writeFileSync(path.join(tmp, 'shots.json'), JSON.stringify(shots));
  ssh(`powershell -NoProfile -Command "New-Item -ItemType Directory -Force '${work}' | Out-Null"`);
  const kit = path.join(here, '..', 'blender');
  copy(path.join(here, 'hero.py'), path.join(here, '..', 'day', SCENE, 'scene.py'), ...['reb.py', 'kit.py', 'huey.py'].map((f) => path.join(kit, f)), path.join(tmp, 'model'), path.join(tmp, 'shots.json'), `${host}:${remote(work)}/`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
try {
  ssh(`cmd /c ""${exe}" -b --factory-startup --python-exit-code 1 --python "${work}\\hero.py" -- "${work}\\shots.json" "${work}\\out" > "${work}\\render.log" 2>&1"`);
} catch (err) {
  throw new Error(`Blender failed\n${remoteTail(`${work}\\render.log`)}`, { cause: err });
}
mkdirSync(out, { recursive: true });
copy(...shots.map((s) => `${host}:${remote(work)}/out/${s.name}.png`), `${out}/`);
