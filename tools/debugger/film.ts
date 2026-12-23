// Turn a recorded harness run into raw footage for a side-by-side film: the
// dashboard (index.html) replayed from the run's trace (tools/harness/trace.ts)
// frame by frame on the recording's clock, with what the harness was doing
// under a black box the game's recording goes over (film.html). The trace and
// the video are lined up on the camera switches (align.ts).
//
//   cd <a folder with @playwright/test> && heavy browser node <repo>/tools/debugger/film.ts \
//     --trace run/trace.jsonl --video run/reb-day.mp4 --recorder-log run/reb-day.mp4.log \
//     --overlay /tmp/reb-film --out run/film [--fps 10] [--segments 3] [--host hasaki] \
//     [--from 600 --to 660 --preview] [--chapters-only]
//
// Writes into --out: align.json (the fit), dashboard.mp4 (1920x1080, as long
// as the video, the game's 960x720 box at the top left black) and
// chapters.json (rooms, goals and problems at video time). --from/--to draw
// only that stretch of video seconds; --preview also lays the game over it
// with ffmpeg, to check the two line up. ffmpeg runs on --host, from its
// folder --bin if it is not on the PATH there.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Key } from '../harness/link.ts';
import { handgunRounds, roomLabel, type GameState } from '../harness/state.ts';
import { dayRooms } from '../rebecca/day/rooms.ts';
import { fitCuts, type Fit } from './align.ts';
import { PROBLEM, records, scan, stateOf, type TraceRecord, type Scan } from './replay.ts';
import { loadRoomMap } from './rdt.ts';
import { changes, rebeccaItemNames, wire } from './server.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const need = (name: string) => opt(name) ?? (() => { throw new Error(`film.ts needs ${name}`); })();
const tracePath = path.resolve(need('--trace'));
const videoPath = path.resolve(need('--video'));
const out = path.resolve(need('--out'));
const overlay = need('--overlay');
const recorderLog = opt('--recorder-log');
const fps = Number(opt('--fps') ?? 10);
const segments = Number(opt('--segments') ?? 3);
const host = opt('--host') ?? 'hasaki';
const from = opt('--from') === undefined ? undefined : Number(opt('--from'));
const to = opt('--to') === undefined ? undefined : Number(opt('--to'));
const dataDirs = [path.join(overlay, 'REB'), ...(process.env.RE1_DATA ?? '/tmp/re1-pc').split(path.delimiter)];
mkdirSync(out, { recursive: true });

/** Where --host keeps its ffmpeg, if that is not on its PATH. */
const onHost = opt('--bin') ? `export PATH="${opt('--bin')}:$PATH"; ` : '';
const ssh = (command: string) => execFileSync('ssh', ['-o', 'BatchMode=yes', host, onHost + command], { encoding: 'utf8', maxBuffer: 1 << 28 });
const remote = `reb-film/${path.basename(out)}`;
const say = (what: string) => console.log(`[film ${new Date().toISOString().slice(11, 19)}] ${what}`);

// ---- line the trace up with the video -----------------------------------------

/**
 * The offset the clocks suggest: the recorder's start on the game machine's
 * clock (`clocked`, good to a few tenths of a second), or else when the run
 * asked for the recording.
 */
function prior(sc: Scan): { offset: number; clocked: boolean } {
  const clock = sc.clocks[0];
  const start = recorderLog ? /start: (\d+\.\d+)/.exec(readFileSync(recorderLog, 'utf8'))?.[1] : undefined;
  if (clock && start) {
    const ahead = clock.remote - (clock.before + clock.after) / 2;
    return { offset: (sc.m0 + ahead) / 1000 - Number(start), clocked: true };
  }
  return { offset: sc.recording === undefined ? 0 : (sc.m0 - sc.recording) / 1000 - 3, clocked: false };
}

