// SKY ISLANDS: huge (4× the area of the other maps). A battlefield of floating islands above a
// sea of clouds. The ground floor only exists on the islands — step off an edge and you fall
// (you respawn at base; a core you carried flies straight home).
//
//   Red/blue base islands at each end. A narrow stone causeway (no railings: a drop zone) runs
//   from each base to a midway island and on into the CENTRAL FORTRESS: a walled courtyard with
//   a ring of ramparts (floor 2) and a tall keep (floor 3) in the middle.
//   SKY BRIDGES (floor 2, railed) arc out over the void: two long ones from each base straight
//   onto the fortress ramparts, and loops from each base out to the north/south outer islands and
//   on to the fortress.
//   FLIGHT ROUTES: jump pads fling you across the big gaps — to rock islets with power-ups, from
//   the outer islands over to the neutral north/south islands, from the islets onto the ramparts,
//   and two sky launchers from each midway island straight onto the keep.
import type { Level, Ramp } from '../types';
import type { Circle, JumpPad, MapDef } from './types';
import { mirror, mirrorPts, padPair, rampPair, rotPair } from './util';

/** A piece and its mirror across z = 0 (north/south copies on the same team's half). */
const zm = <T extends { z: number }>(r: T): T[] => (r.z === 0 ? [r] : [r, { ...r, z: -r.z }]);
/** Mirror a ramp across z = 0 (a z-axis ramp's low end flips). */
const zmRamp = (r: Ramp): Ramp[] => (r.z === 0 ? [r] : [r, { ...r, z: -r.z, dir: r.axis === 'z' ? ((-r.dir) as 1 | -1) : r.dir }]);
/** Every red-side piece, its north/south mirror, and blue's 180° copies. */
const four = <T extends { x: number; z: number }>(r: T): T[] => zm(r).flatMap((q) => rotPair(q));
const fourRamps = (r: Ramp): Ramp[] => zmRamp(r).flatMap((q) => rampPair(q));
let padId = 1;
const fourPads = (p: Omit<JumpPad, 'id'>): JumpPad[] => {
  const north = { ...p, id: padId };
  const south = { ...p, id: padId + 2, z: -p.z, to: { ...p.to, z: -p.to.z } };
  padId += 4;
  return [...padPair(north), ...padPair(south)];
};
const L0 = 0 as Level;
const L1 = 1 as Level;
const L2 = 2 as Level;

const islands: MapDef['islands'] = [
  // central fortress island (a rounded square)
  { x: 0, z: 0, r: 34 } as Circle,
  { x: 0, z: 0, hw: 27, hd: 27 },
  // base islands
  ...rotPair({ x: -122, z: 0, r: 21 } as Circle),
  // midway islands
  ...rotPair({ x: -76, z: 0, r: 12 } as Circle),
  // outer islands (north/south on each half)
  ...four({ x: -64, z: -52, r: 16 } as Circle),
  // neutral north/south islands
  ...rotPair({ x: 0, z: -70, r: 14 } as Circle),
  // rock islets
  ...four({ x: -96, z: -28, r: 6.5 } as Circle),
  ...four({ x: -34, z: -60, r: 6 } as Circle),
  // stone causeways (narrow, no railings)
  ...rotPair({ x: -93, z: 0, hw: 9, hd: 2 }),
  ...rotPair({ x: -52, z: 0, hw: 18.5, hd: 1.75 }),
  ...rotPair({ x: 0, z: -45, hw: 1.75, hd: 12 }),
];

