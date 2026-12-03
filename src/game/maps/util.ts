// Helpers for writing symmetric maps.
import type { Rect } from '../types';
import type { CoreSpot } from './types';

/** A rect plus its mirror images across x = 0 and z = 0 (duplicates removed). */
export function mirror<T extends Rect>(r: T): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const m = { ...r, x: r.x * sx, z: r.z * sz };
      const k = `${m.x},${m.z}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(m);
      }
    }
  }
  return out;
}

/** A rect and its 180° rotation about the centre (the fair copy for the other team). */
export function rotPair<T extends { x: number; z: number }>(r: T): T[] {
  return r.x === 0 && r.z === 0 ? [r] : [r, { ...r, x: -r.x, z: -r.z }];
}

/** Blue's core spots: red's rotated 180°, with north/south swapped in their names. */
export function blueSpots(red: CoreSpot[]): CoreSpot[] {
  return red.map((p) => ({
    ...p,
    x: -p.x,
    z: -p.z,
    name: p.name.replace('north', '§').replace('south', 'north').replace('§', 'south').replace('east', '¤').replace('west', 'east').replace('¤', 'west'),
  }));
}

/** A 2D point/circle plus its mirror images across x = 0 and z = 0. */
export function mirrorPts<T extends { x: number; z: number }>(c: T): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const sx of [1, -1])
    for (const sz of [1, -1]) {
      const m = { ...c, x: c.x * sx, z: c.z * sz };
      const k = `${m.x},${m.z}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(m);
      }
    }
  return out;
}

/** A ramp and its 180° twin (same axis, low end flipped). */
export function rampPair<T extends { x: number; z: number; dir: 1 | -1 }>(r: T): T[] {
  return [r, { ...r, x: -r.x, z: -r.z, dir: (-r.dir) as 1 | -1 }];
}

/** A jump pad and its 180° twin (ids: n and n + 1). */
export function padPair<T extends { id: number; x: number; z: number; to: { x: number; z: number; level: 0 | 1 | 2 } }>(p: T): T[] {
  return [p, { ...p, id: p.id + 1, x: -p.x, z: -p.z, to: { ...p.to, x: -p.to.x, z: -p.to.z } }];
}
