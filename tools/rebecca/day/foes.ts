// The enemies of her day's kit rooms, as the plan names them
// (plan/day.ts, each place's `enemies`), placed by the room's own floor:
// spread out, clear of walls, gaps and doors, and as far as the room allows
// from where she comes in, facing that way. scripts.ts writes them into the
// rooms' init scripts. The hand-written rooms (the yard, the bridge, the
// trail) place their own. The gondola car's crows are at its windows,
// outside it: the ride's cutscene, not the room.
//
// Each enemy has a kill flag of its own (enemy operand 3, g_EnemiesFlags), so
// once dead it stays dead: 186-254, which no shipped room uses, less 200 (the
// yard's Cerberus) and 253-254 (the trail's crows). The operands are the commonest ones RE1's own rooms give
// each kind (`rae script` over every RDT).

export type Rect = { x0: number; z0: number; x1: number; z1: number };
export interface Floor {
  readonly bounds: Rect;
  readonly walls: readonly (Rect & { shape: 'box' | 'circle' })[];
  readonly voids?: readonly Rect[];
  /** Door zones, and where she arrives through each. */
  readonly doors: readonly { zone: Rect; arrive: { x: number; z: number } }[];
}

/** A zombie's cries, the WAVs RE1's own rows give its zombies, by the slot each plays. */
const ZOMBIE_CRIES = ['z_taore', 'z_ftL', 'z_ftR', 'z_kamu', 'z_osou', 'z_unaruA', 'z_head', 'z_Hkick', 'z_Ugoron', 'z_unaruB'];

/**
 * Entity id (cmd_enemy_set operand 1), behaviour byte, and collision records,
 * as RE1 places each kind; and its cries, the WAVs RE1's own rooms give that
 * kind in their sound rows (src/game/SoundTables.cpp), by the slot it plays.
 * The camp's loggers are RE1's three zombie bodies with skins of ours, which
 * her mode loads for the camp's stages only (npc/zombies.ts); a zombie
 * anywhere else is RE1's.
 */
export const FOE_KINDS = {
  zombie: { id: 17, behavior: 0, sca: 2, sounds: ZOMBIE_CRIES },
  /** A faller in flannel and jeans, on RE1's first zombie. */
  faller: { id: 0, behavior: 0, sca: 2, sounds: ZOMBIE_CRIES },
  /** A bucker in his undershirt and chaps, on the naked zombie; behaviour 4 wanders, as RE1 places that body. */
  bucker: { id: 1, behavior: 4, sca: 2, sounds: ZOMBIE_CRIES },
  /** A rigger in a waxed coat and a hard hat, on the green-coated zombie. */
  rigger: { id: 17, behavior: 0, sca: 2, sounds: ZOMBIE_CRIES },
  cerberus: { id: 2, behavior: 1, sca: 2, sounds: ['cer_foot', 'cer_taoA', 'cer_unar', 'cer_bite', 'cer_cryA', 'cer_taoB', 'cer_jkMX', 'cer_kamu', 'cer_cryB', 'cer_runMX'] },
  crow: { id: 5, behavior: 0, sca: 2, sounds: ['RVcar1', 'RVpat', 'RVcar2', 'RVwing1', 'RVwing2', 'RVfryed'] },
  adder: { id: 10, behavior: 1, sca: 1, sounds: ['PY_mena', 'PY_hit2', 'PY_fall'] },
  spinner: { id: 3, behavior: 2, sca: 2, sounds: ['kuasi_A', 'kuasi_B', 'kuasi_C', 'sp_rakk', 'sp_atck', 'sp_bomb', 'sp_fumu', 'sp_Doku', 'sp_sanj2'] },
} as const;
export type Kind = keyof typeof FOE_KINDS;

/**
 * An enemy plays sound slot n of its block, block * 10 + n (Snd_em), the
 * block being cmd_enemy_set's last byte. Each set of cries in a room takes
 * the next block, in the order the room lists its kinds; kinds that cry
 * alike (the loggers) share one. Two at most: the room's things sound from
 * slot 20 (sound/script.ts).
 */
