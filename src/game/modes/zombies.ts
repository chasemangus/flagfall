// ZOMBIE SURVIVAL (co-op): every player is on red; waves of AI zombies (team blue) shamble in
// from the far edges of the map. Shoot them down; a bite knocks you out for a few seconds; if
// the whole squad is down at once, it's over. Each wave is bigger, runners join from wave 3 and
// brutes (several hits to drop) from wave 5.
//
// Zombies are driven here, inside the deterministic simulation: a breadth-first "flow field" over
// the ground floor (rebuilt twice a second) points every zombie down the shortest path to the
// nearest survivor; when a deck is involved they take a real route up the ramps (bots' A*).
import { BASE_POS, HALF_D, HALF_W, JUMP_PAD_RADIUS, MAP_DEF, MAP_KEY, RAMPS, TOWERS, padLaunches } from '../constants';
import { groundColliders, inLava, onGround, rampLow } from '../levels';
import type { GameEvent, GameState, Level, Player, Ramp, ZombieKind, ZombieWaves } from '../types';
import { findPath, type Waypoint } from '../bots';

export const ZOMBIE_DOWN_TIME = 6; // seconds a bitten survivor is out
export const ZOMBIE_BREAK = 8; // seconds between waves
export const ZOMBIE_BITE_RANGE = 1.45;
export const ZOMBIE_SPEED: Record<ZombieKind, number> = { walker: 0.58, runner: 0.95, brute: 0.5 };
const CELL = 1;

export const BASE_HP = 150;
/** Health the base gets back after each cleared wave. */
export const BASE_HEAL = 25;
/** Damage per hit on the base, by kind (a hit every ZOMBIE_BASE_GAP seconds). */
export const BASE_DAMAGE: Record<ZombieKind, number> = { walker: 0.75, runner: 0.5, brute: 2.5 };
export const ZOMBIE_BASE_GAP = 1.2;
/** Share of each kind that heads for the base instead of hunting survivors. */
const BASE_SHARE: Record<ZombieKind, number> = { walker: 0.45, runner: 0.15, brute: 0.75 };

export function makeWaves(): ZombieWaves {
  return { wave: 0, state: 'break', nextAt: Number.POSITIVE_INFINITY, toSpawn: 0, spawnAt: 0, kills: 0, alive: 0, baseHp: BASE_HP, baseMax: BASE_HP };
}

/** How close (from the base's middle) a zombie has to get to hit it: the edge of the command post
 *  where the map has one, else the middle of the base pad. */
export function baseReach() {
  const post = (MAP_DEF.zombieCover ?? []).find((w) => Math.abs(w.x - BASE_POS.red.x) < 0.01 && Math.abs(w.z - BASE_POS.red.z) < 0.01);
  return post ? Math.max(post.hw, post.hd) + 1.15 : 1.6;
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
  const g: Grid = { map: MAP_KEY, gw, gd, blocked, spawns: [], mouths: [] };
  for (let i = 0; i < gw * gd; i++) {
    const { x, z } = centerOf(g, i);
    const hit =
      !onGround(x, z, 0.5) ||
      inLava(x, z, -0.6) ||
      solids.some((w) => Math.abs(x - w.x) < w.hw + 0.55 && Math.abs(z - w.z) < w.hd + 0.55) ||
      RAMPS.some((r) => rampLow(r) === 0 && Math.abs(x - r.x) < r.hw + 0.3 && Math.abs(z - r.z) < r.hd + 0.3) ||
      TOWERS.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + 0.55);
    // keep walking zombies off the jump pads (they'd bounce up and down forever)
    const pad = padLaunches().some((j) => j.level === 0 && Math.hypot(x - j.x, z - j.z) < JUMP_PAD_RADIUS + 0.9);
    blocked[i] = hit || pad ? 1 : 0;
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
  if (!grid || grid.map !== MAP_KEY) grid = buildGrid();
  return grid;
}

// ---------------------------------------------------------------- flow field
let flow: { map: string; at: number; dist: Float32Array } | null = null;

