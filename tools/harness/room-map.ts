// Path planning from a room's own collision data (the .blk boundaries at
// RDT+0x4C, docs/RDT_FILE_FORMAT.md): rasterise the blocking shapes, grown by
// the player's radius, into a grid and search it with A*. Shapes are boxes
// stored max corner first, or circles whose radius is half the X extent.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface Shape {
  kind: 'box' | 'circle';
  xMin: number;
  zMin: number;
  xMax: number;
  zMax: number;
}

const CELL = 150;
const PLAYER_RADIUS = 380;

/** The room file the game would load: the overlay's copy first, then the base data. */
export function roomFile(dirs: string[], stage: number, room: number): string {
  const digit = stage + 1;
  const name = `ROOM${digit}${room.toString(16).toUpperCase().padStart(2, '0')}0.RDT`;
  for (const dir of dirs) {
    const p = path.join(dir, `Stage${digit}`, name);
    if (existsSync(p)) return p;
  }
  throw new Error(`${name} not found in ${dirs.join(', ')}`);
}

/** A new game gives the player 0x10 (PlayerEntity +0xDC, GameStart.cpp). */
export const NEW_GAME_COLLISION_FLAGS = 0x10;

/**
 * The shapes that block a character with these collision flags, the way
 * check_room_collision (RoomCollision.cpp) treats them: the push shapes 1, 3
 * and 5, except shape 5 while flag 0x10 is set, and except records without
 * flag 0x100 while flag 0x04 is set (they are floor zones then).
 */
export function collisionShapes(rdt: Uint8Array, collisionFlags = NEW_GAME_COLLISION_FLAGS): Shape[] {
  const view = new DataView(rdt.buffer, rdt.byteOffset, rdt.byteLength);
  const at = view.getUint32(0x4c, true);
  let count = 0;
  for (let q = 0; q < 4; q++) count += view.getInt32(at + 4 + q * 4, true);
  const seen = new Set<string>();
  const shapes: Shape[] = [];
  for (let i = 0; i < count; i++) {
    const r = at + 0x18 + i * 12;
    // Coordinates are unsigned, like the camera zones: an east wall reads
    // xMax 32958, not -32578.
    const xMax = view.getUint16(r, true);
    const zMax = view.getUint16(r + 2, true);
    const xMin = view.getUint16(r + 4, true);
    const zMin = view.getUint16(r + 6, true);
    const shape = view.getUint16(r + 8, true) & 0xff;
    const flags = view.getUint16(r + 10, true);
    if (![1, 3, 5].includes(shape)) continue;
    if (shape === 5 && (collisionFlags & 0x10) !== 0) continue;
    if ((collisionFlags & 0x04) !== 0 && (flags & 0x100) === 0) continue;
    const key = `${xMin},${zMin},${xMax},${zMax},${shape}`;
    if (seen.has(key)) continue; // records crossing a quadrant split are repeated
    seen.add(key);
    shapes.push({ kind: shape === 3 ? 'circle' : 'box', xMin, zMin, xMax, zMax });
  }
  return shapes;
}

export function blocked(shapes: Shape[], x: number, z: number, margin = PLAYER_RADIUS): boolean {
  for (const s of shapes) {
    if (s.kind === 'circle') {
      const cx = (s.xMin + s.xMax) / 2;
      const cz = (s.zMin + s.zMax) / 2;
      const r = (s.xMax - s.xMin) / 2 + margin;
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    } else if (x > s.xMin - margin && x < s.xMax + margin && z > s.zMin - margin && z < s.zMax + margin) {
      return true;
    }
  }
  return false;
}

/**
 * Whether the room's collision stands between two points, as a shot sees it:
 * the engine stops a shot at the room's collision (check_weapon_line_of_sight,
 * WeaponDamage.cpp), so a zombie behind a partition cannot be hit. The ends
 * are left out, where the bodies stand against a wall.
 */
export function sightBlocked(shapes: Shape[], ax: number, az: number, bx: number, bz: number): boolean {
  const length = Math.hypot(bx - ax, bz - az);
  for (let d = 300; d < length - 300; d += 100) {
    if (blocked(shapes, ax + ((bx - ax) * d) / length, az + ((bz - az) * d) / length, 0)) return true;
  }
  return false;
}

/**
 * Waypoints from (fromX, fromZ) to (toX, toZ), or undefined when the grid has
 * no way through. The goal may sit inside a blocked cell (a door zone in a
 * wall): the search ends at the nearest free cell instead.
 */
