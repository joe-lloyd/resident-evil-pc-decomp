import { startTutorial } from './tutorial.js';
import { createInspector } from './visual.js';
import { actionLabel, actionColour, interactions, containsAction, probe } from './geometry.js';
// The dashboard page: reads the server's event stream (server.ts) and draws the
// state. The map is top-down with X to the right and Z up. Room coordinates
// are unsigned 16-bit, as the collision and camera zone tests read them.
const $ = (id) => document.getElementById(id);
const hex = (n) => n.toString(16).toUpperCase();
const u16 = (v) => (v < 0 ? v + 65536 : v);

let items = {};
let state;
let map; // the current room's RoomMap from /room, or null while it loads
let mapKey = '';
let area = -1; // the floor area she was last seen in (rdt.ts floor())
let prevBanks = [];
const trail = [];

const itemName = (id) => items[id] ?? `item ${hex(id)}`;
const inspector = createInspector({
  getState: () => state,
  getMap: () => map,
  names: () => items,
  selectionChanged: () => draw(),
});
let mapActions = [];

function send(line) {
  return fetch('/cmd', { method: 'POST', body: line }).then(async (r) => {
    if (!r.ok) addLog({ at: Date.now(), frame: state?.frame ?? 0, level: 'error', text: `${line}: ${await r.text()}` });
  });
}

// ---- log ---------------------------------------------------------------------

function addLog(e) {
  const li = document.createElement('li');
  li.className = e.level;
  li.dataset.level = e.level;
  const t = document.createElement('span');
  t.className = 't';
  t.textContent = `${new Date(e.at).toLocaleTimeString()} f${e.frame}`;
  li.append(t, e.text);
  if ($('problems-only').checked && e.level === 'info') li.hidden = true;
  const log = $('log');
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
  log.append(li);
  while (log.childElementCount > 1000) log.firstElementChild.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}

$('problems-only').addEventListener('change', (ev) => {
  for (const li of $('log').children) li.hidden = ev.target.checked && li.dataset.level === 'info';
});

// ---- panels ------------------------------------------------------------------

function row(dl, label, value) {
  const dt = document.createElement('dt');
  const dd = document.createElement('dd');
  dt.textContent = label;
  dd.textContent = value;
  dl.append(dt, dd);
}

function slots(ol, list) {
  if (!changed(ol.id, list)) return;
  ol.replaceChildren(
    ...list
      .filter((it) => it.id !== 0)
      .map((it) => {
        const li = document.createElement('li');
        li.textContent = `${itemName(it.id)}${it.qty > 1 ? ` x${it.qty}` : ''}`;
        return li;
      }),
  );
}

