// METRO CITY: a downtown grid seen from the air. City Hall (helipad on the roof, jump pads up
// from the plaza) heads a central park with a big fountain; four city blocks of offices,
// apartments and parking lots sit round it, ringed by streets with crosswalks and traffic.
// Red's base is in the south-west corner, blue's in the north-east.
//
// The layout is mirrored left/right (fair for both teams). Buildings are tall solid blocks (they
// stop shots); parked cars are low cover you can shoot over; trees, the fountain and the gazebos
// are round obstacles; the ponds have stone rims (can't wade in, can see and shoot across).
import type { Level, Rect } from '../types';
import type { Circle, MapDef, PowerSpawn } from './types';

/** A rect and its mirror across x = 0. */
const lr = <T extends { x: number }>(o: T): T[] => (o.x === 0 ? [o] : [o, { ...o, x: -o.x }]);

// ---- streets (open ground; the renderer paints them). Exported for the city scenery + traffic.
export const METRO_ROADS: (Rect & { lanes: 'x' | 'z' })[] = [
  { x: -42, z: -36, hw: 20, hd: 3.6, lanes: 'x' }, // north street, west of City Hall
  { x: 42, z: -36, hw: 20, hd: 3.6, lanes: 'x' }, // … east of it
  { x: 0, z: 37.5, hw: 65.6, hd: 3.6, lanes: 'x' }, // south street
  { x: -62, z: 0.75, hw: 3.6, hd: 40.35, lanes: 'z' }, // west avenue
  { x: 62, z: 0.75, hw: 3.6, hd: 40.35, lanes: 'z' }, // east avenue
  { x: -42, z: 0, hw: 20, hd: 3.6, lanes: 'x' }, // cross street, west
  { x: 42, z: 0, hw: 20, hd: 3.6, lanes: 'x' }, // cross street, east
  { x: -22, z: -13, hw: 3.6, hd: 30.6, lanes: 'z' }, // park ring, west side
  { x: 22, z: -13, hw: 3.6, hd: 30.6, lanes: 'z' }, // park ring, east side
  { x: 0, z: 14, hw: 25.6, hd: 3.6, lanes: 'x' }, // park ring, south side
  { x: 0, z: 27.75, hw: 4, hd: 10.15, lanes: 'z' }, // south avenue
];

// ---- buildings (solid to the top floor's height; they block shots)
export const METRO_BUILDINGS: (Rect & { kind: 'office' | 'apartment' | 'shop'; top: Level })[] = [
  ...lr({ x: -49, z: -24.5, hw: 7, hd: 6, kind: 'office' as const, top: 2 as Level }),
  ...lr({ x: -50, z: -9, hw: 6, hd: 3.2, kind: 'shop' as const, top: 1 as Level }),
  ...lr({ x: -49, z: 13.5, hw: 7, hd: 6, kind: 'apartment' as const, top: 2 as Level }),
];
/** The team bases sit in two opposite corners of the city (red south-west, blue north-east). */
export const METRO_BASES = { red: { x: -75, z: 49 }, blue: { x: 75, z: -49 } };

// ---- City Hall: a real building you can walk into. Stone walls with doorways (three in front,
// one at the back and one each side), two columns inside, a columned portico out front, and the
// helipad roof (the deck) on top.
export const METRO_HALL: Rect = { x: 0, z: -34.5, hw: 15, hd: 6.5 };
const WT = 0.35; // half wall thickness
const H = METRO_HALL;
const front = H.z + H.hd - WT; // -28.35
const back = H.z - H.hd + WT; // -40.65
/** Wall pieces between the doorways (x ranges along the front/back, z ranges along the sides). */
const spanX = (z: number, cuts: [number, number][]) => {
  const out: Rect[] = [];
  let x0 = H.x - H.hw;
  for (const [a, b] of [...cuts, [H.x + H.hw, H.x + H.hw] as [number, number]]) {
    if (a - x0 > 0.2) out.push({ x: (x0 + a) / 2, z, hw: (a - x0) / 2, hd: WT });
    x0 = b;
  }
  return out;
};
const spanZ = (x: number, cuts: [number, number][]) => {
  const out: Rect[] = [];
  let z0 = back - WT;
  for (const [a, b] of [...cuts, [front + WT, front + WT] as [number, number]]) {
    if (a - z0 > 0.2) out.push({ x, z: (z0 + a) / 2, hw: WT, hd: (a - z0) / 2 });
    z0 = b;
  }
  return out;
};
export const METRO_HALL_WALLS: Rect[] = [
  ...spanX(front, [[-10.25, -7.75], [-2, 2], [7.75, 10.25]]), // front: grand doors in the middle, two side doors
  ...spanX(back, [[-1.5, 1.5]]), // back door
  ...spanZ(H.x - H.hw + WT, [[-36, -33]]), // west door
  ...spanZ(H.x + H.hw - WT, [[-36, -33]]), // east door
];
/** Columns inside the hall, and the portico columns out front. */
export const METRO_HALL_COLUMNS: Circle[] = [
  ...lr({ x: -6, z: -34.5, r: 0.55 }),
  ...[-6.6, -3.3, 3.3, 6.6].map((x) => ({ x, z: H.z + H.hd + 1.3, r: 0.42 })),
];

