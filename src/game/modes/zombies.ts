// ZOMBIE SURVIVAL (co-op): every player is on red; waves of AI zombies (team blue) shamble in
// from the far edges of the map. Shoot them down; a bite knocks you out for a few seconds; if
// the whole squad is down at once, it's over. Each wave is bigger, runners join from wave 3 and
// brutes (several hits to drop) from wave 5.
//
// Zombies are driven here, inside the deterministic simulation: a breadth-first "flow field" over
// the ground floor (rebuilt twice a second) points every zombie down the shortest path to the
// nearest survivor; survivors up on a deck draw the horde to the ramps.
import { HALF_D, HALF_W, MAP_ID, RAMPS, TOWERS } from '../constants';
import { groundColliders, inLava, onGround, rampHigh, rampLow } from '../levels';
import type { GameEvent, GameState, Level, Player, Ramp, ZombieKind, ZombieWaves } from '../types';

export const ZOMBIE_DOWN_TIME = 6; // seconds a bitten survivor is out
export const ZOMBIE_BREAK = 8; // seconds between waves
export const ZOMBIE_BITE_RANGE = 1.45;
export const ZOMBIE_SPEED: Record<ZombieKind, number> = { walker: 0.58, runner: 0.95, brute: 0.5 };
const CELL = 1;

export function makeWaves(): ZombieWaves {
  return { wave: 0, state: 'break', nextAt: Number.POSITIVE_INFINITY, toSpawn: 0, spawnAt: 0, kills: 0, alive: 0 };
}

/** How many zombies wave `n` brings for `humans` survivors, and how many may be up at once. */
export function waveSize(n: number, humans: number) {
  const factor = 0.5 + 0.25 * Math.max(1, humans);
  return {
    total: Math.min(70, Math.round((3 + 2.5 * n) * factor)),
    cap: Math.min(26, 10 + 2 * humans + Math.floor(n / 2)),
    every: Math.max(0.3, 0.9 - n * 0.05),
  };
}

export function rollKind(n: number, r: number): ZombieKind {
  const brute = n >= 5 ? Math.min(0.2, 0.05 * (n - 4)) : 0;
  const runner = n >= 3 ? Math.min(0.35, 0.08 * (n - 2)) : 0;
  return r < brute ? 'brute' : r < brute + runner ? 'runner' : 'walker';
}

export const zombieHp = (kind: ZombieKind, n: number) => (kind === 'brute' ? 4 + Math.floor(n / 4) : kind === 'walker' && n >= 7 ? 2 : 1);

// ---------------------------------------------------------------- the ground grid (per map)
interface Grid {
  map: string;
  gw: number;
  gd: number;
  blocked: Uint8Array;
  spawns: { x: number; z: number }[];
  /** Ground cells just outside each ramp's low end, and which way is up the ramp. */
  mouths: { i: number; ramp: Ramp }[];
}
let grid: Grid | null = null;

const cellOf = (g: Grid, x: number, z: number) => {
  const gx = Math.max(0, Math.min(g.gw - 1, Math.floor((x + HALF_W) / CELL)));
  const gz = Math.max(0, Math.min(g.gd - 1, Math.floor((z + HALF_D) / CELL)));
  return gz * g.gw + gx;
};
const centerOf = (g: Grid, i: number) => ({ x: -HALF_W + ((i % g.gw) + 0.5) * CELL, z: -HALF_D + (Math.floor(i / g.gw) + 0.5) * CELL });

