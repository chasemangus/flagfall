// KING OF THE HILL: a glowing zone scores a point a second for the team that holds it alone
// (both teams inside = contested, nobody scores). It moves to the next spot every minute.
// Spots sit on the centre line (x = 0), so they're always the same distance from both bases.
import { HALF_D, LASER_GATES, PILLARS, RAMPS, TOWERS, WALLS } from '../constants';
import { inLava, onDeck, onGround } from '../levels';
import type { GameState, Hill, Level, Player, Team } from '../types';

export const HILL_R = 6;
export const HILL_MOVE_EVERY = 60;
export const HILL_TARGET_DEFAULT = 100;

const clearOf = (x: number, z: number, r: number) =>
  ![...WALLS, ...PILLARS, ...LASER_GATES, ...RAMPS].some((w) => Math.abs(x - w.x) < w.hw + r && Math.abs(z - w.z) < w.hd + r) &&
  !TOWERS.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + r);

/** Where the hill can sit on the active map: the centre and two spots up and down the centre line. */
export function hillSpots(): { x: number; z: number; level: Level }[] {
  const out: { x: number; z: number; level: Level }[] = [];
  const fits = (z: number): { x: number; z: number; level: Level } | null => {
    // open ground with room for the whole zone…
    if (onGround(0, z, HILL_R * 0.8) && !inLava(0, z, -HILL_R * 0.8) && clearOf(0, z, 2.5)) return { x: 0, z, level: 0 };
    // …or the middle of a deck
    for (const L of [1, 2] as Level[]) if (onDeck(0, z, L) && onDeck(0, z + 2, L) && onDeck(0, z - 2, L)) return { x: 0, z, level: L };
    return null;
  };
  for (const target of [0, 0.42, -0.42]) {
    // search outward from the ideal spot for the nearest place the zone fits
    for (let d = 0; d <= HALF_D * 0.3; d += 0.5) {
      const z = target * HALF_D + (target >= 0 ? d : -d);
      const hit = fits(z) ?? (d > 0 ? fits(target * HALF_D - (target >= 0 ? d : -d)) : null);
      if (hit && !out.some((o) => Math.hypot(o.x - hit.x, o.z - hit.z) < HILL_R * 2)) {
        out.push(hit);
        break;
      }
    }
  }
  if (!out.length) out.push({ x: 0, z: 0, level: 0 });
  return out;
}

export function makeHill(target: number): Hill {
  const spots = hillSpots();
  const first = spots[0];
  return {
    spots,
    idx: 0,
    x: first.x,
    z: first.z,
    level: first.level,
    r: first.level > 0 ? 4.5 : HILL_R,
    owner: null,
    contested: false,
    moveAt: Number.POSITIVE_INFINITY, // set when the match starts
    acc: 0,
    target: Math.max(20, Math.min(400, Math.round(target))),
  };
}

export const inHill = (h: Hill, p: Player) => p.alive && !p.flight && p.level === h.level && Math.hypot(p.x - h.x, p.z - h.z) <= h.r;

type Emit = (e: import('../types').GameEvent) => void;

/** Once per tick while the match is live. Returns the winner if someone just reached the target. */
export function hillTick(s: GameState, dt: number, emit: Emit): Team | null {
  const h = s.hill;
  if (!h) return null;
  if (!Number.isFinite(h.moveAt)) h.moveAt = s.time + HILL_MOVE_EVERY;
  if (s.time >= h.moveAt && h.spots.length > 1) {
    h.idx = (h.idx + 1) % h.spots.length;
    const sp = h.spots[h.idx];
    h.x = sp.x;
    h.z = sp.z;
    h.level = sp.level;
    h.r = sp.level > 0 ? 4.5 : HILL_R;
    h.acc = 0;
    h.moveAt = s.time + HILL_MOVE_EVERY;
    emit({ t: 'hillMoved', x: h.x, z: h.z, level: h.level });
  } else if (s.time >= h.moveAt) h.moveAt = s.time + HILL_MOVE_EVERY;
  const inside = { red: 0, blue: 0 };
  for (const p of Object.values(s.players)) if (inHill(h, p)) inside[p.team]++;
  const contested = inside.red > 0 && inside.blue > 0;
  const owner: Team | null = contested ? null : inside.red ? 'red' : inside.blue ? 'blue' : null;
  if (owner !== h.owner || contested !== h.contested) {
    h.owner = owner;
    h.contested = contested;
    emit({ t: 'hillOwner', team: owner, contested });
  }
  if (!owner) {
    h.acc = 0;
    return null;
  }
  h.acc += dt;
  if (h.acc >= 1) {
    h.acc -= 1;
    s.scores[owner]++;
    if (s.scores[owner] >= h.target) return owner;
  }
  return null;
}
