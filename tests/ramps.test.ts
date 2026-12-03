// Checks the 3D ramp pieces line up with the walkable slope: the glass rises toward the
// deck it leads to (so the open low end is where you walk in), and the solid wedge sits
// right under the glass. Uses the same rotation maths as three.js (Euler 'XYZ', R = Rx·Ry·Rz;
// object matrix = T · R · S).
import assert from 'node:assert/strict';
import { useMap as selectMap } from '../src/game/constants';
import { MAP_IDS } from '../src/game/maps';
import { heightAt, inRect, lowEdge, rampHigh } from '../src/game/levels';
import { rampPose } from '../src/client/rampPose';

type V = [number, number, number];
const rotY = (v: V, a: number): V => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
const rotZ = (v: V, a: number): V => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
/** Local -> world for a mesh with rotation (0, ry, rz), scale (sx, 1, 1) and position p. */
function world(local: V, p: V, ry: number, rz: number, sx = 1): V {
  const s: V = [local[0] * sx, local[1], local[2]];
  const r = rotY(rotZ(s, rz), ry); // R = Ry · Rz (Rx = 0): Z first, in the mesh's own frame
  return [r[0] + p[0], r[1] + p[1], r[2] + p[2]];
}

let failures = 0;
let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}\n      ${(e as Error).message}`);
  }
}

for (const mapId of MAP_IDS) {
 const RAMPS = selectMap(mapId).ramps;
 for (const r of RAMPS) {
  const where = `${mapId} ramp at (${r.x}, ${r.z}) along ${r.axis}, low end toward ${r.dir > 0 ? '+' : '-'}${r.axis}`;
  test(`${where}: glass follows the walking slope`, () => {
    const pose = rampPose(r);
    const L = pose.deck.length;
    // sample the glass's centre line from one end to the other
    for (const t of [-0.45, -0.25, 0, 0.25, 0.45]) {
      const w = world([t * L, 0, 0], pose.deck.pos, pose.deck.rotY, pose.deck.rotZ);
      assert.ok(inRect(w[0], w[2], { ...r, hw: r.hw + 0.3, hd: r.hd + 0.3 }), `glass point (${w[0].toFixed(2)}, ${w[2].toFixed(2)}) is over the ramp`);
      const walk = heightAt(w[0], w[2], rampHigh(r));
      assert.ok(Math.abs(w[1] - walk) < 0.15, `glass height ${w[1].toFixed(2)} matches walking height ${walk.toFixed(2)} at (${w[0].toFixed(2)}, ${w[2].toFixed(2)})`);
    }
  });
  test(`${where}: solid wedge sits under the glass, tall end at the top`, () => {
    const pose = rampPose(r);
    const { run, rise, depth } = { ...pose, depth: pose.wedge.depth };
    const W = (v: V) => world(v, pose.wedge.pos, pose.wedge.rotY, 0, pose.wedge.scaleX);
    const lowCorner = W([0, 0, depth / 2]);
    const highTop = W([run, rise - 0.2, depth / 2]);
    const along = (v: V) => (r.axis === 'x' ? v[0] : v[2]);
    const across = (v: V) => (r.axis === 'x' ? v[2] : v[0]);
    assert.ok(Math.abs(along(lowCorner) - lowEdge(r)) < 1e-6, 'thin end at the low edge');
    assert.ok(Math.abs(along(highTop) - (lowEdge(r) - r.dir * run)) < 1e-6, 'tall end at the top of the ramp');
    // across the width: the extrusion is centred on the ramp
    const a = across(W([run / 2, 0, 0]));
    const b = across(W([run / 2, 0, depth]));
    const centre = r.axis === 'x' ? r.z : r.x;
    assert.ok(Math.abs((a + b) / 2 - centre) < 1e-6, `wedge centred across the ramp (${((a + b) / 2).toFixed(2)} vs ${centre})`);
    assert.ok(Math.abs(Math.abs(a - b) - depth) < 1e-6);
  });
 }
}

console.log(failures ? `\n${failures} failed, ${passed} passed` : `\n${passed} tests passed`);
if (failures) process.exit(1);
