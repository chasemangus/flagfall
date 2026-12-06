// Removes arm skin weights from vertices that sit nearer the hips/thighs than the arm bones (stops a skirt following the arms)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const skin = doc.getRoot().listSkins()[0];
const joints = skin.listJoints().map((j) => j.getName());
const ibm = skin.getInverseBindMatrices().getArray();
// bone position in mesh space = translation of inverse(IBM); IBMs here are rigid (+uniform scale), invert generally
const inv = (m) => { const [a00,a01,a02,a03,a10,a11,a12,a13,a20,a21,a22,a23,a30,a31,a32,a33]=m;
  const b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11,b04=a01*a13-a03*a11,b05=a02*a13-a03*a12,b06=a20*a31-a21*a30,b07=a20*a32-a22*a30,b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32;
  const det=b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06;
  return [ (a31*b05-a32*b04+a33*b03)/det, (a32*b02-a30*b05-a33*b01)/det, (a30*b04-a31*b02+a33*b00)/det ]; };
const THREE = await import('/tmp/three160/node_modules/three/build/three.module.js');
const P = {}; joints.forEach((n, i) => { const m = new THREE.Matrix4().fromArray(ibm, i * 16).invert(); P[n] = new THREE.Vector3().setFromMatrixPosition(m).toArray(); });
const sub=(a,b)=>a.map((v,i)=>v-b[i]), dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const seg=(p,a,b)=>{const ab=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),ab)/dot(ab,ab)));const q=a.map((v,i)=>v+ab[i]*t);const d=sub(p,q);return Math.sqrt(dot(d,d));};
const ext=(a,b,f)=>b.map((v,i)=>v+(v-a[i])*f);
const armSegs=[], legSegs=[];
for (const s of ['Left','Right']) { armSegs.push([P[s+'Arm'],P[s+'ForeArm']],[P[s+'ForeArm'],P[s+'Hand']],[P[s+'Hand'],ext(P[s+'ForeArm'],P[s+'Hand'],0.45)]);
  legSegs.push([P.Hips,P[s+'UpLeg']],[P[s+'UpLeg'],P[s+'Leg']]); }
legSegs.push([P.Hips,P.Spine02],[P.Spine02,P.Spine01]);
const arm = new Set(joints.map((n, i) => (/Shoulder|Arm|Hand/.test(n) ? i : -1)).filter((i) => i >= 0));
const hips = joints.indexOf('Hips');
console.log('hips', P.Hips.map(v=>v.toFixed(2)), 'Lhand', P.LeftHand.map(v=>v.toFixed(2)));
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute('POSITION'), J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0');
  let fixed = 0; const v = [], j = [], w = [];
  for (let i = 0; i < pos.getCount(); i++) {
    J.getElement(i, j); W.getElement(i, w);
    if (!j.some((jj, k) => w[k] > 0 && arm.has(jj))) continue;
    pos.getElement(i, v);
    const dA = Math.min(...armSegs.map(([a,b])=>seg(v,a,b))), dL = Math.min(...legSegs.map(([a,b])=>seg(v,a,b)));
    const handX = Math.min(Math.abs(P.LeftHand[0]), Math.abs(P.RightHand[0]));
    const inSkirt = v[1] < P.Hips[1] + 0.05 && Math.abs(v[0]) < handX - 0.07;
    if (dL >= dA && !inSkirt) continue;
    let removed = 0; for (let k = 0; k < 4; k++) if (w[k] > 0 && arm.has(j[k])) { removed += w[k]; w[k] = 0; }
    fixed++;
    const left = w.reduce((a, b) => a + b, 0);
    if (left < 1e-4) { j[0] = hips; w[0] = 1; w[1] = w[2] = w[3] = 0; } else for (let k = 0; k < 4; k++) w[k] /= left;
    J.setElement(i, j); W.setElement(i, w);
  }
  console.log('fixed', fixed, 'of', pos.getCount());
}
await io.write(out, doc);
