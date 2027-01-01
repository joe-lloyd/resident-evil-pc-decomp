// The save room's trapdoor in her overlay: rendered on a transparent film by
// hatch.py, through the room's own six cameras, and laid by the engine
// (src/game/BgAnim.cpp) over the player's own backgrounds. Her overlay holds
// the trapdoor's pixels alone. Whole backgrounds in it would be Capcom's
// pictures, packed again so that the patch could not copy them from the
// player's files and carried them itself.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, type Image } from '../../harness/image.ts';
import { decodeTim16, IMAGE_BYTES, TIM_HEADER_BYTES, unpackPak } from '../../harness/background.ts';
import { animFileName, stillPatch } from '../bganim.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CAMERAS = 6;

/** `over` laid on `under` by its alpha. */
export function composite(under: Image, over: Image): Image {
  const alpha = over.alpha;
  if (!alpha) throw new Error('the trapdoor render has no alpha');
  if (under.width !== over.width || under.height !== over.height) throw new Error('the trapdoor render and the background differ in size');
  const rgb = Uint8Array.from(under.rgb, (u, i) => {
    const a = alpha[Math.floor(i / 3)]! / 255;
    return Math.round(u * (1 - a) + over.rgb[i]! * a);
  });
  return { width: under.width, height: under.height, rgb };
}

/** The objspr file for each camera: the trapdoor, over the player's background. */
export function saveRoomFiles(readPak: (name: string) => Uint8Array): { name: string; bytes: Uint8Array }[] {
  return Array.from({ length: CAMERAS }, (_, n) => {
    const background = decodeTim16(unpackPak(readPak(`RC100${n}.pak`), TIM_HEADER_BYTES + IMAGE_BYTES));
    const trapdoor = readPng(path.join(here, 'renders', `closed${n}.png`));
    return { name: animFileName(0, 0, n), bytes: stillPatch(background, composite(background, trapdoor)) };
  });
}
