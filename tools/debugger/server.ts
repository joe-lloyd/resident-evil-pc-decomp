// The debug dashboard's server: one test-mode connection to the game
// (tools/harness/link.ts), fanned out to any open page as server-sent events.
// It runs under Node or Bun with no dependencies, from run.ts or inside the
// Electrobun shell in app/.
//
// PORT        the game's test port (default 7811)
// HTTP_PORT   the dashboard's port (default 7900)
// RE1_DATA    folders with Stage1..Stage7 room files, overlay first, split by
//             the platform's path separator (default /tmp/re1-pc)
// RE1_EXE     a local residentevil.exe to start, like --exe (the Electrobun app takes no arguments)
// RE1_ARGS    extra game arguments for --launch / --exe, e.g. "--boot rebecca"
// RELAY_PORT  pass the game's port through on this one, so a test script can
//             drive the game while the page watches (lab.ts RE1_LAB_RELAY)
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { GameLink, Key } from '../harness/link.ts';
import { Bank, flag, messageOnScreen, roomLabel, screen, type GameState } from '../harness/state.ts';
import { loadRoomMap } from './rdt.ts';
import { loadScene, patchMasks } from './scene.ts';
import { Capturer, type CaptureOptions } from './capture.ts';

export interface Options {
  capture?: CaptureOptions;
  outputDir?: string;
  gamePort: number;
  httpPort: number;
  dataDirs: string[];
  /** This folder: the page files and the repo's Types.h are found from it. */
  root: string;
  start?: { kind: 'lab' } | { kind: 'exe'; exe: string };
  gameArgs: string;
  relayPort?: number;
}

type Level = 'info' | 'warn' | 'error';
interface LogEntry {
  at: number;
  frame: number;
  level: Level;
  text: string;
}

