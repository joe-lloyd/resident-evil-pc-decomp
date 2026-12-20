import {
  actionLabel,
  actionColour,
  interactions,
  containsAction,
  probe,
  worldPlayer,
  project,
  maskHit,
  polygonHit,
} from './geometry.js';
const $ = (id) => document.getElementById(id);
const image = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Cannot decode captured image'));
    img.src = src;
  });

export function createInspector({ getState, getMap, names, selectionChanged }) {
  let frame,
    scene,
    screenImage,
    bgImage,
    selected = '',
    frozen = false,
    busy = false,
    connected = false,
    captureEnabled = false;
  let retryAt = 0;
  let freezeGeneration = 0;
  let hitKey = '',
    hitCycle = 0,
    pendingEdit = false,
    currentSelection;
  const canvas = $('scene'),
    ctx = canvas.getContext('2d');
  const layers = ['show-masks', 'show-background', 'show-mask-boxes', 'show-actions', 'show-collision'];
  const post = async (url, value) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    const body = await r.json();
    if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
    return body;
  };
  const inGame = () => $('overlay-target').value === 'game';
  const state = () => (inGame() ? getState() : frame?.state);
  const synchronized = () => (inGame() ? !!state()?.overlay : frame?.synchronized);
  let overlayTimer,
    overlayBusy = false,
    overlayAgain = false,
    lastOverlayKey = '',
    livePartsKey = '',
    liveView = '',
    lastStateOverlay = '';
  const overlaySettings = () => {
    const s = getState(),
      selection = inGame() ? selected : '';
    return {
      session: s?.session,
      view: s?.visual?.view,
      layers: inGame()
        ? ($('show-masks').checked ? 1 : 0) |
          ($('show-actions').checked ? 2 : 0) |
          ($('show-collision').checked ? 4 : 0) |
          ($('show-mask-boxes').checked ? 8 : 0) |
          ($('show-background').checked ? 16 : 0) |
          ($('show-collision').checked && $('collision-style').value === 'raw' ? 32 : 0)
        : 0,
      opacity: Math.round(Number($('mask-opacity').value) * 100),
      colors: ['uniform', 'section', 'depth'].indexOf($('mask-colors').value),
      mask: selection.startsWith('mask:') ? Number(selection.slice(5)) : -1,
      action: selection.startsWith('action:') ? Number(selection.slice(7)) : -1,
    };
  };
  async function sendOverlay() {
    if (overlayBusy) {
      overlayAgain = true;
      return;
    }
    const settings = overlaySettings();
    if (!connected || !getState()?.overlay) {
      $('overlay-status').textContent = 'Rebuild the game for in-game overlays.';
      return;
    }
    const key = JSON.stringify(settings);
    if (key === lastOverlayKey) return;
    overlayBusy = true;
    try {
      await post('/overlay', settings);
      lastOverlayKey = key;
      $('overlay-status').textContent = inGame() ? 'Overlays render directly in the game' : 'Overlays on captured picture';
    } catch (err) {
      $('overlay-status').textContent = String(err);
    } finally {
      overlayBusy = false;
      if (overlayAgain) {
        overlayAgain = false;
        queueOverlay();
      }
    }
  }
  function queueOverlay() {
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => {
      overlayTimer = undefined;
      sendOverlay();
    }, 80);
  }

  let masksKey,
    masksScene,
    cachedMasks = [],
    partsKey = '',
    layerKey = '';
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = 320;
  maskCanvas.height = 240;
  const maskCtx = maskCanvas.getContext('2d');
  const masks = () => {
    const raw = state()?.visual?.masks ?? [];
    const key = JSON.stringify(raw);
    if (key === masksKey && scene === masksScene) return cachedMasks;
    masksKey = key;
    masksScene = scene;
    cachedMasks = raw.map((m) => {
      const asset = scene?.masks.find(
        (a) =>
          a.slot === m[0] &&
          a.group === m[2] &&
          a.x === m[3] &&
          a.y === m[4] &&
          a.u === m[5] &&
          a.v === m[6] &&
          a.w === m[7] &&
          a.h === m[8],
      );
      return {
        ...asset,
        slot: m[0],
        active: m[1],
        group: m[2],
        x: m[3],
        y: m[4],
        u: m[5],
        v: m[6],
        w: m[7],
        h: m[8],
        depth: m[9],
        flags: m[10],
        edited: m[11],
      };
    });
    return cachedMasks;
  };
  const actions = () => interactions(state());
  const actionPoints = (a) => {
    const cam = state()?.visual?.camera;
    if (!cam) return [];
    const y = state().player.y;
    return [
      [a[3], a[4]],
      [a[3] + a[5], a[4]],
      [a[3] + a[5], a[4] + a[6]],
      [a[3], a[4] + a[6]],
    ].map(([x, z]) => project(cam, [x, y, z]));
  };
  function polygon(points) {
    if (points.length < 3 || points.some((p) => !p)) return false;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    return true;
  }
  function draw() {
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#080a0c';
    ctx.fillRect(0, 0, 320, 240);
    const base = $('scene-source').value === 'background' ? bgImage : screenImage;
    if (base) ctx.drawImage(base, 0, 0, 320, 240);
    const s = state();
    if (inGame() || frame?.state?.overlay?.layers || !s?.visual || !['gameplay', 'message'].includes(s.screen)) return;
    const opacity = Number($('mask-opacity').value);
    if ($('show-background').checked) {
      ctx.fillStyle = `rgba(60,110,255,${opacity})`;
      ctx.fillRect(0, 0, 320, 240);
    }
    if ($('show-masks').checked) {
      const all = masks(),
        mode = $('mask-colors').value,
        boxes = $('show-mask-boxes').checked;
      const key = JSON.stringify([masksKey, scene?.key, selected, mode, opacity, boxes]);
      if (key !== layerKey) {
        layerKey = key;
        maskCtx.clearRect(0, 0, 320, 240);
        const near = Math.min(...all.map((m) => m.depth)),
          far = Math.max(...all.map((m) => m.depth));
        const colour = (m, alpha) =>
          mode === 'uniform'
            ? `rgba(60,220,235,${alpha})`
            : `hsla(${mode === 'depth' ? 5 + (70 * (m.depth - near)) / (far - near || 1) : (m.slot * 67 + 10) % 360},85%,65%,${alpha})`;
        for (const m of all) {
          if (!m.active && selected !== `mask:${m.slot}`) continue;
          if (m.active && m.coverage) {
            maskCtx.fillStyle = colour(m, opacity);
            for (let i = 0; i < m.coverage.length; i += 3)
              maskCtx.fillRect(m.x + m.coverage[i + 1], m.y + m.coverage[i], m.coverage[i + 2] - m.coverage[i + 1], 1);
          }
          if (boxes || selected === `mask:${m.slot}` || !m.coverage) {
            maskCtx.strokeStyle = selected === `mask:${m.slot}` ? '#fff' : colour(m, 0.6);
            maskCtx.lineWidth = selected === `mask:${m.slot}` ? 1 : 0.4;
            maskCtx.setLineDash(m.active && m.coverage ? [] : [2, 2]);
            maskCtx.strokeRect(m.x, m.y, m.w, m.h);
            maskCtx.setLineDash([]);
          }
        }
      }
      ctx.drawImage(maskCanvas, 0, 0);
    }
    if ($('show-collision').checked) {
      ctx.strokeStyle = '#ff7777';
      ctx.lineWidth = 0.6;
      // These are floor footprints at the player's current elevation.
      const map = getMap()?.file === scene?.file ? getMap() : null;
      const merged = $('collision-style').value === 'outline';
      if (merged && map) {
        ctx.beginPath();
        for (const [x0, z0, x1, z1] of map.outline ?? []) {
          const a = project(s.visual.camera, [x0, s.player.y, z0]),
            b = project(s.visual.camera, [x1, s.player.y, z1]);
          if (a && b) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
        ctx.stroke();
      }
      for (const sh of (map?.shapes ?? []).filter((sh) => !merged || sh.kind === 'circle')) {
        const cam = s.visual.camera,
          y = s.player.y;
        const p =
          sh.kind === 'circle'
            ? Array.from({ length: 24 }, (_, i) => {
                const a = (i * Math.PI) / 12;
                return project(cam, [
                  (sh.xMin + sh.xMax) / 2 + (Math.cos(a) * (sh.xMax - sh.xMin)) / 2,
                  y,
                  (sh.zMin + sh.zMax) / 2 + (Math.sin(a) * (sh.zMax - sh.zMin)) / 2,
                ]);
              })
            : [
                [sh.xMin, sh.zMin],
                [sh.xMax, sh.zMin],
                [sh.xMax, sh.zMax],
                [sh.xMin, sh.zMax],
              ].map(([x, z]) => project(cam, [x, y, z]));
        if (polygon(p)) ctx.stroke();
      }
    }
    if ($('show-actions').checked) {
      for (const a of actions()) {
        const points = actionPoints(a);
        if (!polygon(points)) continue;
        const color = actionColour(a),
          sel = selected === `action:${a[0]}`;
        ctx.fillStyle = `${color}30`;
        if (sel) ctx.fill();
        ctx.strokeStyle = sel ? '#fff' : color;
        ctx.lineWidth = sel || containsAction(a, s.player) ? 1.2 : 0.6;
        ctx.setLineDash(a[2] & 128 ? [2, 1] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        const x = points.reduce((n, p) => n + p.x, 0) / 4,
          y = points.reduce((n, p) => n + p.y, 0) / 4;
        ctx.font = '5px ui-monospace,monospace';
        ctx.fillStyle = '#080a0c';
        ctx.fillRect(x - 1, y - 5, 11, 7);
        ctx.fillStyle = color;
        ctx.fillText(a[1] === -1 ? `P${a[0] - 24}` : `#${a[0]}`, x, y);
      }
      const p = worldPlayer(s.player),
        ahead = probe(p),
        cam = s.visual.camera;
      const a = project(cam, [p.x, p.y, p.z]),
        b = project(cam, [ahead.x, p.y, ahead.z]);
      if (a && b) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (currentSelection?.type === 'region') {
      const r = currentSelection;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.strokeRect(r.x - 4, r.y - 4, 8, 8);
    }
  }
  const detail = (key, value) => {
    const dt = document.createElement('dt'),
      dd = document.createElement('dd');
    dt.textContent = key;
    dd.textContent = String(value);
    $('selection-details').append(dt, dd);
  };
  function select(value) {
    selected = value;
    currentSelection = undefined;
    $('selection-details').replaceChildren();
    $('mask-controls').hidden = true;
    const [type, id] = value.split(':');
    if (type === 'mask') {
      const m = masks().find((m) => m.slot === Number(id));
      if (m) {
        currentSelection = { type, ...m };
        detail('mask', `#${m.slot} · group ${m.group}`);
        detail('screen', `${m.x}, ${m.y} · ${m.w} × ${m.h}`);
        detail('depth', `${m.depth} (view Z ${m.depth * 16})`);
        detail('state', `${m.active ? 'foreground enabled' : 'background / hidden'}${m.edited ? ' · edited' : ''}`);
        detail(
          'coverage',
          inGame()
            ? 'drawn from the game’s texture alpha'
            : m.coverage
              ? 'texture transparency decoded'
              : 'texture unavailable · bounds only',
        );
        if (document.activeElement !== $('mask-depth')) $('mask-depth').value = m.depth;
        $('mask-controls').hidden = false;
      }
    } else if (type === 'action') {
      const a = actions().find((a) => a[0] === Number(id));
      if (a) {
        currentSelection = { type, record: a };
        detail('area', actionLabel(a, names()));
        detail('world X/Z', `${a[3]}, ${a[4]} · ${a[5]} × ${a[6]}`);
        if (a[1] === -1) {
          detail('kind', 'room prop');
          detail('flags', `0x${a[7].toString(16)}`);
          detail('yaw', a[8]);
          detail('centre Y', a[9]);
        } else {
          detail('probe', a[2] & 64 ? 'player position' : '600 units ahead');
          detail('activation', a[2] & 128 ? 'action button' : 'automatic');
          detail('inside area', containsAction(a, state().player) ? 'yes (probe)' : 'no');
          detail('flags', `0x${a[2].toString(16)} · mask ${a[2] & 63}`);
          detail('parameters', a.slice(7, 10).join(', '));
        }
      }
    } else if (type === 'point') {
      const [x, y] = id.split(',').map(Number);
      currentSelection = { type: 'region', x, y };
      detail('screen point', `${x}, ${y} (320 × 240)`);
    }
    $('pick-part').value = value;
    $('selection-help').textContent = currentSelection
      ? inGame()
        ? 'Selected in the current game camera; highlighted in-game.'
        : 'Selection belongs to the captured frame below.'
      : 'Select a live part below, or capture a picture to select visually.';
    const editable =
      connected &&
      !!state()?.visual &&
      state()?.session === getState()?.session &&
      state()?.visual.view === getState()?.visual?.view &&
      !!getState()?.play &&
      !pendingEdit &&
      synchronized();
    for (const id of ['apply-depth', 'to-background', 'to-foreground', 'reset-masks']) $(id).disabled = !editable;
    $('export-masks').disabled = !synchronized() || !masks().some((m) => m.edited);
    draw();
    selectionChanged?.();
    if (inGame()) queueOverlay();
  }
  function parts() {
    const list = $('pick-part');
    const key = JSON.stringify([state()?.visual?.masks, actions()]);
    if (key === partsKey) {
      select(selected);
      return;
    }
    partsKey = key;
    list.replaceChildren(new Option('Select a part…', ''));
    for (const m of masks())
      list.add(
        new Option(
          `Mask #${m.slot} · depth ${m.depth}${m.active ? '' : ' · hidden'}${m.edited ? ' · edited' : ''}`,
          `mask:${m.slot}`,
        ),
      );
    for (const a of actions()) list.add(new Option(actionLabel(a, names()), `action:${a[0]}`));
    select(selected);
  }
  async function takeFrame() {
    if (busy || !connected || !captureEnabled || Date.now() < retryAt) return false;
    busy = true;
    const start = performance.now(),
      generation = freezeGeneration;
    try {
      const r = await fetch('/frame');
      const next = await r.json();
      if (!r.ok) throw new Error(next.error);
      const s = next.state;
      const nextScreen = await image(`data:image/png;base64,${next.png}`);
      const fileStage = s.visual?.fileStage ?? s.stage,
        variant = s.visual?.variant ?? (s.msf & 0x800000 ? 1 : 0);
      const key = `${fileStage}:${s.room}:${variant}:${s.camera}`;
      let nextScene = scene,
        nextBg = bgImage;
      if (!scene || scene.key !== key) {
        const resp = await fetch(`/scene?stage=${fileStage}&room=${s.room}&camera=${s.camera}&variant=${variant}`);
        const data = await resp.json();
        if (resp.ok) {
          nextScene = { ...data, key };
          nextBg = data.background ? await image(`data:image/png;base64,${data.background}`) : null;
        } else {
          nextScene = { key, masks: [], issues: [data.error] };
          nextBg = null;
        }
      }
      if (generation !== freezeGeneration) return false;
      if (
        !inGame() &&
        (!frame || frame.state.session !== s.session || frame.state.visual?.view !== s.visual?.view || scene?.key !== key)
      )
        selected = '';
      frame = next;
      screenImage = nextScreen;
      scene = nextScene;
      bgImage = nextBg;
      $('scene-stamp').textContent =
        `ROOM ${s.label} · cam ${s.camera} · frame ${next.frame} · ${s.screen} · ${frozen ? 'frozen' : 'live'}`;
      const warnings = [...(scene.issues ?? [])];
      if (!s.visual) warnings.push('This game build has no inspector geometry. Rebuild with inspect support.');
      if (!next.synchronized) warnings.push('Older game build: screenshot and geometry are not synchronized.');
      if (!inGame() && s.visual && scene.masks.length !== s.visual.masks.length)
        warnings.push('RE1_DATA differs from the live game. Match its overlay and base asset trees.');
      if (s.screen !== 'gameplay' && s.screen !== 'message') warnings.push('Overlays hidden outside the room view.');
      $('scene-error').textContent = warnings.join(' · ');
      const paintStart = performance.now();
      parts();
      const t = next.timings;
      $('capture-status').textContent =
        `${Math.round(performance.now() - start)} ms capture · ${Math.round(performance.now() - paintStart)} ms draw${t ? ` · game ${t.game} / read ${t.read} / PNG ${t.encode} ms` : ''}`;
      return true;
    } catch (err) {
      retryAt = Date.now() + 2000;
      $('capture-status').textContent = 'Capture unavailable';
      $('scene-error').textContent = String(err);
      return false;
    } finally {
      busy = false;
    }
  }
  function schedule() {
    setTimeout(
      async () => {
        if (
          !frozen &&
          !document.hidden &&
          $('capture-rate').value !== '0' &&
          !['map', 'native'].includes($('workspace-layout').value)
        )
          await takeFrame();
        schedule();
      },
      Math.max(200, Number($('capture-rate').value)),
    );
  }
  schedule();
  $('live-toggle').onclick = () => {
    frozen = !frozen;
    freezeGeneration++;
    $('live-toggle').textContent = frozen ? 'Resume live' : 'Freeze view';
    $('scene-stamp').textContent = $('scene-stamp').textContent.replace(/live|frozen$/, frozen ? 'frozen' : 'live');
  };
  $('capture-frame').onclick = async () => {
    if (inGame()) freeze();
    await takeFrame();
    $('workspace-layout').value = 'scene';
    $('workspace-layout').dispatchEvent(new Event('change'));
  };
  $('all-overlays-off').onclick = () => {
    selected = '';
    for (const id of layers) $(id).checked = false;
    $('layer-preset').value = 'clean';
    select('');
    queueOverlay();
  };
  $('overlay-target').onchange = () => {
    selected = '';
    partsKey = '';
    livePartsKey = '';
    lastOverlayKey = '';
    if (inGame()) parts();
    else select('');
    queueOverlay();
    draw();
  };
  for (const id of [...layers, 'mask-colors', 'mask-opacity', 'collision-style']) $(id).addEventListener('input', queueOverlay);
  for (const id of [...layers, 'mask-opacity', 'mask-colors', 'scene-source', 'collision-style'])
    $(id).addEventListener('input', draw);
  for (const id of [...layers, 'mask-opacity', 'mask-colors'])
    $(id).addEventListener('input', () => {
      $('layer-preset').value = 'custom';
    });
  document.addEventListener('inspector-redraw', () => {
    queueOverlay();
    draw();
    selectionChanged?.();
  });
  $('layer-preset').onchange = () => {
    const mode = $('layer-preset').value;
    if (mode === 'custom') return;
    for (const id of layers)
      $(id).checked = id === { masks: 'show-masks', actions: 'show-actions', collision: 'show-collision' }[mode];
    $('mask-colors').value = 'uniform';
    select('');
    draw();
    selectionChanged?.();
    queueOverlay();
  };
  $('show-actions').addEventListener('change', () => selectionChanged?.());
  $('show-collision').addEventListener('change', () => selectionChanged?.());
  const freeze = () => {
    frozen = true;
    freezeGeneration++;
    $('live-toggle').textContent = 'Resume live';
    $('scene-stamp').textContent = $('scene-stamp').textContent.replace(/live$/, 'frozen');
  };
  $('pick-part').onchange = (ev) => {
    if (inGame() && ev.target.value.startsWith('mask:')) $('show-masks').checked = true;
    if (inGame() && ev.target.value.startsWith('action:')) $('show-actions').checked = true;
    freeze();
    select(ev.target.value);
  };
  canvas.onclick = (ev) => {
    if (!frame) return;
    if (inGame() && (frame.state.session !== getState()?.session || frame.state.visual?.view !== getState()?.visual?.view)) {
      $('selection-help').textContent = 'Camera changed; capture the current view before selecting visually.';
      return;
    }
    const b = canvas.getBoundingClientRect(),
      x = ((ev.clientX - b.left) * 320) / b.width,
      y = ((ev.clientY - b.top) * 240) / b.height;
    const choices = [];
    if ($('show-masks').checked)
      for (const m of [...masks()].sort((a, b) => a.depth - b.depth)) if (maskHit(m, x, y)) choices.push(`mask:${m.slot}`);
    if ($('show-actions').checked)
      for (const a of actions()) {
        const p = actionPoints(a);
        if (p.every(Boolean) && polygonHit(p, x, y)) choices.push(`action:${a[0]}`);
      }
    const key = choices.join('|');
    hitCycle = key === hitKey ? hitCycle + 1 : 0;
    hitKey = key;
    freeze();
    select(choices.length ? choices[hitCycle % choices.length] : `point:${Math.floor(x)},${Math.floor(y)}`);
  };
  async function edit(active, depth) {
    const m = currentSelection;
    if (m?.type !== 'mask' || pendingEdit) return;
    pendingEdit = true;
    select(selected);
    try {
      await post('/mask', { session: state().session, view: state().visual.view, slot: m.slot, active, depth });
      if (!inGame()) await takeFrame();
      $('edit-status').textContent = 'Applied in the game. Capture or export to keep a record.';
    } catch (err) {
      $('edit-status').textContent = String(err);
    } finally {
      pendingEdit = false;
      select(selected);
    }
  }
  $('apply-depth').onclick = () => edit(currentSelection?.active, Number($('mask-depth').value));
  $('to-background').onclick = () => edit(0, currentSelection?.depth);
  $('to-foreground').onclick = () => edit(1, Number($('mask-depth').value));
  $('reset-masks').onclick = async () => {
    try {
      await post('/mask', { session: state().session, view: state().visual.view, reset: true });
      if (!inGame()) await takeFrame();
      $('edit-status').textContent = 'Camera edits restored.';
    } catch (err) {
      $('edit-status').textContent = String(err);
    }
  };
  $('export-masks').onclick = async () => {
    frozen = true;
    freezeGeneration++;
    $('live-toggle').textContent = 'Resume live';
    try {
      if (inGame() && !(await takeFrame())) throw new Error('Capture unavailable or busy; try again.');
      const result = await post('/export-mask', { captureId: frame?.id });
      $('edit-status').textContent = `Exported ${result.edits} edits: ${result.file}`;
    } catch (err) {
      $('edit-status').textContent = String(err);
    }
  };
  $('save-feedback').onclick = async () => {
    frozen = true;
    freezeGeneration++;
    $('live-toggle').textContent = 'Resume live';
    try {
      if (inGame() && !(await takeFrame())) throw new Error('Capture unavailable or busy; try again.');
      const result = await post('/feedback', {
        captureId: frame?.id,
        note: $('feedback-note').value,
        selection: currentSelection,
        overlays: {
          ...Object.fromEntries(layers.map((id) => [id, $(id).checked])),
          opacity: Number($('mask-opacity').value),
          colors: $('mask-colors').value,
          source: $('scene-source').value,
          target: $('overlay-target').value,
          collisionStyle: $('collision-style').value,
        },
        annotated: canvas.toDataURL('image/png').split(',')[1],
      });
      $('feedback-status').textContent = `Saved: ${result.dir}`;
    } catch (err) {
      $('feedback-status').textContent = String(err);
    }
  };
  $('download-view').onclick = async () => {
    if (inGame() && !(await takeFrame())) return;
    if (!frame) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `room${state().label}-cam${state().camera}-frame${frame.frame}.png`;
    a.click();
  };
  return {
    configure(hello) {
      captureEnabled = hello.capture;
      connected = hello.connected;
      if (!captureEnabled) $('capture-status').textContent = 'Configure RE1_CAPTURE=lab or local';
    },
    setConnected(on) {
      connected = on;
      select(selected);
      if (!on) $('capture-status').textContent = 'Game disconnected · last capture retained';
    },
    updateState() {
      if (inGame()) {
        const s = getState(),
          view = `${s?.session}:${s?.visual?.view}`;
        if (view !== liveView) {
          clearTimeout(overlayTimer);
          overlayTimer = undefined;
          liveView = view;
          selected = '';
          livePartsKey = '';
          lastStateOverlay = '';
        }
        const nativeKey = JSON.stringify(s?.overlay);
        if (s?.overlay && nativeKey !== lastStateOverlay && !overlayBusy && !overlayTimer) {
          const o = s.overlay;
          for (const [id, bit] of [
            ['show-masks', 1],
            ['show-actions', 2],
            ['show-collision', 4],
            ['show-mask-boxes', 8],
            ['show-background', 16],
          ])
            $(id).checked = !!(o.layers & bit);
          $('mask-opacity').value = o.opacity / 100;
          $('mask-colors').value = ['uniform', 'section', 'depth'][o.colors];
          $('collision-style').value = o.layers & 32 ? 'raw' : 'outline';
          $('layer-preset').value = o.layers ? 'custom' : 'clean';
          selected = o.mask >= 0 ? `mask:${o.mask}` : o.action >= 0 ? `action:${o.action}` : '';
          lastStateOverlay = nativeKey;
          lastOverlayKey = JSON.stringify(overlaySettings());
          $('overlay-status').textContent = 'Overlays render directly in the game';
          livePartsKey = '';
        }
        const key = JSON.stringify([s?.visual?.masks, s?.visual?.actions, s?.visual?.objects]);
        if (key !== livePartsKey) {
          livePartsKey = key;
          parts();
        }
        if (currentSelection?.type === 'action' && currentSelection.record[1] !== -1) {
          const labels = [...$('selection-details').querySelectorAll('dt')];
          const label = labels.find((dt) => dt.textContent === 'inside area');
          if (label)
            label.nextElementSibling.textContent = containsAction(currentSelection.record, s.player) ? 'yes (probe)' : 'no';
        }
        if (s?.overlay && !overlayBusy && !overlayTimer && !lastOverlayKey) queueOverlay();
      }
      const editable =
        connected &&
        !!state()?.visual &&
        synchronized() &&
        state().session === getState()?.session &&
        state().visual.view === getState()?.visual?.view &&
        getState()?.play;
      for (const id of ['apply-depth', 'to-background', 'to-foreground', 'reset-masks'])
        $(id).disabled = !editable || pendingEdit;
    },
    redraw: draw,
    selection: () => currentSelection,
    selectAction(slot) {
      if (state()?.session !== getState()?.session || state()?.visual?.view !== getState()?.visual?.view) {
        $('selection-help').textContent = 'Capture the current camera before selecting its areas.';
        return;
      }
      if (inGame()) $('show-actions').checked = true;
      freeze();
      select(`action:${slot}`);
    },
  };
}
