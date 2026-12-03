// NEON SKYLINE: the original map. A huge 144 x 88 m city block with three stories: skybridges
// that loop round both bases, a ladder-shaped sky deck over mid-field, turret nooks, perches,
// laser gates, warps and jump pads.
import type { Level } from '../types';
import type { MapDef } from './types';
import { mirror } from './util';

export const NEON: MapDef = {
  id: 'neon',
  name: 'Neon Skyline',
  blurb: 'Huge three-story city: skybridges, sky deck, turrets, warps.',
  size: 'Large',
  theme: 'neon',
  halfW: 72,
  halfD: 44,
  base: { red: { x: -62, z: 0 }, blue: { x: 62, z: 0 } },
  lanes: [0, -38, 38],
  walls: [
  // mid-field cover
  ...mirror({ x: 22, z: 12, hw: 4, hd: 0.8 }),
  ...mirror({ x: 36, z: 3, hw: 1.2, hd: 1.2 }),
  ...mirror({ x: 14, z: 6, hw: 0.8, hd: 0.8 }),
  ...mirror({ x: 4, z: 18, hw: 1.6, hd: 1.6 }),
  // base approaches
  ...mirror({ x: 50, z: 0, hw: 0.8, hd: 5 }),
  ...mirror({ x: 44, z: 14, hw: 2, hd: 2 }),
  ...mirror({ x: 62, z: 16, hw: 2.5, hd: 0.8 }),
  // outer flank lanes
  ...mirror({ x: 12, z: 36, hw: 4.5, hd: 0.8 }),
  ...mirror({ x: 34, z: 36, hw: 0.8, hd: 3.5 }),
  ...mirror({ x: 56, z: 34, hw: 3, hd: 1.2 }),
  ...mirror({ x: 46, z: 40, hw: 1.2, hd: 1.2 }),
],
  platforms: [
  { x: 0, z: -26, hw: 64, hd: 2.2 }, // north skybridge
  { x: 0, z: 26, hw: 64, hd: 2.2 }, // south skybridge
  { x: -66, z: 0, hw: 2.2, hd: 28.2 }, // red rear bridge, above the base
  { x: 66, z: 0, hw: 2.2, hd: 28.2 }, // blue rear bridge, above the base
  { x: 0, z: 0, hw: 6, hd: 5 }, // centre overlook
  // connectors to the bridges (wide enough for a ramp up to the crown alongside the walkway)
  { x: 0, z: -14.4, hw: 3.5, hd: 9.7 },
  { x: 0, z: 14.4, hw: 3.5, hd: 9.7 },
  // balconies on the inner side of each bridge, where a ramp climbs to the third story
  ...mirror({ x: 17, z: 21.6, hw: 8, hd: 2.4 }),
  // turret nooks: little balconies off the bridges' outer sides
  { x: -10, z: -29.7, hw: 1.9, hd: 1.7 },
  { x: 10, z: 29.7, hw: 1.9, hd: 1.7 },
  // perches hanging off the bridges over each half
  { x: -30, z: -19.5, hw: 3, hd: 4.6 },
  { x: 30, z: -19.5, hw: 3, hd: 4.6 },
  { x: -30, z: 19.5, hw: 3, hd: 4.6 },
  { x: 30, z: 19.5, hw: 3, hd: 4.6 },
  // terraces: second-story decks in front of each base, joined to the rear bridge
  { x: -55.25, z: 0, hw: 8.75, hd: 3 },
  { x: 55.25, z: 0, hw: 8.75, hd: 3 },
  // ---- third story (12 m): a ladder-shaped sky deck. The spine crosses mid-field, the crown
  // sits above the overlook, a wing crosses the spine over each half, and a sky deck caps
  // each end of the wings above the perches.
  { x: 0, z: 0, hw: 36, hd: 2.2, level: 2 }, // sky spine
  { x: 0, z: 0, hw: 6, hd: 5, level: 2 }, // crown
  { x: -26, z: 0, hw: 1.8, hd: 17, level: 2 }, // red wing
  { x: 26, z: 0, hw: 1.8, hd: 17, level: 2 }, // blue wing
  ...mirror({ x: 26, z: 19.5, hw: 3, hd: 3 }).map((r) => ({ ...r, level: 2 as Level })), // sky decks
],
  ramps: [
  // rear bridges, down toward mid-field (two per base)
  { x: 58.55, z: -19.5, hw: 5.75, hd: 2.2, axis: 'x', dir: -1 },
  { x: 58.55, z: 19.5, hw: 5.75, hd: 2.2, axis: 'x', dir: -1 },
  { x: -58.55, z: -19.5, hw: 5.75, hd: 2.2, axis: 'x', dir: 1 },
  { x: -58.55, z: 19.5, hw: 5.75, hd: 2.2, axis: 'x', dir: 1 },
  // either side of the overlook
  { x: 11.25, z: 0, hw: 5.75, hd: 1.5, axis: 'x', dir: 1 },
  { x: -11.25, z: 0, hw: 5.75, hd: 1.5, axis: 'x', dir: -1 },
  // perches, down toward mid-field
  { x: -30, z: -9.65, hw: 1.8, hd: 5.75, axis: 'z', dir: 1 },
  { x: 30, z: -9.65, hw: 1.8, hd: 5.75, axis: 'z', dir: 1 },
  { x: -30, z: 9.65, hw: 1.8, hd: 5.75, axis: 'z', dir: -1 },
  { x: 30, z: 9.65, hw: 1.8, hd: 5.75, axis: 'z', dir: -1 },
  // ---- up to the third story (eight ramps)
  // terraces -> ends of the sky spine
  { x: 41.25, z: 0, hw: 5.75, hd: 2.2, axis: 'x', dir: 1, level: 1 },
  { x: -41.25, z: 0, hw: 5.75, hd: 2.2, axis: 'x', dir: -1, level: 1 },
  // bridge balconies -> sky decks (climbing toward each base)
  { x: 17.75, z: 20.6, hw: 5.75, hd: 1.3, axis: 'x', dir: -1, level: 1 },
  { x: 17.75, z: -20.6, hw: 5.75, hd: 1.3, axis: 'x', dir: -1, level: 1 },
  { x: -17.75, z: 20.6, hw: 5.75, hd: 1.3, axis: 'x', dir: 1, level: 1 },
  { x: -17.75, z: -20.6, hw: 5.75, hd: 1.3, axis: 'x', dir: 1, level: 1 },
  // connectors -> crown (one beside each connector's walkway)
  { x: 2.3, z: 10.25, hw: 1.1, hd: 5.75, axis: 'z', dir: 1, level: 1 },
  { x: -2.3, z: -10.25, hw: 1.1, hd: 5.75, axis: 'z', dir: -1, level: 1 },
],
  pillars: [
  ...[-55, -44, -33, -22, -11, 11, 22, 33, 44, 55].flatMap((x) => [
    { x, z: -26, hw: 0.45, hd: 0.45 },
    { x, z: 26, hw: 0.45, hd: 0.45 },
  ]),
  ...mirror({ x: 5, z: 4, hw: 0.45, hd: 0.45 }),
  ...mirror({ x: 30, z: 19.5, hw: 0.45, hd: 0.45 }),
  ...mirror({ x: 66, z: 9, hw: 0.45, hd: 0.45 }), // under the rear bridges
  ...mirror({ x: 66, z: 22, hw: 0.45, hd: 0.45 }),
  ...mirror({ x: 55, z: 2.6, hw: 0.45, hd: 0.45 }), // under the terraces
  // tall columns holding up the third story and its ramps (each stops under whatever it holds up)
  ...[-41, -24, 24, 41].map((x) => ({ x, z: 0, hw: 0.55, hd: 0.55, top: 2 as Level })),
  ...mirror({ x: 26, z: 10, hw: 0.55, hd: 0.55 }).map((r) => ({ ...r, top: 2 as Level })), // wings
  ...mirror({ x: 26, z: 19.5, hw: 0.55, hd: 0.55 }).map((r) => ({ ...r, top: 2 as Level })), // sky decks
  ...mirror({ x: 17, z: 23, hw: 0.45, hd: 0.45 }), // balconies
  { x: 0, z: -14.4, hw: 0.45, hd: 0.45 },
  { x: 0, z: 14.4, hw: 0.45, hd: 0.45 },
],
  powerups: [
  { x: -36, z: -10, kind: 'charge', level: 0 },
  { x: 36, z: 10, kind: 'charge', level: 0 },
  { x: 0, z: 40, kind: 'speed', level: 0 },
  { x: 0, z: -40, kind: 'shield', level: 0 },
  { x: -56, z: -30, kind: 'shield', level: 0 },
  { x: 56, z: 30, kind: 'shield', level: 0 },
  { x: 0, z: -26, kind: 'speed', level: 1 },
  { x: 0, z: 26, kind: 'speed', level: 1 },
  { x: 0, z: 0, kind: 'shield', level: 1 },
  { x: 0, z: 0, kind: 'charge', level: 2 },
  { x: -18, z: 0, kind: 'speed', level: 2 },
  { x: 18, z: 0, kind: 'speed', level: 2 },
  { x: -26, z: -19.5, kind: 'shield', level: 2 },
  { x: 26, z: 19.5, kind: 'shield', level: 2 },
  { x: -30, z: -19, kind: 'charge', level: 1 },
  { x: 30, z: 19, kind: 'charge', level: 1 },
],
  coreSpots: [
  { x: -62, z: 0, level: 0, name: 'base' },
  { x: -66, z: 0, level: 1, name: 'rear bridge' },
  { x: -48, z: -26, level: 1, name: 'north skybridge' },
  { x: -30, z: -16.5, level: 1, name: 'north perch' },
  { x: -42, z: -20, level: 0, name: 'north yard' },
  { x: -50, z: 31, level: 0, name: 'south flank' },
  { x: -20, z: -40, level: 0, name: 'north lane' },
  { x: -22, z: 0, level: 2, name: 'sky spine' },
],
  turrets: [
  { id: 1, x: -10, z: -30.1, exit: { x: -10, z: -27.3 } },
  { id: 2, x: 10, z: 30.1, exit: { x: 10, z: 27.3 } },
],
  towers: [
  { x: 22, z: 32, r: 1.6 },
  { x: -22, z: 32, r: 1.6 },
  { x: 22, z: -32, r: 1.6 },
  { x: -22, z: -32, r: 1.6 },
  { x: 40, z: -6, r: 1.4 },
  { x: -40, z: 6, r: 1.4 },
],
  jumpPads: [
  // near the bases: up onto a skybridge
  { id: 1, x: -52, z: -8, to: { x: -38, z: -26, level: 1 }, dur: 1.2 },
  { id: 2, x: 52, z: 8, to: { x: 38, z: 26, level: 1 }, dur: 1.2 },
  // mid-field: onto the centre overlook
  { id: 3, x: -22, z: 4, to: { x: -3.5, z: 2, level: 1 }, dur: 1.15 },
  { id: 4, x: 22, z: -4, to: { x: 3.5, z: -2, level: 1 }, dur: 1.15 },
  // long-range launchers to cross the bigger field fast
  { id: 5, x: -56, z: 14, to: { x: -36, z: 16, level: 0 }, dur: 1.3 },
  { id: 6, x: 56, z: -14, to: { x: 36, z: -16, level: 0 }, dur: 1.3 },
  // sky launchers: straight up onto the sky spine
  { id: 7, x: -46, z: 8, to: { x: -30, z: 0, level: 2 }, dur: 1.4 },
  { id: 8, x: 46, z: -8, to: { x: 30, z: 0, level: 2 }, dur: 1.4 },
],
  gates: [
  { id: 1, x: -22, z: 18.3, hw: 0.22, hd: 5.5, period: 7, on: 3, offset: 0 },
  { id: 2, x: 22, z: -18.3, hw: 0.22, hd: 5.5, period: 7, on: 3, offset: 3.5 },
  { id: 3, x: 34, z: 41.75, hw: 0.22, hd: 2.25, period: 8, on: 3.5, offset: 1.5 },
  { id: 4, x: -34, z: -41.75, hw: 0.22, hd: 2.25, period: 8, on: 3.5, offset: 5.5 },
],
  warps: [
  { id: 1, a: { x: -69, z: -41 }, b: { x: 26, z: 41 } },
  { id: 2, a: { x: 69, z: 41 }, b: { x: -26, z: -41 } },
],
};