// ---- the ring of buildings round the edge (inside the arena now: the barrier runs behind them).
// Gaps between them lead to the alleys behind; mirrored left/right like everything else.
const OUTER_KINDS = ['office', 'apartment', 'shop', 'apartment', 'office'] as const;
const OUTER_H = [24, 19, 9, 21, 27];
export const METRO_OUTER: (Rect & { kind: 'office' | 'apartment' | 'shop'; h: number; yaw: number })[] = ([
  // north and south rows (fronts face the city)
  ...[7.5, 22.5, 37.5, 52.5, 67.5].flatMap((ax, i) =>
    [-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) => ({ x: ax * sx, z: 51 * sz, hw: 6.5, hd: 5.5, kind: OUTER_KINDS[(i + (sz > 0 ? 2 : 0)) % 5], h: OUTER_H[(i + (sz > 0 ? 2 : 0)) % 5], yaw: sz < 0 ? 0 : Math.PI })),
    ),
  ),
  // west and east columns
  ...[-37.5, -22.5, -7.5, 7.5, 22.5, 37.5].flatMap((z, i) =>
    [-1, 1].map((sx) => ({ x: 77 * sx, z, hw: 5.5, hd: 6.5, kind: OUTER_KINDS[(i + 1) % 5], h: OUTER_H[(i + 1) % 5], yaw: sx < 0 ? Math.PI / 2 : -Math.PI / 2 })),
  ),
] as (Rect & { kind: 'office' | 'apartment' | 'shop'; h: number; yaw: number })[]).filter(
  // the two buildings either side of each base corner make way for the base
  (b) => !((b.x === -67.5 && b.z === 51) || (b.x === -77 && b.z === 37.5) || (b.x === 67.5 && b.z === -51) || (b.x === 77 && b.z === -37.5)),
);

// ---- parking lots (the renderer paints bays; parked cars are the cover below)
export const METRO_LOTS: Rect[] = [...lr({ x: -33.5, z: -24, hw: 6.5, hd: 7 }), ...lr({ x: -38, z: 28, hw: 9, hd: 4 })];

/** Parked cars (low cover): each is a wall the size of a car, nose along `axis`. */
export const METRO_PARKED: (Rect & { axis: 'x' | 'z' })[] = [
  ...[-37.5, -34.5, -29.5].flatMap((x) => lr({ x, z: -29, hw: 1, hd: 2.2, axis: 'z' as const })),
  ...[-36, -31.5].flatMap((x) => lr({ x, z: -19, hw: 1, hd: 2.2, axis: 'z' as const })),
  ...[-44, -40.5, -34].flatMap((x) => lr({ x, z: 28, hw: 1, hd: 2.2, axis: 'z' as const })),
];

/** Street trees and park trees (round obstacles). */
/** Lawns (park grass). Trees only ever stand on these. */
export const METRO_LAWNS: Rect[] = [
  // the park round the fountain plaza
  ...lr({ x: -11.5, z: -8, hw: 6.5, hd: 8.5 }),
  ...lr({ x: -11, z: 6.5, hw: 7, hd: 3.5 }),
  // block lawns
  ...lr({ x: -33, z: -9, hw: 7, hd: 5 }),
  ...lr({ x: -32, z: 13, hw: 6, hd: 8 }),
  ...lr({ x: -11.75, z: 26.5, hw: 7.15, hd: 6.5 }),
  ...lr({ x: -22.2, z: 26.5, hw: 3.4, hd: 6.5 }),
  ...lr({ x: -55, z: 26, hw: 3, hd: 6 }),
];

/** Park trees (round obstacles), all on the lawns. */
const TREES: Circle[] = [
  // park round the plaza
  ...[-14, 14].flatMap((x) => [-15, -9, 4.5, 8].map((z) => ({ x, z, r: 0.55 }))),
  ...lr({ x: -8, z: 8, r: 0.55 }),
  // blocks
  ...lr({ x: -38, z: -5.5, r: 0.55 }),
  ...lr({ x: -28, z: -6, r: 0.55 }),
  ...lr({ x: -55, z: 22, r: 0.55 }),
  ...lr({ x: -55, z: 30, r: 0.55 }),
  ...lr({ x: -27, z: 19, r: 0.55 }),
  ...lr({ x: -17.5, z: 22, r: 0.55 }),
  ...lr({ x: -17.5, z: 31, r: 0.55 }),
  ...lr({ x: -22.5, z: 26.5, r: 0.55 }),
];