const BLOCKS = 2;
function soundBlocks(slug: string, foes: Record<string, readonly FoeGroup[]>): Map<Kind, number> {
  const kinds = [...new Set((foes[slug] ?? []).map(([kind]) => kind))];
  const cries = [...new Set(kinds.map((k) => FOE_KINDS[k].sounds))];
  if (cries.length > BLOCKS) throw new Error(`${slug}: ${cries.length} kinds of enemy cries (${kinds.join(', ')}); a room has sound for ${BLOCKS}`);
  return new Map(kinds.map((k) => [k, cries.indexOf(FOE_KINDS[k].sounds)]));
}


/**
 * When a group is there: from the step that brings it (a plan step's
 * `stirs`) and until the step that takes it away (the kennels' pack, once
 * penned). Without either it is there from the start.
 */
export interface When {
  readonly after?: string;
  readonly until?: string;
}
export type FoeGroup = readonly [Kind, number] | readonly [Kind, number, When];

/** What each kit room holds, from the plan. */
export const FOES: Record<string, readonly FoeGroup[]> = {
  platform: [['crow', 2]],
  woods: [['cerberus', 2]],
  den: [['cerberus', 1]],
  'logging-road': [['faller', 1]],
  // The bell calls them to the mess hall; the cutters' noise brings two more
  // out, unless the bell has called those in to supper too.
  // The two the cutters' noise brings out of the workshop are its buckers, chaps and all.
  'camp-yard': [['faller', 2, { until: 'ring-bell' }], ['rigger', 1, { until: 'ring-bell' }], ['bucker', 2, { after: 'workshop-cut', until: 'ring-bell' }]],
  bunkhouse: [['bucker', 1]],
  mess: [['faller', 1], ['rigger', 1], ['bucker', 1, { after: 'ring-bell' }], ['faller', 1, { after: 'ring-bell' }]],
  depot: [['adder', 2]],
  // The running mill draws loggers to the sawmill and the flume head.
  sawmill: [['bucker', 2], ['rigger', 1, { after: 'mill-race' }]],
  flume: [['rigger', 1, { after: 'mill-race' }]],
  pond: [['faller', 1]],
  road: [['crow', 3]],
  // The generator's noise brings a dog down the gully.
  washout: [['adder', 2], ['cerberus', 1, { after: 'generator-on' }]],
  'tower-stairs': [['crow', 2]],
  'tower-top': [['crow', 2]],
  'line-track': [['adder', 2]],
  'east-path': [['crow', 2]],
  quarry: [['cerberus', 1]],
  // Winding the rockfall clear with the crank, out in the open, brings a dog
  // over from the quarry. The dynamite is over before one can come.
  'mine-entrance': [['cerberus', 1, { after: 'rockfall-wound' }]],
  // Draining the mine flushes spiders up out of the sump.
  tunnel: [['spinner', 1], ['spinner', 2, { after: 'drain' }]],
  junction: [['spinner', 2]],
  gallery: [['zombie', 1]],
  'summit-trail': [['crow', 3]],
  pylon: [['crow', 2]],
  'valley-path': [['cerberus', 1]],
  creek: [['adder', 2]],
  'estate-wall': [['crow', 2]],
  // The pack, until penned with the dog meat (or shot).
  kennels: [['cerberus', 3, { until: 'pen-pack' }]],
  // The coal chute's iron rings out, and the pack comes unless it is penned.
  'back-garden': [['zombie', 1], ['cerberus', 2, { after: 'coal-chute', until: 'pen-pack' }]],
  cellar: [['zombie', 1]],
};

/** Kill flags for the kit rooms' enemies, in order: 186-252 less 200; the trail's crows have 253 and 254. */
export const KILL_FLAGS = Array.from({ length: 252 - 186 + 1 }, (_, i) => 186 + i).filter((f) => f !== 200);

const STEP = 340; // a fifth of a metre
const EDGE = 700; // from the floor's edge
const WALL = 600; // from a wall or a gap
const DOOR = 1200; // from a door's zone
const SPREAD = 2000; // between two enemies

const outside = (x: number, z: number, r: Rect, pad: number) => x < r.x0 - pad || x > r.x1 + pad || z < r.z0 - pad || z > r.z1 + pad;
const toRect = (x: number, z: number, r: Rect) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/**
 * Points of floor a fifth of a metre apart that something can stand on:
 * clear of walls, gaps and the floor's edge by `pad` (the edge by a little
 * more), and of doors' zones by `door`.
 */
