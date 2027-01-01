// Moving parts of a camera's background, for the engine's BgAnim
// (src/game/BgAnim.cpp has the file format).
//
// The Blender scene renders the camera's background once (the base) and then
// again for each animation frame and each change of state. Here each of those
// renders becomes a layer of patches: the 16-pixel tiles where it differs from
// the base. Renders share a noise seed, so tiles the moving parts never touch
// match the base and are left out.
import type { Image } from '../harness/image.ts';
import { to555 } from './pak.ts';

const W = 320;
const H = 240;
const TILE = 16;
/** A pixel has changed when a 5-bit channel moves by at least this much. */
const PIXEL_STEP = 2;
/** A tile has changed when at least this many of its pixels have. */
const TILE_PIXELS = 3;

const SWING = new Set([
  'lookout', 'bridge', 'platform', 'booth', 'bunkhouse', 'woods', 'logging-road', 'camp-gate', 'camp-yard',
  'depot', 'sawmill', 'pond', 'summit-trail', 'mast', 'road', 'washout', 'generator', 'tower-foot', 'tower-stairs',
  'tower-top', 'line-track', 'quarry', 'quarry-office', 'mine-entrance', 'tunnel',
  'mine-lift', 'car', 'pylon', 'valley-path', 'crash', 'kennels', 'garden-shed',
]);
const WATER_OR_SPARKS = new Set(['workshop', 'switch', 'junction', 'gallery', 'creek', 'back-garden']);

/** Minimum time per rendered frame at 30 Hz, shared by the game and room viewer.
 * The handset and rag repeat every 16 frames even in their longer lighting loops.
 * Scripted motions have their own clock and must finish in time for the script. */
export function ambientTicks(slug: string, loop: { frames: number; ticks: number }): number {
  if (SWING.has(slug)) return Math.max(loop.ticks, 9);
  if (loop.frames > 16) return Math.max(loop.ticks, 4);
  return Math.max(loop.ticks, WATER_OR_SPARKS.has(slug) ? 5 : 6);
}

export interface AnimLayer {
  /** Renders after the base, in order; one for a change of state. */
  readonly frames: readonly Image[];
  /** Game frames (30 a second) per animation frame. */
  readonly ticks: number;
  /** Shown only while FG_SCENARIO (0), FG_COMMON (1) or lock (2) flag `bit` is `value`. */
  readonly when?: { readonly bank: 0 | 1 | 2; readonly bit: number; readonly value: boolean };
  /** Played once from the moment the flag turns to `value`, then hidden: a change as it happens. */
  readonly once?: boolean;
}

/** Where no mask is drawn once a flag is set: a change of state took the scenery away. */
export interface MaskClear {
  readonly when: NonNullable<AnimLayer['when']>;
  /** One per frame pixel. */
  readonly pixels: readonly boolean[];
}

/** Flags in each bank BgAnim can read. */
const BANK_BITS = [128, 256, 64] as const;
/** BgAnim.cpp MAX_CLEARS. */
const MAX_CLEARS = 8;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const to15 = (img: Image): Uint16Array => {
  if (img.width !== W || img.height !== H) throw new Error(`animation frames must be ${W}x${H}`);
  const out = new Uint16Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = to555(img.rgb[i * 3]!, img.rgb[i * 3 + 1]!, img.rgb[i * 3 + 2]!);
  return out;
};

const moved = (a: number, b: number) =>
  Math.abs((a & 31) - (b & 31)) >= PIXEL_STEP ||
  Math.abs(((a >> 5) & 31) - ((b >> 5) & 31)) >= PIXEL_STEP ||
  Math.abs(((a >> 10) & 31) - ((b >> 10) & 31)) >= PIXEL_STEP;

const COLS = W / TILE;
const ROWS = H / TILE;

/** The tiles where any frame differs from the base by more than render noise. */
function dirtyTiles(base: Uint16Array, frames: readonly Uint16Array[]): boolean[] {
  const dirty = new Array<boolean>(COLS * ROWS).fill(false);
  for (const f of frames) {
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        if (dirty[ty * COLS + tx]) continue;
        let n = 0;
        for (let y = ty * TILE; y < (ty + 1) * TILE && n < TILE_PIXELS; y++) {
          for (let x = tx * TILE; x < (tx + 1) * TILE; x++) if (moved(base[y * W + x]!, f[y * W + x]!)) n++;
        }
        dirty[ty * COLS + tx] = n >= TILE_PIXELS;
      }
    }
  }
  return dirty;
}

/** Whether tile t of the frame has any pixel unlike the base's. */
function differs(base: Uint16Array, f: Uint16Array, t: number): boolean {
  const tx = (t % COLS) * TILE;
  const ty = Math.floor(t / COLS) * TILE;
  for (let y = ty; y < ty + TILE; y++) for (let x = tx; x < tx + TILE; x++) if (base[y * W + x] !== f[y * W + x]) return true;
  return false;
}

