import { readFileSync } from 'node:fs';

const GLYPHS = new URL('../asset_migrator/src/core/TitleFontGlyphs.inc', import.meta.url);
const HEIGHT = 11;
const SPACING = 3;
const SPACE_ADVANCE = 12;
const INK: Record<string, number> = { '.': 0, '+': 1, '#': 2 };

/** DATA/TITLEFNT.BIN, as the asset migrator's TitleFont.cpp writes it. */
export function titleFont(source = readFileSync(GLYPHS, 'utf8')): Buffer {
  const glyphs = [...source.matchAll(/^\{'(.)', \{(.*)\}\},$/gm)].map(([, letter, rows]) => ({
    letter: letter!,
    rows: [...rows!.matchAll(/"([.+#]+)"/g)].map(([, row]) => row!),
  }));
  if (!glyphs.length || glyphs.some((g) => g.rows.length !== HEIGHT)) throw new Error('TitleFontGlyphs.inc is not as expected');
  return Buffer.concat([
    Buffer.from('TFNT'),
    Buffer.from([HEIGHT, SPACING, SPACE_ADVANCE, glyphs.length]),
    ...glyphs.map((g) => Buffer.from([g.letter.charCodeAt(0), g.rows[0]!.length, ...[...g.rows.join('')].map((c) => INK[c]!)])),
  ]);
}
