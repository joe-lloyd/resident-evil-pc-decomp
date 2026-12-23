// The page a filmed run is watched on (htmlify): the cut film, then its rooms,
// goals and problems as buttons that seek it. Reads film.ts's chapters.json
// and align.json, and summary.json when there is one (a few lines about the
// run: result, build, when).
//
//   node tools/debugger/film-page.ts <film.ts --out folder> <page folder> [--speed 2] [--film film-2x.mp4]
//
// The page folder holds the cut film, and game.mp4 and dashboard.mp4 if the
// page should link them.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, page] = process.argv.slice(2);
if (!dir || !page) throw new Error('film-page.ts <film folder> <page folder> [--speed 2] [--film film-2x.mp4]');
const opt = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1]! : fallback;
};
const speed = Number(opt('--speed', '2'));
const film = opt('--film', 'film-2x.mp4');

interface Chapters {
  rooms: { t: number; room: string; slug: string }[];
  goals: { t: number; text: string }[];
  problems: { t: number; text: string }[];
}
const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as T;
const chapters = read<Chapters>('chapters.json');
const align = read<{ matched: number; events: number; median: number; by?: string }>('align.json');
const summary = existsSync(path.join(dir, 'summary.json')) ? read<Record<string, string>>('summary.json') : {};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Film seconds for a video (game) second. */
const at = (t: number) => Math.max(0, t / speed);
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const seek = (t: number, label = mmss(at(t))) => `<button data-t="${at(t).toFixed(2)}">${label}</button>`;
const row = (t: number, text: string, cls: string) => `<li class="${cls}">${seek(t)}<span>${esc(text)}</span></li>`;

const timeline = [
  ...chapters.rooms.map((r) => ({ t: r.t, text: `${r.slug || 'room'} (${r.room})`, cls: 'room' })),
  ...chapters.goals.map((g) => ({ t: g.t, text: g.text.replace(/^.*?\bgoal: /, ''), cls: 'goal' })),
]
  .filter((x) => x.t >= 0)
  .sort((a, b) => a.t - b.t);

/**
 * The problems, a job's retries on one row: its first try's time, then a
 * button for each try after. A "not done" sits where the try began.
 */
interface Problem { t: number; text: string; more: number[] }
const problems: Problem[] = [];
for (const p of chapters.problems.filter((x) => x.t >= 0)) {
  const job = /\bnot done: (\S+)/.exec(p.text)?.[1];
  const same = job && problems.find((q) => /\bnot done: (\S+)/.exec(q.text)?.[1] === job);
  if (same) same.more.push(p.t);
  else problems.push({ t: p.t, text: p.text.replace(/^\[\d+s\]\s*\S+ hp \S+ hurt \d+ rounds \d+ /, ''), more: [] });
}
const problemRow = (p: Problem) => {
  const tries = p.more.length ? ` <em>${p.more.length + 1} tries</em> ${p.more.map((t) => seek(t)).join('')}` : '';
  return `<li class="bad">${seek(p.t)}<span>${esc(p.text.replace(/ \(try \d+\).*$/, ''))}${tries}</span></li>`;
};

const lined =
  align.by === 'frames'
    ? 'by the game’s own frames, exactly'
    : align.by === 'clocks'
    ? 'by the two machines’ clocks, to a few tenths of a second'
    : `${align.matched} of ${align.events} camera switches on a cut in the video, median ${(align.median * 1000).toFixed(0)} ms`;

/** The two halves are there to link to, unless they were deleted once the film was cut. */
const raw = ['game.mp4', 'dashboard.mp4'].every((f) => existsSync(path.join(page, f)));

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rebecca · ${esc(summary.Title ?? 'Filmed run')}</title>
<style>
*{box-sizing:border-box}html{background:#0d1113;color:#f1f0eb;color-scheme:dark;font:16px/1.5 system-ui,sans-serif}
body{max-width:1500px;margin:auto;padding:clamp(14px,3vw,40px);background:#0d1113}
h1{font-size:clamp(24px,3vw,38px);line-height:1.15;letter-spacing:-.02em;margin:0 0 18px;font-weight:600}
h2{font-size:20px;margin:34px 0 10px;font-weight:600}
video{display:block;width:100%;background:#000;border-radius:6px;border:1px solid #293237}
p,li{color:#c3cccc}
.cols{display:grid;grid-template-columns:2fr 1fr;gap:28px}
@media (max-width:900px){.cols{grid-template-columns:1fr}}
ol{list-style:none;margin:0;padding:0;max-height:560px;overflow:auto;border:1px solid #293237;border-radius:6px;background:#11171a}
ol li{display:flex;gap:10px;align-items:baseline;padding:3px 10px;border-bottom:1px solid #1a2226;font-size:14px}
ol li.room span{color:#f1f0eb;font-weight:600}
ol li.goal span{color:#8fc0ff}
ol li.bad span{color:#ef8a87}
ol li em{color:#c3cccc;font-style:normal;margin:0 6px}
button{font:500 13px ui-monospace,Menlo,Consolas,monospace;color:#ddd;background:#13191c;border:1px solid #293237;padding:2px 7px;border-radius:4px;cursor:pointer;flex:none;margin-right:3px}
button:hover{background:#222e31}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:0}dt{color:#8a9a9a}dd{margin:0}
a{color:#8fc0ff}
</style>
<body>
<h1>${esc(summary.Title ?? 'Filmed run')}, game and dev tools</h1>
<video id="v" controls playsinline preload="metadata" src="${esc(film)}" aria-label="The run at ${speed}× game speed, with the debug dashboard and the harness beside it"></video>
<div class="cols">
<section>
<h2>Rooms and goals</h2>
<ol>${timeline.map((x) => row(x.t, x.text, x.cls)).join('')}</ol>
</section>
<section>
<h2>Problems the harness logged</h2>
${problems.length ? `<ol>${problems.map(problemRow).join('')}</ol>` : '<p>None.</p>'}
<h2>The run</h2>
<dl>
${Object.entries(summary)
  .filter(([k]) => k !== 'Title')
  .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
  .join('')}
<dt>Speed</dt><dd>${speed}× game speed</dd>
<dt>Lined up</dt><dd>${lined}; each game state at the time the game sent it</dd>
</dl>
${raw ? '<h2>Raw footage at game speed</h2>\n<p><a href="game.mp4">The game</a> and <a href="dashboard.mp4">the dashboard</a>, on the same clock.</p>' : ''}
</section>
</div>
<script>
const v = document.getElementById('v');
document.querySelectorAll('button[data-t]').forEach((b) => (b.onclick = () => { v.currentTime = +b.dataset.t; v.play(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
</script>
</body></html>
`;
writeFileSync(path.join(page, 'index.html'), html);
console.log(`${timeline.length} chapter rows, ${problems.length} problem rows`);
