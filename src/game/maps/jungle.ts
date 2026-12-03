// JUNGLE TEMPLE: small, three floors, close quarters. A stepped temple rises in the middle:
// ramps climb to its broad first tier and on up to a summit both teams fight over, while a
// columned hall runs underneath it. Dense trees, fallen walls, timed vine walls on the outer
// trails and jump pads that swing you onto the tiers. No turrets here.
import type { Level } from '../types';
import type { MapDef } from './types';
import { mirror, mirrorPts, padPair, rampPair, rotPair } from './util';

export const JUNGLE: MapDef = {
  id: 'jungle',
  name: 'Jungle Temple',
  blurb: 'Small and dense: storm the stepped temple, fight in the trees.',
  size: 'Small',
  theme: 'jungle',
  halfW: 48,
  halfD: 32,
  base: { red: { x: -40, z: 0 }, blue: { x: 40, z: 0 } },
  lanes: [],
  walls: [
    ...mirror({ x: 31.5, z: 4, hw: 0.8, hd: 3 }),
    ...mirror({ x: 40, z: 18, hw: 3, hd: 0.8 }),
    ...mirror({ x: 34, z: 10, hw: 0.8, hd: 2.5 }), // base shields
    ...rotPair({ x: -16, z: -32 + 2, hw: 0.8, hd: 2 }), // trail narrows beside the vine walls
    ...rotPair({ x: -16, z: -22, hw: 0.8, hd: 2 }),
  ],
  platforms: [
    { x: 0, z: 0, hw: 18, hd: 8 }, // first tier of the temple
    { x: 0, z: 0, hw: 4, hd: 3, level: 2 }, // the summit
  ],
  ramps: [
    // ground -> first tier
    ...rampPair({ x: -23.25, z: 5, hw: 5.75, hd: 1.8, axis: 'x' as const, dir: -1 as const }),
    ...rampPair({ x: -8, z: -13.25, hw: 1.8, hd: 5.75, axis: 'z' as const, dir: -1 as const }),
    // first tier -> summit
    ...rampPair({ x: -9.25, z: 0, hw: 5.75, hd: 1.5, axis: 'x' as const, dir: -1 as const, level: 1 as Level }),
  ],
  pillars: [...mirror({ x: 8, z: 4, hw: 0.5, hd: 0.5 }), ...mirror({ x: 14, z: 6, hw: 0.5, hd: 0.5 })],
  towers: [
    // trees
    ...mirrorPts({ x: 24, z: 14, r: 1.6 }),
    ...mirrorPts({ x: 32, z: 24, r: 1.8 }),
    ...mirrorPts({ x: 20, z: 26, r: 1.3 }),
    ...mirrorPts({ x: 38, z: 7, r: 1.1 }),
    ...mirrorPts({ x: 10, z: 24, r: 1.5 }),
  ],
  jumpPads: [
    ...padPair({ id: 1, x: -30, z: -20, to: { x: -12, z: -5, level: 1 as Level }, dur: 1.2 }),
    ...padPair({ id: 3, x: -36, z: 23, to: { x: -2.5, z: 1, level: 2 as Level }, dur: 1.5 }),
  ],
  gates: [
    // vine walls across the outer trails
    { id: 1, x: -16, z: -26, hw: 0.3, hd: 2, period: 7, on: 3, offset: 0 },
    { id: 2, x: 16, z: 26, hw: 0.3, hd: 2, period: 7, on: 3, offset: 3.5 },
  ],
  warps: [
    { id: 1, a: { x: -44, z: -28 }, b: { x: 14, z: 28 } },
    { id: 2, a: { x: 44, z: 28 }, b: { x: -14, z: -28 } },
  ],
  powerups: [
    { x: 0, z: 0, kind: 'charge', level: 2 },
    { x: 0, z: 6, kind: 'shield', level: 1 },
    { x: 0, z: -6, kind: 'speed', level: 1 },
    ...rotPair({ x: -26, z: -26, kind: 'speed' as const, level: 0 as Level }),
    ...rotPair({ x: -42, z: 25, kind: 'shield' as const, level: 0 as Level }),
  ],
  coreSpots: [
    { x: -40, z: 0, level: 0, name: 'base' },
    { x: -13, z: 5, level: 1, name: 'temple steps' },
    { x: -12, z: -2, level: 0, name: 'hidden hall' },
    { x: -25, z: -10, level: 0, name: 'north jungle' },
    { x: -36, z: -26, level: 0, name: 'waterfall' },
    { x: -24, z: 22, level: 0, name: 'south ruins' },
    { x: -45, z: 25, level: 0, name: 'base flank' },
  ],
  turrets: [],
};
