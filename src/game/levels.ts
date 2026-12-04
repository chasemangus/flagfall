// Multi-story movement. Shared by the server sim, solo mode and client prediction.
//
//  Floors: 0 = ground, 1 = skybridges/terraces (UPPER_Y), 2 = sky spine (TOP_Y).
//  Each ramp joins its `level` (low end) to the floor above (high end).
//
//  Level 0 (ground): walls, pillars and ground-ramp footprints are solid. Walk into a
//  ramp from its low end and you're on the floor above.
//  Level 1+ (decks): you may stand anywhere on a deck of that floor, or on a ramp whose
//  high end is that floor (railings stop you falling off). Ramps that climb further
//  are solid except through their low end. Walk off a ramp's low end to drop a floor.

import {
  FLOOR_Y,
  GATE_WARN,
  HALF_D,
  HALF_W,
  BOUNDS,
  LASER_GATES,
  PILLARS,
  PLATFORMS,
  PLAYER_RADIUS,
  RAMPS,
  TOWERS,
  TURRETS,
  TURRET_HALF,
  WALLS,
  LAVA,
  ISLANDS,
  type Circle,
} from './constants';
import type { Level, Ramp, Rect } from './types';

export const inRect = (x: number, z: number, r: Rect) => Math.abs(x - r.x) <= r.hw && Math.abs(z - r.z) <= r.hd;

const along = (x: number, z: number, r: Ramp) => (r.axis === 'x' ? x : z);
const across = (x: number, z: number, r: Ramp) => (r.axis === 'x' ? z : x);
const halfLen = (r: Ramp) => (r.axis === 'x' ? r.hw : r.hd);
const halfWide = (r: Ramp) => (r.axis === 'x' ? r.hd : r.hw);
const center = (r: Ramp) => (r.axis === 'x' ? r.x : r.z);
const centerAcross = (r: Ramp) => (r.axis === 'x' ? r.z : r.x);
export const lowEdge = (r: Ramp) => center(r) + r.dir * halfLen(r);
/** Floor at a ramp's low end, and at its high end. */
export const rampLow = (r: Ramp): Level => r.level ?? 0;
export const rampHigh = (r: Ramp): Level => ((r.level ?? 0) + 1) as Level;
export const platLevel = (p: { level?: Level }): Level => p.level ?? 1;

/** Is (x,z) outside the ramp, on its low side? */
export const beyondLow = (x: number, z: number, r: Ramp) => (along(x, z, r) - lowEdge(r)) * r.dir >= 0;
/** Is (x,z) within the ramp's width (so it lines up with the opening)? */
export const lateralWithin = (x: number, z: number, r: Ramp, margin = 0.15) =>
  Math.abs(across(x, z, r) - centerAcross(r)) <= halfWide(r) - margin;

/** On a deck of the given floor (any upper floor if omitted). */
export const onPlatform = (x: number, z: number, level?: Level) =>
  PLATFORMS.some((p) => (level === undefined ? true : platLevel(p) === level) && inRect(x, z, p));
/** The ramp you'd be standing on at (x,z) while on `level` (i.e. whose high end is `level`); any ramp if omitted. */
export const rampAt = (x: number, z: number, level?: Level) =>
  RAMPS.find((r) => (level === undefined || rampHigh(r) === level) && inRect(x, z, r));
/** Walkable on an upper floor (its decks + the ramps that lead up to it). */
export const onUpper = (x: number, z: number, level: Level = 1) =>
  level === 0 ? true : onPlatform(x, z, level) || !!rampAt(x, z, level);
/** Standing on a flat deck (not a ramp) of an upper floor: the boost lane. */
export const onDeck = (x: number, z: number, level: Level) => level > 0 && onPlatform(x, z, level) && !rampAt(x, z, level);

