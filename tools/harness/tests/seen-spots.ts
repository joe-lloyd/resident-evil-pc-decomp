// Rebecca where each camera should show her, in the game: for each camera of
// each room named, stand her on floor seen.ts says that camera shows her well
// on, facing it, and check the camera the game cut to shows her there too.
// Saves a picture of each spot, so a page shows her in every view.
//
//   OVERLAY=<REB build folder> node tools/harness/tests/seen-spots.ts <out dir> [--spots <n>] [slug ...]
//
// Spots are chosen far apart inside the camera's own trigger quads, <n> per
// camera (default 2): she is placed, not walked, and in the gap round a
// trigger the engine keeps whichever camera was on screen before. None stands
// in a way out she walks through, which would take her from the room. A spot
// fails when the game's camera is not one the room's switch zones can leave
// on screen there, or shows her worse than floors.ts's LOST. Writes
// <out dir>/<slug>-cam<N>-<k>.png and index.html. Needs the engine and the
// overlay deployed (RE1_LAB_GAME_DIR); exits 1 if any spot fails.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from '../lab.ts';
import { settle } from '../flows.ts';
import { snapshot } from '../snapshot.ts';
import { Bank } from '../state.ts';
import { specZones } from '../../rebecca/day/cuts.ts';
import { badness, cameraDepths, LOST, type FloorScene } from '../../rebecca/day/floors.ts';
import { inQuad } from '../../rebecca/day/quads.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { seenFloor, type Spot } from '../../rebecca/day/seen.ts';
import { inside, opens, read } from './floor.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const dayDir = path.join(here, '..', '..', 'rebecca', 'day');
const args = process.argv.slice(2);
const out = args.shift() ?? '/tmp/rebecca-seen-spots';
const at = args.indexOf('--spots');
const perCamera = at >= 0 ? Number(args[at + 1]) : 2;
const only = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
mkdirSync(out, { recursive: true });

/** `n` spots from `spots`, each as far as it can be from the ones before (the first nearest the middle). */
function spread(spots: readonly Spot[], n: number): Spot[] {
  if (!spots.length) return [];
  const mx = spots.reduce((s, p) => s + p.x, 0) / spots.length;
  const mz = spots.reduce((s, p) => s + p.z, 0) / spots.length;
  const chosen = [spots.reduce((a, p) => (Math.hypot(p.x - mx, p.z - mz) < Math.hypot(a.x - mx, a.z - mz) ? p : a))];
  while (chosen.length < Math.min(n, spots.length)) {
    const far = (p: Spot) => Math.min(...chosen.map((c) => Math.hypot(p.x - c.x, p.z - c.z)));
    chosen.push(spots.reduce((a, p) => (far(p) > far(a) ? p : a)));
  }
  return chosen;
}

interface Shot {
  readonly slug: string;
  readonly camera: number;
  readonly file: string;
  readonly note: string;
  readonly ok: boolean;
}

const shots: Shot[] = [];
const session = await open(Number(process.env.PORT ?? 7811), `--mode REB --boot rebecca:${dayRooms[0]!.stage}:${dayRooms[0]!.room}`);
const link = session.link;
try {
  await link.waitFor((s) => s.play, 'gameplay', 180_000);
  await link.god(true);
  // A bite holds the camera where it is.
  for (let f = 186; f <= 254; f++) await link.setFlag(Bank.enemies, f, true);
  await settle(link);
  for (const spec of dayRooms.filter((r) => !only.length || only.includes(r.slug))) {
    const renders = path.join(dayDir, spec.slug, 'renders');
    const json = JSON.parse(readFileSync(path.join(renders, 'room.json'), 'utf8')) as FloorScene & { voids?: FloorScene['walls'] };
    const scene: FloorScene = { ...json, walls: [...json.walls, ...(json.voids ?? [])] };
    const zall = cameraDepths(renders, scene.cameras, 'zall');
    const zones = specZones(spec, scene, renders);
    const seen = seenFloor(spec.slug);
    const waysOut = (read(spec.slug)?.doors ?? []).filter((d) => !opens(spec.slug, d.zone)).map((d) => d.zone);
    await link.room(spec.stage, spec.room);
    await settle(link);
    for (const [c, cam] of scene.cameras.entries()) {
      const mine = seen.spots.filter((s) => s.shown === 'well' && s.camera === c && zones.zones[c]!.some((q) => inQuad(q, s.x, s.z)) && !waysOut.some((z) => inside(z, s.x, s.z)));
      for (const [k, p] of spread(mine, perCamera).entries()) {
        const angle = Math.round(((Math.atan2(-(cam.from[2] - p.z), cam.from[0] - p.x) / (2 * Math.PI)) * 4096 + 4096) % 4096);
        await link.place(Math.round(p.x), Math.round(p.z), angle);
        const s = await link.frames(25);
        const shown = badness(scene, s.camera, p.x, p.z, zall[s.camera]);
        const ok = zones.holds(s.camera, p.x, p.z) && shown <= LOST;
        const name = `${spec.slug}-cam${c}-${k + 1}`;
        await snapshot(link, out, name);
        const note = `at (${Math.round(p.x)}, ${Math.round(p.z)}): the game shows camera ${s.camera}, badness ${shown.toFixed(1)}`;
        shots.push({ slug: spec.slug, camera: c, file: `${name}.png`, note, ok });
        console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name} ${note}`);
      }
    }
  }
} finally {
  session.end();
}
const failed = shots.filter((s) => !s.ok);
writeFileSync(
  path.join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>Rebecca in every view</title>
<style>:root{color-scheme:dark}body{background:#121110;color:#ddd6c8;font:15px/1.5 system-ui,sans-serif;max-width:1400px;margin:2em auto;padding:0 1em}
.grid{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0;width:400px}img{width:400px;image-rendering:pixelated}figcaption{color:#8b8478;font-size:.85em}.fail figcaption{color:#e08a6a}</style>
<h1>Rebecca in every view</h1>
<p>${shots.length} spots, ${failed.length} failed.</p>
<div class="grid">${shots.map((s) => `<figure class="${s.ok ? 'ok' : 'fail'}"><img src="${s.file}" alt=""><figcaption>${s.slug} camera ${s.camera} ${s.note}</figcaption></figure>`).join('')}</div>`,
);
console.log(`${path.join(out, 'index.html')}: ${shots.length} spots, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