function buildGrid(): Grid {
  const gw = Math.round((HALF_W * 2) / CELL);
  const gd = Math.round((HALF_D * 2) / CELL);
  const blocked = new Uint8Array(gw * gd);
  const solids = groundColliders([]);
  const g: Grid = { map: MAP_ID, gw, gd, blocked, spawns: [], mouths: [] };
  for (let i = 0; i < gw * gd; i++) {
    const { x, z } = centerOf(g, i);
    const hit =
      !onGround(x, z, 0.5) ||
      inLava(x, z, -0.6) ||
      solids.some((w) => Math.abs(x - w.x) < w.hw + 0.55 && Math.abs(z - w.z) < w.hd + 0.55) ||
      RAMPS.some((r) => rampLow(r) === 0 && Math.abs(x - r.x) < r.hw + 0.3 && Math.abs(z - r.z) < r.hd + 0.3) ||
      TOWERS.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + 0.55);
    blocked[i] = hit ? 1 : 0;
  }
  for (const r of RAMPS) {
    if (rampLow(r) !== 0) continue;
    const mx = r.axis === 'x' ? r.x + r.dir * (r.hw + 0.9) : r.x;
    const mz = r.axis === 'z' ? r.z + r.dir * (r.hd + 0.9) : r.z;
    const i = cellOf(g, mx, mz);
    if (!blocked[i]) g.mouths.push({ i, ramp: r });
  }
  // spawn spots: open ground toward the edges of the arena
  for (let x = -HALF_W + 3; x <= HALF_W - 3; x += 4) {
    for (let z = -HALF_D + 3; z <= HALF_D - 3; z += 4) {
      if (Math.abs(x) < HALF_W * 0.55 && Math.abs(z) < HALF_D * 0.55) continue;
      const i = cellOf(g, x, z);
      if (blocked[i] || !onGround(x, z, 1.5)) continue;
      // with room around it
      let ok = true;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (blocked[cellOf(g, x + dx * 1.5, z + dz * 1.5)]) ok = false;
      if (ok) g.spawns.push({ x, z });
    }
  }
  return g;
}

function ensureGrid(): Grid {
  if (!grid || grid.map !== MAP_ID) grid = buildGrid();
  return grid;
}

// ---------------------------------------------------------------- flow field
let flow: { map: string; at: number; dist: Float32Array } | null = null;

function buildFlow(s: GameState, g: Grid) {
  const dist = new Float32Array(g.gw * g.gd).fill(Infinity);
  const queue: number[] = [];
  const humans = Object.values(s.players).filter((p) => !p.zombie && p.alive);
  let upstairs = false;
  for (const h of humans) {
    if (h.level === 0 && !h.flight) {
      const i = cellOf(g, h.x, h.z);
      if (dist[i] > 0) {
        dist[i] = 0;
        queue.push(i);
      }
    } else upstairs = true;
  }
  if (upstairs)
    for (const m of g.mouths)
      if (dist[m.i] > 4) {
        dist[m.i] = 4; // a little further than a survivor on the ground
        queue.push(m.i);
      }
  // breadth-first over open cells (8-way, diagonals cost √2) — a simple bucket-free Dijkstra
  // is overkill here: a plain BFS with diagonal cost rounding is accurate enough to steer by.
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const gx = i % g.gw;
    const gz = (i / g.gw) | 0;
    const d0 = dist[i];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= g.gw || nz >= g.gd) continue;
        const j = nz * g.gw + nx;
        if (g.blocked[j]) continue;
        // no cutting corners past a blocked cell
        if (dx && dz && (g.blocked[gz * g.gw + nx] || g.blocked[nz * g.gw + gx])) continue;
        const nd = d0 + (dx && dz ? 1.414 : 1);
        if (nd < dist[j]) {
          dist[j] = nd;
          queue.push(j);
        }
      }
    }
  }
  flow = { map: MAP_ID, at: s.time, dist };
}