const panelKeys = new Map();
function changed(key, value) {
  const next = JSON.stringify(value);
  if (panelKeys.get(key) === next) return false;
  panelKeys.set(key, next);
  return true;
}
function renderPanels(s) {
  $('room').textContent = `ROOM ${s.label}`;
  $('screen').textContent = s.screen;
  $('camera').textContent = `cam ${s.camera}`;
  $('frame').textContent = `frame ${s.frame}`;
  $('god').checked = s.god;

  const p = s.player;
  const pct = p.maxHp > 0 ? Math.max(0, Math.min(100, (100 * p.hp) / p.maxHp)) : 0;
  $('hp-bar').style.width = `${pct}%`;
  $('hp-bar').style.background = pct > 66 ? 'var(--ok)' : pct > 33 ? 'var(--warn)' : 'var(--bad)';
  $('hp-text').textContent = `${p.hp} / ${p.maxHp}`;
  const dl = $('player');
  let playerRow = 0;
  const playerValue = (label, value) => {
    const at = playerRow++ * 2;
    if (!dl.children[at]) row(dl, label, value);
    else if (dl.children[at + 1].textContent !== String(value)) dl.children[at + 1].textContent = value;
  };
  playerValue('position', `${u16(p.x)}, ${p.y}, ${u16(p.z)}`);
  playerValue('angle', `${((p.angle % 4096) + 4096) % 4096}`);
  // g_EquippedItemId is the bag slot, counted from one, not an item id.
  const held = s.items[p.weapon - 1];
  playerValue('weapon', p.weapon ? `slot ${p.weapon}: ${held ? itemName(held.id) : '?'}` : 'none');
  playerValue('character', `id ${p.id}, model ${s.charModel}`);
  playerValue('collision flags', `0x${hex(p.cf)}`);
  playerValue('msf', `0x${hex(s.msf)} / 0x${hex(s.msf2)}`);
  playerValue('message', s.messageId >= 0 ? `${s.messageId} (choice ${s.messageChoice})` : 'none');

  if (changed('enemies', s.enemies))
    $('enemies').tBodies[0].replaceChildren(
      ...s.enemies.map((e, i) => {
        const tr = document.createElement('tr');
        if (e.hp <= 0) tr.className = 'down';
        for (const v of [i, hex(e.type), hex(e.status), e.hp, u16(e.x), u16(e.z)]) {
          const td = document.createElement('td');
          td.textContent = v;
          tr.append(td);
        }
        return tr;
      }),
    );

  slots($('items'), s.items);
  slots($('box'), s.box);

  if (changed('bgm', s.bgm))
    $('bgm').replaceChildren(
      ...(s.bgm?.channels ?? [])
        .filter((c) => c.file)
        .map((c) => {
          const li = document.createElement('li');
          li.textContent = `${c.file}${c.playing ? ' (playing)' : ''}`;
          return li;
        }),
    );

  // Flag banks: a bank that changed since the last state is highlighted.
  if (changed('banks', s.banks))
    $('banks').replaceChildren(
      ...s.banks.map((b, i) => {
        const div = document.createElement('div');
        div.textContent = `${i}: ${b}`;
        if (prevBanks[i] !== undefined && prevBanks[i] !== b) div.className = 'changed';
        return div;
      }),
    );
  prevBanks = s.banks;
}

// ---- map ---------------------------------------------------------------------

const canvas = $('map');
const ctx = canvas.getContext('2d');

async function loadMap(s) {
  const fileStage = s.visual?.fileStage ?? s.stage,
    variant = s.visual?.variant ?? (s.msf & 0x800000 ? 1 : 0);
  const key = `${fileStage}:${s.room}:${variant}:${s.player.cf}`;
  if (key === mapKey) return;
  mapKey = key;
  map = null;
  trail.length = 0;
  const r = await fetch(`/room?stage=${fileStage}&room=${s.room}&variant=${variant}&cf=${s.player.cf}`);
  const body = await r.json();
  if (mapKey !== key) return;
  $('map-error').textContent = r.ok ? '' : body.error;
  map = r.ok ? body : null;
  area = -1;
  if (map) {
    map.floor.byRow = new Map();
    for (const run of map.floor.runs) {
      if (!map.floor.byRow.has(run[1])) map.floor.byRow.set(run[1], []);
      map.floor.byRow.get(run[1]).push(run);
    }
  }
  draw();
  inspector.redraw();
}

/** The floor area under (x, z), or -1 on a wall or off the grid. */
function areaAt(f, x, z) {
  const row = Math.floor((z - f.z0) / f.cell);
  const col = Math.floor((x - f.x0) / f.cell);
  const run = f.byRow.get(row)?.find((r) => col >= r[2] && col <= r[3]);
  return run ? run[0] : -1;
}

/** Frame the floor area she is in; with none known yet, the whole room. */
function bounds(m) {
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  const add = (x, z) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  };
  const a = m.floor.areas[area];
  if (a) {
    const margin = 1200;
    add(a.x0 - margin, a.z0 - margin);
    add(a.x1 + margin, a.z1 + margin);
  } else {
    for (const sh of m.shapes) {
      add(sh.xMin, sh.zMin);
      add(sh.xMax, sh.zMax);
    }
    for (const zn of m.zones) for (const [x, z] of zn.quad) add(x, z);
  }
  if (state) add(u16(state.player.x), u16(state.player.z));
  return { x0, z0, x1, z1 };
}