say('reading the trace');
const sc = await scan(tracePath);
say(`${sc.switches.length} camera switches, ${sc.rooms.length} rooms, ${sc.problems.length} problem lines; copying the video to ${host}`);
ssh(`mkdir -p ${remote}`);
execFileSync('scp', ['-q', '-o', 'BatchMode=yes', videoPath, `${host}:${remote}/game.mp4`]);
const duration = Number(ssh(`ffprobe -v error -show_entries format=duration -of csv=p=0 ${remote}/game.mp4`).trim());
if (!sc.filmed) say(`video ${duration.toFixed(1)} s; finding its cuts`);
const cuts = sc.filmed ? [] : [...ssh(`ffmpeg -hide_banner -nostats -i ${remote}/game.mp4 -an -vf "select='gt(scene,0.1)',metadata=print:file=-" -f null - 2>/dev/null`).matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
const guess = prior(sc);
const fitted = sc.switches.length && cuts.length ? fitCuts(sc.switches, cuts, guess.offset) : undefined;
if (fitted) say(`fit: video = ${fitted.rate.toFixed(6)} x trace + ${fitted.offset.toFixed(3)} s (clocks said ${guess.offset.toFixed(3)}); ${fitted.matched} of ${fitted.events} switches on a cut, median ${(fitted.median * 1000).toFixed(0)} ms, 95% ${(fitted.p95 * 1000).toFixed(0)} ms`);
// Lined up: enough switches land on cuts, tightly, and where the clocks put them.
const good = fitted && fitted.matched >= Math.max(5, fitted.events * 0.3) && fitted.median <= 1 / 30 && (!guess.clocked || Math.abs(fitted.offset - guess.offset) < 0.5);
let fit: Fit;
let by: 'cuts' | 'clocks' | 'frames';
if (sc.filmed) {
  // The game wrote a picture a frame, and the trace's times are its frames.
  fit = { rate: 1, offset: 0, events: 0, matched: 0, median: 0, p95: 0 };
  by = 'frames';
  say(`video ${duration.toFixed(1)} s, filmed by the game: lined up by its frames`);
} else if (good) {
  fit = fitted;
  by = 'cuts';
} else if (guess.clocked && (!fitted || fitted.matched < 5)) {
  // A short run (a new game to her first room) may switch camera too seldom to fit on.
  fit = { rate: 1, offset: guess.offset, events: fitted?.events ?? 0, matched: 0, median: NaN, p95: NaN };
  by = 'clocks';
  say('too few camera switches to line up on: lined up by the clocks alone, to a few tenths of a second');
} else if (fitted && args.includes('--force')) {
  fit = fitted;
  by = 'cuts';
} else {
  if (fitted) writeFileSync(path.join(out, 'align.json'), `${JSON.stringify({ ...fitted, prior: guess.offset, cuts: cuts.length, duration }, null, 2)}\n`);
  throw new Error(`the trace does not line up with the video${fitted ? '; see align.json (--force draws it anyway)' : ': no camera switches to fit on, and no recorder log (--recorder-log) to go by'}`);
}
writeFileSync(path.join(out, 'align.json'), `${JSON.stringify({ ...fit, by, prior: guess.offset, cuts: cuts.length, duration, fps, m0: sc.m0 }, null, 2)}\n`);
const videoAt = (m: number) => fit.rate * ((m - sc.m0) / 1000) + fit.offset;
const traceAt = (t: number) => sc.m0 + ((t - fit.offset) / fit.rate) * 1000;

const slugOf = (s: Pick<GameState, 'stage' | 'room'>) => dayRooms.find((r) => r.stage === s.stage && r.room === s.room)?.slug ?? '';
const at = (t: number) => ({ t: Math.round(fit.rate * t * 1000 + fit.offset * 1000) / 1000 });
writeFileSync(
  path.join(out, 'chapters.json'),
  `${JSON.stringify(
    {
      rooms: sc.rooms.map((r) => ({ ...at(r.t), room: roomLabel(r), slug: slugOf(r) })),
      goals: sc.goals.map((g) => ({ ...at(g.t), text: g.text })),
      problems: sc.problems.map((p) => ({ ...at(p.t), text: p.text })),
    },
    null,
    2,
  )}\n`,
);

if (args.includes('--chapters-only')) process.exit(0);

// ---- the replay server ---------------------------------------------------------

// A film is of her day: --overlay is a REB build.
const names = rebeccaItemNames(here);
const STATIC: Record<string, string> = {
  '/': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
  '/icon.png': '../app/icon.png',
  '/film': 'film.html',
  '/film.js': 'film.js',
  '/film.css': 'film.css',
};
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const maps = new Map<string, { status: number; body: string }>();
const streams = new Set<http.ServerResponse>();
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/events') {
    // Opened once and left open: a reconnect would clear the page's log.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: ${JSON.stringify({ items: names, log: [], connected: true, keyboard: false })}\n\n`);
    streams.add(res);
    req.on('close', () => streams.delete(res));
    return;
  }
  if (url.pathname === '/room') {
    const key = url.search;
    if (!maps.has(key)) {
      const cf = url.searchParams.has('cf') ? Number(url.searchParams.get('cf')) : undefined;
      try {
        maps.set(key, { status: 200, body: JSON.stringify(loadRoomMap(dataDirs, Number(url.searchParams.get('stage')), Number(url.searchParams.get('room')), cf)) });
      } catch (err) {
        maps.set(key, { status: 404, body: JSON.stringify({ error: String(err) }) });
      }
    }
    const map = maps.get(key)!;
    res.writeHead(map.status, { 'Content-Type': 'application/json' }).end(map.body);
    return;
  }
  const file = STATIC[url.pathname];
  if (!file) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] }).end(readFileSync(path.join(here, 'public', file)));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