function buildFlow(s: GameState, g: Grid) {
  const dist = new Float32Array(g.gw * g.gd).fill(Infinity);
  const queue: number[] = [];
  const humans = Object.values(s.players).filter((p) => !p.zombie && p.alive);
  for (const h of humans) {
    if (h.level === 0 && !h.flight) {
      const i = cellOf(g, h.x, h.z);
      if (dist[i] > 0) {
        dist[i] = 0;
        queue.push(i);
      }
    }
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
  flow = { map: MAP_KEY, at: s.time, dist };
}

/** A second, fixed flow field toward the base, for the zombies that go for it. */
let baseFlow: { map: string; dist: Float32Array } | null = null;
function ensureBaseFlow(g: Grid) {
  if (baseFlow && baseFlow.map === MAP_KEY) return baseFlow;
  const dist = new Float32Array(g.gw * g.gd).fill(Infinity);
  const queue: number[] = [];
  const b = BASE_POS.red;
  const reach = baseReach() - 0.2;
  for (let i = 0; i < g.gw * g.gd; i++) {
    if (g.blocked[i]) continue;
    const c = centerOf(g, i);
    if (Math.hypot(c.x - b.x, c.z - b.z) <= reach + 0.75) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const gx = i % g.gw;
    const gz = (i / g.gw) | 0;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= g.gw || nz >= g.gd) continue;
        const j = nz * g.gw + nx;
        if (g.blocked[j]) continue;
        if (dx && dz && (g.blocked[gz * g.gw + nx] || g.blocked[nz * g.gw + gx])) continue;
        const nd = dist[i] + (dx && dz ? 1.414 : 1);
        if (nd < dist[j]) {
          dist[j] = nd;
          queue.push(j);
        }
      }
  }
  baseFlow = { map: MAP_KEY, dist };
  return baseFlow;
}

/** Walk one step downhill on a flow field; null when there's nowhere lower to go. */
function downhill(g: Grid, f: Float32Array, z: Player): { x: number; z: number } | null {
  const here = cellOf(g, z.x, z.z);
  if (!Number.isFinite(f[here])) return null;
  const gx = here % g.gw;
  const gz = (here / g.gw) | 0;
  let best = f[here];
  let bx = 0;
  let bz = 0;
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= g.gw || nz >= g.gd) continue;
      const d = f[nz * g.gw + nx];
      if (d < best) {
        best = d;
        bx = dx;
        bz = dz;
      }
    }
  return bx || bz ? centerOf(g, (gz + bz) * g.gw + gx + bx) : null;
}

// ---------------------------------------------------------------- routes across floors
// When the chase involves another floor (survivors up on a deck, or a zombie that's up there
// itself), zombies use the same three-floor A* as the bots: it knows every ramp and jump pad, so
// they walk to a ramp's foot, climb it and follow the deck instead of pressing into a railing.
interface Route {
  path: Waypoint[];
  at: number;
  tx: number;
  tz: number;
  tl: Level;
}
const routes = new WeakMap<GameState, Map<string, Route>>();
let budget = { tick: -1, left: 0 };
const REPATH_PER_TICK = 3;

