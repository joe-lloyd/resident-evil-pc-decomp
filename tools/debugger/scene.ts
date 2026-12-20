// Camera assets and reversible RDT exports. Reads the same sprite records as
// Room_LoadCameraSprites (0x004757c0); never writes the source asset tree.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { backgroundPath, decodeTim16, unpackPak } from '../harness/background.ts';
import { encodePng } from '../harness/image.ts';

export interface Mask {
  slot: number;
  group: number;
  offset: number;
  x: number;
  y: number;
  u: number;
  v: number;
  w: number;
  h: number;
  depth: number;
  flags: number;
  clut: number;
  coverage?: number[]; // row runs: [y, x0, x1, ...], sprite-local
}
export interface MaskEdit {
  slot: number;
  active: number;
  depth: number;
}

export function asset(dirs: string[], relative: string): string {
  // The Windows assets' casing varies between the shipped tree and REB builds.
  for (const dir of dirs) {
    let at = dir;
    for (const part of relative.split(/[\\/]/)) {
      if (existsSync(path.join(at, part))) at = path.join(at, part);
      else {
        const name = existsSync(at) && readdirSync(at).find((n) => n.toLowerCase() === part.toLowerCase());
        if (!name) {
          at = '';
          break;
        }
        at = path.join(at, name);
      }
    }
    if (at) return at;
  }
  throw new Error(`asset missing: ${relative}`);
}

export function parseMasks(bytes: Uint8Array, camera: number): { masks: Mask[]; groups: number; block: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 0x94 || !Number.isInteger(camera) || camera < 0 || camera >= v.getUint8(1))
    throw new Error('invalid camera');
  const block = v.getUint32(0x94 + camera * 0x2c, true);
  if (!block) return { masks: [], groups: 0, block };
  const groups = v.getUint32(block, true);
  if (groups > 128) throw new Error('invalid mask group count');
  const masks: Mask[] = [];
  let at = block + 4 + groups * 8;
  for (let g = 0; g < groups; g++) {
    const h = block + 4 + g * 8;
    const count = v.getUint16(h, true);
    const ox = v.getInt16(h + 4, true),
      oy = v.getInt16(h + 6, true);
    for (let i = 0; i < count; i++) {
      if (masks.length >= 128) throw new Error('more than 128 mask sprites');
      const flags = v.getUint16(at + 6, true);
      const size = (flags & 0xf1ff) >> 9;
      const explicit = (flags & 0xf000) === 0;
      masks.push({
        slot: masks.length,
        group: g + 1,
        offset: at,
        x: ox + v.getUint8(at + 2),
        y: oy + v.getUint8(at + 3),
        u: v.getUint8(at),
        v: v.getUint8(at + 1),
        w: explicit ? v.getUint16(at + 8, true) : size,
        h: explicit ? v.getUint16(at + 10, true) : size,
        depth: v.getUint16(at + 4, true),
        flags,
        clut: (v.getUint16(h + 2, true) & 0x3f) * 16,
      });
      at += explicit ? 12 : 8;
    }
  }
  return { masks, groups, block };
}

/** Exact opaque pixel coverage, including CLUT colour zero vs opaque black (0x8000). */
export function maskCoverage(tim: Uint8Array, m: Mask): number[] {
  const v = new DataView(tim.buffer, tim.byteOffset, tim.byteLength);
  if (v.getUint32(0, true) !== 0x10) throw new Error('mask texture is not a TIM');
  const type = v.getUint32(4, true);
  const bpp = type & 7;
  if (bpp > 2) throw new Error('unsupported mask TIM depth');
  const image = type & 8 ? 8 + v.getUint32(8, true) : 8;
  const words = v.getUint16(image + 8, true),
    height = v.getUint16(image + 10, true);
  const originX = v.getUint16(image + 4, true),
    originY = v.getUint16(image + 6, true);
  const perWord = [4, 2, 1][bpp];
  let page = m.flags & 31;
  const vo = page > 16 ? 256 : 0;
  if (page > 16) page -= 16;
  const factor = 1 << ((m.flags & 0x180) >> 7); // AddSprite's pageWidthFactor
  const u = factor * (page * 64 + Math.floor(m.u / factor) - originX);
  const vv = vo + m.v - originY;
  const clutOrigin = type & 8 ? v.getUint16(12, true) : 0;
  const opaque = (x: number, y: number) => {
    x += u;
    y += vv;
    if (x < 0 || y < 0 || x >= words * perWord || y >= height) return false;
    const word = v.getUint16(image + 12 + y * words * 2 + Math.floor(x / perWord) * 2, true);
    if (bpp === 2) return word !== 0;
    const index = bpp === 0 ? (word >> ((x % 4) * 4)) & 15 : (word >> ((x % 2) * 8)) & 255;
    const at = 20 + (m.clut - clutOrigin + index) * 2;
    return at >= 20 && at + 2 <= image && v.getUint16(at, true) !== 0;
  };
  const runs: number[] = [];
  for (let y = 0; y < Math.min(m.h, 240); y++) {
    for (let x = 0; x < Math.min(m.w, 320);) {
      if (!opaque(x, y)) {
        x++;
        continue;
      }
      const start = x++;
      while (x < Math.min(m.w, 320) && opaque(x, y)) x++;
      runs.push(y, start, x);
    }
  }
  return runs;
}