/** ITEM_* names from src/game/Types.h, so the page shows names, not ids. */
function itemNames(root: string): Record<number, string> {
  const names: Record<number, string> = {};
  const header = readFileSync(path.join(root, '../../src/game/Types.h'), 'utf8');
  for (const m of header.matchAll(/^#define ITEM_(\w+)\s+0x([0-9A-Fa-f]+)/gm)) {
    names[parseInt(m[2], 16)] ??= m[1].toLowerCase().replace(/_/g, ' ');
  }
  return names;
}

const KEY_NAMES = new Map<number, string>(Object.entries(Key).map(([name, vk]) => [vk, name]));
const BANK_NAMES = new Map<number, string>(Object.entries(Bank).map(([name, i]) => [i, name]));
/** The message and main-state banks change every few frames; a log of them would drown the rest. */
const QUIET_BANKS = new Set<number>([Bank.mainState, Bank.message]);

/** A script's command with its key codes named: `tap 67 3` reads `tap action 3`. */
function describeCommand(line: string): string {
  const [cmd, vk, ...rest] = line.split(/\s+/);
  const name = /^(tap|down|up)$/.test(cmd) ? KEY_NAMES.get(Number(vk)) : undefined;
  return name ? [cmd, name, ...rest].join(' ') : line;
}

/** The flags that differ between two states, as "bank:index on|off". */
function flagChanges(a: GameState, b: GameState): string[] {
  const out: string[] = [];
  b.banks.forEach((bytes, bank) => {
    if (QUIET_BANKS.has(bank) || !a.banks[bank]) return;
    for (let i = 0; i < bytes.length * 8; i++) {
      const on = flag(b, bank, i);
      if (on !== flag(a, bank, i)) out.push(`${BANK_NAMES.get(bank) ?? bank}:${i} ${on ? 'on' : 'off'}`);
    }
  });
  return out;
}

/** What a tester wants to see between two states: rooms, cuts, damage, messages, items, flags. */
export function changes(a: GameState, b: GameState, names: Record<number, string>): { level: Level; text: string }[] {
  const out: { level: Level; text: string }[] = [];
  const note = (level: Level, text: string) => out.push({ level, text });
  const sameRoom = a.stage === b.stage && a.room === b.room;
  if (!sameRoom) note('info', `room ${roomLabel(a)} -> ${roomLabel(b)}`);
  else if (a.camera !== b.camera) note('info', `camera ${a.camera} -> ${b.camera}`);
  if (screen(a) !== screen(b)) note('info', `screen ${screen(a)} -> ${screen(b)}`);
  if (messageOnScreen(b) && (!messageOnScreen(a) || a.messageId !== b.messageId)) note('info', `message ${b.messageId}`);
  // A boot or room load rewrites her health outside gameplay; only a drop in play is a hit.
  if (sameRoom && a.play && b.play && b.player.hp < a.player.hp) note('warn', `player hit: hp ${a.player.hp} -> ${b.player.hp}`);
  const had = new Set(a.items.map((it) => it.id));
  const has = new Set(b.items.map((it) => it.id));
  for (const id of has) if (id && !had.has(id)) note('info', `bag: got ${names[id] ?? id}`);
  for (const id of had) if (id && !has.has(id)) note('info', `bag: lost ${names[id] ?? id}`);
  // A new game or a load writes whole banks: one line, not hundreds.
  const flags = flagChanges(a, b);
  if (flags.length > 16) note('info', `flags: ${flags.length} changed at once`);
  else for (const change of flags) note('info', `flag ${change}`);
  // A room load writes every enemy's health; only a drop in play is damage.
  if (!sameRoom || !a.play || !b.play) return out;
  b.enemies.forEach((e, i) => {
    const was = a.enemies[i];
    if (!was || was.type !== e.type || was.hp <= 0) return;
    if (e.hp < was.hp)
      note('info', `enemy ${i} (type ${e.type.toString(16)}) hp ${was.hp} -> ${e.hp}${e.hp <= 0 ? ', down' : ''}`);
  });
  return out;
}

/** The parsed state as plain JSON: the flag banks go out as hex. */
function wire(s: GameState) {
  return { ...s, banks: s.banks.map((b) => Buffer.from(b).toString('hex')), screen: screen(s), label: roomLabel(s) };
}

/** Validate at the HTTP boundary; selection tokens must belong to this camera. */
export function overlayCommand(request: Record<string, unknown>, view?: number): string {
  const { layers, opacity, colors, mask, action } = request;
  const integer = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
  if (
    !integer(layers, 0, 63) ||
    !integer(opacity, 0, 80) ||
    !integer(colors, 0, 2) ||
    !integer(mask, -1, 127) ||
    !integer(action, -1, 31)
  )
    throw new Error('Invalid overlay settings');
  if ((Number(mask) >= 0 || Number(action) >= 0) && (view === undefined || request.view !== view))
    throw new Error('Camera changed; select a current part.');
  return `overlay ${layers} ${opacity} ${colors} ${view ?? 0} ${mask} ${action}`;
}

const STATIC: Record<string, string> = {
  '/': 'index.html',
  '/app.js': 'app.js',
  '/visual.js': 'visual.js',
  '/geometry.js': 'geometry.js',
  '/collision.js': 'collision.js',
  '/tutorial.js': 'tutorial.js',
  '/style.css': 'style.css',
  '/icon.png': '../app/icon.png',
};
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

export async function start(o: Options): Promise<{ url: string; close: () => void }> {
  const clients = new Set<http.ServerResponse>();
  const log: LogEntry[] = [];
  const names = itemNames(o.root);
  let link: GameLink | undefined;
  let latest: GameState | undefined;
  let sessionId = randomUUID();
  const sessionWire = (state: GameState) => ({ ...wire(state), session: sessionId });
  let stopped = false;
  const capturer = o.capture && new Capturer(o.capture);
  type CapturedFrame = {
    frame: number;
    state: ReturnType<typeof sessionWire>;
    png: string;
    at: number;
    id: string;
    synchronized: boolean;
  };
  let capturePending: Promise<CapturedFrame> | undefined;
  let editPending = false;
  let stateTimer: ReturnType<typeof setTimeout> | undefined;
  const frames = new Map<string, CapturedFrame>();
  const output = o.outputDir ?? path.join(tmpdir(), 're1-debugger');
  const json = (res: http.ServerResponse, code: number, value: unknown) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
  };
  const body = async (req: http.IncomingMessage) => {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 3_000_000) throw new Error('request too large');
    }
    return JSON.parse(text);
  };
  /** The script on the relay port, if one is connected. Like the game, the newest client wins. */
  let script: net.Socket | undefined;

  function send(event: string, data: unknown): void {
    const chunk = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(chunk);
  }

  function note(level: Level, text: string): void {
    const entry = { at: Date.now(), frame: latest?.frame ?? 0, level, text };
    log.push(entry);
    if (log.length > 1000) log.splice(0, 500);
    send('log', entry);
  }

  function attach(l: GameLink): void {
    link = l;
    sessionId = randomUUID();
    l.lines.add((line) => script?.write(`${line}\n`));
    let bad = 0;
    l.listeners.add((r) => {
      if (r.t === 'state') {
        if (latest) for (const c of changes(latest, r.state, names)) note(c.level, c.text);
        latest = r.state;
        // Logs and relay still see every frame. The UI only needs the latest
        // snapshot at 10 Hz; serializing the full inspector at 30 Hz adds load.
        if (!stateTimer)
          stateTimer = setTimeout(() => {
            stateTimer = undefined;
            if (latest) send('state', sessionWire(latest));
          }, 100);
      } else if (r.t === 'ack' && !r.ok) {
        note('error', `game rejected command: ${r.cmd}`);
      }
      // GameLink keeps lines it could not parse; surface the new ones.
      while (bad < l.badLines.length) note('error', `bad line from game: ${l.badLines[bad++]}`);
    });
  }

  async function connectLoop(): Promise<void> {
    while (!stopped) {
      send('link', { connected: false });
      const l = await GameLink.connect(o.gamePort, '127.0.0.1', Number.MAX_SAFE_INTEGER);
      if (stopped) {
        l.close();
        return;
      }
      attach(l);
      l.raw('inspect 1');
      note('info', `connected to the game on port ${o.gamePort}`);
      send('link', { connected: true });
      // Test mode ignores the real keyboard; the dashboard is for playing along.
      // A relay is for a script, which plays alone.
      if (!o.relayPort) l.keyboard(true).catch((err) => note('warn', `keyboard 1 failed: ${String(err)}`));
      // The game sends a new client a state line straight away (TestMode_Tick), and the listener takes it.
      await l.closed;
      link = undefined;
      script?.destroy();
      note('error', `game connection closed at frame ${latest?.frame ?? '?'}`);
      // The next game is a new run: comparing its first state with this one's last logs a jump that never happened.
      latest = undefined;
      send('link', { connected: false });
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      res.setHeader('Cache-Control', 'no-store');
      if (url.pathname === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write(
          `event: hello\ndata: ${JSON.stringify({ items: names, log, connected: !!link, capture: !!o.capture, keyboard: !o.relayPort, state: latest && sessionWire(latest) })}\n\n`,
        );
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (url.pathname === '/room') {
        const stage = Number(url.searchParams.get('stage'));
        const room = Number(url.searchParams.get('room'));
        const cf = url.searchParams.has('cf') ? Number(url.searchParams.get('cf')) : undefined;
        try {
          const map = loadRoomMap(o.dataDirs, stage, room, cf, Number(url.searchParams.get('variant') ?? 0));
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(map));
        } catch (err) {
          res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: String(err) }));
        }
        return;
      }
      if (url.pathname === '/scene') {
        try {
          json(
            res,
            200,
            loadScene(
              o.dataDirs,
              Number(url.searchParams.get('stage')),
              Number(url.searchParams.get('room')),
              Number(url.searchParams.get('camera')),
              Number(url.searchParams.get('variant') ?? 0),
            ),
          );
        } catch (err) {
          json(res, 404, { error: String(err) });
        }
        return;
      }
      if (url.pathname === '/frame') {
        if (!link || !o.capture) {
          json(res, 409, {
            error: link ? 'Set RE1_CAPTURE=lab for an SSH game, or =local on the game machine.' : 'No game connected',
          });
          return;
        }
        if (!capturePending) {
          const currentLink = link;
          capturePending = capturer!
            .capture(currentLink)
            .then((f) => {
              if (link !== currentLink) throw new Error('game reconnected during capture');
              const frame = { ...f, state: sessionWire(f.state), id: randomUUID(), synchronized: f.state.frame === f.frame };
              frames.set(frame.id, frame);
              while (frames.size > 20) frames.delete(frames.keys().next().value!);
              return frame;
            })
            .finally(() => {
              capturePending = undefined;
            });
        }
        try {
          json(res, 200, await capturePending);
        } catch (err) {
          json(res, 503, { error: String(err) });
        }
        return;
      }
      if (url.pathname === '/overlay' && req.method === 'POST') {
        const request = await body(req);
        if (!link || request.session !== sessionId || latest?.overlay?.version !== 1) {
          json(res, 409, { error: 'Game overlays require the current inspector build and connection.' });
          return;
        }
        let command: string;
        try {
          command = overlayCommand(request, latest.visual?.view);
        } catch (err) {
          json(res, 400, { error: String(err) });
          return;
        }
        const current = link;
        try {
          await current.inspectorCommand(command, 'overlay');
          if (link !== current) throw new Error('Game reconnected during overlay change');
          json(res, 200, { ok: true });
        } catch (err) {
          json(res, 409, { error: String(err) });
        }
        return;
      }
      if (url.pathname === '/mask' && req.method === 'POST') {
        const edit = await body(req);
        if (!link || edit.session !== sessionId || !latest?.visual || edit.view !== latest.visual.view || !latest.play) {
          json(res, 409, { error: 'Camera changed or game unavailable; capture the current view.' });
          return;
        }
        if (editPending) {
          json(res, 409, { error: 'Another mask edit is pending.' });
          return;
        }
        editPending = true;
        try {
          if (edit.reset === true) {
            await link.inspectorCommand(`mask-reset ${edit.view}`, 'mask-reset');
          } else {
            if (
              !Number.isInteger(edit.slot) ||
              !latest.visual.masks.some((m) => m[0] === edit.slot) ||
              ![0, 1].includes(edit.active) ||
              !Number.isInteger(edit.depth) ||
              edit.depth < 0 ||
              edit.depth > 65535
            ) {
              json(res, 400, { error: 'Invalid mask edit' });
              return;
            }
            await link.inspectorCommand(`mask-edit ${edit.view} ${edit.slot} ${edit.active} ${edit.depth}`, 'mask-edit');
          }
          json(res, 200, { ok: true });
        } finally {
          editPending = false;
        }
        return;
      }
      if (url.pathname === '/export-mask' && req.method === 'POST') {
        const request = await body(req);
        const frame = frames.get(request.captureId);
        if (!frame?.state.visual || !frame.synchronized) {
          json(res, 409, { error: 'Capture a synchronized frame first.' });
          return;
        }
        const st = frame.state;
        const scene = loadScene(o.dataDirs, st.visual.fileStage ?? st.stage, st.room, st.camera, st.visual.variant ?? 0);
        const source = readFileSync(scene.file);
        const edits = st.visual.masks
          .filter((m: number[]) => m[11])
          .map((m: number[]) => ({ slot: m[0], active: m[1], depth: m[9] }));
        if (!edits.length) {
          json(res, 409, { error: 'No mask edits in this capture.' });
          return;
        }
        if (
          scene.masks.length !== st.visual.masks.length ||
          scene.masks.some((m, i) => {
            const live = st.visual.masks[i];
            return (
              m.u !== live[5] ||
              m.v !== live[6] ||
              m.group !== live[2] ||
              m.x !== live[3] ||
              m.y !== live[4] ||
              m.w !== live[7] ||
              m.h !== live[8]
            );
          })
        ) {
          json(res, 409, { error: 'Local RDT does not match the running game. Check RE1_DATA.' });
          return;
        }
        const patched = patchMasks(source, st.camera, edits);
        const dir = path.join(
          output,
          'mask-exports',
          randomUUID(),
          `Stage${((st.visual.fileStage ?? st.stage) + 1).toString(16).toUpperCase()}`,
        );
        mkdirSync(dir, { recursive: true });
        const file = path.join(dir, path.basename(scene.file));
        writeFileSync(file, patched);
        writeFileSync(
          file + '.json',
          JSON.stringify(
            {
              source: scene.file,
              sha256: createHash('sha256').update(source).digest('hex'),
              frame: st.frame,
              stage: st.stage,
              room: st.room,
              camera: st.camera,
              edits,
            },
            null,
            2,
          ),
        );
        json(res, 200, { file, bytes: patched.length, edits: edits.length });
        return;
      }
      if (url.pathname === '/feedback' && req.method === 'POST') {
        const request = await body(req);
        const frame = frames.get(request.captureId);
        if (!frame) {
          json(res, 409, { error: 'Frame expired; capture it again.' });
          return;
        }
        if (typeof request.note !== 'string' || !request.note.trim()) {
          json(res, 400, { error: 'Add a short note.' });
          return;
        }
        const dir = path.join(output, 'feedback', `${new Date().toISOString().replace(/[:.]/g, '-')}-${frame.id.slice(0, 8)}`);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'screen.png'), Buffer.from(frame.png, 'base64'));
        if (typeof request.annotated === 'string' && /^[A-Za-z0-9+/=]+$/.test(request.annotated))
          writeFileSync(path.join(dir, 'annotated.png'), Buffer.from(request.annotated, 'base64'));
        writeFileSync(
          path.join(dir, 'note.json'),
          JSON.stringify(
            {
              note: request.note.slice(0, 10000),
              selection: request.selection,
              overlays: request.overlays,
              capturedAt: frame.at,
              synchronized: frame.synchronized,
              state: frame.state,
            },
            null,
            2,
          ),
        );
        note('info', `feedback saved: ${dir}`);
        json(res, 200, { dir });
        return;
      }
      if (url.pathname === '/cmd' && req.method === 'POST') {
        let body = '';
        req.setEncoding('utf8');
        req.on('data', (c: string) => (body += c));
        req.on('end', () => {
          const line = body.trim();
          if (!link || !line || line.includes('\n')) {
            res.writeHead(409).end(link ? 'one command per request' : 'no game connected');
            return;
          }
          link.raw(line);
          note('info', `> ${line}`);
          res.writeHead(204).end();
        });
        return;
      }
      const file = STATIC[url.pathname];
      if (!file) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] });
      res.end(readFileSync(path.join(o.root, 'public', file)));
    } catch (err) {
      if (!res.headersSent) json(res, 400, { error: String(err) });
      else res.end();
    }
  });

  await new Promise<void>((resolve) => server.listen(o.httpPort, '127.0.0.1', resolve));

  const relay = net.createServer((socket) => {
    // No game yet: close, and the script's GameLink.connect tries again.
    if (!link) return socket.destroy();
    script?.destroy();
    script = socket;
    note('info', `script connected on relay port ${o.relayPort}`);
    socket.setEncoding('utf8');
    let buffer = '';
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line || !link) continue;
        link.raw(line);
        // Its polling would bury the log; the rest is what it did.
        if (!/^(ping|state)\b/.test(line)) note('info', `script> ${describeCommand(line)}`);
      }
    });
    socket.on('error', () => undefined);
    socket.on('close', () => {
      if (script !== socket) return;
      script = undefined;
      note('info', 'script disconnected');
    });
  });
  if (o.relayPort) relay.listen(o.relayPort, '127.0.0.1');

  let stopGame = () => {};
  if (o.start?.kind === 'lab') {
    const lab = await import('../harness/lab.ts');
    lab.stop(o.gamePort);
    lab.launch(o.gamePort, o.gameArgs);
    const ssh = lab.tunnel(o.gamePort);
    stopGame = () => {
      ssh.kill();
      lab.stop(o.gamePort);
    };
  } else if (o.start?.kind === 'exe') {
    const args = ['--test-port', String(o.gamePort), ...o.gameArgs.split(/\s+/).filter(Boolean)];
    const game = spawn(o.start.exe, args, { cwd: path.dirname(o.start.exe), stdio: 'ignore' });
    game.on('exit', (code) => note(code ? 'error' : 'info', `game exited with code ${code}`));
    stopGame = () => game.kill();
  }
  void connectLoop();

  return {
    url: `http://127.0.0.1:${o.httpPort}/`,
    close: () => {
      stopped = true;
      if (stateTimer) clearTimeout(stateTimer);
      capturer?.close();
      link?.raw('inspect 0');
      for (const c of clients) c.end();
      server.close();
      relay.close();
      script?.destroy();
      link?.close();
      stopGame();
    },
  };
}

export function optionsFromEnv(argv: string[], root: string): Options {
  const exeAt = argv.indexOf('--exe');
  const exe = exeAt >= 0 ? argv[exeAt + 1] : process.env.RE1_EXE;
  return {
    capture:
      process.env.RE1_CAPTURE === 'lab' || argv.includes('--launch')
        ? { kind: 'lab', host: process.env.RE1_LAB_HOST, remoteDir: process.env.RE1_LAB_SHOT_DIR }
        : process.env.RE1_CAPTURE === 'local' || process.platform === 'win32'
          ? { kind: 'local' }
          : undefined,
    outputDir: process.env.RE1_DEBUG_OUTPUT,
    gamePort: Number(process.env.PORT ?? 7811),
    httpPort: Number(process.env.HTTP_PORT ?? 7900),
    dataDirs: (process.env.RE1_DATA ?? '/tmp/re1-pc').split(path.delimiter),
    root,
    start: argv.includes('--launch') ? { kind: 'lab' } : exe ? { kind: 'exe', exe } : undefined,
    gameArgs: process.env.RE1_ARGS ?? '',
    relayPort: process.env.RELAY_PORT ? Number(process.env.RELAY_PORT) : undefined,
  };
}
