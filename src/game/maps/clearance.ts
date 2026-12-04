// Keeps the ground in front of every ramp clear, so nothing on any map sits in the way of
// running onto a ramp. Applied to every map when it's registered.
//
// - Walls that poke into a ramp's landing are trimmed back (split in two if they cross it).
// - Laser gates and round towers are slid the shortest distance that clears the landing.
import type { Ramp, Rect } from '../types';
import type { Circle, MapDef } from './types';

/** How far in front of a ramp's low end stays clear (m), and how much wider than the ramp. */
export const RAMP_CLEAR_DEPTH = 4.5;
export const RAMP_CLEAR_SIDE = 1.5;
/** Leftover wall pieces shorter than this are dropped. */
const MIN_PIECE = 1.0;

/** The clear landing in front of a ground ramp's low end. */
export function rampLanding(r: Ramp): Rect {
  if (r.axis === 'x') {
    const edge = r.x + r.dir * r.hw;
    return { x: edge + (r.dir * RAMP_CLEAR_DEPTH) / 2, z: r.z, hw: RAMP_CLEAR_DEPTH / 2, hd: r.hd + RAMP_CLEAR_SIDE };
  }
  const edge = r.z + r.dir * r.hd;
  return { x: r.x, z: edge + (r.dir * RAMP_CLEAR_DEPTH) / 2, hw: r.hw + RAMP_CLEAR_SIDE, hd: RAMP_CLEAR_DEPTH / 2 };
}

const overlaps = (a: Rect, b: Rect, pad = 0) => Math.abs(a.x - b.x) < a.hw + b.hw + pad && Math.abs(a.z - b.z) < a.hd + b.hd + pad;
const circleBox = (c: Circle): Rect => ({ x: c.x, z: c.z, hw: c.r, hd: c.r });

/** Cut `zone` out of wall `w`: keep whichever axis' leftover pieces keep the most wall. */
function trim<T extends Rect>(w: T, zone: Rect): T[] {
  const piecesAlong = (axis: 'x' | 'z'): T[] => {
    const c = axis === 'x' ? w.x : w.z;
    const h = axis === 'x' ? w.hw : w.hd;
    const zc = axis === 'x' ? zone.x : zone.z;
    const zh = axis === 'x' ? zone.hw : zone.hd;
    const out: T[] = [];
    const lo = c - h;
    const hi = c + h;
    const cuts: [number, number][] = [
      [lo, Math.min(hi, zc - zh)],
      [Math.max(lo, zc + zh), hi],
    ];
    for (const [a, b] of cuts) {
      if (b - a < MIN_PIECE) continue;
      out.push(axis === 'x' ? { ...w, x: (a + b) / 2, hw: (b - a) / 2 } : { ...w, z: (a + b) / 2, hd: (b - a) / 2 });
    }
    return out;
  };
  const area = (rs: Rect[]) => rs.reduce((s, r) => s + r.hw * r.hd, 0);
  const ax = piecesAlong('x');
  const az = piecesAlong('z');
  return area(ax) >= area(az) ? ax : az;
}

/** Smallest slide (along x or z) that moves `box` clear of every zone without hitting `avoid`. */
function slide(box: Rect, zones: Rect[], avoid: Rect[]): { dx: number; dz: number } | null {
  const ok = (dx: number, dz: number) => {
    const b = { ...box, x: box.x + dx, z: box.z + dz };
    return !zones.some((z) => overlaps(b, z, 0.05)) && !avoid.some((a) => overlaps(b, a));
  };
  for (let d = 0.25; d <= 12; d += 0.25) {
    for (const [dx, dz] of [
      [d, 0],
      [-d, 0],
      [0, d],
      [0, -d],
    ] as const) {
      if (ok(dx, dz)) return { dx, dz };
    }
  }
  return null;
}

export function clearRampLandings(m: MapDef): MapDef {
  const zones = m.ramps.filter((r) => (r.level ?? 0) === 0).map(rampLanding);
  if (!zones.length) return m;
  // walls: trim (repeat until no zone touches any piece)
  let walls = m.walls;
  for (const z of zones) {
    const cut = { ...z, hw: z.hw + 0.05, hd: z.hd + 0.05 }; // a hair of margin against rounding
    walls = walls.flatMap((w) => (overlaps(w, z) ? trim(w, cut) : [w]));
  }
  // things a slid gate or tower must not end up on top of
  const solid: Rect[] = [...walls, ...m.pillars, ...m.ramps, ...(m.lava ?? [])];
  const gates = m.gates.map((g) => {
    if (!zones.some((z) => overlaps(g, z))) return g;
    const mv = slide(g, zones, solid);
    return mv ? { ...g, x: g.x + mv.dx, z: g.z + mv.dz } : g;
  });
  const towers = m.towers.flatMap((t) => {
    if (!zones.some((z) => overlaps(circleBox(t), z))) return [t];
    const mv = slide(circleBox(t), zones, [...solid, ...gates]);
    return mv ? [{ ...t, x: t.x + mv.dx, z: t.z + mv.dz }] : [];
  });
  m.walls = walls;
  m.gates = gates;
  m.towers = towers;
  return m;
}