/** A colour per camera, so a zone and the camera it cuts to match. */
function camColour(i, alpha) {
  return `hsla(${(i * 67 + 200) % 360}, 70%, 65%, ${alpha})`;
}

function draw() {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w <= 0 || h <= 0) return;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  mapActions = [];
  if (!map || !state) return;

  const here = areaAt(map.floor, u16(state.player.x), u16(state.player.z));
  if (here >= 0) area = here;
  const b = bounds(map);
  const pad = 24;
  const scale = Math.min((w - 2 * pad) / (b.x1 - b.x0 || 1), (h - 2 * pad) / (b.z1 - b.z0 || 1));
  const ox = (w - (b.x1 - b.x0) * scale) / 2;
  const oy = (h - (b.z1 - b.z0) * scale) / 2;
  const X = (x) => ox + (x - b.x0) * scale;
  const Y = (z) => h - oy - (z - b.z0) * scale;

  // Floor: where her centre can stand; the area she is in brighter.
  const f = map.floor;
  for (const [id, row, c0, c1] of f.runs) {
    ctx.fillStyle = id === area ? '#1d2a33' : '#141a20';
    const x = f.x0 + c0 * f.cell,
      z = f.z0 + row * f.cell;
    ctx.fillRect(X(x), Y(z + f.cell), (c1 - c0 + 1) * f.cell * scale + 0.5, f.cell * scale + 0.5);
  }

  // The union boundary removes shared tile edges, without changing collision.
  const merged = $('collision-style').value === 'outline';
  ctx.strokeStyle = '#ff7777';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (merged)
    for (const [x0, z0, x1, z1] of map.outline ?? []) {
      ctx.moveTo(X(x0), Y(z0));
      ctx.lineTo(X(x1), Y(z1));
    }
  ctx.stroke();
  for (const sh of map.shapes) {
    if (sh.kind === 'circle') {
      ctx.beginPath();
      ctx.arc(X((sh.xMin + sh.xMax) / 2), Y((sh.zMin + sh.zMax) / 2), ((sh.xMax - sh.xMin) / 2) * scale, 0, Math.PI * 2);
      ctx.stroke();
    } else if (!merged) ctx.strokeRect(X(sh.xMin), Y(sh.zMax), (sh.xMax - sh.xMin) * scale, (sh.zMax - sh.zMin) * scale);
  }

  mapActions = [];
  if ($('show-actions').checked) {
    for (const a of interactions(state)) {
      const x = X(a[3]),
        y = Y(a[4] + a[6]),
        width = a[5] * scale,
        height = a[6] * scale;
      const selected = inspector.selection()?.type === 'action' && inspector.selection().record[0] === a[0];
      ctx.fillStyle = `${actionColour(a)}35`;
      if (selected) ctx.fillRect(x, y, width, height);
      ctx.strokeStyle = selected ? '#fff' : actionColour(a);
      ctx.lineWidth = selected || containsAction(a, state.player) ? 2 : 1;
      ctx.setLineDash(a[2] & 128 ? [4, 2] : []);
      ctx.strokeRect(x, y, width, height);
      ctx.setLineDash([]);
      ctx.fillStyle = actionColour(a);
      ctx.font = '10px ui-monospace,monospace';
      ctx.fillText(actionLabel(a, items), x, y - 3);
      mapActions.push({ slot: a[0], x, y, width, height });
    }
    const p = state.player,
      ahead = probe(p);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(p.x), Y(p.z));
    ctx.lineTo(X(ahead.x), Y(ahead.z));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(X(ahead.x), Y(ahead.z), 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Switch zones of the live camera, tinted by the camera they cut to. The
  // new rooms split one way out into many strips, so each target camera is
  // labelled once, in its largest zone.
  ctx.font = '11px ui-monospace, monospace';
  const biggest = new Map();
  for (const zn of map.zones) {
    if (zn.from !== state.camera) continue;
    ctx.beginPath();
    zn.quad.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))));
    ctx.closePath();
    ctx.fillStyle = camColour(zn.to, 0.14);
    ctx.fill();
    ctx.strokeStyle = camColour(zn.to, 0.45);
    ctx.lineWidth = 1;
    ctx.stroke();
    const xs = zn.quad.map(([x]) => x),
      zs = zn.quad.map(([, z]) => z);
    const size = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
    if (!(biggest.get(zn.to)?.size >= size))
      biggest.set(zn.to, { size, x: xs.reduce((a, v) => a + v) / 4, z: zs.reduce((a, v) => a + v) / 4 });
  }
  for (const [to, { x, z }] of biggest) {
    ctx.fillStyle = camColour(to, 1);
    ctx.fillText(`cam ${to}`, X(x) - 16, Y(z) + 4);
  }

  // Cameras: eye and a line towards the target, in the colour of the zones
  // that cut to them; the live one in yellow.
  const offLabels = [];
  map.cameras.forEach((c, i) => {
    const live = i === state.camera;
    // Camera records are signed 32-bit, the floor unsigned 16-bit: take the
    // copy of the eye nearest the map, so one behind z 0 sits just behind it.
    const near = (v, mid) => [v - 65536, v, v + 65536].reduce((a, k) => (Math.abs(k - mid) < Math.abs(a - mid) ? k : a));
    let ex = X(near(c.x, (b.x0 + b.x1) / 2)),
      ey = Y(near(c.z, (b.z0 + b.z1) / 2));
    // A camera off the framed floor: pin it to the edge, on the line from the
    // middle of the map, with how far out it really is.
    const edge = pad / 2;
    if (ex < edge || ex > w - edge || ey < edge || ey > h - edge) {
      const cx = w / 2,
        cy = h / 2;
      const k = Math.min(
        Math.abs((ex > cx ? w - edge - cx : cx - edge) / (ex - cx || 1)),
        Math.abs((ey > cy ? h - edge - cy : cy - edge) / (ey - cy || 1)),
      );
      const far = Math.hypot(ex - (cx + (ex - cx) * k), ey - (cy + (ey - cy) * k)) / scale;
      ex = cx + (ex - cx) * k;
      ey = cy + (ey - cy) * k;
      // Cameras pinned near each other stack their labels instead of overprinting.
      let ly = ey + (ey > cy ? -18 : 18);
      const lx = ex + (ex > cx ? -96 : 6);
      while (offLabels.some(([x, y]) => Math.abs(x - lx) < 90 && Math.abs(y - ly) < 14)) ly += ey > cy ? -14 : 14;
      offLabels.push([lx, ly]);
      ctx.fillStyle = live ? '#e7b84b' : camColour(i, 0.9);
      ctx.fillText(`cam ${i}: ${(far / 1000).toFixed(1)}k off`, lx, ly);
    }
    const len = Math.hypot(c.targetX - c.x, c.targetZ - c.z) || 1;
    const reach = Math.min(len, 2500) / len;
    ctx.strokeStyle = live ? '#e7b84b' : camColour(i, 0.5);
    ctx.lineWidth = live ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + (c.targetX - c.x) * reach * scale, ey - (c.targetZ - c.z) * reach * scale);
    ctx.stroke();
    ctx.fillStyle = live ? '#e7b84b' : camColour(i, 0.9);
    ctx.beginPath();
    ctx.arc(ex, ey, live ? 5 : 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(String(i), ex + 6, ey - 6);
  });

  // Trail.
  ctx.strokeStyle = '#2f7d5a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  trail.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Y(z)) : ctx.moveTo(X(x), Y(z))));
  ctx.stroke();

  // Enemies. Slots a room is not using sit at (-30000, -30000) with hp -1 (seen in 100 and 21A).
  for (const e of state.enemies) {
    if (e.x === -30000 && e.z === -30000) continue;
    const down = e.hp <= 0;
    ctx.fillStyle = down ? '#5b3a3a' : '#ef6461';
    ctx.beginPath();
    ctx.arc(X(u16(e.x)), Y(u16(e.z)), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d7dce2';
    ctx.fillText(`${hex(e.type)} ${e.hp}`, X(u16(e.x)) + 9, Y(u16(e.z)) + 4);
  }

  // Player: an arrow along (cos a, -sin a) in X/Z, which is (cos a, sin a) on screen with Z up.
  const p = state.player;
  const a = (p.angle * 2 * Math.PI) / 4096;
  const px = X(u16(p.x)),
    py = Y(u16(p.z));
  const dx = Math.cos(a),
    dy = Math.sin(a);
  ctx.fillStyle = '#4fc38a';
  ctx.beginPath();
  ctx.moveTo(px + dx * 14, py + dy * 14);
  ctx.lineTo(px - dx * 7 - dy * 7, py - dy * 7 + dx * 7);
  ctx.lineTo(px - dx * 7 + dy * 7, py - dy * 7 - dx * 7);
  ctx.closePath();
  ctx.fill();
}