/** Which way a zombie should walk this tick. */
function steer(s: GameState, z: Player, g: Grid): { mx: number; mz: number } {
  const humans = Object.values(s.players).filter((p) => !p.zombie && p.alive && !p.flight);
  if (!humans.length) return { mx: 0, mz: 0 };
  const sameLevel = humans.filter((h) => h.level === z.level);
  const nearest = (list: Player[]) => list.reduce((a, b) => (Math.hypot(b.x - z.x, b.z - z.z) < Math.hypot(a.x - z.x, a.z - z.z) ? b : a));
  const toward = (x: number, zz: number) => {
    const dx = x - z.x;
    const dz = zz - z.z;
    const d = Math.hypot(dx, dz) || 1;
    return { mx: dx / d, mz: dz / d };
  };
  if (z.level > 0) {
    // up on a deck: straight at a survivor up here, or back down the nearest ramp
    if (sameLevel.length) {
      const h = nearest(sameLevel);
      return toward(h.x, h.z);
    }
    const down = RAMPS.filter((r) => rampHigh(r) === z.level);
    if (!down.length) return toward(nearest(humans).x, nearest(humans).z);
    const r = down.reduce((a, b) => (Math.hypot(b.x - z.x, b.z - z.z) < Math.hypot(a.x - z.x, a.z - z.z) ? b : a));
    const onRamp = Math.abs(z.x - r.x) <= r.hw && Math.abs(z.z - r.z) <= r.hd;
    if (onRamp) return r.axis === 'x' ? { mx: r.dir, mz: 0 } : { mx: 0, mz: r.dir }; // walk off the low end
    const hx = r.axis === 'x' ? r.x - r.dir * (r.hw - 0.6) : r.x;
    const hz = r.axis === 'z' ? r.z - r.dir * (r.hd - 0.6) : r.z;
    return toward(hx, hz);
  }
  // on the ground: a survivor right here? go straight for them
  const close = sameLevel.length ? nearest(sameLevel) : null;
  if (close && Math.hypot(close.x - z.x, close.z - z.z) < 3) return toward(close.x, close.z);
  // at a ramp mouth with survivors upstairs: climb
  const here = cellOf(g, z.x, z.z);
  if (!sameLevel.length || (flow && flow.dist[here] >= 3.5 && flow.dist[here] <= 4.5)) {
    const m = g.mouths.find((q) => Math.hypot(centerOf(g, q.i).x - z.x, centerOf(g, q.i).z - z.z) < 1.4);
    if (m && humans.some((h) => h.level > 0)) return m.ramp.axis === 'x' ? { mx: -m.ramp.dir, mz: 0 } : { mx: 0, mz: -m.ramp.dir };
  }
  // follow the flow field downhill
  if (flow) {
    const gx = here % g.gw;
    const gz = (here / g.gw) | 0;
    let best = flow.dist[here];
    let bx = 0;
    let bz = 0;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= g.gw || nz >= g.gd) continue;
        const d = flow.dist[nz * g.gw + nx];
        if (d < best) {
          best = d;
          bx = dx;
          bz = dz;
        }
      }
    if (bx || bz) {
      const c = centerOf(g, (gz + bz) * g.gw + gx + bx);
      return toward(c.x, c.z);
    }
  }
  const h = close ?? nearest(humans);
  return toward(h.x, h.z);
}

export interface ZombieApi {
  emit: (e: GameEvent) => void;
  rand: () => number;
  spawn: (kind: ZombieKind, x: number, z: number, hp: number) => Player;
  bite: (z: Player, h: Player) => void;
  sameLayer: (a: Player, b: Player) => boolean;
  invuln: (p: Player) => boolean;
  stunned: (p: Player) => boolean;
}

