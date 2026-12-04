// FROZEN GLACIER: medium map, two floors. A wide frozen lake in the middle (fast and open,
// dotted with ice boulders), crossed by a long ice arch. Ridges of ice split off flank
// corridors that timed ice walls seal shut, and each team has a watchtower with a turret
// guarding its own flank.
import type { Level } from '../types';
import type { MapDef } from './types';
import { mirror, mirrorPts, padPair, rampPair, rotPair } from './util';
import { scaleMap } from './scale';

const LAYOUT: MapDef = {
  id: 'glacier',
  name: 'Frozen Glacier',
  blurb: 'Open frozen lake, a long ice arch, watchtower turrets.',
  size: 'Medium',
  theme: 'glacier',
  halfW: 56,
  halfD: 36,
  base: { red: { x: -46, z: 0 }, blue: { x: 46, z: 0 } },
  lanes: [0],
  walls: [
    ...mirror({ x: 28, z: 21.5, hw: 7, hd: 1 }), // ice ridges
    ...mirror({ x: 38, z: 9, hw: 1, hd: 3 }), // base shields
    ...mirror({ x: 16, z: 8, hw: 2.5, hd: 0.8 }), // lake cover
    // corridor narrows either side of the ice walls
    ...rotPair({ x: 12, z: -33.5, hw: 1, hd: 2.5 }),
    ...rotPair({ x: 12, z: -22.5, hw: 1, hd: 2.5 }),
    ...mirror({ x: 50, z: 26, hw: 2, hd: 2 }), // corner seracs
  ],
  platforms: [
    { x: 0, z: 0, hw: 24, hd: 2.2 }, // the ice arch
    ...rotPair({ x: -27, z: 0, hw: 3, hd: 6 }), // landings at each end
    ...rotPair({ x: -40, z: -22, hw: 3.5, hd: 3.5 }), // watchtowers
  ],
  ramps: [
    // landings: down both ways toward the flanks
    ...rampPair({ x: 27, z: 11.25, hw: 1.8, hd: 5.75, axis: 'z' as const, dir: 1 as const }),
    ...rampPair({ x: 27, z: -11.25, hw: 1.8, hd: 5.75, axis: 'z' as const, dir: -1 as const }),
    // watchtowers: down toward the base
    ...rampPair({ x: -42, z: -13.25, hw: 1.8, hd: 5.75, axis: 'z' as const, dir: 1 as const }),
  ],
  pillars: [
    ...mirror({ x: 8, z: 0, hw: 0.5, hd: 0.5 }),
    ...mirror({ x: 18, z: 0, hw: 0.5, hd: 0.5 }),
    ...mirror({ x: 27, z: 4, hw: 0.5, hd: 0.5 }),
    ...rotPair({ x: -39, z: -23, hw: 0.5, hd: 0.5 }),
  ],
  towers: [
    ...rotPair({ x: 0, z: 13, r: 2.2 }),
    ...mirrorPts({ x: 20, z: 30, r: 1.8 }),
    ...mirrorPts({ x: 7, z: 26, r: 1.4 }),
  ],
  jumpPads: [
    ...padPair({ id: 1, x: -35, z: 8, to: { x: -27, z: 3, level: 1 as Level }, dur: 1.0 }),
    ...padPair({ id: 3, x: -27, z: -28, to: { x: -39, z: -20.5, level: 1 as Level }, dur: 1.2 }),
  ],
  gates: [
    { id: 1, x: 12, z: -28, hw: 0.25, hd: 3, period: 7, on: 3, offset: 0 },
    { id: 2, x: -12, z: 28, hw: 0.25, hd: 3, period: 7, on: 3, offset: 3.5 },
  ],
  warps: [
    { id: 1, a: { x: -52, z: -32 }, b: { x: 22, z: 24 } },
    { id: 2, a: { x: 52, z: 32 }, b: { x: -22, z: -24 } },
  ],
  powerups: [
    { x: 0, z: 0, kind: 'shield', level: 1 },
    { x: 0, z: 30, kind: 'speed', level: 0 },
    { x: 0, z: -30, kind: 'charge', level: 0 },
    ...rotPair({ x: -16, z: -14, kind: 'speed' as const, level: 0 as Level }),
    ...rotPair({ x: -28, z: -3, kind: 'charge' as const, level: 1 as Level }),
    ...rotPair({ x: -44, z: 28, kind: 'shield' as const, level: 0 as Level }),
  ],
  coreSpots: [
    { x: -46, z: 0, level: 0, name: 'base' },
    { x: -38, z: -20.5, level: 1, name: 'watchtower' },
    { x: -26, z: -4, level: 1, name: 'west landing' },
    { x: -13, z: 0, level: 1, name: 'ice arch' },
    { x: -24, z: -29, level: 0, name: 'north corridor' },
    { x: -32, z: 28, level: 0, name: 'south ridge' },
    { x: -9, z: -6, level: 0, name: 'frozen lake' },
    { x: -50, z: 14, level: 0, name: 'base flank' },
  ],
  turrets: [
    { id: 1, x: -41.5, z: -24, exit: { x: -40, z: -21.5 } },
    { id: 2, x: 41.5, z: 24, exit: { x: 40, z: 21.5 } },
  ],
};

// Grown by a third and given a glacial-valley outline instead of a box: rounded ice bowls
// around each base, four bulging side coves for the flank corridors, and coves top and bottom
// of the lake. Tall ice cliffs wall it all in.
const BIG = scaleMap(LAYOUT, 1.35);
const outside = (w: { x: number; z: number }) => Math.abs(w.x) > 64 && Math.abs(w.z) > 32; // old box corners
export const GLACIER: MapDef = {
  ...BIG,
  size: 'Large',
  blurb: 'A winding glacial valley: frozen lake, long ice arch, watchtower turrets.',
  bounds: [
    { x: 0, z: 0, hw: 62, hd: 34 }, // the lake and the arch
    { x: -52, z: 0, r: 40 }, // base bowls
    { x: 52, z: 0, r: 40 },
    { x: -30, z: -30, r: 20 }, // flank coves
    { x: -30, z: 30, r: 20 },
    { x: 30, z: -30, r: 20 },
    { x: 30, z: 30, r: 20 },
    { x: 0, z: -36, r: 16 }, // lake coves
    { x: 0, z: 36, r: 16 },
  ],
  walls: BIG.walls.filter((w) => !outside(w)),
  warps: BIG.warps.map((w) => ({ ...w, a: { x: Math.sign(w.a.x) * 66, z: Math.sign(w.a.z) * 22 } })),
};
