// Suggest camera views for the floor of a day room that no camera shows her
// on (seen.ts 'unseen'). The room is built on the Blender machine in records
// mode, and blender/search.py tries views from all round it against every
// solid surface. It prints each view it chose as a line for the scene, with
// how much of that floor it shows, and a few others nearly as good.
//
//   node tools/rebecca/day/camera-search.ts [--picks <n>] <slug>
//
// A view is only a suggestion: add it to scene.py after the room's cameras
// (the hints and covers in rooms.ts name cameras by index), render it with
// render.ts --preview, look at it, and measure it with seen.ts --renders.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exe, host, remote, remoteTail, root, ssh, stopRemote } from './blender-host.ts';
import { seenFloor, type Spot } from './seen.ts';
import { takeSlot } from './slots.ts';
import { CELL } from './walkable.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Targets this far apart: every third cell of seen.ts's grid. */
const STEP = CELL * 3;
const MAX_AIMS = 6;
const MIN_CLUSTER = 3;
const MINUTES = 20;

interface View {
  readonly eye: readonly [number, number, number];
  readonly look: readonly [number, number, number];
  readonly fov: number;
  readonly covers: number;
  readonly of: number;
}

interface Found {
  readonly targets: number;
  readonly unshown: number;
  readonly picks: readonly (View & { readonly others: readonly View[] })[];
}

/** Groups of targets touching each other (8 ways) on the STEP grid, largest first. */
function clusters(spots: readonly Spot[]): Spot[][] {
  const key = (s: { x: number; z: number }) => `${Math.round(s.x / STEP)},${Math.round(s.z / STEP)}`;
  const byKey = new Map(spots.map((s) => [key(s), s]));
  const seen = new Set<string>();
  const groups: Spot[][] = [];
  for (const start of spots) {
    if (seen.has(key(start))) continue;
    const group: Spot[] = [];
    const stack = [start];
    seen.add(key(start));
    while (stack.length) {
      const s = stack.pop()!;
      group.push(s);
      for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
        const n = byKey.get(`${Math.round(s.x / STEP) + dx},${Math.round(s.z / STEP) + dz}`);
        if (n && !seen.has(key(n))) {
          seen.add(key(n));
          stack.push(n);
        }
      }
    }
    groups.push(group);
  }
  return groups.sort((a, b) => b.length - a.length);
}

const centre = (group: readonly Spot[]): [number, number] => [
  Math.round(group.reduce((n, s) => n + s.x, 0) / group.length),
  Math.round(group.reduce((n, s) => n + s.z, 0) / group.length),
];

function job(slug: string, picks: number) {
  const seen = seenFloor(slug, undefined, STEP);
  const unseen = seen.spots.filter((s) => s.shown === 'unseen');
  const groups = clusters(unseen).filter((g) => g.length >= MIN_CLUSTER).slice(0, MAX_AIMS);
  const json = JSON.parse(readFileSync(path.join(here, slug, 'renders', 'room.json'), 'utf8')) as { bounds: unknown };
  return {
    targets: unseen.map((s) => [s.x, s.z]),
    aims: [...groups.map(centre), ...(groups.length > 1 ? [centre(groups.flat())] : [])],
    bounds: json.bounds,
    picks,
  };
}

function runSearch(slug: string, picks: number): Found {
  const work = `${root}\\${slug}-search`;
  const local = mkdtempSync(path.join(tmpdir(), `reb-search-${slug}-`));
  try {
    const spec = job(slug, picks);
    if (!spec.targets.length) return { targets: 0, unshown: 0, picks: [] };
    writeFileSync(path.join(local, 'job.json'), JSON.stringify(spec));
    ssh(`powershell -NoProfile -Command "New-Item -ItemType Directory -Force '${work}\\out' | Out-Null"`);
    const files = [path.join(here, slug, 'scene.py'), ...['reb.py', 'kit.py', 'search.py'].map((f) => path.join(here, '..', 'blender', f)), path.join(local, 'job.json')];
    execFileSync('scp', ['-q', '-o', 'BatchMode=yes', ...files, `${host}:${remote(work)}/`]);
    const slot = takeSlot(`${slug}-search`);
    try {
      const env = `set RE1_OUT=${work}\\out&& set RE1_RECORDS=1&& set RE1_SEARCH=${work}\\job.json&& set RE1_SEARCH_OUT=${work}\\found.json`;
      execFileSync('ssh', ['-o', 'BatchMode=yes', host, `cmd /c "${env}&& "${exe}" -b --factory-startup --python-exit-code 1 --python "${work}\\scene.py" --python "${work}\\search.py" > "${work}\\search.log" 2>&1"`], { stdio: 'ignore', timeout: MINUTES * 60_000 });
    } catch (err) {
      stopRemote(`${work}\\search.py`);
      throw new Error(`${slug}: the search failed\n${remoteTail(`${work}\\search.log`)}`, { cause: err });
    } finally {
      rmSync(slot, { recursive: true, force: true });
    }
    execFileSync('scp', ['-q', '-o', 'BatchMode=yes', `${host}:${remote(work)}/found.json`, path.join(local, 'found.json')]);
    return JSON.parse(readFileSync(path.join(local, 'found.json'), 'utf8')) as Found;
  } finally {
    rmSync(local, { recursive: true, force: true });
  }
}

const line = (v: View) =>
  `room.camera((${v.eye.join(', ')}), (${v.look.join(', ')}), ${v.fov}, "")  # shows her on ${v.covers} of ${v.of}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--picks');
  const picks = at >= 0 ? Number(args[at + 1]) : 3;
  const slug = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (!slug || !Number.isInteger(picks) || picks < 1) throw new Error('usage: camera-search.ts [--picks <n>] <slug>');
  const found = runSearch(slug, picks);
  console.log(`${slug}: ${found.targets} spots no camera shows her on, ${found.unshown} left after these views`);
  for (const [i, p] of found.picks.entries()) {
    console.log(`view ${i + 1}: ${line(p)}`);
    for (const o of p.others) console.log(`   or: ${line(o)}`);
  }
}
