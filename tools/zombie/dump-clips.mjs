// dumps source rig rest + clip channels as JSON for retargeting
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { writeFileSync } from 'node:fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [rigPath, outPath, ...clips] = process.argv.slice(2);
const d = await io.read(rigPath);
const nodes = {};
const walk = (n, parent) => { nodes[n.getName()] = { parent, t: n.getTranslation(), r: n.getRotation(), s: n.getScale() }; n.listChildren().forEach((c) => walk(c, n.getName())); };
d.getRoot().listScenes()[0].listChildren().forEach((n) => walk(n, null));
const out = { nodes, clips: {} };
for (const arg of clips) {
  const [name, file] = arg.split('=');
  const a = (await io.read(file)).getRoot().listAnimations()[0];
  out.clips[name] = a.listChannels().map((ch) => ({ node: ch.getTargetNode().getName(), path: ch.getTargetPath(), interp: ch.getSampler().getInterpolation(), times: Array.from(ch.getSampler().getInput().getArray()), values: Array.from(ch.getSampler().getOutput().getArray()) }));
}
writeFileSync(outPath, JSON.stringify(out));
console.log(Object.keys(nodes).length, 'nodes', Object.entries(out.clips).map(([k, v]) => k + ':' + v.length + 'ch ' + Math.max(...v.map((c) => c.times.at(-1))).toFixed(2) + 's ' + [...new Set(v.map((c) => c.path + '/' + c.interp))]).join(' | '));
