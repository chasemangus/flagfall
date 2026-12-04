// Normalises a Meshy gun for the game: barrel along +Z, grip at the origin, 1 unit long, y up.
// The muzzle point is stored in the root node's extras ({ muzzle: [x, y, z] }) so effects can start there.
// Usage: node tools/pack-gun.mjs <in.glb> <out.glb>   (textures are resized/webp'd separately with gltf-transform)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mat4, vec3 } from 'gl-matrix';

const [inPath, outPath] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inPath);
const root = doc.getRoot();
const scene = root.getDefaultScene() ?? root.listScenes()[0];

// every vertex in world space
const pts = [];
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      const w = vec3.transformMat4([0, 0, 0], v, m);
      pts.push(w);
    }
  }
}
const min = [Infinity, Infinity, Infinity];
const max = [-Infinity, -Infinity, -Infinity];
for (const p of pts) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], p[k])), (max[k] = Math.max(max[k], p[k]));
const ext = max.map((v, k) => v - min[k]);
// barrel = the longer horizontal axis
const ax = ext[0] >= ext[2] ? 0 : 2;
const side = ax === 0 ? 2 : 0;
const len = ext[ax];
const mid = (min[ax] + max[ax]) / 2;
// the grip hangs below the body toward the back: average position of the lowest vertices
const low = pts.filter((p) => p[1] < min[1] + ext[1] * 0.3);
const gripAlong = low.reduce((s, p) => s + p[ax], 0) / Math.max(1, low.length);
const forwardSign = gripAlong < mid ? 1 : -1; // muzzle is away from the grip
// rotation taking the barrel direction to +Z
const R = mat4.create();
if (ax === 0) mat4.fromYRotation(R, forwardSign > 0 ? -Math.PI / 2 : Math.PI / 2); // +X → +Z or -X → +Z
else if (forwardSign < 0) mat4.fromYRotation(R, Math.PI);
// grip origin: lateral centre, top of the grip (≈ 45% up the gun), at the grip's position along the barrel
const origin = [0, 0, 0];
origin[ax] = gripAlong;
origin[side] = (min[side] + max[side]) / 2;
origin[1] = min[1] + ext[1] * 0.45;
const S = 1 / len;
const M = mat4.create();
mat4.scale(M, M, [S, S, S]);
mat4.multiply(M, M, R);
mat4.translate(M, M, vec3.negate([0, 0, 0], origin));

// muzzle: centre of the front-most 6% of vertices
const front = pts.filter((p) => (p[ax] - mid) * forwardSign > len * 0.44);
const mz = [0, 0, 0];
for (const p of front) for (let k = 0; k < 3; k++) mz[k] += p[k] / Math.max(1, front.length);
const muzzle = vec3.transformMat4([0, 0, 0], mz, M).map((v) => Math.round(v * 1000) / 1000);

const wrap = doc.createNode('gun').setMatrix(M).setExtras({ muzzle });
for (const child of scene.listChildren()) {
  scene.removeChild(child);
  wrap.addChild(child);
}
scene.addChild(wrap);
await io.write(outPath, doc);
console.log(`${outPath}: barrel axis ${'xyz'[ax]}, forward ${forwardSign > 0 ? '+' : '-'}, muzzle ${muzzle.join(', ')}, ${pts.length} verts`);