export function freeFloor(floor: Floor, pad = WALL, door = DOOR): { x: number; z: number }[] {
  const b = floor.bounds;
  const free: { x: number; z: number }[] = [];
  // The floor's edge is a wall too: as far from it, and a little more.
  const edge = pad + EDGE - WALL;
  for (let x = b.x0 + edge; x <= b.x1 - edge; x += STEP)
    for (let z = b.z0 + edge; z <= b.z1 - edge; z += STEP) {
      if (!floor.walls.every((w) => outside(x, z, w, pad))) continue;
      if (!(floor.voids ?? []).every((v) => outside(x, z, v, pad))) continue;
      if (floor.doors.some((d) => toRect(x, z, d.zone) < door)) continue;
      free.push({ x, z });
    }
  return free;
}

/** Where `count` enemies stand: free floor, the first farthest from her arrivals, each next farthest from those and the others. */
export function place(floor: Floor, count: number): { x: number; z: number }[] {
  const free = freeFloor(floor);
  const arrivals = floor.doors.map((d) => d.arrive);
  const chosen: { x: number; z: number }[] = [];
  for (let k = 0; k < count; k++) {
    let best: { x: number; z: number } | undefined;
    let bestScore = -1;
    for (const p of free) {
      if (chosen.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < SPREAD)) continue;
      const score = Math.min(...arrivals.map((a) => Math.hypot(a.x - p.x, a.z - p.z)), ...chosen.map((c) => Math.hypot(c.x - p.x, c.z - p.z)));
      if (score > bestScore) [best, bestScore] = [p, score];
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}

/**
 * Where a room's enemies start, in the order of its groups, when the room
 * says rather than place(): a room whose views were cut around where its
 * enemies stand (rooms.ts CAMERA_COVER, cover.test.ts), so that a change to
 * its floor does not move them.
 */
export const STARTS: Readonly<Record<string, readonly { x: number; z: number }[]>> = {
  // The third run's dog where view 0's cover is cut for him. The other two
  // started in the strips behind the hut and the runs, which she cannot walk
  // since the views were added; they start on the yard and by the hut door,
  // where no view draws them over the scenery in front of them.
  kennels: [{ x: 16000, z: 13620 }, { x: 6480, z: 16000 }, { x: 21100, z: 10220 }],
};

/** The angle that faces from one point toward another: 0 faces +X, 0x400 -Z, 0xC00 +Z. */
export const facing = (from: { x: number; z: number }, to: { x: number; z: number }) =>
  ((Math.round((Math.atan2(-(to.z - from.z), to.x - from.x) / (2 * Math.PI)) * 4096) % 4096) + 4096) % 4096;

/**
 * The room's enemy() lines; `flags` supplies kill flags and is consumed.
 * Slots count up from `slot`. A group with a `When` stands inside the test
 * `test` writes for it.
 */
export function foeLines(slug: string, floor: Floor, flags: number[], slot = 0, test?: (w: When) => string, foes = FOES): string[] {
  const lines: string[] = [];
  // Every group of the room is placed in one spread, so one a step brings
  // never stands where another already does.
  const groups = foes[slug] ?? [];
  const blocks = soundBlocks(slug, foes);
  const total = groups.reduce((n, [, count]) => n + count, 0);
  const all = STARTS[slug] ? [...STARTS[slug]] : place(floor, total);
  if (all.length < total) throw new Error(`${slug}: room for ${all.length} of ${total} enemies`);
  for (const [kind, count, when] of groups) {
    const group: string[] = [];
    const k = FOE_KINDS[kind];
    const spots = all.splice(0, count);
    for (const p of spots) {
      const flag = flags.shift();
      if (flag === undefined) throw new Error(`${slug}: no kill flag left`);
      const near = floor.doors.map((d) => d.arrive).sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z))[0];
      const angle = near ? facing(p, near) : 0;
      group.push(`enemy(${k.id}, ${k.behavior}, ${flag}, 1, ${k.sca}, 0, 0, ${angle}, 0, 0, ${p.x}, 0, ${p.z}, ${slot++}, 0, 0, ${blocks.get(kind)});  // a ${kind}`);
    }
    if (when && (when.after || when.until)) {
      if (!test) throw new Error(`${slug}: enemies that come or go with a step need a flag test`);
      lines.push(`if (${test(when)}) {`, ...group.map((l) => `    ${l}`), '}');
    } else lines.push(...group);
  }
  return lines;
}