// ---- what goes on the page each frame -------------------------------------------

interface Item {
  state?: unknown;
  log?: { at: number; frame: number; level: string; text: string };
}
interface Panel {
  clock: string;
  where: string;
  frame: string;
  /** Her health, the damage god mode gave back and her rounds, from the latest state. */
  status: string;
  goal: string;
  /** Keys held down, and keys tapped since the last frame drawn: a tap can start and end between two. */
  keys: string[];
  taps: string[];
  said: [string, string][];
  /** The game is drawing what blocks her (test mode's `overlay`): show what the colours mean. */
  overlay: boolean;
}
const KEY_NAMES = new Map<number, string>(Object.entries(Key).map(([name, vk]) => [vk, name]));
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Follows the trace record by record: the dashboard's state and log, and the harness panel. */
class Feeder {
  private prev: GameState | undefined;
  private where = '';
  private frame = 0;
  private status = '';
  private goal = '';
  private overlay = false;
  private readonly held = new Set<string>();
  private readonly taps = new Map<string, number>();
  private readonly tapped = new Set<string>();
  private readonly said: [string, string][] = [];

  take(r: TraceRecord, items: Item[]): void {
    const at = videoAt(r.m) * 1000;
    const s = stateOf(r);
    if (s) {
      if (this.prev) for (const c of changes(this.prev, s, names)) items.push({ log: { at, frame: s.frame, ...c } });
      items.push({ state: wire(s) });
      this.prev = s;
      this.frame = s.frame;
      this.where = `${roomLabel(s)} ${slugOf(s)}`;
      this.status = `hp ${s.player.hp}/${s.player.maxHp}   hurt ${s.hurt}   rounds ${handgunRounds(s)}`;
    } else if (r.game && /"t":"ack"/.test(r.game) && /"ok":0/.test(r.game)) {
      items.push({ log: { at, frame: this.frame, level: 'error', text: `game rejected command: ${/"cmd":"([^"]*)"/.exec(r.game)?.[1]}` } });
    }
    if (r.say) {
      for (const line of r.say.split('\n')) {
        const text = line.trim();
        if (!text) continue;
        const cls = PROBLEM.test(text) ? 'bad' : /\bgoal: /.test(text) ? 'goal' : /\bdone: /.test(text) ? 'done' : '';
        // The goal line also gives her health and room as they were when it was set: the status has them live.
        if (cls === 'goal') this.goal = text.replace(/^.*?\bgoal: /, '');
        this.said.push([cls, text]);
      }
      if (this.said.length > 40) this.said.splice(0, this.said.length - 40);
    }
    if (r.sent) {
      const [cmd, vk, frames] = r.sent.split(/\s+/);
      const key = KEY_NAMES.get(Number(vk));
      if (cmd === 'tap' && key) {
        this.taps.set(key, r.m + (Number(frames ?? 2) * 1000) / 30);
        this.tapped.add(key);
      }
      else if (cmd === 'down' && key) this.held.add(key);
      else if (cmd === 'up' && key) this.held.delete(key);
      else if (cmd === 'release') {
        this.held.clear();
        this.taps.clear();
        this.tapped.clear();
      } else {
        if (cmd === 'overlay') this.overlay = vk !== '0';
        this.said.push(['cmd', `> ${r.sent}`]);
      }
    }
  }

  /** The panel for a frame drawn at video second `t`, trace time `m`; it shows each tap made since the last at least once. */
  panel(t: number, m: number): Panel {
    const taps = new Set(this.tapped);
    for (const [k, until] of this.taps) if (until > m) taps.add(k);
    this.tapped.clear();
    for (const k of this.held) taps.delete(k);
    return {
      clock: `run ${mmss(t)}`,
      where: this.where,
      frame: `frame ${this.frame}`,
      status: this.status,
      goal: this.goal,
      keys: [...this.held].sort(),
      taps: [...taps].sort(),
      said: this.said.slice(-14),
      overlay: this.overlay,
    };
  }
}

// ---- draw ------------------------------------------------------------------------

const require = createRequire(path.join(process.cwd(), 'film.cjs'));
const { chromium } = require('playwright') as typeof import('playwright');
const browser = await chromium.launch();