/** Before movement: wave timing, spawning, and steering every zombie. */
export function zombiesPre(s: GameState, api: ZombieApi) {
  const w = s.zombies;
  if (!w) return;
  const g = ensureGrid();
  const all = Object.values(s.players);
  const humans = all.filter((p) => !p.zombie);
  const zombies = all.filter((p) => p.zombie);
  w.alive = zombies.filter((z) => z.alive).length;
  if (!Number.isFinite(w.nextAt)) w.nextAt = s.time + 3; // first wave shortly after GO
  if (w.state === 'break' && s.time >= w.nextAt) {
    w.wave++;
    w.state = 'wave';
    w.toSpawn = waveSize(w.wave, humans.length).total;
    w.spawnAt = s.time;
    api.emit({ t: 'wave', wave: w.wave, count: w.toSpawn });
  }
  if (w.state === 'wave') {
    const size = waveSize(w.wave, humans.length);
    if (w.toSpawn > 0 && w.alive < size.cap && s.time >= w.spawnAt && g.spawns.length) {
      // somewhere well away from every survivor
      const far = (p: { x: number; z: number }) => Math.min(...humans.filter((h) => h.alive).map((h) => Math.hypot(h.x - p.x, h.z - p.z)), 999);
      let pool = g.spawns.filter((p) => far(p) >= 22);
      if (pool.length < 3) pool = g.spawns.filter((p) => far(p) >= 12);
      if (!pool.length) pool = g.spawns;
      const sp = pool[Math.floor(api.rand() * pool.length) % pool.length];
      const kind = rollKind(w.wave, api.rand());
      api.spawn(kind, sp.x + (api.rand() - 0.5) * 1.5, sp.z + (api.rand() - 0.5) * 1.5, zombieHp(kind, w.wave));
      w.toSpawn--;
      w.alive++;
      w.spawnAt = s.time + size.every;
    }
    if (w.toSpawn === 0 && w.alive === 0) {
      w.state = 'break';
      w.nextAt = s.time + ZOMBIE_BREAK;
      api.emit({ t: 'waveClear', wave: w.wave });
    }
  }
  // steering (the flow field is rebuilt twice a second)
  if (!flow || flow.map !== MAP_ID || s.time - flow.at >= 0.5 || s.time < flow.at) buildFlow(s, g);
  for (const z of zombies) {
    if (!z.alive) continue;
    // stuck somewhere (cornered on a deck, wedged in scenery)? sink and rise again at a spawn spot
    const zz = z.zombie!;
    if (zz.pt === undefined || Math.hypot(z.x - (zz.px ?? z.x), z.z - (zz.pz ?? z.z)) > 1.5) {
      zz.px = z.x;
      zz.pz = z.z;
      zz.pt = s.time;
    } else if (s.time - zz.pt > 5 && !api.stunned(z) && g.spawns.length) {
      const sp = g.spawns[Math.floor(api.rand() * g.spawns.length) % g.spawns.length];
      z.x = sp.x;
      z.z = sp.z;
      z.level = 0;
      z.invulnUntil = s.time + 0.6;
      zz.px = z.x;
      zz.pz = z.z;
      zz.pt = s.time;
    }
    const d = steer(s, z, g);
    z.input = { ...z.input, mx: d.mx, mz: d.mz, seq: z.input.seq + 1 };
    z.lastInputAt = s.time;
    z.connected = true;
  }
}

/** After movement: bites. Returns true when the whole squad is down (game over). */
export function zombiesPost(s: GameState, api: ZombieApi): boolean {
  const all = Object.values(s.players);
  const humans = all.filter((p) => !p.zombie);
  for (const z of all) {
    if (!z.zombie || !z.alive || api.stunned(z) || s.time < z.zombie.biteAt) continue;
    const h = humans.find(
      (q) => q.alive && !q.flight && !api.invuln(q) && api.sameLayer(z, q) && Math.hypot(q.x - z.x, q.z - z.z) <= ZOMBIE_BITE_RANGE,
    );
    if (h) {
      z.zombie.biteAt = s.time + 1.1;
      api.bite(z, h);
    }
  }
  return humans.length > 0 && humans.every((h) => !h.alive);
}

/** Zombie names for the kill feed. */
export const ZOMBIE_NAME: Record<ZombieKind, string> = { walker: 'Walker', runner: 'Runner', brute: 'Brute' };

/** For tests and tools. */
export function zombieGrid() {
  return ensureGrid();
}
export type { Level };
