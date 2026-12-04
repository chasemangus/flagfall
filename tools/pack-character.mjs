// Packs a Meshy character for the game: the slimmed, textured, rigged model plus its animation clips
// (taken from Meshy's separate clip files and re-targeted onto the model's bones by name) in one GLB.
// Usage: node tools/pack-character.mjs <model.glb> <out.glb> name=clip.glb [name=clip.glb ...]
// (needs @gltf-transform/core + extensions; the model should already be resized/webp'd)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [modelPath, outPath, ...clipArgs] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(modelPath);
const root = doc.getRoot();
const buf = root.listBuffers()[0];
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
// drop the rig's own one-frame "clip0"
for (const a of root.listAnimations()) a.dispose();

for (const arg of clipArgs) {
  const [name, file] = arg.split('=');
  const src = await io.read(file);
  const a = src.getRoot().listAnimations()[0];
  const anim = doc.createAnimation(name);
  for (const ch of a.listChannels()) {
    const target = byName.get(ch.getTargetNode()?.getName() ?? '');
    if (!target) continue;
    const path = ch.getTargetPath();
    if (path === 'scale') continue; // constant 1s
    const s = ch.getSampler();
    const input = doc.createAccessor().setType('SCALAR').setArray(s.getInput().getArray().slice()).setBuffer(buf);
    const out = s.getOutput();
    const output = doc.createAccessor().setType(out.getType()).setArray(out.getArray().slice()).setBuffer(buf);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(s.getInterpolation());
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(path).setSampler(sampler));
  }
  console.log(`${name}: ${anim.listChannels().length} channels from ${file}`);
}
await io.write(outPath, doc);