export function heightAt(x: number, z: number, level: Level): number {
  if (level === 0) return 0;
  if (onPlatform(x, z, level)) return FLOOR_Y[level];
  const r = rampAt(x, z, level);
  if (!r) return FLOOR_Y[level];
  const y0 = FLOOR_Y[rampLow(r)];
  const run = 2 * halfLen(r) - 0.5; // the last 0.5 m overlaps the deck above
  const d = (lowEdge(r) - along(x, z, r)) * r.dir;
  return y0 + (FLOOR_Y[level] - y0) * Math.max(0, Math.min(1, d / run));
}

/** Height of the walkway a column holds up: the highest deck or ramp directly above its centre
 *  (on a ramp that's the ramp's height there, so columns never poke up through a slope). */
export function columnHeight(c: { x: number; z: number; top?: Level }): number {
  let h = 0;
  for (const L of [1, 2] as Level[]) {
    if (L > (c.top ?? 1)) break;
    if (onUpper(c.x, c.z, L)) h = Math.max(h, heightAt(c.x, c.z, L));
  }
  return h || FLOOR_Y[c.top ?? 1];
}

/** Is there solid ground at (x,z)? Always true on maps without islands. With `margin` > 0 the
 *  point must be at least that far inside an island (used to keep bots and teleports off edges). */
/** Standing in lava? `margin` > 0 shrinks the pools (a forgiving edge); < 0 grows them (for staying clear). */
export function inLava(x: number, z: number, margin = 0.25): boolean {
  for (const l of LAVA) if (Math.abs(x - l.x) <= l.hw - margin && Math.abs(z - l.z) <= l.hd - margin) return true;
  return false;
}

/** Inside the arena outline by at least `margin` (always true on a plain rectangular arena). */
export function inBounds(x: number, z: number, margin = 0): boolean {
  if (!BOUNDS.length) return true;
  const inside = (px: number, pz: number, m: number) => {
    for (const b of BOUNDS) {
      if ('r' in b) {
        if ((px - b.x) ** 2 + (pz - b.z) ** 2 <= (b.r - m) ** 2) return true;
      } else if (Math.abs(px - b.x) <= b.hw - m && Math.abs(pz - b.z) <= b.hd - m) return true;
    }
    return false;
  };
  if (inside(x, z, margin)) return true;
  if (margin <= 0 || !inside(x, z, 0)) return false;
  // near the seam of two overlapping shapes: inside the union if the points around it are
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    if (!inside(x + Math.cos(a) * margin, z + Math.sin(a) * margin, 0)) return false;
  }
  return true;
}

/** Nearest spot inside the arena outline, `margin` in from the cliffs. */
export function clampToBounds(x: number, z: number, margin: number): { x: number; z: number } {
  if (!BOUNDS.length || inBounds(x, z, margin)) return { x, z };
  let best = { x, z };
  let bestD = Infinity;
  for (const b of BOUNDS) {
    let px: number;
    let pz: number;
    if ('r' in b) {
      const dx = x - b.x;
      const dz = z - b.z;
      const d = Math.hypot(dx, dz) || 1;
      const rr = Math.max(0, b.r - margin - 0.001);
      px = b.x + (dx / d) * Math.min(d, rr);
      pz = b.z + (dz / d) * Math.min(d, rr);
    } else {
      px = Math.max(b.x - b.hw + margin + 0.001, Math.min(b.x + b.hw - margin - 0.001, x));
      pz = Math.max(b.z - b.hd + margin + 0.001, Math.min(b.z + b.hd - margin - 0.001, z));
    }
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { x: px, z: pz };
    }
  }
  return best;
}

export function onGround(x: number, z: number, margin = 0): boolean {
  if (!ISLANDS.length) return BOUNDS.length ? inBounds(x, z, margin) : true;
  if (margin > 0 && !onGround(x, z, 0)) return false; // fast reject: out over the void
  for (const i of ISLANDS) {
    if ('r' in i) {
      if (Math.hypot(x - i.x, z - i.z) <= i.r - margin) return true;
    } else if (Math.abs(x - i.x) <= i.hw - margin && Math.abs(z - i.z) <= i.hd - margin) return true;
  }
  // a point near the seam of two overlapping shapes: inside the union by `margin` if all
  // sample points around it are on ground
  if (margin > 0) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (!onGround(x + Math.cos(a) * margin, z + Math.sin(a) * margin, 0)) return false;
    }
    return true;
  }
  return false;
}

