// LAVA VOLCANO: medium, two floors. A river of lava splits the map down the middle; you can only
// cross on two narrow stone bridges (timed fire jets sweep them), over the upper basalt bridge
// (a turret watches from each end), or by riding a jump pad across. Lava pools and rock spires
// break up each half.
import type { Level } from '../types';
import type { MapDef } from './types';
import { scaleMap } from './scale';
import { mirror, mirrorPts, padPair, rampPair, rotPair } from './util';

const LAYOUT: MapDef = {
  id: 'volcano',
  name: 'Lava Volcano',
  blurb: 'A lava river splits the map: hold the bridges or jump it.',
  size: 'Medium',
  theme: 'volcano',
  halfW: 52,
  halfD: 36,
  base: { red: { x: -44, z: 0 }, blue: { x: 44, z: 0 } },
  lanes: [],
  lava: [
    // the river (gaps at z = ±22 are the stone bridges)
    { x: 0, z: 0, hw: 3, hd: 20 },
    { x: 0, z: -30, hw: 3, hd: 6 },
    { x: 0, z: 30, hw: 3, hd: 6 },
    // pools on each half
    ...mirror({ x: 24, z: 12, hw: 3.5, hd: 2.5 }),
  ],
  walls: [
    ...mirror({ x: 36, z: 8, hw: 1, hd: 3 }), // base shields
    ...mirror({ x: 18, z: 20, hw: 3, hd: 1 }),
    ...mirror({ x: 30, z: 30, hw: 1, hd: 3 }),
    ...mirror({ x: 8, z: 10, hw: 1.2, hd: 1.2 }),
  ],
  platforms: [
    { x: 0, z: 0, hw: 10, hd: 2.2 }, // the basalt bridge over the river
    ...rotPair({ x: -13, z: 0, hw: 3, hd: 5 }), // landings either side
  ],
  ramps: [...rampPair({ x: -21.25, z: 0, hw: 5.75, hd: 2, axis: 'x' as const, dir: -1 as const })],
  pillars: [...mirror({ x: 6, z: 0, hw: 0.5, hd: 0.5 }), ...mirror({ x: 13, z: 3.5, hw: 0.5, hd: 0.5 })],
  towers: [
    ...mirrorPts({ x: 14, z: 28, r: 2 }),
    ...mirrorPts({ x: 34, z: 20, r: 1.6 }),
    ...rotPair({ x: -12, z: -15, r: 1.8 }),
  ],
  jumpPads: [
    // hop the river
    ...padPair({ id: 1, x: -9, z: -30, to: { x: 9, z: -30, level: 0 as Level }, dur: 1.0 }),
    // up onto your own basalt landing
    ...padPair({ id: 3, x: -26, z: -7, to: { x: -13, z: -3, level: 1 as Level }, dur: 1.0 }),
  ],
  gates: [
    // fire jets sweeping the two stone bridges
    { id: 1, x: 0, z: 22, hw: 0.3, hd: 2, period: 6, on: 2.5, offset: 0 },
    { id: 2, x: 0, z: -22, hw: 0.3, hd: 2, period: 6, on: 2.5, offset: 3 },
  ],
  warps: [
    { id: 1, a: { x: -48, z: -32 }, b: { x: 20, z: 32 } },
    { id: 2, a: { x: 48, z: 32 }, b: { x: -20, z: -32 } },
  ],
  powerups: [
    { x: 0, z: 0, kind: 'shield', level: 1 },
    ...rotPair({ x: -20, z: 31, kind: 'speed' as const, level: 0 as Level }),
    ...rotPair({ x: -36, z: -27, kind: 'charge' as const, level: 0 as Level }),
    ...rotPair({ x: -14, z: 2, kind: 'speed' as const, level: 1 as Level }),
  ],
  coreSpots: [
    { x: -44, z: 0, level: 0, name: 'base' },
    { x: -12, z: 3, level: 1, name: 'basalt landing' },
    { x: -7, z: 0, level: 1, name: 'basalt bridge' },
    { x: -8, z: -22, level: 0, name: 'north crossing' },
    { x: -24, z: -18, level: 0, name: 'lava pool' },
    { x: -38, z: 24, level: 0, name: 'ash field' },
    { x: -26, z: 33, level: 0, name: 'crater rim' },
    { x: -48, z: -20, level: 0, name: 'base flank' },
  ],
  turrets: [
    { id: 1, x: -14.5, z: -4, exit: { x: -12, z: -2 } },
    { id: 2, x: 14.5, z: 4, exit: { x: 12, z: 2 } },
  ],
};

// Grown by a third and shaped like a caldera: twin round craters split by the lava river (which
// runs out under the rim at both ends), a rounded bay behind each base and four side vents.
// Black basalt cliffs ring the whole thing.
const BIG = scaleMap(LAYOUT, 1.35);
export const VOLCANO: MapDef = {
  ...BIG,
  size: 'Large',
  blurb: 'Twin craters split by a lava river: cross it, and don’t fall in.',
  bounds: [
    { x: -16, z: 0, r: 47 }, // twin craters, one each side of the river…
    { x: 16, z: 0, r: 47 }, // …which runs out under the cliffs where they meet
    { x: -50, z: 0, r: 36 }, // base bays
    { x: 50, z: 0, r: 36 },
    { x: -44, z: -34, r: 20 }, // side vents
    { x: -44, z: 34, r: 20 },
    { x: 44, z: -34, r: 20 },
    { x: 44, z: 34, r: 20 },
  ],
  warps: BIG.warps.map((w) => ({
    ...w,
    a: { x: Math.sign(w.a.x) * 54, z: Math.sign(w.a.z) * 36 },
    b: { x: Math.sign(w.b.x) * 24, z: Math.sign(w.b.z) * 40 },
  })),
  // the crater-rim flag spot sits just inside the new rim
  coreSpots: BIG.coreSpots.map((c) => (c.name === 'crater rim' ? { ...c, x: -33, z: 40 } : c)),
};
