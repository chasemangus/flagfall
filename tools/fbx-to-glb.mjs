// Converts a Meshy FBX export to GLB. STATIC=1 writes just the textured body (bind pose, metres) for re-rigging with Meshy.
// Usage: node tools/fbx-to-glb.mjs in.fbx out.glb   (needs three@0.160 at /tmp/three160 and @gltf-transform at /tmp/mt)
// FBX (Meshy rig) -> GLB: mesh + skeleton via three's FBXLoader/GLTFExporter, texture added back with gltf-transform.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveObjectURL } from 'node:buffer';
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); this.onload?.(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:' + b.type + ';base64,' + Buffer.from(r).toString('base64'); this.onloadend?.(); this.onload?.(); }); }
};
const THREE = await import('/tmp/three160/node_modules/three/build/three.module.js');
const texUrls = [];
THREE.TextureLoader.prototype.load = function (url) { const t = new THREE.Texture(); t.userData.url = url; texUrls.push(url); return t; };
const { FBXLoader } = await import('/tmp/three160/node_modules/three/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import('/tmp/three160/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
const [inPath, outPath] = process.argv.slice(2);
const buf = readFileSync(inPath);
const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
let mapUrl = null;
obj.traverse((o) => {
  if (!o.isMesh) return;
  const src = [].concat(o.material)[0];
  mapUrl = src.map?.userData.url ?? mapUrl;
  o.material = new THREE.MeshStandardMaterial({ name: src.name, roughness: 0.9, metalness: 0 });
});
// STATIC=1: just the textured body in its bind pose (for re-rigging), in metres
if (process.env.STATIC) {
  let sm = null;
  obj.traverse((o) => { if (o.isSkinnedMesh) sm = o; });
  const g = sm.geometry.clone();
  g.deleteAttribute('skinIndex');
  g.deleteAttribute('skinWeight');
  // glTF textures aren't flipped like three's: flip V
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  g.scale(0.01, 0.01, 0.01);
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox.min.y, 0);
  const m = new THREE.Mesh(g, sm.material);
  m.name = 'body';
  const root = new THREE.Group();
  root.add(m);
  obj.clear();
  obj.add(root);
  console.log('static body', g.boundingBox.min.toArray(), g.boundingBox.max.toArray());
}
const hips = obj.getObjectByName('Hips');
if (hips) console.log('hips local', hips.position.toArray().map((v) => v.toFixed(2)).join(','), 'root scale', obj.scale.toArray());
const glb = await new Promise((res, rej) => new GLTFExporter().parse(obj, res, rej, { binary: true, animations: [] }));
writeFileSync(outPath + '.raw.glb', Buffer.from(glb));
// put the texture back
const { NodeIO } = await import('/tmp/mt/node_modules/@gltf-transform/core/dist/index.modern.js').catch(() => import('/tmp/mt/node_modules/@gltf-transform/core/dist/index.js'));
const io = new NodeIO();
const doc = await io.read(outPath + '.raw.glb');
if (mapUrl) {
  const blob = resolveObjectURL(mapUrl);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const tex = doc.createTexture('baseColor').setImage(bytes).setMimeType(blob.type || 'image/png');
  for (const m of doc.getRoot().listMaterials()) m.setBaseColorTexture(tex).setRoughnessFactor(0.9).setMetallicFactor(0);
}
await io.write(outPath, doc);
console.log('wrote', outPath, 'texture', !!mapUrl);