export function planPath(shapes: Shape[], fromX: number, fromZ: number, toX: number, toZ: number): { x: number; z: number }[] | undefined {
  const xs = shapes.flatMap((s) => [s.xMin, s.xMax]).concat([fromX, toX]);
  const zs = shapes.flatMap((s) => [s.zMin, s.zMax]).concat([fromZ, toZ]);
  const x0 = Math.min(...xs) - 2 * CELL;
  const z0 = Math.min(...zs) - 2 * CELL;
  const w = Math.ceil((Math.max(...xs) + 2 * CELL - x0) / CELL);
  const h = Math.ceil((Math.max(...zs) + 2 * CELL - z0) / CELL);
  const cx = (i: number) => x0 + (i % w) * CELL + CELL / 2;
  const cz = (i: number) => z0 + Math.floor(i / w) * CELL + CELL / 2;
  const cellOf = (x: number, z: number) => Math.floor((z - z0) / CELL) * w + Math.floor((x - x0) / CELL);
  const free = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) free[i] = blocked(shapes, cx(i), cz(i)) ? 0 : 1;

  const start = cellOf(fromX, fromZ);
  // She is standing there, whatever the grid says, and the margin round the
  // walls is wider than the engine's own: let her step out of it.
  for (let i = 0; i < w * h; i++) {
    if (Math.hypot(cx(i) - fromX, cz(i) - fromZ) <= PLAYER_RADIUS + CELL) free[i] = 1;
  }
  const goal = cellOf(toX, toZ);
  const g = new Float64Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const hdist = (i: number) => Math.hypot(cx(i) - toX, cz(i) - toZ);
  const open = new OpenCells(w * h);
  g[start] = 0;
  open.add(start, g[start] + hdist(start), g[start]);
  let best = start;
  for (let cur = open.pop(g); cur >= 0; cur = open.pop(g)) {
    if (hdist(cur) < hdist(best)) best = cur;
    if (cur === goal) break;
    const x = cur % w;
    const y = Math.floor(cur / w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (!free[n] || (dx && dy && (!free[y * w + nx] || !free[ny * w + x]))) continue;
      const cost = g[cur] + (dx && dy ? Math.SQRT2 : 1);
      if (cost < g[n]) {
        g[n] = cost;
        came[n] = cur;
        open.add(n, cost + hdist(n), cost);
      }
    }
  }
  const end = g[goal] < Infinity ? goal : best;
  if (end === start && hdist(start) > 3 * CELL) return undefined;
  const cells: number[] = [];
  for (let c = end; c !== -1; c = came[c]) cells.unshift(c);

  // Keep only the cells where the straight line from the last kept point stops being clear.
  const clear = (ax: number, az: number, bx: number, bz: number) => {
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (!free[cellOf(ax + (bx - ax) * t, az + (bz - az) * t)]) return false;
    }
    return true;
  };
  const points: { x: number; z: number }[] = [];
  let ax = fromX;
  let az = fromZ;
  for (let i = 1; i < cells.length; i++) {
    if (!clear(ax, az, cx(cells[i]), cz(cells[i]))) {
      ax = cx(cells[i - 1]);
      az = cz(cells[i - 1]);
      points.push({ x: ax, z: az });
    }
  }
  points.push(g[goal] < Infinity ? { x: toX, z: toZ } : { x: cx(end), z: cz(end) });
  return points;
}

/**
 * The search's open cells, taken least f first and, among equal f, the one
 * that came into the set first. That is the order a scan of a Set of them
 * gives, so paths are what they were when the search scanned one; a goal in
 * a blocked cell made that scan visit every cell of the room, 25 s in the
 * crash site. A cell whose cost drops while it is open keeps its place in
 * that order, and the entry its old cost left behind is skipped.
 */
class OpenCells {
  private readonly heap: { f: number; seq: number; cell: number; g: number }[] = [];
  private readonly seq: Int32Array;
  private readonly isOpen: Uint8Array;
  private next = 0;

  constructor(cells: number) {
    this.seq = new Int32Array(cells);
    this.isOpen = new Uint8Array(cells);
  }

  add(cell: number, f: number, g: number): void {
    if (!this.isOpen[cell]) {
      this.isOpen[cell] = 1;
      this.seq[cell] = this.next++;
    }
    this.heap.push({ f, seq: this.seq[cell]!, cell, g });
    for (let i = this.heap.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (!this.before(i, up)) break;
      this.swap(i, up);
      i = up;
    }
  }

  /** The next cell to expand, or -1 when none is open; `g` tells a cell's current cost. */
  pop(g: Float64Array): number {
    while (this.heap.length) {
      const top = this.heap[0]!;
      const last = this.heap.pop()!;
      if (this.heap.length) {
        this.heap[0] = last;
        for (let i = 0; ; ) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < this.heap.length && this.before(l, m)) m = l;
          if (r < this.heap.length && this.before(r, m)) m = r;
          if (m === i) break;
          this.swap(i, m);
          i = m;
        }
      }
      if (this.isOpen[top.cell] && top.g === g[top.cell]) {
        this.isOpen[top.cell] = 0;
        return top.cell;
      }
    }
    return -1;
  }

  private before(a: number, b: number): boolean {
    const x = this.heap[a]!;
    const y = this.heap[b]!;
    return x.f < y.f || (x.f === y.f && x.seq < y.seq);
  }

  private swap(a: number, b: number): void {
    const t = this.heap[a]!;
    this.heap[a] = this.heap[b]!;
    this.heap[b] = t;
  }
}

export function loadShapes(dirs: string[], stage: number, room: number, collisionFlags = NEW_GAME_COLLISION_FLAGS): Shape[] {
  return collisionShapes(new Uint8Array(readFileSync(roomFile(dirs, stage, room))), collisionFlags);
}