window.addEventListener('resize', draw);
$('clear-trail').addEventListener('click', () => {
  trail.length = 0;
  draw();
});

// ---- stream ------------------------------------------------------------------

function onState(s) {
  state = s;
  if (!document.hidden) renderPanels(s);
  inspector.updateState();
  if (s.play) {
    const last = trail.at(-1);
    const x = u16(s.player.x),
      z = u16(s.player.z);
    if (!last || Math.hypot(last[0] - x, last[1] - z) > 60) trail.push([x, z]);
    if (trail.length > 5000) trail.splice(0, 1000);
  }
  loadMap(s);
  draw();
}

function setLink(on) {
  $('link').classList.toggle('on', on);
  inspector.setConnected(on);
  if (!on) $('room').textContent = 'waiting for the game';
}

const events = new EventSource('/events');
events.addEventListener('hello', (ev) => {
  const hello = JSON.parse(ev.data);
  items = hello.items;
  inspector.configure(hello);
  $('log').replaceChildren();
  hello.log.forEach(addLog);
  setLink(hello.connected);
  $('keyboard').checked = hello.keyboard;
  if (hello.state) onState(hello.state);
});
events.addEventListener('state', (ev) => onState(JSON.parse(ev.data)));
events.addEventListener('log', (ev) => addLog(JSON.parse(ev.data)));
events.addEventListener('link', (ev) => setLink(JSON.parse(ev.data).connected));
events.onerror = () => setLink(false);

$('god').addEventListener('change', (ev) => send(`god ${ev.target.checked ? 1 : 0}`));
$('keyboard').addEventListener('change', (ev) => send(`keyboard ${ev.target.checked ? 1 : 0}`));
$('cmd').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const line = $('cmd-line').value.trim();
  if (line) send(line);
  $('cmd-line').value = '';
});

canvas.addEventListener('click', (ev) => {
  const rect = canvas.getBoundingClientRect(),
    x = ev.clientX - rect.left,
    y = ev.clientY - rect.top;
  const hit = mapActions.find((a) => x >= a.x && y >= a.y && x <= a.x + a.width && y <= a.y + a.height);
  if (hit) inspector.selectAction(hit.slot);
});

$('collision-style').addEventListener('change', () => {
  draw();
  inspector.redraw();
});
startTutorial();

$('workspace-layout').addEventListener('change', (ev) => {
  $('visual-workspace').dataset.layout = ev.target.value;
  draw();
  inspector.redraw();
});