/** Which floor something at height y counts as for tags, pickups and traps. */
export const layerOf = (y: number): Level => (y > (FLOOR_Y[1] + FLOOR_Y[2]) / 2 ? 2 : y > FLOOR_Y[1] / 2 ? 1 : 0);

// Per-map derived geometry, rebuilt when the active map changes.
let derivedFor: unknown = null;
let groundSolids: Rect[] = [];
let turretRectsCache: Rect[] = [];
function derive() {
  if (derivedFor === WALLS) return;
  derivedFor = WALLS;
  groundSolids = WALLS.concat(PILLARS); // lava is walkable now (and deadly): see inLava
  turretRectsCache = TURRETS.map((t) => ({ x: t.x, z: t.z, hw: TURRET_HALF, hd: TURRET_HALF }));
}
/** Turret bases are solid on the bridge decks. */
export function turretRects(): Rect[] {
  derive();
  return turretRectsCache;
}
/** Solid things on an upper floor: barriers on it, turret bases (floor 1) and ramps that climb from it. */
function upperSolids(barriers: (Rect & { level?: Level })[], level: Level, x: number, z: number): Rect[] {
  const out: Rect[] = barriers.filter((b) => b.level === level);
  if (level === 1) out.push(...turretRects());
  for (const r of RAMPS) if (rampLow(r) === level && !(lateralWithin(x, z, r) && beyondLow(x, z, r))) out.push(r);
  return out;
}

export function groundColliders(barriers: (Rect & { level?: Level })[]): Rect[] {
  derive();
  const b = barriers.filter((x) => (x.level ?? 0) === 0);
  return b.length ? groundSolids.concat(b) : groundSolids;
}

/** Circle vs rectangles push-out, optionally clamped to the arena. */
export function pushOut(x: number, z: number, rects: Rect[], clamp: boolean, r = PLAYER_RADIUS) {
  for (let iter = 0; iter < 3; iter++) {
    for (const w of rects) {
      const cx = Math.max(w.x - w.hw, Math.min(x, w.x + w.hw));
      const cz = Math.max(w.z - w.hd, Math.min(z, w.z + w.hd));
      const dx = x - cx;
      const dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        x = cx + (dx / d) * r;
        z = cz + (dz / d) * r;
      } else {
        const left = x - (w.x - w.hw);
        const right = w.x + w.hw - x;
        const top = z - (w.z - w.hd);
        const bottom = w.z + w.hd - z;
        const m = Math.min(left, right, top, bottom);
        if (m === left) x = w.x - w.hw - r;
        else if (m === right) x = w.x + w.hw + r;
        else if (m === top) z = w.z - w.hd - r;
        else z = w.z + w.hd + r;
      }
    }
  }
  if (clamp) {
    x = Math.max(-HALF_W + r, Math.min(HALF_W - r, x));
    z = Math.max(-HALF_D + r, Math.min(HALF_D - r, z));
    if (BOUNDS.length) ({ x, z } = clampToBounds(x, z, r)); // shaped arena: the cliffs stop you
  }
  return { x, z };
}

/** Push a circle out of round obstacles. */
export function pushOutCircles(x: number, z: number, circles: Circle[], r = PLAYER_RADIUS) {
  for (const c of circles) {
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz);
    const min = c.r + r;
    if (d >= min) continue;
    if (d < 1e-6) {
      x = c.x + min;
      continue;
    }
    x = c.x + (dx / d) * min;
    z = c.z + (dz / d) * min;
  }
  return { x, z };
}

