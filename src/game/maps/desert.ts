// DESERT RUINS: large, two floors, lots of cover. A maze of broken sandstone walls and
// standing columns around a sun plaza; a raised colonnade rings the plaza (four ramps up),
// an obelisk stands in its centre, each team has a minaret with a turret, and sand vents
// blast the outer lanes shut on a timer.
import type { Level } from '../types';
import type { MapDef } from './types';
import { mirror, mirrorPts, padPair, rampPair, rotPair } from './util';

export const DESERT: MapDef = {
  id: 'desert',
  name: 'Desert Ruins',
  blurb: 'Sandstone maze, a raised colonnade, minaret turrets.',
  size: 'Large',
  theme: 'desert',
  halfW: 64,
  halfD: 40,
  base: { red: { x: -54, z: 0 }, blue: { x: 54, z: 0 } },
  lanes: [0, -34, 34],
  walls: [
    ...mirror({ x: 30, z: 6, hw: 0.8, hd: 4 }),
    ...mirror({ x: 30, z: 22, hw: 5, hd: 0.8 }),
    ...mirror({ x: 40, z: 12, hw: 3, hd: 0.8 }),
    ...mirror({ x: 44, z: 28, hw: 0.8, hd: 4 }),
    ...mirror({ x: 20, z: 32, hw: 3, hd: 0.8 }),
    ...mirror({ x: 12, z: 26, hw: 1.5, hd: 1.5 }),
    ...mirror({ x: 46, z: 6, hw: 0.8, hd: 3 }), // base shields
    ...mirror({ x: 24, z: 14, hw: 1.2, hd: 1.2 }),
  ],
  platforms: [
    // the colonnade: a square walkway ringing the sun plaza
    { x: 0, z: -12, hw: 14, hd: 2 },
    { x: 0, z: 12, hw: 14, hd: 2 },
    { x: -12, z: 0, hw: 2, hd: 10.5 },
    { x: 12, z: 0, hw: 2, hd: 10.5 },
    ...rotPair({ x: -36, z: -28, hw: 3.5, hd: 3.5 }), // minarets
  ],
  ramps: [
    ...rampPair({ x: -19.25, z: 6, hw: 5.75, hd: 1.8, axis: 'x' as const, dir: -1 as const }), // colonnade, west/east
    ...rampPair({ x: 6, z: -19.25, hw: 1.8, hd: 5.75, axis: 'z' as const, dir: -1 as const }), // colonnade, north/south
    ...rampPair({ x: -27.25, z: -28, hw: 5.75, hd: 1.8, axis: 'x' as const, dir: 1 as const }), // minarets
  ],
  pillars: [
    ...mirror({ x: 12, z: 12, hw: 0.5, hd: 0.5 }),
    ...mirror({ x: 0, z: 12, hw: 0.5, hd: 0.5 }),
    ...mirror({ x: 12, z: 0, hw: 0.5, hd: 0.5 }),
    ...mirror({ x: 12, z: 6, hw: 0.5, hd: 0.5 }),
    ...rotPair({ x: -36, z: -28, hw: 0.6, hd: 0.6 }),
  ],
  towers: [
    { x: 0, z: 0, r: 2.2 }, // the obelisk
    ...mirrorPts({ x: 20, z: 16, r: 1 }),
    ...mirrorPts({ x: 34, z: 32, r: 1.2 }),
    ...mirrorPts({ x: 52, z: 34, r: 1.4 }),
  ],
  jumpPads: [
    ...padPair({ id: 1, x: -44, z: -18, to: { x: -12, z: -6, level: 1 as Level }, dur: 1.5 }),
    ...padPair({ id: 3, x: -22, z: -18, to: { x: -36, z: -25.5, level: 1 as Level }, dur: 1.1 }),
  ],
  gates: [
    { id: 1, x: -8, z: 34, hw: 0.3, hd: 6, period: 8, on: 3.5, offset: 0 },
    { id: 2, x: 8, z: -34, hw: 0.3, hd: 6, period: 8, on: 3.5, offset: 4 },
  ],
  warps: [
    { id: 1, a: { x: -60, z: 36 }, b: { x: 16, z: -37 } },
    { id: 2, a: { x: 60, z: -36 }, b: { x: -16, z: 37 } },
  ],
  powerups: [
    { x: 0, z: -12, kind: 'shield', level: 1 },
    { x: 0, z: 12, kind: 'charge', level: 1 },
    { x: 0, z: -30, kind: 'speed', level: 0 },
    { x: 0, z: 30, kind: 'speed', level: 0 },
    ...rotPair({ x: -37, z: 0, kind: 'speed' as const, level: 0 as Level }),
    ...rotPair({ x: -37.5, z: -26, kind: 'charge' as const, level: 1 as Level }),
    ...rotPair({ x: -50, z: -32, kind: 'shield' as const, level: 0 as Level }),
  ],
  coreSpots: [
    { x: -54, z: 0, level: 0, name: 'base' },
    { x: -34, z: -30, level: 1, name: 'minaret' },
    { x: -12, z: 4, level: 1, name: 'colonnade' },
    { x: -7, z: -4, level: 0, name: 'sun plaza' },
    { x: -24, z: -36, level: 0, name: 'north ruins' },
    { x: -40, z: 33, level: 0, name: 'south dunes' },
    { x: -20, z: 20, level: 0, name: 'broken gate' },
    { x: -58, z: 24, level: 0, name: 'base flank' },
  ],
  turrets: [
    { id: 1, x: -37.5, z: -30, exit: { x: -36, z: -27.5 } },
    { id: 2, x: 37.5, z: 30, exit: { x: 36, z: 27.5 } },
  ],
};
