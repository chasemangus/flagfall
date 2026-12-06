// Retargets Meshy-rig clips (src.json) onto a Mixamo-rigged FBX by world-space rest deltas with bone-direction alignment.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveObjectURL } from 'node:buffer';
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); this.onload?.(); }); } readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:' + b.type + ';base64,' + Buffer.from(r).toString('base64'); this.onloadend?.(); this.onload?.(); }); } };
const THREE = await import('/tmp/three160/node_modules/three/build/three.module.js');
const texUrls = [];
THREE.TextureLoader.prototype.load = function (url) { const t = new THREE.Texture(); t.userData.url = url; texUrls.push(url); return t; };
const { FBXLoader } = await import('/tmp/three160/node_modules/three/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import('/tmp/three160/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
const [fbxPath, srcPath, outPath] = process.argv.slice(2);
const src = JSON.parse(readFileSync(srcPath, 'utf8'));
const buf = readFileSync(fbxPath);
const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
obj.animations = [];

let mapUrl = null, sm = null;
obj.traverse((o) => { if (o.isSkinnedMesh) sm = o; if (o.isMesh) { const m = [].concat(o.material)[0]; mapUrl = m.map?.userData.url ?? mapUrl; o.material = new THREE.MeshStandardMaterial({ name: 'body', roughness: 0.9, metalness: 0 }); } });
{ const uv = sm.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); }
// rename Mixamo bones to Meshy names
const MAP = { Spine: 'Spine02', Spine1: 'Spine01', Spine2: 'Spine', Neck: 'neck', HeadTop_End: 'head_end' };
obj.traverse((o) => { if (o.isBone) { let n = o.name.replace(/^mixamorig/, ''); o.name = MAP[n] ?? n; } });
obj.scale.setScalar(0.01);
obj.updateMatrixWorld(true);
const tb = {}; obj.traverse((o) => { if (o.isBone) tb[o.name] = o; });
// ---- source skeleton (three bones built from JSON)
const sb = {};
for (const [name, n] of Object.entries(src.nodes)) { const b = new THREE.Bone(); b.name = name; b.position.fromArray(n.t); b.quaternion.fromArray(n.r); b.scale.fromArray(n.s); sb[name] = b; }
const sroot = new THREE.Group();
for (const [name, n] of Object.entries(src.nodes)) (n.parent ? sb[n.parent] : sroot).add(sb[name]);
const rest = {}; for (const [k, b] of Object.entries(sb)) rest[k] = { p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() };
const resetSrc = () => { for (const [k, r] of Object.entries(rest)) { sb[k].position.copy(r.p); sb[k].quaternion.copy(r.q); sb[k].scale.copy(r.s); } sroot.updateMatrixWorld(true); };
resetSrc();
const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
const wp = (o) => o.getWorldPosition(new THREE.Vector3());
const mapped = Object.keys(tb).filter((k) => sb[k]);
const PRIMARY = { Hips: 'Spine02', Spine02: 'Spine01', Spine01: 'Spine', Spine: 'neck', neck: 'Head', Head: 'head_end' };
const childOf = (bones, k) => PRIMARY[k] ?? bones[k].children.find((c) => c.isBone && sb[c.name] && tb[c.name])?.name;
const srcRestQ = {}, tgtRestQ = {}, C = {};
for (const k of mapped) {
  srcRestQ[k] = wq(sb[k]); tgtRestQ[k] = wq(tb[k]);
  const c = childOf(tb, k);
  if (c && sb[c] && tb[c] && k !== 'Hips') {
    const ds = wp(sb[c]).sub(wp(sb[k])).normalize(), dt = wp(tb[c]).sub(wp(tb[k])).normalize();
    C[k] = new THREE.Quaternion().setFromUnitVectors(dt, ds);
  }
}
// leaves inherit the parent's correction
for (const k of mapped) if (!C[k]) C[k] = k === 'Hips' ? new THREE.Quaternion() : (C[tb[k].parent?.name]?.clone() ?? new THREE.Quaternion());
const srcHipsRest = wp(sb.Hips), tgtHipsRest = wp(tb.Hips);
const ratio = tgtHipsRest.y / srcHipsRest.y;
console.log('mapped', mapped.length, 'hips ratio', ratio.toFixed(3));
// order target bones parent-first
const order = []; tb.Hips.traverse((o) => { if (o.isBone) order.push(o); });
const tgtRestLocal = new Map(order.map((b) => [b, { p: b.position.clone(), q: b.quaternion.clone() }]));
const sample = (ch, t) => {
  const { times, values } = ch, w = ch.path === 'rotation' ? 4 : 3;
  let i = 0; while (i < times.length - 1 && times[i + 1] < t) i++;
  const j = Math.min(i + 1, times.length - 1), a = times[i], bt = times[j];
  const f = bt > a ? Math.min(1, Math.max(0, (t - a) / (bt - a))) : 0;
  if (w === 4) { const q0 = new THREE.Quaternion().fromArray(values, i * 4), q1 = new THREE.Quaternion().fromArray(values, j * 4); return q0.slerp(q1, f); }
  return new THREE.Vector3().fromArray(values, i * 3).lerp(new THREE.Vector3().fromArray(values, j * 3), f);
};
const clips = [];
for (const [name, chans] of Object.entries(src.clips)) {
  const dur = Math.max(...chans.map((c) => c.times.at(-1)));
  const n = Math.max(2, Math.round(dur * 30) + 1);
  const times = [], tracksQ = new Map(order.map((b) => [b.name, []])), hipsP = [];
  for (let f = 0; f < n; f++) {
    const t = (f / (n - 1)) * dur; times.push(t);
    resetSrc();
    for (const ch of chans) { const b = sb[ch.node]; if (!b || ch.path === 'scale') continue; if (ch.path === 'rotation') b.quaternion.copy(sample(ch, t)); else if (ch.node === 'Hips') b.position.copy(sample(ch, t)); }
    sroot.updateMatrixWorld(true);
    // reset target, then pose parent-first
    for (const b of order) { const r = tgtRestLocal.get(b); b.position.copy(r.p); b.quaternion.copy(r.q); }
    obj.updateMatrixWorld(true);
    for (const b of order) {
      const k = b.name;
      if (sb[k]) {
        const W = wq(sb[k]).multiply(srcRestQ[k].clone().invert()).multiply(C[k]).multiply(tgtRestQ[k]);
        const P = wq(b.parent);
        b.quaternion.copy(P.invert().multiply(W));
      }
      if (k === 'Hips') {
        const target = tgtHipsRest.clone().add(wp(sb.Hips).sub(srcHipsRest).multiplyScalar(ratio));
        b.parent.updateMatrixWorld(true);
        b.position.copy(b.parent.worldToLocal(target));
      }
      b.updateMatrixWorld(true);
      tracksQ.get(k).push(...b.quaternion.toArray());
      if (k === 'Hips') hipsP.push(...b.position.toArray());
    }
  }
  const tracks = [new THREE.VectorKeyframeTrack('Hips.position', times, hipsP)];
  for (const [k, v] of tracksQ) tracks.push(new THREE.QuaternionKeyframeTrack(k + '.quaternion', times, v));
  clips.push(new THREE.AnimationClip(name, dur, tracks));
}
for (const b of order) { const r = tgtRestLocal.get(b); b.position.copy(r.p); b.quaternion.copy(r.q); }
obj.updateMatrixWorld(true);
const glb = await new Promise((res, rej) => new GLTFExporter().parse(obj, res, rej, { binary: true, animations: clips }));
writeFileSync(outPath + '.raw.glb', Buffer.from(glb));
const { NodeIO } = await import('/tmp/mt/node_modules/@gltf-transform/core/dist/index.js');
const io = new NodeIO(); const doc = await io.read(outPath + '.raw.glb');
if (mapUrl) { const blob = resolveObjectURL(mapUrl); const tex = doc.createTexture('baseColor').setImage(new Uint8Array(await blob.arrayBuffer())).setMimeType(blob.type || 'image/png'); for (const m of doc.getRoot().listMaterials()) m.setBaseColorTexture(tex).setRoughnessFactor(0.9).setMetallicFactor(0); }
await io.write(outPath, doc);
console.log('wrote', outPath, 'texture', !!mapUrl, clips.map((c) => c.name));