/** Laser gate state at a given time: 'off' | 'warn' | 'on'. Deterministic, so clients agree with the server. */
export function gateState(g: { period: number; on: number; offset: number }, time: number): 'off' | 'warn' | 'on' {
  const t = (((time + g.offset) % g.period) + g.period) % g.period;
  if (t < g.on) return 'on';
  if (t > g.period - GATE_WARN) return 'warn';
  return 'off';
}

/** Gates that are currently solid, as ground-floor rects. */
export function activeGates(time: number): (Rect & { level: Level })[] {
  return LASER_GATES.filter((g) => gateState(g, time) === 'on').map((g) => ({ x: g.x, z: g.z, hw: g.hw, hd: g.hd, level: 0 as Level }));
}

/** Ground collision: ground ramps are solid except through their open low end. */
export function resolveGround(x: number, z: number, barriers: (Rect & { level?: Level })[]) {
  const rects = groundColliders(barriers).concat(
    RAMPS.filter((r) => rampLow(r) === 0 && !(lateralWithin(x, z, r) && beyondLow(x, z, r))),
  );
  let p = pushOut(x, z, rects, true);
  p = pushOutCircles(p.x, p.z, TOWERS);
  // one more rect pass in case a tower pushed us into a wall
  return pushOut(p.x, p.z, rects, true);
}

/** Resolve a position on an upper floor; null if it's off the edge (a railing). */
function resolveUpper(x: number, z: number, level: Level, barriers: (Rect & { level?: Level })[]) {
  if (!onUpper(x, z, level)) return null;
  const p = pushOut(x, z, upperSolids(barriers, level, x, z), false);
  return onUpper(p.x, p.z, level) ? p : null;
}

export interface Body {
  x: number;
  z: number;
  level: Level;
}

/** Move one body by an input vector for dt seconds, handling floors, ramps and railings. */
export function moveBody(
  b: Body,
  mx: number,
  mz: number,
  speed: number,
  dt: number,
  barriers: (Rect & { level?: Level })[],
): Body {
  const nx = b.x + mx * speed * dt;
  const nz = b.z + mz * speed * dt;

  // Step onto a ramp through its low end: you're now on the floor above.
  for (const r of RAMPS) {
    if (rampLow(r) !== b.level) continue;
    if (inRect(nx, nz, r) && beyondLow(b.x, b.z, r) && lateralWithin(nx, nz, r)) return { x: nx, z: nz, level: rampHigh(r) };
  }

  if (b.level === 0) {
    const p = resolveGround(nx, nz, barriers);
    return { x: p.x, z: p.z, level: 0 };
  }

  const attempt = (px: number, pz: number): Body | null => {
    const up = resolveUpper(px, pz, b.level, barriers);
    if (up) return { x: up.x, z: up.z, level: b.level };
    // walking off the low end of the ramp you're on drops you to the floor below
    const ramp = RAMPS.find(
      (r) => rampHigh(r) === b.level && inRect(b.x, b.z, r) && beyondLow(px, pz, r) && lateralWithin(px, pz, r, 0),
    );
    if (ramp) {
      const lower = rampLow(ramp);
      if (lower === 0) {
        const p = resolveGround(px, pz, barriers);
        return { x: p.x, z: p.z, level: 0 };
      }
      const p = resolveUpper(px, pz, lower, barriers);
      if (p) return { x: p.x, z: p.z, level: lower };
    }
    return null; // railing
  };
  return attempt(nx, nz) ?? attempt(nx, b.z) ?? attempt(b.x, nz) ?? { ...b };
}

/** Keep a body valid after the world changes (e.g. a barrier appears on top of it). */
export function settle(b: Body, barriers: (Rect & { level?: Level })[]): Body {
  if (b.level === 0) {
    const p = resolveGround(b.x, b.z, barriers);
    return { x: p.x, z: p.z, level: 0 };
  }
  const p = resolveUpper(b.x, b.z, b.level, barriers);
  return p ? { x: p.x, z: p.z, level: b.level } : b;
}