export const METRO_FOUNTAIN: Circle = { x: 0, z: -3, r: 4.2 };
export const METRO_GAZEBOS: Circle[] = [...lr({ x: -33, z: -9, r: 1.8 })];
/** The ponds in the two small parks either side of the south avenue. */
export const METRO_POND: Rect = { x: -13, z: 26, hw: 3.5, hd: 3 };
export const METRO_TREES = TREES;

const powerups: PowerSpawn[] = [
  { x: 0, z: -34.5, kind: 'charge', level: 1 }, // the helipad
  { x: 0, z: 14, kind: 'speed', level: 0 },
  ...lr({ x: -42, z: -36, kind: 'speed' as const, level: 0 as Level }),
  ...lr({ x: -42, z: 37.5, kind: 'speed' as const, level: 0 as Level }),
  ...lr({ x: -10, z: 2, kind: 'shield' as const, level: 0 as Level }),
  ...lr({ x: -33.5, z: -24, kind: 'shield' as const, level: 0 as Level }),
];

export const METRO: MapDef = {
  id: 'metro',
  name: 'Metro City',
  blurb: 'Downtown streets, City Hall helipad, a fountain plaza and live traffic.',
  size: 'Huge',
  theme: 'metro',
  // the barrier runs just behind the outer ring of buildings
  halfW: 84.5,
  halfD: 58,
  base: METRO_BASES,
  lanes: [],
  // parked cars + the pond (its stone rim keeps you out; you can shoot across)
  walls: [...METRO_PARKED.map(({ x, z, hw, hd }) => ({ x, z, hw, hd })), ...lr(METRO_POND)],
  platforms: [{ x: 0, z: -34.5, hw: 15, hd: 6.5 }], // City Hall roof (helipad)
  ramps: [], // (the roof is reached by the jump pads)
  // buildings are solid blocks; only City Hall holds up a deck (its roof)
  pillars: [
    ...METRO_BUILDINGS.map(({ x, z, hw, hd, top }) => ({ x, z, hw, hd, top, building: true })),
    ...METRO_HALL_WALLS.map((w) => ({ ...w, top: 1 as Level, building: true })), // City Hall's walls (you can walk in)
    ...METRO_OUTER.map(({ x, z, hw, hd }) => ({ x, z, hw, hd, top: 2 as Level, building: true })),
  ],
  towers: [METRO_FOUNTAIN, ...METRO_GAZEBOS, ...TREES, ...METRO_HALL_COLUMNS],
  jumpPads: [
    // two-way pads: plaza corners <-> the City Hall roof (you land just past the pad at the other end)
    { id: 1, x: -12, z: -19, to: { x: -10, z: -33, level: 1 }, dur: 1.2, both: true },
    { id: 2, x: 12, z: -19, to: { x: 10, z: -33, level: 1 }, dur: 1.2, both: true },
  ],
  gates: [],
  warps: [],
  powerups,
  coreSpots: [
    { x: -75, z: 49, level: 0, name: 'base' },
    { x: -52, z: 0, level: 0, name: 'west cross street' },
    { x: -8, z: -34.5, level: 0, name: 'City Hall lobby' },
    { x: -40, z: 0, level: 0, name: 'cross street' },
    { x: -62, z: -20, level: 0, name: 'north avenue' },
    { x: -22, z: -8, level: 0, name: 'park ring' },
    { x: -12, z: 0, level: 0, name: 'fountain plaza' },
    { x: -42, z: -36, level: 0, name: 'north street' },
    { x: -30, z: -12, level: 0, name: 'gazebo lawn' },
  ],
  turrets: [],
  // traffic loops (road-centre corners; cars keep to the right-hand lane) and cars per loop
  traffic: {
    loops: [
      // the big loop: outer streets, round the park, both avenues
      [[-62, -36], [-22, -36], [-22, 14], [22, 14], [22, -36], [62, -36], [62, 37.5], [-62, 37.5]],
      // the blocks either side of the cross street
      [[-62, 0], [-62, -36], [-22, -36], [-22, 0]],
      [[62, 0], [62, 37.5], [0, 37.5], [0, 14], [22, 14], [22, 0]],
      [[-62, 37.5], [-62, 0], [-22, 0], [-22, 14], [0, 14], [0, 37.5]],
      [[62, -36], [62, 0], [22, 0], [22, -36]],
    ],
    cars: [6, 2, 3, 3, 2],
  },
  symmetry: 'mirror',
  viewDist: 220,
};