const total = Math.ceil(duration * fps);
const k0 = from === undefined ? 0 : Math.floor(from * fps);
const k1 = to === undefined ? total : Math.min(total, Math.ceil(to * fps));
const parts = from === undefined && to === undefined ? segments : 1;
const ranges = Array.from({ length: parts }, (_, i) => [k0 + Math.floor(((k1 - k0) * i) / parts), k0 + Math.floor(((k1 - k0) * (i + 1)) / parts)] as const);
const encode = (file: string) =>
  spawn('ssh', ['-o', 'BatchMode=yes', host, `${onHost}ffmpeg -y -hide_banner -loglevel error -f image2pipe -c:v mjpeg -framerate ${fps} -i - -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -r ${fps} ${remote}/${file}`], { stdio: ['pipe', 'inherit', 'inherit'] });

async function draw(index: number, a: number, b: number): Promise<string> {
  const file = `dash-${index}.mp4`;
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'UTC', locale: 'en-GB' });
  const page = await context.newPage();
  await page.goto(`${base}film`);
  await page.evaluate(() => (window as any).ready());
  const feed = (batch: { items: Item[]; panel?: Panel }) => page.evaluate((x) => (window as any).feed(x), batch);
  const feeder = new Feeder();
  const trace = records(tracePath, sc.when)[Symbol.asyncIterator]();
  let next = (await trace.next()).value as TraceRecord | undefined;
  /** Everything up to trace time `m`, in chunks small enough to send. */
  async function* upTo(m: number): AsyncGenerator<Item[]> {
    let items: Item[] = [];
    while (next && next.m <= m) {
      feeder.take(next, items);
      next = (await trace.next()).value as TraceRecord | undefined;
      if (items.length >= 600) {
        yield items;
        items = [];
      }
    }
    if (items.length) yield items;
  }
  for await (const items of upTo(traceAt((a - 0.5) / fps))) await feed({ items });
  // The keys tapped while fast-forwarding are not this part's to show.
  feeder.panel(a / fps, traceAt((a - 0.5) / fps));
  const encoder = encode(file);
  const done = once(encoder, 'exit');
  let last: Buffer | undefined;
  let lastPanel = '';
  const started = Date.now();
  for (let k = a; k < b; k++) {
    const t = k / fps;
    const items: Item[] = [];
    for await (const chunk of upTo(traceAt(t))) items.push(...chunk);
    const panel = feeder.panel(t, traceAt(t));
    const key = JSON.stringify(panel);
    if (items.length || key !== lastPanel || !last) {
      await feed({ items, panel });
      last = await page.screenshot({ type: 'jpeg', quality: 85 });
      lastPanel = key;
    }
    if (!encoder.stdin.write(last)) await once(encoder.stdin, 'drain');
    if ((k - a) % 600 === 599) say(`part ${index}: ${k - a + 1} of ${b - a} frames, ${(((k - a + 1) / (Date.now() - started)) * 1000).toFixed(1)} a second`);
  }
  encoder.stdin.end();
  const [code] = await done;
  if (code !== 0) throw new Error(`encoding ${file} failed`);
  await context.close();
  return file;
}

say(`drawing frames ${k0} to ${k1} at ${fps} a second in ${ranges.length} part(s)`);
const files = await Promise.all(ranges.map(([a, b], i) => draw(i, a, b)));
await browser.close();
server.close();
for (const s of streams) s.end();

const name = from === undefined && to === undefined ? 'dashboard.mp4' : `dashboard-${from ?? 0}-${to ?? 'end'}.mp4`;
ssh(`cd ${remote} && printf "file '%s'\\n" ${files.join(' ')} > parts.txt && ffmpeg -y -hide_banner -loglevel error -f concat -safe 0 -i parts.txt -c copy -movflags +faststart ${name} && rm ${files.join(' ')} parts.txt`);
execFileSync('scp', ['-q', '-o', 'BatchMode=yes', `${host}:${remote}/${name}`, path.join(out, name)]);
say(`wrote ${path.join(out, name)}`);
if (args.includes('--preview')) {
  const start = k0 / fps;
  const length = (k1 - k0) / fps;
  const preview = name.replace('dashboard', 'preview');
  ssh(`cd ${remote} && ffmpeg -y -hide_banner -loglevel error -i ${name} -ss ${start} -t ${length} -i game.mp4 -filter_complex "[0:v]fps=30[d];[1:v]scale=960:720:flags=neighbor[g];[d][g]overlay=0:0:shortest=1" -c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p -movflags +faststart ${preview}`);
  execFileSync('scp', ['-q', '-o', 'BatchMode=yes', `${host}:${remote}/${preview}`, path.join(out, preview)]);
  say(`wrote ${path.join(out, preview)}`);
}
