// Aiming up and down. Your camera's tilt sets the gun's pitch (radians, + = up); shots climb or
// drop along it, aim assist only locks onto someone near that pitch (so tilting picks the floor
// you're shooting at), and deck floors stop shots that run into them.
import { FLOOR_Y, PILLARS, WALLS } from './constants';
import { columnHeight, onPlatform } from './levels';
import type { Level, Team } from './types';

export const AIM_UP_MAX = 0.55; // ~31° up
export const AIM_DOWN_MAX = 0.65; // ~37° down
/** How far (radians) above / below your aim the assist still finds a target. */
export const AIM_VERT_ASSIST = 0.2;
/** Muzzle height above your feet (shots start here). */
export const MUZZLE_H = 1;

export const clampAim = (a: number) => Math.max(-AIM_DOWN_MAX, Math.min(AIM_UP_MAX, a));

/** Camera tilt (radians above horizontal, chase view) -> gun pitch. A wide level band in the middle
 *  (where the camera usually sits); drop the camera low to aim up, raise it high to aim down. */
export const AIM_LEVEL_LOW = 0.25;
export const AIM_LEVEL_HIGH = 0.7;
export const aimFromCamera = (camPitch: number) =>
  camPitch < AIM_LEVEL_LOW
    ? clampAim((AIM_LEVEL_LOW - camPitch) * 1.1)
    : camPitch > AIM_LEVEL_HIGH
      ? clampAim(-(camPitch - AIM_LEVEL_HIGH) * 1.6)
      : 0;

/** A shot moving from height y0 to y1 at (x, z) passed through a deck floor. */
export function throughDeck(y0: number, y1: number, x: number, z: number) {
  for (const L of [1, 2] as Level[]) {
    const fy = FLOOR_Y[L];
    if ((y0 - fy) * (y1 - fy) < 0 && onPlatform(x, z, L)) return true;
  }
  return false;
}

/** Where a straight shot from (x, y, z) along (dx, dz) at `pitch` stops: floor, deck, wall, or max range. */
export function aimEnd(x: number, y: number, z: number, dx: number, dz: number, pitch: number, range: number) {
  const STEP = 0.4;
  const slope = Math.tan(pitch);
  let py = y;
  for (let d = STEP; d <= range; d += STEP) {
    const px = x + dx * d;
    const pz = z + dz * d;
    const ny = y + slope * d;
    if (ny < 0.05 || throughDeck(py, ny, px, pz)) return { x: px, y: Math.max(0.05, ny), z: pz, d, hit: true };
    if (WALLS.some((w) => ny < 1.5 && Math.abs(px - w.x) <= w.hw && Math.abs(pz - w.z) <= w.hd)) return { x: px, y: ny, z: pz, d, hit: true };
    if (PILLARS.some((p) => ny < columnHeight(p) - 0.2 && Math.abs(px - p.x) <= p.hw && Math.abs(pz - p.z) <= p.hd)) return { x: px, y: ny, z: pz, d, hit: true };
    py = ny;
  }
  return { x: x + dx * range, y: y + slope * range, z: z + dz * range, d: range, hit: false };
}

/** Client-side copy of the assist pick (for the aim reticle and the FIRE button glow). */
export function aimPick<T extends { team: Team; alive: boolean; x: number; z: number; y: number; hidden?: boolean; airborne?: boolean }>(
  me: { team: Team; x: number; z: number; y: number; fx: number; fz: number },
  pitch: number,
  others: T[],
  range: number,
  assistDeg: number,
  legal: (o: T) => boolean,
): T | null {
  const cos = Math.cos((assistDeg * Math.PI) / 180);
  let best: T | null = null;
  let bestScore = Infinity;
  for (const e of others) {
    if (e.team === me.team || !e.alive || e.hidden || e.airborne) continue;
    const dx = e.x - me.x;
    const dz = e.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3 || d > range) continue;
    const c = (dx * me.fx + dz * me.fz) / d;
    if (c < cos) continue;
    const tp = Math.atan2(e.y - me.y, d);
    if (Math.abs(tp - pitch) > AIM_VERT_ASSIST + (d < 4 ? 0.35 : 0)) continue;
    const score = d * (2 - c) * (legal(e) ? 1 : 2.5);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}
