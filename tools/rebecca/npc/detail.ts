// Optional experiment on the player's own Rebecca. Run on the mod's finished
// enemy/CHAR13.EMD so the weapon palette and UV repairs are already in place.
// node tools/rebecca/npc/detail.ts <CHAR13.EMD> <new file>
import { readFileSync, writeFileSync } from 'node:fs';
import { emdSections } from '../arms.ts';
import { readMesh, type MeshObject, type Vec3 } from './emd.ts';

const dot = (a: Vec3, b: Vec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const vec = (f: (i: 0 | 1 | 2) => number): Vec3 => [f(0), f(1), f(2)];
const unit = (v: Vec3): Vec3 => vec(i => v[i] / Math.max(1, Math.hypot(...v)));
const key = (a: number, b: number) => Math.min(a, b)*65536 + Math.max(a, b);

// Spend geometry on hair, cheeks, vest, shoulders, legs and boot toes.
// Leave the belt hardware, hands (swapped by the weapon system) and spare
// object alone. Keep each split on both sides of an edge, including UV seams.
const budget = [18, 32, 0, 5, 3, 4, 5, 3, 4, 9, 2, 0, 9, 2, 0, 0];

function refine(o: MeshObject, part: number, tmd: Buffer) {
  const vertices = [...o.vertices];
  const normals = [...o.normals];
  const faces = o.triangles.map(t => ({
    at: t.at,
    corners: t.vertices.map((v, i) => ({ v, n: t.normals[i]!, u: tmd[t.at + 4 + 4*i]!, y: tmd[t.at + 5 + 4*i]! })),
  }));
  const edges = new Map<number, { a: number; b: number; count: number; score: number; point: Vec3; normal: Vec3 }>();
  for (const { corners } of faces) {
    for (const [i, a] of corners.entries()) {
      const b = corners[(i+1)%3]!;
      const id = key(a.v, b.v);
      const old = edges.get(id);
      if (old) {
        old.count++;
        continue;
      }
      const p = vertices[a.v]!, q = vertices[b.v]!;
      const n = unit(normals[a.n]!), m = unit(normals[b.n]!);
      const d = vec(j => q[j] - p[j]);
      // Project the midpoint towards the two tangent planes. Suppress
      // concave folds, sharp edges and lengthwise edges crossing joints.
      const bend = dot(m, d) - dot(n, d);
      if (bend <= 0 || dot(n, m) < 0.12 || Math.abs(d[1]) > 220) continue;
      const axis = unit(vec(j => n[j] + m[j]));
      const lift = Math.min(bend / 10, part === 1 ? 10 : 14);
      const point = vec(j => Math.round((p[j] + q[j])/2 + lift*axis[j]));
      const normal = vec(j => Math.round(axis[j]*4096));
      edges.set(id, { a: a.v, b: b.v, count: 1, score: bend, point, normal });
    }
  }
  const ranked = [...edges.values()].filter(e => e.count === 2).sort((a, b) => b.score - a.score);
  for (const edge of ranked.slice(0, budget[part])) {
    const v = vertices.push(edge.point) - 1;
    const n = normals.push(edge.normal) - 1;
    // Interpolate UVs in each packet's own texture page, preserving winding,
    // palette and all of the original packet flags.
    for (const face of faces) {
      const i = face.corners.findIndex(c => c.v === edge.a);
      if (i < 0 || !face.corners.some(c => c.v === edge.b)) continue;
      const j = face.corners[(i+1)%3]!.v === edge.b ? i : (i+2)%3;
      const a = face.corners[j]!, b = face.corners[(j+1)%3]!, c = face.corners[(j+2)%3]!;
      const mid = { v, n, u: Math.round((a.u+b.u)/2), y: Math.round((a.y+b.y)/2) };
      face.corners = [a, mid, c];
      faces.push({ at: face.at, corners: [mid, b, c] });
    }
  }
  if (part === 0) {
    // Follow the shoulder, chest and waist with two bands of webbing. Use
    // the leather and clasp on the existing belt texture.
    const packet = o.triangles.find(t => t.row === 1 && t.uv[0]![0] >= 128)!.at;
    const strap = (side: number) => {
      const strip = [
        [12, -606, 152], [110, -523, 139], [138, -496, 130], [171, -452, 123],
        [188, -392, 121], [143, -314, 117], [138, -214, 106], [88, -93, 82],
      ] as const;
      const pairs = strip.map(([x, y, z], i) => {
        const a = strip[Math.max(0, i - 1)]!, b = strip[Math.min(strip.length - 1, i + 1)]!;
        const normal = unit([b[1] - a[1], a[0] - b[0], side * 32]);
        const n = normals.push(vec(j => Math.round(normal[j] * 4096))) - 1;
        const v = vertices.push([x + side*6, y, side*z - 21], [x - side*6, y, side*z + 21]) - 2;
        return { v, n };
      });
      for (let i = 1; i < pairs.length; i++) {
        const a = pairs[i - 1]!, b = pairs[i]!;
        const [left, right, top, bottom] = i === 3 ? [152, 162, 77, 88] as const : [137, 146, 79, 83] as const;
        const tl = { ...a, u: left - 128, y: top };
        const tr = { ...a, v: a.v + 1, u: right - 128, y: top };
        const bl = { ...b, u: left - 128, y: bottom };
        const br = { ...b, v: b.v + 1, u: right - 128, y: bottom };
        faces.push({ at: packet, corners: [tl, tr, bl] }, { at: packet, corners: [tr, br, bl] });
      }
    };
    strap(-1);
    strap(1);

    // A shoulder radio, with a stub antenna, selector and recessed grille.
    // These swatches are on the same page as the vest, clear of the gun UVs.
    function housing(corner: Vec3, span: Vec3, u: number, y: number) {
      const start = vertices.length;
      for (let k = 0; k < 8; k++) {
        vertices.push(vec(i => corner[i] + ((k >> (2 - i)) & 1) * span[i]));
      }
      function panel(a: number, b: number, c: number, d: number, normal: Vec3) {
        const n = normals.push(normal) - 1;
        const point = (index: number) => ({ v: start + index, n, u: u - 128, y });
        faces.push({ at: packet, corners: [a, b, c].map(point) }, { at: packet, corners: [b, d, c].map(point) });
      }
      panel(0, 1, 2, 3, [4096, 0, 0]);
      panel(4, 5, 0, 1, [0, -4096, 0]);
      panel(2, 3, 6, 7, [0, 4096, 0]);
      panel(4, 0, 6, 2, [0, 0, -4096]);
      panel(1, 5, 3, 7, [0, 0, 4096]);
      panel(5, 4, 7, 6, [-4096, 0, 0]);
    }
    housing([207, -467, -152], [-72, 112, 80], 185, 145);
    housing([188, -576, -143], [-14, 111, 12], 192, 90);
    housing([197, -485, -110], [-29, 19, 21], 155, 77);
    housing([210, -442, -144], [-4, 48, 63], 192, 90);
  }
  if (part === 1) {
    // Flatten the single spike at the crown into the surrounding hair.
    vertices[25] = [25, -383, -10];
  }
  const packets = Buffer.alloc(28 * faces.length);
  for (const [i, face] of faces.entries()) {
    const p = 28*i;
    tmd.copy(packets, p, face.at, face.at + 28);
    face.corners.forEach(({ v, n, u, y }, j) => {
      packets[p + 4 + j*4] = u;
      packets[p + 5 + j*4] = y;
      packets.writeUInt16LE(n, p + 16 + j*4);
      packets.writeUInt16LE(v, p + 18 + j*4);
    });
  }
  return { vertices, normals, packets };
}

function vectors(values: readonly Vec3[]) {
  const bytes = Buffer.alloc(values.length*8);
  values.forEach((v, i) => v.forEach((value, j) => bytes.writeInt16LE(value, 8*i + 2*j)));
  return bytes;
}

export function detailRebecca(source: Uint8Array): Buffer {
  const file = Buffer.from(source);
  const { mesh, tim } = emdSections(file);
  const tmd = file.subarray(mesh, tim);
  const objects = readMesh(tmd);
  if (objects.length !== budget.length || objects[1]?.vertices.length !== 95 || objects[0]?.vertices.length !== 44) {
    throw new Error('Expected the original CHAR13 mesh');
  }
  const parts = objects.map((o, i) => refine(o, i, tmd));
  const table = Buffer.from(tmd.subarray(0, 12 + 28*parts.length));
  const chunks = [table];
  let size = table.length;
  function append(i: number, offset: number, bytes: Buffer, stride: number) {
    const at = 12 + 28*i + offset;
    table.writeUInt32LE(size - 12, at);
    table.writeUInt32LE(bytes.length / stride, at + 4);
    chunks.push(bytes);
    size += bytes.length;
  }
  parts.forEach(({ packets }, i) => append(i, 16, packets, 28));
  parts.forEach(({ vertices }, i) => append(i, 0, vectors(vertices), 8));
  parts.forEach(({ normals }, i) => append(i, 8, vectors(normals), 8));
  const out = Buffer.concat([file.subarray(0, mesh), ...chunks, file.subarray(tim)]);
  // LoadEntityModel places JointStructs at the TIM offset. They must fit
  // before SetupJointStructures writes the second buffer (Globals.h).
  if (mesh + size + 16*0x7c > 52224 || out.length > 52224 + 56320 + 16384) {
    throw new Error('Rebecca would overflow the player model buffers');
  }
  out.writeUInt32LE(mesh + size, out.length - 4);
  return out;
}

if (import.meta.main) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw new Error('usage: detail.ts <CHAR13.EMD> <new file>');
  writeFileSync(output, detailRebecca(readFileSync(input)), { flag: 'wx' });
}
