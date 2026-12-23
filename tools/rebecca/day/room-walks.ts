// The walks she takes through a room, and what its cameras make of them: from
// where each door puts her to every door and thing she can use, and back. A
// camera that shows most of a room well can still lose her on the one path
// everybody takes, which a share of the floor does not say.
import { planPath, type Shape } from '../../harness/room-map.ts';
import { badness, LOST, type FloorScene, type Rect } from './floors.ts';
import type { Point } from './quads.ts';
import type { Script } from './walkable.ts';

/** How far apart the points of a walk are: she runs that in a frame, and walks it in two. */
const STRIDE = 190;
const PACES = [1, 2] as const;
/** A cut away and straight back within this many frames is a flash. */
const FLASH = 30;
/** So is a view between two others held for fewer frames than this: RE1's own rooms hold nine in ten for longer. */
const BLINK = 10;
/** What a flash costs, in steps of her out of sight. */
const FLASH_COST = 15;
/** How thick the wall round the floor is taken to be. */
const EDGE = 2000;

export interface WalkedRoom extends FloorScene {
  readonly walls: (Rect & { shape?: string })[];
}

/** Where she is at a point of a walk, and how badly each camera shows her there (floors.ts badness). */
export interface Step {
  readonly at: Point;
  readonly bad: readonly number[];
  /** The cameras that lose her here while another would show her. */
  readonly loses: readonly boolean[];
}

/** From a door in to a thing to use, and the same way back. */
export interface Walk {
  readonly out: readonly Step[];
  readonly back: readonly Step[];
}

/** The camera whose trigger she is in at a point, with `camera` on screen; `camera` itself in none. */
export type Cut = (camera: number, step: Pick<Step, 'at'>) => number;

function shapesOf(room: WalkedRoom): Shape[] {
  const { x0, z0, x1, z1 } = room.bounds;
  const box = (r: Rect, kind: Shape['kind'] = 'box'): Shape => ({ kind, xMin: r.x0, zMin: r.z0, xMax: r.x1, zMax: r.z1 });
  return [
    ...room.walls.map((w) => box(w, w.shape === 'circle' ? 'circle' : 'box')),
    box({ x0: x0 - EDGE, z0: z0 - EDGE, x1: x0, z1: z1 + EDGE }),
    box({ x0: x1, z0: z0 - EDGE, x1: x1 + EDGE, z1: z1 + EDGE }),
    box({ x0: x0 - EDGE, z0: z0 - EDGE, x1: x1 + EDGE, z1: z0 }),
    box({ x0: x0 - EDGE, z0: z1, x1: x1 + EDGE, z1: z1 + EDGE }),
  ];
}

/** The points of a path a stride apart. */
function strides(path: readonly { x: number; z: number }[]): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / STRIDE));
    for (let k = 0; k < n; k++) out.push([a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n]);
  }
  return out;
}

/** A view shows her at badness up to this, if only just: worse than this and her head is hidden. */
const SHOWN = 2.5;
/** And loses her for nothing only if it is this much worse than that view. */
const CLEARLY = 0.5;

/** What the cameras make of her standing at a point. */
export function stepAt(scene: FloorScene, depths: readonly (Float32Array | undefined)[], at: Point): Step {
  const bad = scene.cameras.map((_, c) => badness(scene, c, at[0], at[1], depths[c]));
  const best = Math.min(...bad);
  return { at, bad, loses: bad.map((b) => best <= SHOWN && b > Math.max(LOST, best + CLEARLY)) };
}

export function walksThrough(room: WalkedRoom, script: Script, depths: readonly (Float32Array | undefined)[]): Walk[] {
  const shapes = shapesOf(room);
  const starts = new Map(script.arrivals.map((a) => [`${a.x},${a.z}`, a]));
  const ends = new Map(script.zones.map(({ zone: r }) => [`${r.x0},${r.z0},${r.x1},${r.z1}`, r]));
  const walks: Walk[] = [];
  for (const s of starts.values()) {
    for (const r of ends.values()) {
      const path = planPath(shapes, s.x, s.z, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
      if (!path) continue;
      const out = strides([{ x: s.x, z: s.z }, ...path]).map((at) => stepAt(room, depths, at));
      if (out.length > 1) walks.push({ out, back: [...out].reverse() });
    }
  }
  return walks;
}

/** How many frames ahead a cut looks in her mode (Room.cpp CAMERA_LOOK_AHEAD). */
const LOOK_AHEAD = 15;

/** Where she was, and how many frames ago; nothing as a room loads. */
export interface Before {
  readonly at: Point;
  readonly frames: number;
}

/** Whether `to` would cut away again within LOOK_AHEAD frames if she keeps going as she is (Room.cpp camera_only_flashes). */
function onlyFlashes(cut: Cut, to: number, [x, z]: Point, { at: [px, pz], frames }: Before): boolean {
  if (x === px && z === pz) return false;
  for (let i = 1; i * frames <= LOOK_AHEAD; i++) if (cut(to, { at: [x + (x - px) * i, z + (z - pz) * i] }) !== to) return true;
  return false;
}

/** The camera on screen after `camera` was (Room.cpp check_camera_switch), with her at a point. */
export function nextCamera(cut: Cut, camera: number, step: Pick<Step, 'at'>, before: Before | undefined): number {
  const to = cut(camera, step);
  return to !== camera && before && onlyFlashes(cut, to, step.at, before) ? camera : to;
}

export interface Toll {
  /** Steps a camera loses her at while another one of the room would show her. */
  readonly lost: number;
  /** Cuts to a view held for a moment, from one that showed her all through it. */
  readonly flashes: number;
  readonly steps: number;
}

/** A toll as a share of the steps taken. */
export const tollOf = (t: Toll) => (t.lost + t.flashes * FLASH_COST) / Math.max(1, t.steps);

/** Takes every walk at each pace, starting each on the first camera as a room does when it loads, and hands `miss` each step a camera loses her at for nothing. */
export function walkToll(cut: Cut, walks: readonly Walk[], miss: (s: Step) => void = () => {}): Toll {
  let lost = 0;
  let flashes = 0;
  let count = 0;
  const take = (steps: readonly Step[], from: number, frames: number): number => {
    let camera = from;
    let previous = -1;
    let held = Infinity;
    let stayed = false;
    let before: Before | undefined;
    for (const step of steps) {
      const { bad, loses } = step;
      const to = nextCamera(cut, camera, step, before);
      before = { at: step.at, frames };
      if (to !== camera) {
        if (stayed && held < (to === previous ? FLASH : BLINK)) flashes++;
        previous = camera;
        camera = to;
        held = 0;
        stayed = true;
      }
      held += frames;
      count++;
      stayed &&= bad[previous]! <= LOST;
      if (loses[camera]) {
        lost++;
        miss(step);
      }
    }
    return camera;
  };
  for (const frames of PACES) for (const w of walks) take(w.back, take(w.out, 0, frames), frames);
  return { lost, flashes, steps: count };
}
