// Rebecca with her Beretta in hand, posed, for press/hero.py.
//
//   node tools/rebecca/press/model.ts <out dir> <pose> [<pose> ...]
//
// Reads the player's own files (RE1_BASE, default /tmp/re1-pc). A pose is
// w<anim>:<frame> from the Beretta's animations (Players/W32.EMW) or
// b<anim>:<frame> from her own (Enemy/CHAR13.EMD). Writes model.json and
// texture.png. They hold Capcom's data: never commit them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodePng } from '../../harness/image.ts';
import { findFile } from '../find-file.ts';
import { pose, readAnimations, readEmd, readKeyframe, readMesh, readSkeleton, readTexture, section, textureImage, type MeshObject } from '../npc/emd.ts';

const HAND = 14;
const [out, ...names] = process.argv.slice(2);
if (!out || !names.length) throw new Error('usage: model.ts <out dir> <pose> [<pose> ...]');
const base = process.env.RE1_BASE ?? '/tmp/re1-pc';
const bytes = (folder: string, name: string) => new Uint8Array(readFileSync(findFile(findFile(base, folder), name)));

const emd = readEmd(bytes('enemy', 'CHAR13.EMD'));
const body = { emr: section(emd, 'emr'), edd: section(emd, 'edd') };
const emw = bytes('players', 'W32.EMW');
const tail = new DataView(emw.buffer, emw.byteOffset, emw.byteLength);
const end = (emw.length & ~3) - 8;
const eddAt = tail.getUint32(end, true) & ~3;
const meshAt = tail.getUint32(end + 4, true) & ~3;
const weapon = { emr: emw.slice(0, eddAt), edd: emw.slice(eddAt, meshAt) };

const skeleton = readSkeleton(body.emr);
const part = (o: MeshObject, joint: number | null) => ({ joint, vertices: o.vertices, triangles: o.triangles.map((t) => ({ v: t.vertices, uv: t.uv })) });

function posed(name: string) {
  const m = /^([bw])(\d+):(\d+)$/.exec(name);
  if (!m) throw new Error(`${name} is not a pose like w0:4`);
  const from = m[1] === 'w' ? weapon : body;
  const frame = readAnimations(from.edd)[Number(m[2])]?.[Number(m[3])];
  if (!frame) throw new Error(`there is no pose ${name}`);
  return pose(skeleton, readKeyframe(from.emr, readSkeleton(from.emr), frame.keyframe));
}

const model = {
  objects: readMesh(section(emd, 'tmd')).map((o, j) => part(o, j < skeleton.offsets.length ? j : null)),
  gun: readMesh(emw.slice(meshAt)).map((o) => part(o, HAND)),
  poses: Object.fromEntries(names.map((n) => [n, posed(n)])),
};
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'model.json'), JSON.stringify(model));
writeFileSync(path.join(out, 'texture.png'), encodePng(textureImage(readTexture(section(emd, 'tim')))));