function followRoute(s: GameState, z: Player, h: { x: number; z: number; level: Level }): { mx: number; mz: number } {
  let mine = routes.get(s);
  if (!mine) routes.set(s, (mine = new Map()));
  let r = mine.get(z.id);
  if (budget.tick !== s.tick) budget = { tick: s.tick, left: REPATH_PER_TICK };
  const stale =
    !r ||
    !r.path.length ||
    r.tl !== h.level ||
    Math.hypot(r.tx - h.x, r.tz - h.z) > 3 ||
    s.time - r.at > 0.9 + (z.id.charCodeAt(z.id.length - 1) % 5) * 0.08; // staggered so they don't all re-plan at once
  if (stale && (budget.left > 0 || !r)) {
    if (budget.left > 0) {
      budget.left--;
      r = { path: findPath({ x: z.x, z: z.z, level: z.level }, { x: h.x, z: h.z, level: h.level }, { maxExpand: 4000 }), at: s.time, tx: h.x, tz: h.z, tl: h.level };
      mine.set(z.id, r);
    }
  }
  const path = r?.path ?? [];
  for (;;) {
    if (path.length > 1 && path[0].level === z.level && Math.hypot(path[0].x - z.x, path[0].z - z.z) < 0.7) path.shift();
    else if (path.length > 1 && path[0].level !== z.level && path[1].level === z.level) path.shift(); // already changed floors
    else break;
  }
  const wp = path[0] ?? h;
  const dx = wp.x - z.x;
  const dz = wp.z - z.z;
  const d = Math.hypot(dx, dz);
  return d > 0.15 ? { mx: dx / d, mz: dz / d } : { mx: 0, mz: 0 };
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
  // a survivor right here on the same floor? go straight for them
  const close = sameLevel.length ? nearest(sameLevel) : null;
  if (close && Math.hypot(close.x - z.x, close.z - z.z) < 3) return toward(close.x, close.z);
  // base raiders: down the base's own flow field (a real route if they're up on a deck)
  if (z.zombie?.base) {
    const b = BASE_POS.red;
    if (Math.hypot(b.x - z.x, b.z - z.z) <= baseReach() - 0.3) return { mx: 0, mz: 0 }; // at the base: smash it
    if (z.level !== 0) return followRoute(s, z, { x: b.x, z: b.z, level: 0 });
    const step = downhill(g, ensureBaseFlow(g).dist, z);
    return step ? toward(step.x, step.z) : toward(b.x, b.z);
  }
  // on the ground with survivors on the ground too: follow the flow field downhill
  const here = cellOf(g, z.x, z.z);
  if (z.level === 0 && close && flow && Number.isFinite(flow.dist[here])) {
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
    return toward(close.x, close.z);
  }
  // anything involving another floor (or a spot the flow field can't see): a real route
  return followRoute(s, z, close ?? nearest(humans));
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
      const zp = api.spawn(kind, sp.x + (api.rand() - 0.5) * 1.5, sp.z + (api.rand() - 0.5) * 1.5, zombieHp(kind, w.wave));
      if (zp.zombie && api.rand() < BASE_SHARE[kind]) zp.zombie.base = true;
      w.toSpawn--;
      w.alive++;
      w.spawnAt = s.time + size.every;
    }
    if (w.toSpawn === 0 && w.alive === 0) {
      w.state = 'break';
      w.nextAt = s.time + ZOMBIE_BREAK;
      // patch the base up a little between waves
      const heal = Math.min(BASE_HEAL, w.baseMax - w.baseHp);
      w.baseHp += heal;
      api.emit({ t: 'waveClear', wave: w.wave, heal });
    }
  }
  // steering (the flow field is rebuilt twice a second)
  if (!flow || flow.map !== MAP_KEY || s.time - flow.at >= 0.5 || s.time < flow.at) buildFlow(s, g);
  for (const z of zombies) {
    if (!z.alive) continue;
    // stuck somewhere (cornered on a deck, wedged in scenery)? sink and rise again at a spawn spot
    const zz = z.zombie!;
    // (a raider standing at the base smashing it isn't stuck)
    const atBase = zz.base && z.level === 0 && Math.hypot(z.x - BASE_POS.red.x, z.z - BASE_POS.red.z) <= baseReach();
    if (atBase || zz.pt === undefined || Math.hypot(z.x - (zz.px ?? z.x), z.z - (zz.pz ?? z.z)) > 1.5) {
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

/** After movement: bites and hits on the base. Returns true when the run is over: the whole
 *  squad is down, or the base has been destroyed. */
export function zombiesPost(s: GameState, api: ZombieApi): boolean {
  const all = Object.values(s.players);
  const humans = all.filter((p) => !p.zombie);
  const w = s.zombies;
  if (w) {
    const b = BASE_POS.red;
    const reach = baseReach();
    for (const z of all) {
      if (!z.zombie || !z.alive || z.level !== 0 || z.flight || api.stunned(z) || s.time < z.zombie.biteAt) continue;
      if (Math.hypot(z.x - b.x, z.z - b.z) > reach) continue;
      z.zombie.biteAt = s.time + ZOMBIE_BASE_GAP;
      w.baseHp = Math.max(0, w.baseHp - BASE_DAMAGE[z.zombie.kind]);
      api.emit({ t: 'baseHit', by: z.id, x: z.x, z: z.z, hp: w.baseHp });
    }
    if (w.baseHp <= 0) {
      w.lost = 'base';
      return true;
    }
  }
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
  const down = humans.length > 0 && humans.every((h) => !h.alive);
  if (down && w) w.lost = 'squad';
  return down;
}

/** Zombie names for the kill feed. */
export const ZOMBIE_NAME: Record<ZombieKind, string> = { walker: 'Walker', runner: 'Runner', brute: 'Brute' };

/** For tests and tools. */
export function zombieGrid() {
  return ensureGrid();
}
export type { Level };