/** Cells `size` pixels square merged into rectangles: runs along each row, stacked when they line up exactly. */
function cellRects(on: readonly boolean[], size: number): Rect[] {
  const cols = W / size;
  const rows = H / size;
  const open: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const done: Rect[] = [];
  const rect = (o: (typeof open)[number]): Rect => ({ x: o.x0 * size, y: o.y0 * size, w: (o.x1 - o.x0) * size, h: (o.y1 - o.y0) * size });
  for (let ty = 0; ty < rows; ty++) {
    const runs: { x0: number; x1: number }[] = [];
    for (let tx = 0; tx < cols; tx++) {
      if (!on[ty * cols + tx]) continue;
      const last = runs[runs.length - 1];
      if (last && last.x1 === tx) last.x1 = tx + 1;
      else runs.push({ x0: tx, x1: tx + 1 });
    }
    for (let i = open.length - 1; i >= 0; i--) {
      const o = open[i]!;
      const k = runs.findIndex((r) => r.x0 === o.x0 && r.x1 === o.x1);
      if (k >= 0) {
        o.y1 = ty + 1;
        runs.splice(k, 1);
      } else {
        done.push(rect(o));
        open.splice(i, 1);
      }
    }
    for (const r of runs) open.push({ ...r, y0: ty, y1: ty + 1 });
  }
  return [...done, ...open.map(rect)];
}

/** The tiles where any frame differs from the base, merged into rectangles along rows. */
export const changedRects = (base: Uint16Array, frames: readonly Uint16Array[]): Rect[] => cellRects(dirtyTiles(base, frames), TILE);

/** The camera's RBA1 file, or undefined when nothing in it moves or changes. */
export function buildAnim(base: Image, layers: readonly AnimLayer[], clears: readonly MaskClear[] = []): Uint8Array | undefined {
  const base15 = to15(base);
  // Each frame stores only the layer's tiles that differ from the base in
  // that frame. A tile equal to the base is left out unless an earlier layer
  // can draw there, so what the engine shows is unchanged: a long loop that
  // is mostly still costs only its moving frames.
  const built: { layer: AnimLayer; frames: Rect[][]; pixels: Uint16Array[] }[] = [];
  const below = new Array<boolean>(COLS * ROWS).fill(false);
  for (const layer of layers) {
    if (layer.frames.length === 0) throw new Error('an animation layer needs at least one frame');
    if ((layer.frames.length > 1 || layer.once) && (layer.ticks < 1 || layer.ticks > 255)) throw new Error(`ticks ${layer.ticks} out of range`);
    if (layer.when && (layer.when.bit < 0 || layer.when.bit >= BANK_BITS[layer.when.bank])) {
      throw new Error(`flag ${layer.when.bank}:${layer.when.bit} out of range`);
    }
    if (layer.once && !layer.when) throw new Error('a layer played once needs a flag to start it');
    const pixels = layer.frames.map(to15);
    const dirty = dirtyTiles(base15, pixels);
    if (!dirty.some(Boolean)) continue;
    const frames = pixels.map((f) => cellRects(dirty.map((d, t) => d && (below[t] || differs(base15, f, t))), TILE));
    dirty.forEach((d, t) => { if (d) below[t] = true; });
    built.push({ layer, frames, pixels });
  }
  if (!built.length) return undefined;

  const bytes: number[] = [];
  const u16 = (v: number) => bytes.push(v & 0xff, (v >> 8) & 0xff);
  bytes.push(...'RBA1'.split('').map((c) => c.charCodeAt(0)));
  u16(built.length);
  for (const { layer, frames, pixels } of built) {
    const value = (layer.when?.value === false ? 0 : 1) | (layer.once ? 2 : 0);
    bytes.push(layer.when ? layer.when.bank : 0xff, layer.when?.bit ?? 0, value, frames.length > 1 || layer.once ? layer.ticks : 0);
    u16(frames.length);
    frames.forEach((rects, k) => {
      const f = pixels[k]!;
      u16(rects.length);
      for (const r of rects) {
        u16(r.x);
        u16(r.y);
        u16(r.w);
        u16(r.h);
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) u16(f[y * W + x]!);
      }
    });
  }
  const cleared = clears.map((c) => ({ when: c.when, rects: cellRects(c.pixels, 1) })).filter((c) => c.rects.length);
  if (cleared.length > MAX_CLEARS) throw new Error(`${cleared.length} changes take masks away; the engine keeps ${MAX_CLEARS}`);
  u16(cleared.length);
  for (const { when, rects } of cleared) {
    bytes.push(when.bank, when.bit, when.value ? 1 : 0, 0);
    u16(rects.length);
    for (const r of rects) [r.x, r.y, r.w, r.h].forEach(u16);
  }
  return Uint8Array.from(bytes);
}

/**
 * The file that lays `after` over the camera's own background, always: the
 * changed pixels and no others, so a room of the player's game keeps its
 * background where it is and nothing of it is copied.
 */
export function stillPatch(base: Image, after: Image): Uint8Array {
  const from = to15(base);
  const to = to15(after);
  const rects = cellRects(Array.from(from, (px, i) => px !== to[i]), 1);
  const words = [1, 0x00ff, 1, 1, rects.length];
  for (const r of rects) {
    words.push(r.x, r.y, r.w, r.h);
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) words.push(to[y * W + x]!);
  }
  words.push(0);
  return Uint8Array.from([...'RBA1'].map((c) => c.charCodeAt(0)).concat(words.flatMap((v) => [v & 0xff, v >> 8])));
}

/** objspr\anm0<stage><room, two decimal digits><camera>.dat, beside the mask paks (BgAnim_Load). */
export const animFileName = (stage: number, room: number, camera: number) =>
  `ANM0${stage}${String(room).padStart(2, '0')}${camera}.dat`;
