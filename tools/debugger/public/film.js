// The frame film.ts draws a run in: the dashboard (index.html) on the right,
// what the harness was doing below the game, and a black box the game's
// recording goes over. film.ts calls feed() once a frame, then takes a picture.
const $ = (id) => document.getElementById(id);
const dash = $('dash');
const loaded = new Promise((resolve) => dash.addEventListener('load', resolve, { once: true }));
const KEYS = ['up', 'down', 'left', 'right', 'action', 'run', 'aim', 'menu'];
$('keys').replaceChildren(...KEYS.map((k) => Object.assign(document.createElement('span'), { textContent: k, id: `key-${k}` })));

/** The dashboard is ready once its hello has given it the item names. */
window.ready = async () => {
  await loaded;
  const cw = dash.contentWindow;
  while (!cw.eval('Object.keys(items).length')) await new Promise((r) => setTimeout(r, 20));
  const style = cw.document.createElement('style');
  style.textContent = '#cmd, #clear-trail { display: none; }';
  cw.document.head.append(style);
};

/** The room map is still loading for the room she is in. */
const mapPending = (cw) => cw.eval('!!state && !map && !document.getElementById("map-error").textContent');

window.feed = async ({ items, panel }) => {
  const cw = dash.contentWindow;
  if (panel?.overlay !== undefined) $('overlay').hidden = !panel.overlay;
  for (const it of items) {
    if (it.state) cw.onState(it.state);
    else if (it.log) cw.addLog(it.log);
  }
  if (panel) {
    $('clock').textContent = panel.clock;
    $('where').textContent = panel.where;
    $('gframe').textContent = panel.frame;
    $('status').textContent = panel.status;
    $('goal').textContent = panel.goal;
    for (const k of KEYS) {
      $(`key-${k}`).classList.toggle('on', panel.keys.includes(k));
      $(`key-${k}`).classList.toggle('tap', panel.taps.includes(k));
    }
    $('said').replaceChildren(...panel.said.map(([cls, text]) => Object.assign(document.createElement('li'), { className: cls, textContent: text })));
  }
  for (let i = 0; i < 500 && mapPending(cw); i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => requestAnimationFrame(() => r()));
};
