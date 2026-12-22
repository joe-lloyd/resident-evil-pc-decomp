// Her day with the shotgun, from its unlock to the first shot: the credits
// scene unlocks it, OPTIONS > BONUS switches it on, a new game puts it in her
// hands in place of the Beretta, and the rooms lay shells where their rounds
// would lie. With it switched off again, a new game has the Beretta and the
// rounds.
//
//   PORT=7811 node tools/harness/tests/shotgun.ts [<outdir>]
//
// Needs the engine and the REB overlay deployed. The player's bonus.dat is put
// back as it was. Pictures go to <outdir>. Exits 1 if anything is not so.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetch, open, remove, type Session } from '../lab.ts';
import { Key, type GameLink } from '../link.ts';
import { headingTo, settle } from '../flows.ts';
import { snapshot } from '../snapshot.ts';
import { Bank, flag, type GameState } from '../state.ts';
import { dayRooms } from '../../rebecca/day/rooms.ts';
import { SHOTGUN_DAY } from '../../rebecca/day/supplies.ts';
import { CUT_FLAGS } from '../../rebecca/day/cutscenes.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const dayDir = path.join(here, '..', '..', 'rebecca', 'day');
const outDir = process.argv[2] ?? '/tmp/rebecca-shotgun-day';
mkdirSync(outDir, { recursive: true });
const port = Number(process.env.PORT ?? 7811);
const host = process.env.RE1_LAB_HOST ?? 'jellybingus';
const bonusFile = `${process.env.RE1_LAB_GAME_DIR ?? 'D:\\Games\\RE1-decomp'}\\SAVE\\bonus.dat`;
const ITEM = { beretta: 2, shotgun: 3, clip: 11, shells: 12 } as const;
/** bonus.dat (src/game/Bonus.cpp): the unlocked weapons, the switched-on ones, and her shotgun's bit in both. */
const [UNLOCKED, SWITCHED_ON, HER_SHOTGUN] = [6, 7, 1 << 4];
/** Chris has met her (RE1's own flag): the credits follow it. */
const MET = 36;
/** How far from the pickup's middle she stands. */
const STEP = 700;

const failed: string[] = [];
const expect = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) failed.push(what);
};
const local = path.join(outDir, 'bonus.dat');
function readBonus(): Buffer | undefined {
  rmSync(local, { force: true });
  try {
    fetch(bonusFile, local);
  } catch {
    return undefined;
  }
  return existsSync(local) ? readFileSync(local) : undefined;
}
function writeBonus(data: Buffer): void {
  writeFileSync(local, data);
  execFileSync('scp', ['-q', '-o', 'BatchMode=yes', local, `${host}:${bonusFile.replace(/\\/g, '/')}`]);
}

/** The room's pickup of `item`, by its room script. */
function pickupAt(slug: string, item: number): { x: number; z: number } {
  const script = readFileSync(path.join(dayDir, slug, 'room.c'), 'utf8');
  const m = new RegExp(`item_aot_set\\(\\d+, (\\d+), (\\d+), (\\d+), (\\d+), ${item}, `).exec(script);
  if (!m) throw new Error(`${slug}/room.c has no pickup for item ${item} (run day/scripts.ts)`);
  const [x, z, w, d] = m.slice(1).map(Number) as [number, number, number, number];
  return { x: x + w / 2, z: z + d / 2 };
}

async function goTo(link: GameLink, stage: number, room: number): Promise<GameState> {
  await link.room(stage, room);
  return settle(link, (s) => s.stage === stage && s.room === room);
}

