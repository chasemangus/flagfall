// Deletes triangles bridging hand/forearm-driven vertices and body-driven vertices (hands welded to a skirt in rest pose)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const joints = doc.getRoot().listSkins()[0].listJoints().map((j) => j.getName());
const p = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'), idx = p.getIndices();
const cls = new Int8Array(J.getCount()); const j = [], w = [];
for (let i = 0; i < J.getCount(); i++) { J.getElement(i, j); W.getElement(i, w); let a = 0, b = 0;
  for (let k = 0; k < 4; k++) { const n = joints[j[k]]; if (/ForeArm|Hand/.test(n)) a += w[k]; else if (/Hips|UpLeg|Spine0/.test(n)) b += w[k]; }
  cls[i] = a > 0.25 ? 1 : b > 0.25 ? 2 : 0; }
const arr = idx.getArray(), keep = [];
let cut = 0;
for (let t = 0; t < arr.length; t += 3) { const c = [cls[arr[t]], cls[arr[t + 1]], cls[arr[t + 2]]]; if (c.includes(1) && c.includes(2)) { cut++; continue; } keep.push(arr[t], arr[t + 1], arr[t + 2]); }
idx.setArray(new Uint32Array(keep));
console.log('cut', cut, 'of', arr.length / 3);
await io.write(out, doc);
