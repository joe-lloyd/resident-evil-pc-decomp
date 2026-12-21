// Stage the player's crow for the two summit scenes. The game stores its
// texture on one 128-texel page, unlike the two-page human models.
import { readFileSync } from 'node:fs';
import { findFile } from '../find-file.ts';
import { apply, pose, readAnimations, readEmd, readKeyframe, readMesh, readSkeleton, rgb, section } from './emd.ts';

export function crowModel(base = process.env.RE1_BASE ?? '/tmp/re1-pc') {
  const emd = readEmd(readFileSync(findFile(findFile(base, 'enemy'), 'EM1005.EMD')));
  const emr = section(emd, 'emr');
  const skeleton = readSkeleton(emr);
  const clips = readAnimations(section(emd, 'edd'));
  const objects = readMesh(section(emd, 'tmd'));
  const tim = Buffer.from(section(emd, 'tim'));
  const image = 8 + tim.readUInt32LE(8);
  const width = 2 * tim.readUInt16LE(image + 8);
  const height = tim.readUInt16LE(image + 10);
  if (width !== 128 || height !== 256 || objects.length !== 13) throw new Error('Expected the RE1 crow');
  const palette = Array.from({ length: 256 }, (_, i) => {
    const word = tim.readUInt16LE(20 + 2 * i);
    return [...rgb(word), word ? 255 : 0];
  });
  const frame = (anim: number, k: number) => {
    const joints = pose(skeleton, readKeyframe(emr, skeleton, clips[anim]![k]!.keyframe));
    return objects.map(({ vertices }, i) => {
      const { m, t } = joints[i]!;
      return {
        pivot: t,
        vertices: vertices.map(v => apply(m, v).map((x, j) => Math.round(x + t[j]!))),
      };
    });
  };
  return {
    width, height, palette, pixels: Array.from(tim.subarray(image + 12, image + 12 + width * height)),
    triangles: objects.map(o => o.triangles.map(({ vertices, uv }) => ({ vertices, uv }))),
    perched: frame(2, 0), flying: frame(0, 4),
  };
}