/** Stand her by the room's rounds and take what lies there; the item it was, and how many. */
async function takeRounds(link: GameLink, slug: string, name: string): Promise<{ id: number; qty: number } | undefined> {
  const spec = dayRooms.find((r) => r.slug === slug)!;
  const before = (await goTo(link, spec.stage, spec.room)).items.map((it) => ({ ...it }));
  const at = pickupAt(slug, ITEM.clip);
  const { bounds: b } = JSON.parse(readFileSync(path.join(dayDir, slug, 'renders', 'room.json'), 'utf8')) as { bounds: { x0: number; z0: number; x1: number; z1: number } };
  const [mx, mz] = [(b.x0 + b.x1) / 2 - at.x, (b.z0 + b.z1) / 2 - at.z];
  const len = Math.hypot(mx, mz) || 1;
  const [x, z] = [Math.round(at.x + (mx / len) * STEP), Math.round(at.z + (mz / len) * STEP)];
  await link.place(x, z, headingTo(x, z, at.x, at.z));
  await link.frames(30);
  await snapshot(link, outDir, `${name}-${slug}`);
  for (let i = 0; i < 2; i++) {
    await link.tap(Key.action, 3);
    await link.frames(40);
  }
  const after = (await settle(link)).items;
  const held = (items: GameState['items'], id: number) => items.reduce((n, it) => (it.id === id ? n + it.qty : n), 0);
  for (const id of [ITEM.clip, ITEM.shells]) {
    const qty = held(after, id) - held(before, id);
    if (qty > 0) return { id, qty };
  }
  return undefined;
}

async function newGame(): Promise<{ session: Session; start: GameState }> {
  const session = await open(port, '--mode REB --boot rebecca:1:27');
  await session.link.waitFor((s) => s.play, 'gameplay', 120_000);
  await session.link.god(true);
  for (let f = 186; f <= 254; f++) await session.link.setFlag(Bank.enemies, f, true);
  return { session, start: await settle(session.link) };
}

const had = readBonus();
try {
  if (had) remove(bonusFile);
  {
    const { session, start } = await newGame();
    const { link } = session;
    try {
      expect(start.items[0]!.id === ITEM.beretta && start.items[0]!.qty === 15, 'before the unlock she starts with her Beretta and 15 rounds');
      expect(!flag(start, Bank.common, SHOTGUN_DAY), 'and it is no shotgun day');
      const got = await takeRounds(link, 'crash', 'pistol');
      expect(got?.id === ITEM.clip && got.qty === 15, `the crash has a clip of 15 (got ${JSON.stringify(got)})`);
      await link.setFlag(Bank.common, CUT_FLAGS.get('cut-sleep')!, true);
      await link.setFlag(Bank.common, MET, true);
      await link.room(0, 0);
      const s = await settle(link, (t) => flag(t, Bank.common, CUT_FLAGS.get('cut-credits')!), 300_000);
      expect(flag(s, Bank.common, CUT_FLAGS.get('cut-credits')!), 'her credits play');
      await snapshot(link, outDir, 'after-credits');
    } finally {
      session.end();
    }
  }
  const unlocked = readBonus();
  expect(unlocked !== undefined && (unlocked[UNLOCKED]! & HER_SHOTGUN) !== 0, 'the credits unlock her shotgun');
  expect(unlocked !== undefined && (unlocked[SWITCHED_ON]! & HER_SHOTGUN) === 0, 'and leave it switched off');
  if (unlocked) {
    unlocked[SWITCHED_ON]! |= HER_SHOTGUN; // as OPTIONS > BONUS does
    writeBonus(unlocked);
    const { session, start } = await newGame();
    const { link } = session;
    try {
      expect(start.items[0]!.id === ITEM.shotgun && start.items[0]!.qty === 7, 'switched on, she starts with the shotgun and seven shells');
      expect(!start.items.some((it) => it.id === ITEM.beretta), 'and without the Beretta');
      expect(start.player.weapon === 1, 'the shotgun is in her hands');
      expect(flag(start, Bank.common, SHOTGUN_DAY), 'and it is a shotgun day');
      for (const [slug, qty] of [['crash', 7], ['tower-top', 7], ['cellar', 3]] as const) {
        const got = await takeRounds(link, slug, 'shotgun');
        expect(got?.id === ITEM.shells && got.qty === qty, `${slug} has ${qty} shells in place of its rounds (got ${JSON.stringify(got)})`);
      }
      await link.down(Key.aim);
      await link.frames(30);
      await link.tap(Key.action, 2);
      await link.frames(6);
      await snapshot(link, outDir, 'shotgun-fire');
      await link.release();
      await link.frames(40);
      const left = (await link.state()).items[0]!.qty;
      expect(left === 6, `one shot leaves six shells in it (${left})`);
    } finally {
      session.end();
    }
  }
} finally {
  if (had) writeBonus(had);
  else remove(bonusFile);
}
console.log(failed.length ? `failed: ${failed.join('; ')}` : 'her day with the shotgun unlocks, starts and finds its shells');
process.exit(failed.length ? 1 : 0);