export const SKY: MapDef = {
  id: 'sky',
  name: 'Sky Islands',
  blurb: 'Huge floating islands: sky bridges, flight routes, a central fortress — and long drops.',
  size: 'Huge',
  theme: 'sky',
  halfW: 144,
  halfD: 88,
  base: { red: { x: -126, z: 0 }, blue: { x: 126, z: 0 } },
  lanes: [],
  viewDist: 260,
  islands,
  walls: [
    // base shields
    ...four({ x: -112, z: 5, hw: 1, hd: 3 }),
    ...four({ x: -136, z: 8, hw: 2, hd: 1 }),
    // fortress: corner bastions under the rampart corners, and gate jaws at each entrance
    ...mirror({ x: 20, z: 20, hw: 2, hd: 2 }),
    ...mirror({ x: 28, z: 7, hw: 1, hd: 3.5 }),
    ...mirror({ x: 7, z: 28, hw: 3.5, hd: 1 }),
  ],
  platforms: [
    // fortress ramparts (a ring on floor 2) and the keep (floor 3)
    ...rotPair({ x: 0, z: -22, hw: 24.5, hd: 2.5 }),
    ...rotPair({ x: -22, z: 0, hw: 2.5, hd: 20 }),
    { x: 0, z: 0, hw: 4, hd: 9.5, level: L2 },
    // long sky bridges: base island → fortress west rampart
    ...four({ x: -60, z: -10, hw: 36, hd: 2 }),
    // outer loop: base island → north/south outer island…
    ...four({ x: -116, z: -35, hw: 2.5, hd: 15.5 }),
    ...four({ x: -100.25, z: -50, hw: 18.25, hd: 2.5 }),
    // …and outer island → fortress rampart corner
    ...four({ x: -38.25, z: -22, hw: 14.25, hd: 2.5 }),
    ...four({ x: -50, z: -30.75, hw: 2.5, hd: 8.75 }),
  ],
  ramps: [
    // base island up to the long bridges and to the outer loop
    ...fourRamps({ x: -101.25, z: -10, hw: 5.75, hd: 2, axis: 'x', dir: -1 }),
    ...fourRamps({ x: -116, z: -14.25, hw: 2, hd: 5.75, axis: 'z', dir: 1 }),
    // outer loop down onto the outer island (both ends)
    ...fourRamps({ x: -76.75, z: -50, hw: 5.75, hd: 2, axis: 'x', dir: 1 }),
    ...fourRamps({ x: -50, z: -44.75, hw: 2, hd: 5.75, axis: 'z', dir: -1 }),
    // fortress courtyard up to the ramparts
    ...fourRamps({ x: -14, z: -14.25, hw: 2, hd: 5.75, axis: 'z', dir: 1 }),
    // ramparts up to the keep
    ...rampPair({ x: 0, z: -14.75, hw: 2, hd: 5.75, axis: 'z' as const, dir: -1 as const, level: L1 }),
  ],
  pillars: [
    // under the long bridges where they cross the midway islands
    ...four({ x: -76, z: -10, hw: 0.5, hd: 0.5 }),
    // under the ramparts
    ...mirror({ x: 22, z: 12, hw: 0.5, hd: 0.5 }),
    ...mirror({ x: 12, z: 22, hw: 0.5, hd: 0.5 }),
    // under the keep
    ...mirror({ x: 3, z: 6, hw: 0.5, hd: 0.5, top: L2 }),
  ],
  towers: [
    // rocks / trees for cover
    ...four({ x: -134, z: -12, r: 1.6 }),
    ...four({ x: -60, z: -60, r: 2 }),
    ...four({ x: -72, z: -42, r: 1.5 }),
    ...mirrorPts({ x: 5, z: 77, r: 1.4 }),
  ],
  jumpPads: [
    // midway island → north/south rock islet
    ...fourPads({ x: -84, z: -5, to: { x: -97, z: -24, level: L0 }, dur: 1.3, apex: 10 }), // high arc over the long bridge
    // islet → outer island
    ...fourPads({ x: -93, z: -31, to: { x: -68, z: -48, level: L0 }, dur: 1.3 }),
    // outer island → neutral north/south island (the big flight route)
    ...fourPads({ x: -54, z: -60, to: { x: -8, z: -72, level: L0 }, dur: 1.9 }),
    // neutral island → far islet
    ...fourPads({ x: -10, z: -64, to: { x: -36, z: -57, level: L0 }, dur: 1.3 }),
    // far islet → fortress north/south rampart
    ...fourPads({ x: -31, z: -63, to: { x: -12, z: -22, level: L1 }, dur: 1.6 }),
    // sky launchers: midway island → the keep
    ...fourPads({ x: -70, z: -5.5, to: { x: -2, z: -5, level: L2 }, dur: 2.4 }),
  ],
  gates: [
    // wind gusts sweep the long causeways into the fortress
    { id: 1, x: -46, z: 0, hw: 0.3, hd: 1.75, period: 7, on: 2.5, offset: 0 },
    { id: 2, x: 46, z: 0, hw: 0.3, hd: 1.75, period: 7, on: 2.5, offset: 3.5 },
  ],
  warps: [],
  powerups: [
    { x: 0, z: 0, kind: 'charge', level: L2 },
    { x: 0, z: -64, kind: 'shield', level: L0 },
    { x: 0, z: 64, kind: 'shield', level: L0 },
    ...four({ x: -99, z: -30, kind: 'speed' as const, level: L0 }),
    ...four({ x: -36, z: -63, kind: 'charge' as const, level: L0 }),
    ...four({ x: -62, z: -47, kind: 'speed' as const, level: L0 }),
    ...four({ x: -104, z: -50, kind: 'shield' as const, level: L1 }),
  ],
  coreSpots: [
    { x: -126, z: 0, level: L0, name: 'base' },
    { x: -138, z: 4, level: L0, name: 'base cliffs' },
    { x: -116, z: -35, level: L1, name: 'north sky bridge' },
    { x: -76, z: 0, level: L0, name: 'midway island' },
    { x: -66, z: -54, level: L0, name: 'north isle' },
    { x: -66, z: 54, level: L0, name: 'south isle' },
    { x: -60, z: 10, level: L1, name: 'south skybridge' },
    { x: -22, z: -6, level: L1, name: 'west rampart' },
  ],
  turrets: [],
};