export function sceneRoomFile(dirs: string[], stage: number, room: number, variant = 0): string {
  if (
    !Number.isInteger(stage) ||
    stage < 0 ||
    stage > 13 ||
    !Number.isInteger(room) ||
    room < 0 ||
    room > 255 ||
    ![0, 1].includes(variant)
  )
    throw new Error('invalid room');
  const digit = (stage + 1).toString(16).toUpperCase();
  return asset(dirs, `Stage${digit}/ROOM${digit}${room.toString(16).toUpperCase().padStart(2, '0')}${variant}.RDT`);
}

export function loadScene(dirs: string[], stage: number, room: number, camera: number, variant = 0) {
  if (!Number.isInteger(stage) || stage < 0 || stage > 13 || !Number.isInteger(room) || room < 0 || room > 255)
    throw new Error('invalid room');
  const file = sceneRoomFile(dirs, stage, room, variant);
  const bytes = readFileSync(file);
  const parsed = parseMasks(bytes, camera);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const issues: string[] = [];
  if (parsed.masks.length) {
    try {
      const embedded = v.getUint32(0x94 + camera * 0x2c + 4, true);
      let tim: Uint8Array;
      if (stage >= 7 && embedded) tim = bytes.subarray(embedded);
      else {
        const digit = stage > 4 ? stage - 5 : stage;
        const name = `objspr/osp0${digit}${Math.floor(room / 10)}${room % 10}${String.fromCharCode(48 + camera)}.pak`;
        tim = unpackPak(readFileSync(asset(dirs, name)), 1024 * 1024);
      }
      for (const m of parsed.masks) m.coverage = maskCoverage(tim, m);
    } catch (err) {
      issues.push(String(err));
    }
  }
  let background: string | undefined;
  try {
    const folded = stage >= 12 ? stage - 5 : stage;
    const digit = (folded + 1).toString(16);
    const relative =
      stage <= 6
        ? backgroundPath('', stage, room, camera)
        : `Stage${digit}/RC${digit}${room.toString(16).padStart(2, '0')}${camera.toString(16)}.pak`;
    background = Buffer.from(encodePng(decodeTim16(unpackPak(readFileSync(asset(dirs, relative)), 153620)))).toString('base64');
  } catch (err) {
    issues.push(String(err));
  }
  return { file, stage, room, camera, width: 320, height: 240, masks: parsed.masks, background, issues };
}

/** Insert a replacement mask block before snd.vb, which the game reuses as a model arena. */
export function patchMasks(bytes: Uint8Array, camera: number, edits: MaskEdit[]): Uint8Array {
  const { masks, groups, block } = parseMasks(bytes, camera);
  const bySlot = new Map<number, MaskEdit>();
  for (const e of edits) {
    if (
      !Number.isInteger(e.slot) ||
      !masks[e.slot] ||
      bySlot.has(e.slot) ||
      ![0, 1].includes(e.active) ||
      !Number.isInteger(e.depth) ||
      e.depth < 0 ||
      e.depth > 65535
    )
      throw new Error('invalid mask edit');
    bySlot.set(e.slot, e);
  }
  const parts: Uint8Array[] = [];
  const head = block ? bytes.slice(block, block + 4 + groups * 8) : new Uint8Array(4);
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  for (let g = 1; g <= groups; g++) {
    const kept = masks.filter((m) => m.group === g && bySlot.get(m.slot)?.active !== 0);
    hv.setUint16(4 + (g - 1) * 8, kept.length, true);
    for (const m of kept) {
      const rec = bytes.slice(m.offset, m.offset + (m.flags & 0xf000 ? 8 : 12));
      const edit = bySlot.get(m.slot);
      if (edit) new DataView(rec.buffer, rec.byteOffset, rec.byteLength).setUint16(4, edit.depth, true);
      parts.push(rec);
    }
  }
  const sourceView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vb = sourceView.getUint32(0x90, true);
  const split = vb || bytes.length;
  if (split > bytes.length || split < 0x94) throw new Error('invalid sound-body offset');
  if (vb) {
    // Ordinary shipped/composed rooms place snd.vb last. Refuse another layout
    // rather than relocating unknown references across the insertion point.
    const check = (pointer: number) => {
      if (pointer && pointer !== 0xffffffff && pointer >= vb) throw new Error('unsupported RDT layout: data follows snd.vb');
    };
    for (let at = 0x48; at < 0x90; at += 4) check(sourceView.getUint32(at, true));
    for (const [slot, count] of [
      [0x50, sourceView.getUint8(2)],
      [0x54, sourceView.getUint8(3)],
    ]) {
      const table = sourceView.getUint32(slot, true);
      if (table) for (let i = 0; i < count * 2; i++) check(sourceView.getUint32(table + i * 4, true));
    }
    for (const slot of [0x80, 0x84]) {
      const last = sourceView.getUint32(slot, true);
      if (last && last !== 0xffffffff) for (let i = 0; i < 8; i++) check(sourceView.getUint32(last - i * 4, true));
    }
    for (let cam = 0; cam < sourceView.getUint8(1); cam++) {
      check(sourceView.getUint32(0x94 + cam * 44, true));
      check(sourceView.getUint32(0x98 + cam * 44, true));
    }
  }
  const at = (split + 3) & ~3;
  const blockLength = head.length + parts.reduce((n, p) => n + p.length, 0);
  const extra = (at - split + blockLength + 3) & ~3;
  const out = new Uint8Array(bytes.length + extra);
  out.set(bytes.subarray(0, split));
  out.set(head, at);
  out.set(bytes.subarray(split), split + extra);
  const view = new DataView(out.buffer);
  view.setUint32(0x94 + camera * 0x2c, at, true);
  if (vb) view.setUint32(0x90, vb + extra, true);
  let dst = at + head.length;
  for (const p of parts) {
    out.set(p, dst);
    dst += p.length;
  }
  return out;
}
