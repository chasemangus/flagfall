// Practice-mode AI. Bots produce the same PlayerInput a human would, so they
// obey exactly the same rules as everyone else.

import {
  BASE_POS,
  BOLT_RANGE,
  CLASSES,
  padLaunches,
  JUMP_PAD_RADIUS,
  TOWERS,
  WARPS,
  WARP_RADIUS,
  HALF_D,
  HALF_W,
  MAP_KEY,
  PILLARS,
  PLAYER_RADIUS,
  RAMPS,
  TAG_RANGE,
  TURRET_HEAT_MAX,
  FLAG_ZONE_R,
  TURRET_MUZZLE_Y,
  UPPER_Y,
  TURRETS,
  TURRET_MOUNT_RANGE,
  UPPER_SPEED_MULT,
  WALLS,
  SLAM_RADIUS,
  LASSO_CONE_DEG,
  LASSO_RANGE,
  LAVA,
  ISLANDS,
} from './constants';
import { turretRects, inLava, moveBody, onGround, beyondLow, lateralWithin, layerOf, lowEdge, onDeck, onUpper, rampHigh, rampLow } from './levels';
import { blasterTarget, canTag, circleRectOverlap, ensureMap, hiddenFrom, muzzleOf, obstaclesOf, other, rand, yOf } from './sim';
import { weaponOf } from './weapons';
import type { GameState, Level, Player, PlayerInput, Rect, Team } from './types';

const CELL = 1;
// Grid size follows the active map (set in buildNav before any search).
let GW = HALF_W * 2;
let GD = HALF_D * 2;
let N = GW * GD;
/** Floors in the nav graph: node = layer * N + cell. */
const LAYERS = 3;
const layerOfNode = (node: number) => Math.floor(node / N) as Level;

/** A way between floors (ramp low end <-> top, or a jump pad), for the floor-aware A* estimate. */
interface Portal {
  from: Level;
  to: Level;
  ax: number; // where you start it
  az: number;
  bx: number; // where you come out
  bz: number;
  cost: number;
}

interface Nav {
  portals: Portal[];
  /** blocked[layer * N + cell] */
  blocked: Uint8Array;
  /** extra edges between layers (ramp low ends): node -> [node, cost, x, z] */
  links: Map<number, { to: number; cost: number }[]>;
  /** exact world coordinates for link endpoints */
  anchor: Map<number, { x: number; z: number }>;
  /** nodes on a fast deck (indexed like `blocked`) */
  deck: Uint8Array;
  /** Island maps: travel cost from a few landmarks to every node (for a far better estimate
   *  than straight-line distance when the way round is via bridges and jump pads). */
  landmarks?: Float32Array[];
}
let nav: Nav | null = null;
/** Nav graphs per map (built once each). */
const navByMap = new Map<string, { nav: Nav; gw: number; gd: number }>();

const toCell = (x: number, z: number) => {
  const gx = Math.max(0, Math.min(GW - 1, Math.floor((x + HALF_W) / CELL)));
  const gz = Math.max(0, Math.min(GD - 1, Math.floor((z + HALF_D) / CELL)));
  return gz * GW + gx;
};
const cellCenter = (i: number) => ({ x: -HALF_W + ((i % GW) + 0.5) * CELL, z: -HALF_D + (Math.floor(i / GW) + 0.5) * CELL });

function buildNav(): Nav {
  const cached = navByMap.get(MAP_KEY);
  if (cached) {
    nav = cached.nav;
    GW = cached.gw;
    GD = cached.gd;
    N = GW * GD;
    return nav;
  }
  GW = Math.round(HALF_W * 2);
  GD = Math.round(HALF_D * 2);
  N = GW * GD;
  const blocked = new Uint8Array(N * LAYERS);
  const deck = new Uint8Array(N * LAYERS);
  const groundSolid = [...WALLS, ...PILLARS, ...LAVA];
  for (let i = 0; i < N; i++) {
    const { x, z } = cellCenter(i);
    const edge = Math.abs(x) > HALF_W - PLAYER_RADIUS || Math.abs(z) > HALF_D - PLAYER_RADIUS;
    blocked[i] =
      edge ||
      // floating islands: stay a body-width away from every edge
      !onGround(x, z, PLAYER_RADIUS + 0.35) ||
      groundSolid.some((w) => circleRectOverlap(x, z, PLAYER_RADIUS + 0.35, w)) ||
      RAMPS.some((r) => rampLow(r) === 0 && circleRectOverlap(x, z, PLAYER_RADIUS + 0.1, r)) ||
      TOWERS.some((t) => Math.hypot(x - t.x, z - t.z) < t.r + PLAYER_RADIUS + 0.35) ||
      // keep normal paths off jump pads and warp portals (pads are used deliberately via links)
      padLaunches().some((j) => j.level === 0 && Math.hypot(x - j.x, z - j.z) < JUMP_PAD_RADIUS + 0.7) ||
      WARPS.some((w) => [w.a, w.b].some((e) => Math.hypot(x - e.x, z - e.z) < WARP_RADIUS + 0.9))
        ? 1
        : 0;
    for (let L = 1 as Level; L < LAYERS; L = (L + 1) as Level) {
      const up = [
        [0, 0],
        [0.5, 0],
        [-0.5, 0],
        [0, 0.5],
        [0, -0.5],
      ].every(([dx, dz]) => onUpper(x + dx, z + dz, L));
      if (!up) {
        blocked[L * N + i] = 1; // no deck here (most of the grid): skip the costlier checks
        continue;
      }
      const solid =
        (L === 1 && turretRects().some((t) => circleRectOverlap(x, z, PLAYER_RADIUS + 0.2, t))) ||
        // ramps climbing from this floor are solid except at their low end
        RAMPS.some((r) => rampLow(r) === L && circleRectOverlap(x, z, PLAYER_RADIUS + 0.1, r) && !(lateralWithin(x, z, r, 0.6) && beyondLow(x, z, r)));
      blocked[L * N + i] = solid ? 1 : 0;
      deck[L * N + i] = onDeck(x, z, L) ? 1 : 0;
    }
  }
  const portals: Portal[] = [];
  const links = new Map<number, { to: number; cost: number }[]>();
  const anchor = new Map<number, { x: number; z: number }>();
  const add = (a: number, b: number, cost: number) => {
    if (!links.has(a)) links.set(a, []);
    links.get(a)!.push({ to: b, cost });
  };
  for (const r of RAMPS) {
    const low = lowEdge(r);
    const ax = r.axis === 'x';
    const inner = ax ? { x: low - r.dir * 0.6, z: r.z } : { x: r.x, z: low - r.dir * 0.6 };
    const outer = ax ? { x: low + r.dir * 1.3, z: r.z } : { x: r.x, z: low + r.dir * 1.3 };
    const u = rampHigh(r) * N + toCell(inner.x, inner.z);
    const g = rampLow(r) * N + toCell(outer.x, outer.z);
    blocked[u] = 0;
    blocked[g] = 0;
    anchor.set(u, inner);
    anchor.set(g, outer);
    add(u, g, 1.9);
    add(g, u, 1.9);
    // climbing: in at the low end, out at the top
    const run = (ax ? r.hw : r.hd) * 2;
    const top = ax ? { x: low - r.dir * run, z: r.z } : { x: r.x, z: low - r.dir * run };
    portals.push({ from: rampLow(r), to: rampHigh(r), ax: outer.x, az: outer.z, bx: top.x, bz: top.z, cost: run + 1.3 });
    portals.push({ from: rampHigh(r), to: rampLow(r), ax: top.x, az: top.z, bx: outer.x, bz: outer.z, cost: run + 1.3 });
  }
  // Jump pads: from a spot just before the pad, "fly" to the landing point.
  for (const j of padLaunches()) {
    const dx = j.to.x - j.x;
    const dz = j.to.z - j.z;
    const d = Math.hypot(dx, dz) || 1;
    const approach = { x: j.x - (dx / d) * 2.1, z: j.z - (dz / d) * 2.1 };
    const from = j.level;
    const a = from * N + toCell(approach.x, approach.z);
    const land = j.to.level * N + toCell(j.to.x, j.to.z);
    blocked[a] = 0;
    blocked[land] = 0;
    anchor.set(a, approach);
    anchor.set(land, { x: j.to.x, z: j.to.z });
    add(a, land, 6);
    portals.push({ from, to: j.to.level, ax: approach.x, az: approach.z, bx: j.to.x, bz: j.to.z, cost: 6 });
  }
  nav = { blocked, links, anchor, deck, portals };
  if (ISLANDS.length) nav.landmarks = buildLandmarks(nav);
  navByMap.set(MAP_KEY, { nav, gw: GW, gd: GD });
  return nav;
}

/** Plain Dijkstra over the static graph from one node: cost to reach every other node. */
function costsFrom(nv: Nav, src: number): Float32Array {
  const dist = new Float32Array(N * LAYERS).fill(Infinity);
  const heap = new Heap(dist);
  dist[src] = 0;
  heap.push(src);
  const done = new Uint8Array(N * LAYERS);
  while (heap.size) {
    const cur = heap.pop();
    if (done[cur]) continue;
    done[cur] = 1;
    const layer = layerOfNode(cur) * N;
    const ci = cur - layer;
    const cx = ci % GW;
    const cz = Math.floor(ci / GW);
    const relax = (ni: number, cost: number) => {
      if (nv.blocked[ni] || done[ni]) return;
      const t = dist[cur] + cost;
      if (t < dist[ni]) {
        dist[ni] = t;
        heap.push(ni);
      }
    };
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= GW || nz >= GD) continue;
        if (dx && dz && (nv.blocked[layer + cz * GW + nx] || nv.blocked[layer + nz * GW + cx])) continue;
        const ni = layer + nz * GW + nx;
        const step = dx && dz ? 1.414 : 1;
        relax(ni, nv.deck[ni] ? step / UPPER_SPEED_MULT : step);
      }
    for (const l of nv.links.get(cur) ?? []) relax(l.to, l.cost);
  }
  return dist;
}

/** Spread-out landmarks (farthest-point picks starting at the red base). */
function buildLandmarks(nv: Nav): Float32Array[] {
  const out: Float32Array[] = [];
  let src = nearestFree(toCell(BASE_POS.red.x, BASE_POS.red.z), nv.blocked);
  const nearest = new Float32Array(N * LAYERS).fill(Infinity);
  for (let k = 0; k < 6; k++) {
    const d = costsFrom(nv, src);
    out.push(d);
    let far = -1;
    let farD = -1;
    for (let i = 0; i < d.length; i++) {
      if (d[i] < nearest[i]) nearest[i] = d[i];
      if (Number.isFinite(nearest[i]) && nearest[i] > farD) {
        farD = nearest[i];
        far = i;
      }
    }
    if (far < 0) break;
    src = far;
  }
  return out;
}

function nearestFree(node: number, blocked: Uint8Array) {
  if (!blocked[node]) return node;
  const layer = layerOfNode(node) * N;
  const i = node - layer;
  const gx = i % GW;
  const gz = Math.floor(i / GW);
  for (let r = 1; r < 8; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = gx + dx;
        const z = gz + dz;
        if (x >= 0 && z >= 0 && x < GW && z < GD && !blocked[layer + z * GW + x]) return layer + z * GW + x;
      }
    }
  }
  return node;
}

/** Tiny binary min-heap keyed by f-score. */
class Heap {
  private a: number[] = [];
  constructor(private f: Float32Array) {}
  get size() {
    return this.a.length;
  }
  push(n: number) {
    const a = this.a;
    a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[a[p]] <= this.f[a[i]]) break;
      const t = a[p];
      a[p] = a[i];
      a[i] = t;
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.f[a[l]] < this.f[a[m]]) m = l;
        if (r < a.length && this.f[a[r]] < this.f[a[m]]) m = r;
        if (m === i) break;
        const t = a[m];
        a[m] = a[i];
        a[i] = t;
        i = m;
      }
    }
    return top;
  }
}

export interface Waypoint {
  x: number;
  z: number;
  level: Level;
}

/** Counters for profiling (cheap; read by tests and tuning scripts). */
/** Path-search work allowed per tick across all bots (urgent re-plans always get at least 2500). */
const EXPAND_BUDGET = 9000;
export const pathStats = { calls: 0, expanded: 0 };
let searchStamp = 0;
let buffers: { gScore: Float32Array; f: Float32Array; came: Int32Array; seen: Uint32Array; closed: Uint32Array } | null = null;
function searchBuffers() {
  if (!buffers || buffers.seen.length < N * LAYERS) {
    const n = N * LAYERS;
    buffers = { gScore: new Float32Array(n), f: new Float32Array(n), came: new Int32Array(n), seen: new Uint32Array(n), closed: new Uint32Array(n) };
  }
  return buffers;
}

export interface PathOpts {
  /** Search the whole graph instead of stopping early (tests: proves a spot is really reachable). */
  exhaustive?: boolean;
  /** Dynamic obstacles (barriers). */
  extra?: (Rect & { level?: Level })[];
  /** Enemy positions to steer clear of (only on the same floor). */
  avoid?: Waypoint[];
  /** Cap on nodes expanded (the bot brain shares a per-tick budget between all bots). */
  maxExpand?: number;
}

/** A* over all three floors, joined by ramps and jump pads. Returns world-space waypoints. */
export function findPath(from: Waypoint, to: Waypoint, opts: PathOpts = {}): Waypoint[] {
  const nv = buildNav();
  pathStats.calls++;
  let blocked = nv.blocked;
  if (opts.extra && opts.extra.length) {
    blocked = blocked.slice();
    for (const r of opts.extra) {
      const layer = (r.level ?? 0) * N;
      const a = toCell(r.x - r.hw - 1, r.z - r.hd - 1);
      const b = toCell(r.x + r.hw + 1, r.z + r.hd + 1);
      for (let z = Math.floor(a / GW); z <= Math.floor(b / GW); z++)
        for (let x = a % GW; x <= b % GW; x++) {
          const c = cellCenter(z * GW + x);
          if (circleRectOverlap(c.x, c.z, PLAYER_RADIUS + 0.35, r)) blocked[layer + z * GW + x] = 1;
        }
    }
  }
  const avoid = opts.avoid ?? [];
  const penalty = (node: number) => {
    if (!avoid.length) return 0;
    const lvl = layerOfNode(node);
    const c = cellCenter(node % N);
    let pen = 0;
    for (const a of avoid) {
      if (a.level !== lvl) continue;
      const d = Math.hypot(c.x - a.x, c.z - a.z);
      if (d < 7) pen += (7 - d) * 1.2;
    }
    return Math.min(pen, 6); // keep the detour bounded so the search stays focused
  };
  const start = nearestFree(from.level * N + toCell(from.x, from.z), blocked);
  const goal = nearestFree(to.level * N + toCell(to.x, to.z), blocked);
  if (start === goal) return [to];

  // Search buffers are shared between calls; a node's entries only count if it was touched this search.
  const { gScore, f, came, seen, closed } = searchBuffers();
  const stamp = ++searchStamp;
  const g = (n: number) => (seen[n] === stamp ? gScore[n] : Infinity);
  const touch = (n: number) => {
    if (seen[n] !== stamp) {
      seen[n] = stamp;
      came[n] = -1;
      gScore[n] = Infinity;
    }
  };
  const gc = cellCenter(goal % N);
  const goalLayer = layerOfNode(goal);
  // Floor-aware estimate: on another floor you have to reach a ramp or pad first, so estimate
  // the cost through the best chain of portals (a few Bellman-Ford rounds over ~30 portals).
  const pc = new Float32Array(nv.portals.length).fill(Infinity);
  nv.portals.forEach((p, i) => {
    if (p.to === goalLayer) pc[i] = p.cost + Math.hypot(p.bx - gc.x, p.bz - gc.z);
  });
  for (let round = 0; round < LAYERS; round++)
    nv.portals.forEach((p, i) => {
      if (p.to === goalLayer) return;
      nv.portals.forEach((q, k) => {
        if (q.from !== p.to || !Number.isFinite(pc[k])) return;
        const c = p.cost + Math.hypot(q.ax - p.bx, q.az - p.bz) + pc[k];
        if (c < pc[i]) pc[i] = c;
      });
    });
  const byLayer: number[][] = Array.from({ length: LAYERS }, () => []);
  nv.portals.forEach((p, i) => {
    if (Number.isFinite(pc[i])) byLayer[p.from].push(i);
  });
  const hBase = (node: number) => {
    const c = cellCenter(node % N);
    const L = layerOfNode(node);
    if (L === goalLayer) return Math.hypot(c.x - gc.x, c.z - gc.z);
    let best = Infinity;
    for (const i of byLayer[L]) {
      const p = nv.portals[i];
      const v = Math.hypot(c.x - p.ax, c.z - p.az) + pc[i];
      if (v < best) best = v;
    }
    return Number.isFinite(best) ? best : Math.hypot(c.x - gc.x, c.z - gc.z);
  };
  const lms = nv.landmarks;
  const hLand = lms
    ? (node: number) => {
        // triangle inequality: cost(node → goal) ≥ cost(L → goal) − cost(L → node)
        let best = 0;
        for (const d of lms) {
          const v = d[goal] - d[node];
          if (v > best && Number.isFinite(v)) best = v;
        }
        return best;
      }
    : null;
  // with landmarks, a straight-line floor plus the landmark bound beats the portal estimate and is cheaper
  const h = hLand
    ? (node: number) => {
        const c = cellCenter(node % N);
        return Math.max(Math.hypot(c.x - gc.x, c.z - gc.z), hLand(node));
      }
    : hBase;
  const hWeight = ISLANDS.length ? 1.3 : 1.15;
  const heap = new Heap(f);
  touch(start);
  gScore[start] = 0;
  f[start] = h(start);
  heap.push(start);
  // Bounded search: if it runs long, head for the closest point found so far and re-plan later.
  let guard = 0;
  let bestNode = start;
  let bestH = h(start);
  // Island maps: most of the grid is void (never expanded), but the straight-line estimate is
  // poor across gaps, so allow a deeper search there.
  const maxExpand = opts.exhaustive
    ? Infinity
    : blocked[goal]
      ? 1500 // nowhere walkable near the goal (e.g. out over the void): just head that way
      : avoid.length
        ? Math.min(5000, opts.maxExpand ?? Infinity)
        : Math.min(14000 * (ISLANDS.length ? 2 : 1), opts.maxExpand ?? Infinity);
  while (heap.size && guard++ < maxExpand) {
    const cur = heap.pop();
    if (closed[cur] === stamp) continue;
    if (cur === goal) break;
    closed[cur] = stamp;
    pathStats.expanded++;
    const hc = f[cur] - gScore[cur];
    if (hc < bestH) {
      bestH = hc;
      bestNode = cur;
    }
    const layer = layerOfNode(cur) * N;
    const ci = cur - layer;
    const cx = ci % GW;
    const cz = Math.floor(ci / GW);
    const relax = (ni: number, cost: number) => {
      if (blocked[ni] || closed[ni] === stamp) return;
      const t = gScore[cur] + cost + penalty(ni);
      if (t < g(ni)) {
        touch(ni);
        came[ni] = cur;
        gScore[ni] = t;
        f[ni] = t + h(ni) * hWeight; // slightly greedy: far fewer expansions, paths stay near-optimal
        heap.push(ni);
      }
    };
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= GW || nz >= GD) continue;
        if (dx && dz && (blocked[layer + cz * GW + nx] || blocked[layer + nz * GW + cx])) continue;
        const ni = layer + nz * GW + nx;
        const step = dx && dz ? 1.414 : 1;
        relax(ni, nv.deck[ni] ? step / UPPER_SPEED_MULT : step);
      }
    }
    for (const l of nv.links.get(cur) ?? []) relax(l.to, l.cost);
  }
  const reached = seen[goal] === stamp && came[goal] !== -1;
  const end = reached ? goal : bestNode;
  if (end === start) return [to];
  const nodes: number[] = [];
  for (let c = end; c !== -1 && c !== start; c = came[c]) nodes.push(c);
  nodes.reverse();
  const pts: Waypoint[] = nodes.map((n) => {
    const a = nv.anchor.get(n);
    const c = a ?? cellCenter(n % N);
    return { x: c.x, z: c.z, level: layerOfNode(n) };
  });
  if (reached) pts[pts.length - 1] = { ...to };
  return pts;
}

/** On a ground-floor ramp (its far end may hang over the void, but the ramp itself is walkable). */
function inRampMouth(x: number, z: number) {
  return RAMPS.some((r) => rampLow(r) === 0 && Math.abs(x - r.x) <= r.hw && Math.abs(z - r.z) <= r.hd);
}

interface BotMemory {
  input: PlayerInput;
  path: Waypoint[];
  target: Waypoint | null;
  repathAt: number;
  /** When the current path was planned (chasing a moving target re-plans at most ~4x a second). */
  pathedAt: number;
  role: 'attack' | 'defend';
  personality: Personality;
  lastPos: { x: number; z: number };
  stuckFor: number;
  /** Turret: letting the guns cool down before the next burst. */
  turretCooling?: boolean;
  /** Last blaster shot: bots keep a human-ish trigger rhythm instead of maxing the fire rate. */
  shotAt?: number;
  /** Turret this bot has decided to go and man, and until when that plan stands. */
  turretPlan: number | null;
  planUntil: number;
  mountedAt: number;
  /** where a jet-pack flight is headed */
  jetTo?: { x: number; z: number };
}

export type BotStyle = 'balanced' | 'aggressive' | 'defensive';
/** Striker: steals cores. Guardian: holds home. Support: escorts carriers and shields.
 *  Trickster: flanks over the bridges and uses stealth abilities aggressively. */
export type Personality = 'striker' | 'guardian' | 'support' | 'trickster';

const PERSONALITY_ORDER: Record<BotStyle, Personality[]> = {
  balanced: ['striker', 'guardian', 'support', 'trickster'],
  aggressive: ['striker', 'trickster', 'striker', 'guardian'],
  defensive: ['guardian', 'support', 'guardian', 'striker'],
};

export class BotBrain {
  mem = new Map<string, BotMemory>();
  /** Where each team has recently been attacked from (bots adapt their patrol). */
  private intrusions: Record<Team, { x: number; z: number; t: number }[]> = { red: [], blue: [] };
  private chasing = new Map<string, string>(); // bot id -> enemy id it is chasing
  /** Re-planning budget per tick, so 15 bots never all search on the same frame. */
  private budgetTick = -1;
  /** Route-planning budget per tick, split per team so whoever is asked first doesn't hog it. */
  private budget: Record<Team, { left: number; expand: number }> = { red: { left: 0, expand: 0 }, blue: { left: 0, expand: 0 } };
  /** Nodes all bots may expand this tick (keeps the worst frame short on big maps). */

  personalityOf(id: string) {
    return this.mem.get(id)?.personality;
  }
  constructor(
    private skill = 0.6,
    private style: BotStyle = 'balanced',
  ) {}

  /** @param botIds all bot ids in the match (so humans can be told apart); omit if everyone is a bot. */
  register(state: GameState, id: string, botIds?: Set<string>) {
    ensureMap(state);
    buildNav(); // big maps take a moment to plan; do it now, not in the middle of the countdown
    const p = state.players[id];
    const mates = Object.values(state.players).filter((o) => o.team === p.team);
    // Human teammates count as attackers, so a bot team always keeps someone home.
    const order = PERSONALITY_ORDER[this.style];
    const humans = botIds ? mates.filter((o) => !botIds.has(o.id)).length : 0;
    const botMates = botIds ? mates.filter((o) => botIds.has(o.id)) : mates;
    const botIdx = Math.max(0, botMates.indexOf(p));
    let personality = order[(botIdx + (humans ? 1 : 0)) % order.length];
    if (mates.length === 1) personality = 'striker';
    this.mem.set(id, {
      input: { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: 0 },
      path: [],
      target: null,
      repathAt: 0,
      pathedAt: -1,
      personality,
      role: personality === 'guardian' ? 'defend' : 'attack',
      lastPos: { x: p.x, z: p.z },
      stuckFor: 0,
      turretPlan: null,
      planUntil: 0,
      mountedAt: 0,
    });
  }

  /** King of the Hill / Zombie Survival: where to go instead of the flag game. */
  private modeGoal(s: GameState, p: Player, enemies: Player[], at: (o: { x: number; z: number; level?: Level }) => Waypoint): Waypoint | null {
    const m = this.mem.get(p.id)!;
    const near = (e: { x: number; z: number }) => Math.hypot(e.x - p.x, e.z - p.z);
    if (s.mode === 'koth' && s.hill) {
      const h = s.hill;
      // chase anyone threatening the hill (or close to us); otherwise take the hill, spread out
      const threats = enemies.filter((e) => Math.hypot(e.x - h.x, e.z - h.z) < h.r + 6 || near(e) < (m.personality === 'striker' ? 14 : 7));
      if (threats.length) {
        const e = threats.sort((a, b) => near(a) - near(b))[0];
        return at(e);
      }
      const idx = [...p.id].reduce((a, c) => a + c.charCodeAt(0), 0);
      const ang = (idx % 6) * (Math.PI / 3) + s.time * 0.15;
      const rr = h.r * 0.45;
      const x = h.x + Math.cos(ang) * rr;
      const z = h.z + Math.sin(ang) * rr;
      return { x, z, level: h.level };
    }
    if (s.mode === 'zombies') {
      const zs = enemies.filter((e) => e.zombie !== undefined || s.players[e.id]?.zombie);
      const mates = Object.values(s.players).filter((o) => !o.zombie && o.alive && o.id !== p.id);
      const squad = mates.length
        ? { x: mates.reduce((a, o) => a + o.x, p.x) / (mates.length + 1), z: mates.reduce((a, o) => a + o.z, p.z) / (mates.length + 1) }
        : { x: p.x, z: p.z };
      const sameLayer = zs.filter((e) => layerOf(yOf(e)) === layerOf(yOf(p)));
      const closest = sameLayer.sort((a, b) => near(a) - near(b))[0];
      // zombies at the base come first (unless one is already in our face)
      const base = BASE_POS[p.team];
      const raider = sameLayer
        .filter((e) => Math.hypot(e.x - base.x, e.z - base.z) < 12)
        .sort((a, b) => Math.hypot(a.x - base.x, a.z - base.z) - Math.hypot(b.x - base.x, b.z - base.z))[0];
      if (raider && (!closest || closest === raider || near(closest) > 4)) {
        // come at it from the outside, so the base itself isn't between us and it
        let ox = raider.x - base.x;
        let oz = raider.z - base.z;
        let ol = Math.hypot(ox, oz);
        if (ol < 0.5) {
          ox = p.x - raider.x;
          oz = p.z - raider.z;
          ol = Math.hypot(ox, oz) || 1;
        }
        return { x: raider.x + (ox / ol) * 3.2, z: raider.z + (oz / ol) * 3.2, level: raider.level };
      }
      if (closest) {
        const d = near(closest);
        const keep = 5 + this.skill * 3; // better bots keep their distance
        if (d < keep) {
          // too close: back off away from it (toward the squad), checking it's open ground
          const ax = p.x - closest.x;
          const az = p.z - closest.z;
          const al = Math.hypot(ax, az) || 1;
          for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
            const c = Math.cos(turn);
            const sn = Math.sin(turn);
            const dx = (ax / al) * c - (az / al) * sn;
            const dz = (ax / al) * sn + (az / al) * c;
            const x = p.x + dx * 6;
            const z = p.z + dz * 6;
            if (p.level > 0 ? onDeck(x, z, p.level) : onGround(x, z, 0.8) && !inLava(x, z, -0.8)) return { x, z, level: p.level };
          }
        }
        // in range: close in to shooting distance (facing it), never right up to it
        if (d < 18) {
          const k = Math.max(0, d - keep - 1) / d;
          return { x: p.x + (closest.x - p.x) * k, z: p.z + (closest.z - p.z) * k, level: closest.level };
        }
      }
      // no zombies near: regroup with the squad, close to the base we're holding
      return { x: (squad.x + base.x * 2) / 3, z: (squad.z + base.z * 2) / 3, level: 0 };
    }
    return null;
  }

  /** A nearby power-up worth a short detour, if any. */
  private wantedPowerup(s: GameState, p: Player, myLayer: Level) {
    const wants = (kind: string) =>
      kind === 'speed' ? p.speedUntil <= s.time : kind === 'shield' ? p.shieldUntil <= s.time : p.abReadyAt > s.time + 4 && p.ab2ReadyAt > s.time + 4;
    let best: (typeof s.powerups)[number] | undefined;
    let bestD = 7;
    for (const pu of s.powerups) {
      if (!pu.active || pu.level !== myLayer || !wants(pu.kind)) continue;
      const d = Math.hypot(pu.x - p.x, pu.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = pu;
      }
    }
    return best;
  }

  think(s: GameState, id: string): PlayerInput {
    ensureMap(s);
    const m = this.mem.get(id)!;
    const p = s.players[id];
    const inp = m.input;
    inp.seq++;
    // jet pack: fly toward where we were headed, then hover over it
    if (p.alive && p.flight?.jet && m.jetTo) {
      const dx = m.jetTo.x - p.x;
      const dz = m.jetTo.z - p.z;
      const d = Math.hypot(dx, dz);
      inp.mx = d > 1 ? dx / d : 0;
      inp.mz = d > 1 ? dz / d : 0;
      m.path = [];
      return { ...inp };
    }
    if (!p.alive || p.flight || (s.phase !== 'playing' && s.phase !== 'overtime')) {
      inp.mx = 0;
      inp.mz = 0;
      m.path = [];
      return { ...inp };
    }
    const enemyTeam = other(p.team);
    const enemyCore = s.cores[enemyTeam];
    const myCore = s.cores[p.team];
    const visibleEnemies: Player[] = Object.values(s.players).filter(
      (e) => e.team === enemyTeam && e.alive && !hiddenFrom(s, e, p.team),
    );
    // Holograms look like players to bots too.
    for (const d of s.decoys) {
      if (d.team !== enemyTeam) continue;
      visibleEnemies.push({ ...s.players[d.owner], id: `decoy-${d.id}`, x: d.x, z: d.z, level: d.level, alive: true, carrying: null, cloakUntil: 0 } as Player);
    }
    // Remember where attackers come from.
    const onMyHalf = (e: { x: number }) => (p.team === 'red' ? e.x < -4 : e.x > 4);
    if (s.tick % 30 === 0) {
      for (const e of visibleEnemies) if (onMyHalf(e)) this.intrusions[p.team].push({ x: e.x, z: e.z, t: s.time });
      this.intrusions[p.team] = this.intrusions[p.team].filter((q) => s.time - q.t < 45).slice(-16);
    }
    const near = (e: Player) => Math.hypot(e.x - p.x, e.z - p.z);
    const myLayer = layerOf(yOf(p));
    const sameFloor = (e: Player) => layerOf(yOf(e)) === myLayer;
    // someone mid-flight is headed for their landing spot (over the void there is nothing to path to)
    const at = (o: { x: number; z: number; level?: Level; flight?: Player['flight'] }): Waypoint =>
      o.flight ? { x: o.flight.x1, z: o.flight.z1, level: o.flight.level1 } : { x: o.x, z: o.z, level: o.level ?? 0 };
    let goal: Waypoint;

    // --- Operating a turret: aim at the best target, fire when lined up.
    if (p.turret === null) inp.fire = undefined; // only turret gunners hold the trigger
    if (p.turret !== null) {
      const t = s.turrets.find((x) => x.id === p.turret)!;
      const mz0 = muzzleOf(t);
      const inRange = visibleEnemies.filter((e) => Math.hypot(e.x - mz0.x, e.z - mz0.z) <= BOLT_RANGE - 1);
      const thief = myCore.state === 'carried' && myCore.carrier ? s.players[myCore.carrier] : null;
      const target =
        (thief && inRange.includes(thief) ? thief : null) ??
        inRange.filter((e) => (p.team === 'red' ? e.x < 6 : e.x > -6)).sort((a, b) => near(a) - near(b))[0] ??
        inRange.sort((a, b) => near(a) - near(b))[0];
      const shouldLeave =
        (thief && !inRange.includes(thief)) || s.time - m.mountedAt > 25 || myCore.state === 'dropped';
      inp.mx = 0;
      inp.mz = 0;
      if (shouldLeave) {
        inp.fire = undefined;
        inp.useN = (inp.useN ?? 0) + 1;
        m.turretPlan = null;
        m.planUntil = s.time + 12;
        return { ...inp };
      }
      if (target) {
        const dx = target.x - mz0.x;
        const dz = target.z - mz0.z;
        const d = Math.hypot(dx, dz) || 1;
        // steer the guns like a player: push sideways, harder the further off target
        const off = Math.atan2(t.aimX * dz - t.aimZ * dx, t.aimX * dx + t.aimZ * dz); // signed angle to target
        const push = Math.abs(off) < 0.03 ? 0 : Math.min(1, 0.3 + Math.abs(off) * 1.4) * Math.sign(off);
        // …and tilt them up or down toward the floor the target is on
        const want = Math.atan2(yOf(target) + 1 - (UPPER_Y + TURRET_MUZZLE_Y), d);
        const dp = want - (t.pitch ?? 0);
        const tilt = Math.abs(dp) < 0.04 ? 0 : Math.min(1, 0.3 + Math.abs(dp) * 2.5) * Math.sign(dp);
        inp.mx = -t.aimZ * push + t.aimX * tilt;
        inp.mz = t.aimX * push + t.aimZ * tilt;
        const aligned = (dx * t.aimX + dz * t.aimZ) / d > Math.cos((9 * Math.PI) / 180) && Math.abs(dp) < 0.15;
        // automatic fire in bursts: hold the trigger while lined up, ease off before it overheats
        if (t.heat >= TURRET_HEAT_MAX * (0.55 + this.skill * 0.3)) m.turretCooling = true;
        else if (t.heat <= TURRET_HEAT_MAX * 0.2) m.turretCooling = false;
        const wantFire = aligned && s.time >= t.overheatedUntil && !m.turretCooling;
        if (wantFire && !inp.fire && rand(s) > 0.15 + (1 - this.skill) * 0.5) inp.fire = true; // reaction time
        else if (!wantFire) inp.fire = undefined;
      } else inp.fire = undefined;
      return { ...inp };
    }

    // --- Decide now and then whether to go and man the turret on our half.
    const teamSize = Object.values(s.players).filter((o) => o.team === p.team).length;
    const turretMinded = m.personality === 'support' || (m.personality === 'guardian' && teamSize >= 3);
    if (m.turretPlan === null && s.time >= m.planUntil && !p.carrying && turretMinded && myCore.state === 'home') {
      m.planUntil = s.time + 8;
      const mine = s.turrets.find((t) => !t.operator && (p.team === 'red' ? t.x < 0 : t.x > 0));
      if (mine && rand(s) < 0.45) m.turretPlan = mine.id;
    }
    if (m.turretPlan !== null) {
      const t = s.turrets.find((x) => x.id === m.turretPlan)!;
      if (t.operator || p.carrying || myCore.state !== 'home') {
        m.turretPlan = null;
        m.planUntil = s.time + 6;
      } else if (p.level === 1 && Math.hypot(p.x - t.x, p.z - t.z) <= TURRET_MOUNT_RANGE - 0.1) {
        inp.useN = (inp.useN ?? 0) + 1;
        inp.mx = 0;
        inp.mz = 0;
        m.mountedAt = s.time;
        m.turretPlan = null;
        return { ...inp };
      }
    }

    const special = s.mode === 'koth' || s.mode === 'zombies' ? this.modeGoal(s, p, visibleEnemies, at) : null;
    if (special) {
      goal = special;
    } else if (m.turretPlan !== null) {
      const t = s.turrets.find((x) => x.id === m.turretPlan)!;
      // walk up beside the seat (on the bridge side of the nook)
      const def = TURRETS.find((d) => d.id === t.id)!;
      const ex = def.exit.x - def.x;
      const ez = def.exit.z - def.z;
      const el = Math.hypot(ex, ez) || 1;
      goal = { x: def.x + (ex / el) * 1.3, z: def.z + (ez / el) * 1.3, level: 1 };
    } else if (p.carrying) {
      goal = at(BASE_POS[p.team]);
    } else if (
      myCore.state === 'carried' &&
      myCore.carrier &&
      (m.personality !== 'striker' ||
        // strikers turn back if they're closer to the thief than to the enemy core, or nobody else can
        Math.hypot(s.players[myCore.carrier].x - p.x, s.players[myCore.carrier].z - p.z) <
          Math.hypot(enemyCore.x - p.x, enemyCore.z - p.z) ||
        !Object.values(s.players).some((o) => o.team === p.team && o.id !== id && o.alive && this.mem.get(o.id)?.personality !== 'striker'))
    ) {
      const thief = s.players[myCore.carrier];
      goal = hiddenFrom(s, thief, p.team) ? at(BASE_POS[enemyTeam]) : at(thief);
      this.chasing.set(id, thief.id);
    } else if (myCore.state === 'dropped' && Math.hypot(myCore.x - p.x, myCore.z - p.z) < 22) {
      goal = at(myCore);
    } else {
      const threatHome = visibleEnemies.some((e) => onMyHalf(e));
      const powerup = m.role === 'defend' && threatHome ? undefined : this.wantedPowerup(s, p, myLayer);
      const escortee =
        m.personality === 'support'
          ? Object.values(s.players).find((o) => o.team === p.team && o.id !== id && o.carrying && o.alive)
          : undefined;
      if (powerup) goal = { x: powerup.x, z: powerup.z, level: powerup.level };
      else if (escortee) {
        // Stay between the carrier and the closest threat.
        const threat = visibleEnemies.filter((e) => !e.carrying).sort((a, b) => Math.hypot(a.x - escortee.x, a.z - escortee.z) - Math.hypot(b.x - escortee.x, b.z - escortee.z))[0];
        const ox = threat ? (threat.x - escortee.x) : (p.team === 'red' ? 1 : -1);
        const oz = threat ? (threat.z - escortee.z) : 0;
        const ol = Math.hypot(ox, oz) || 1;
        goal = { x: escortee.x + (ox / ol) * 2.5, z: escortee.z + (oz / ol) * 2.5, level: escortee.level };
      } else if (m.role === 'attack' || visibleEnemies.length === 0) {
        if (enemyCore.state === 'carried') {
          const carrier = enemyCore.carrier ? s.players[enemyCore.carrier] : null;
          goal = carrier ? at(carrier) : at(BASE_POS[enemyTeam]);
        } else goal = at(enemyCore);
      } else {
        // Defend wherever our core is parked (it moves around the map between captures).
        const base = { x: myCore.hx, z: myCore.hz };
        // Don't all pile onto the same intruder: at most two chasers each.
        const intruders = visibleEnemies
          .filter((e) => onMyHalf(e) || e.carrying)
          .sort((a, b) => near(a) - near(b));
        const intruder = intruders.find(
          (e) => [...this.chasing.entries()].filter(([bid, eid]) => eid === e.id && bid !== id).length < 2,
        );
        if (intruder) {
          goal = at(intruder);
          this.chasing.set(id, intruder.id);
        } else {
          this.chasing.delete(id);
          // Patrol where attacks have been coming from (adapts to the player's habits).
          const hist = this.intrusions[p.team];
          if (myCore.hlevel >= 1) {
            // core parked upstairs: hold the deck right beside it
            goal = { x: myCore.hx, z: myCore.hz, level: 1 };
          } else {
            let px = base.x + (p.team === 'red' ? 7 : -7);
            let pz = base.z + Math.sin(s.time * 0.7 + id.length) * 5;
            if (hist.length >= 3) {
              const ax = hist.reduce((a, q) => a + q.x, 0) / hist.length;
              const az = hist.reduce((a, q) => a + q.z, 0) / hist.length;
              px = base.x + (ax - base.x) * 0.45;
              pz = base.z + (az - base.z) * 0.6 + Math.sin(s.time * 0.7) * 2;
            }
            goal = { x: px, z: pz, level: 0 };
          }
        }
      }
    }

    // Never camp on our own flag: anything we'd stand on inside its ring moves to the ring's edge
    // (the flag's defenders can't hold the ring, and raiders inside it can't be tagged anyway).
    if (s.mode === 'ctf' && myCore.state === 'home' && goal.level === myCore.level && !p.carrying) {
      const R = FLAG_ZONE_R + 0.9;
      const gx = goal.x - myCore.x;
      const gz = goal.z - myCore.z;
      if (Math.hypot(gx, gz) < R) {
        // toward the goal (an intruder, a patrol spot), or toward us if the goal is the flag itself
        let base = Math.hypot(gx, gz) > 0.3 ? Math.atan2(gz, gx) : Math.atan2(p.z - myCore.z, p.x - myCore.x);
        if (!Number.isFinite(base)) base = p.team === 'red' ? 0 : Math.PI;
        for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.2, -2.2, Math.PI]) {
          const x = myCore.x + Math.cos(base + turn) * R;
          const z = myCore.z + Math.sin(base + turn) * R;
          const ok = goal.level > 0 ? onDeck(x, z, goal.level) : onGround(x, z, 0.6) && !inLava(x, z, -0.8);
          if (ok) {
            goal = { x, z, level: goal.level };
            break;
          }
        }
      }
    }

    // Path following
    const moved = Math.hypot(p.x - m.lastPos.x, p.z - m.lastPos.z);
    m.stuckFor = moved < 0.03 && Math.hypot(inp.mx, inp.mz) > 0.1 ? m.stuckFor + 1 : 0;
    m.lastPos = { x: p.x, z: p.z };
    const targetChanged = !m.target || m.target.level !== goal.level;
    const targetMoved = targetChanged || Math.hypot(m.target!.x - goal.x, m.target!.z - goal.z) > 1.5;
    // chasing something far away: the route barely changes, so re-plan less often
    const far = Math.hypot(goal.x - p.x, goal.z - p.z);
    const throttled = !targetChanged && s.time - m.pathedAt < 0.25 + Math.max(0, far - 30) / 60;
    if (this.budgetTick !== s.tick) {
      this.budgetTick = s.tick;
      const teams = new Set([...this.mem.keys()].map((bid) => s.players[bid]?.team).filter(Boolean));
      const share = teams.size > 1 ? 0.5 : 1;
      this.budget = {
        red: { left: Math.ceil(4 * share), expand: EXPAND_BUDGET * share },
        blue: { left: Math.ceil(4 * share), expand: EXPAND_BUDGET * share },
      };
    }
    const bud = this.budget[p.team];
    const urgent = m.path.length === 0 || m.stuckFor > 8 || targetChanged;
    const wants = (targetMoved && !throttled) || s.time >= m.repathAt || urgent;
    if (wants && (urgent || (bud.left > 0 && bud.expand > 2500))) {
      bud.left--;
      m.pathedAt = s.time;
      const exposedNow = p.team === 'red' ? p.x > -2 : p.x < 2;
      const before = pathStats.expanded;
      m.path = findPath(at(p), goal, {
        maxExpand: Math.max(2500, bud.expand),
        extra: obstaclesOf(s),
        avoid:
          p.carrying || (m.role === 'attack' && exposedNow)
            ? visibleEnemies.filter((e) => !e.carrying).map((e) => ({ x: e.x, z: e.z, level: layerOf(yOf(e)) }))
            : [],
      });
      bud.expand -= pathStats.expanded - before;
      m.target = goal;
      m.repathAt = s.time + (p.carrying ? 0.3 : 0.6 + rand(s) * 0.4);
      if (m.stuckFor > 8) {
        // Nudge sideways around a barrier
        m.path.unshift({ x: p.x + (rand(s) - 0.5) * 4, z: p.z + (rand(s) - 0.5) * 4, level: p.level });
        m.stuckFor = 0;
      }
    }
    while (
      m.path.length > 1 &&
      m.path[0].level === p.level &&
      Math.hypot(m.path[0].x - p.x, m.path[0].z - p.z) < 0.7
    )
      m.path.shift();
    const wp = m.path[0] ?? goal;
    const dx = wp.x - p.x;
    const dz = wp.z - p.z;
    const d = Math.hypot(dx, dz);
    let mx = d > 0.2 ? dx / d : 0;
    let mz = d > 0.2 ? dz / d : 0;
    // Carriers (and attackers deep in enemy territory) juke away from nearby chasers.
    const exposed = p.team === 'red' ? p.x > 0 : p.x < 0;
    if (p.carrying || exposed) {
      const weight = p.carrying ? 0.9 : 0.6;
      for (const e of visibleEnemies) {
        const ed = near(e);
        if (ed < 5 && ed > 0.01 && !e.carrying && sameFloor(e)) {
          const w = ((5 - ed) / 5) * weight;
          mx += ((p.x - e.x) / ed) * w;
          mz += ((p.z - e.z) / ed) * w;
        }
      }
      const ml = Math.hypot(mx, mz);
      if (ml > 1) {
        mx /= ml;
        mz /= ml;
      }
    }
    // Never walk off an island: if the move (with any juke) would carry us over an edge, fall back
    // to the plain path direction, and if even that looks unsafe, stand still and re-plan.
    if ((ISLANDS.length || LAVA.length) && p.level === 0 && !p.flight) {
      // Simulate the real move (walls make the body slide along them), a short and a longer step ahead.
      const obs = obstaclesOf(s);
      const lands = (vx: number, vz: number, t: number) => {
        const r = moveBody(p, vx, vz, 8, t, obs);
        return r.level > 0 || ((onGround(r.x, r.z, 0.25) || inRampMouth(r.x, r.z)) && !inLava(r.x, r.z, -0.3));
      };
      const safe = (vx: number, vz: number) => lands(vx, vz, 0.07) && lands(vx, vz, 0.14);
      if (!safe(mx, mz)) {
        const px = d > 0.2 ? dx / d : 0;
        const pz = d > 0.2 ? dz / d : 0;
        if (safe(px, pz)) {
          mx = px;
          mz = pz;
        } else {
          mx = 0;
          mz = 0;
          m.path = [];
        }
      }
    }
    inp.mx = mx;
    inp.mz = mz;

    // Tagging: react with a skill-dependent probability. Point-blank is an instant tag;
    // further out the blaster locks onto whoever is in front of us.
    if (s.time >= p.tagReadyAt && !p.carrying) {
      const victim =
        Object.values(s.players).find((v) => canTag(s, p, v)) ??
        // a hologram in reach looks just as taggable
        visibleEnemies.find((e) => e.id.startsWith('decoy-') && sameFloor(e) && near(e) <= TAG_RANGE * 0.9);
      if (victim) {
        // someone brushing right past: swing far more readily, as a player would
        const chance = near(victim) <= TAG_RANGE * 0.55 ? 0.3 + this.skill * 0.5 : 0.08 + this.skill * 0.3;
        if (rand(s) < chance) inp.tagN++;
      } else {
        const w = weaponOf(p.weapon);
        // against a horde, shoot as fast as the gun allows
        const rhythm = s.mode === 'zombies' ? Math.max(w.cooldown, 0.45 - this.skill * 0.15) : Math.max(w.cooldown, 1.0 - this.skill * 0.15);
        const t = s.time - (m.shotAt ?? -9) >= rhythm ? blasterTarget(s, p, w) : null;
        if (t) {
          const dist = Math.hypot(t.x - p.x, t.z - p.z);
          const legal = s.mode !== 'ctf' || w.freeze > 0 || t.carrying !== null || t.turret !== null || (p.team === 'red' ? t.x < 0 : t.x > 0);
          // better bots wait for a closer, cleaner shot; everyone shoots more at real targets
          const reach = w.range * (0.45 + this.skill * 0.35);
          // raiders on the enemy half zap defenders out of their way
          const raiding = p.team === 'red' ? p.x > 0 : p.x < 0;
          const chance =
            s.mode === 'zombies'
              ? (0.25 + this.skill * 0.5) * (dist < reach ? 1 : 0.5)
              : (legal ? 0.02 + this.skill * 0.06 : raiding ? 0.02 + this.skill * 0.05 : 0.005) * (dist < reach ? 1 : 0.2);
          if (rand(s) < chance) {
            inp.tagN++;
            m.shotAt = s.time;
          }
        }
      }
    }

    // Abilities: each is used in the situation it's built for.
    const closest = visibleEnemies.length ? Math.min(...visibleEnemies.filter(sameFloor).map(near), Infinity) : Infinity;
    const roll = rand(s);
    const eager = 0.05 + this.skill * 0.1 + (m.personality === 'trickster' ? 0.05 : 0);
    const distToEnemyCore = Math.hypot(enemyCore.x - p.x, enemyCore.z - p.z);
    const thief = myCore.state === 'carried' && myCore.carrier ? s.players[myCore.carrier] : null;
    const mateCarrierNear = Object.values(s.players).some(
      (o) => o.team === p.team && o.id !== id && o.carrying && Math.hypot(o.x - p.x, o.z - p.z) < 6,
    );
    const situational = (key: string) => {
      switch (key) {
        case 'pulse':
          return (thief && hiddenFrom(s, thief, p.team)) || distToEnemyCore < 16 || (p.carrying && closest < 9);
        case 'burst':
          return (p.carrying && closest < 9) || (!!thief && near(thief) < 12) || (m.role === 'attack' && distToEnemyCore < 20 && distToEnemyCore > 6);
        case 'barrier':
          return (!p.carrying && closest < 4 && m.role === 'defend') || (!!thief && near(thief) < 5);
        case 'trap':
          return Math.hypot(myCore.hx - p.x, myCore.hz - p.z) < 9 && m.role === 'defend';
        case 'aegis':
          return closest < 7 && (mateCarrierNear || p.carrying || m.personality === 'support');
        case 'field':
          return closest < 2.8 && (p.carrying || !onMyHalf(p));
        case 'cloak':
          return !p.carrying && distToEnemyCore < 16;
        case 'phantom':
          return !p.carrying && ((closest < 4.5 && !onMyHalf(p)) || (distToEnemyCore < 13 && distToEnemyCore > 7));
        case 'slam': {
          // takes out everyone within reach: worth it on a flag thief or any enemy close by
          const close = visibleEnemies.filter((e) => !e.id.startsWith('decoy-') && near(e) < SLAM_RADIUS - 1 && Math.abs(yOf(e) - yOf(p)) < 1.5);
          return close.length >= (s.mode === 'zombies' ? 2 : 1) || (!!thief && near(thief) < SLAM_RADIUS - 1);
        }
        case 'roar': {
          const close = visibleEnemies.filter((e) => !e.id.startsWith('decoy-') && near(e) < 5.2 && Math.abs(yOf(e) - yOf(p)) < 1.5);
          return (!!thief && near(thief) < 5.2) || close.length >= 2 || (close.length === 1 && (p.carrying || mateCarrierNear || s.mode === 'zombies'));
        }
        case 'buddy':
          return !p.carrying && ((closest < 6 && !onMyHalf(p)) || (distToEnemyCore < 14 && distToEnemyCore > 6));
        case 'tailwind':
          return (p.carrying && closest < 10) || mateCarrierNear || (!!thief && near(thief) < 14) || (m.role === 'attack' && distToEnemyCore < 24 && distToEnemyCore > 8);
        case 'lasso': {
          const cos = Math.cos((LASSO_CONE_DEG * Math.PI) / 180);
          const inFront = (e: Player) => {
            const d = near(e);
            return d > 0.5 && d < LASSO_RANGE - 0.5 && ((e.x - p.x) * p.fx + (e.z - p.z) * p.fz) / d > cos && Math.abs(yOf(e) - yOf(p)) < 1.5;
          };
          return (!!thief && inFront(thief)) || visibleEnemies.some((e) => !e.id.startsWith('decoy-') && inFront(e) && (e.carrying || s.mode === 'zombies' || onMyHalf(e)));
        }
        case 'stampede':
          return (!!thief && near(thief) < 9) || (p.carrying && closest < 8) || (m.role === 'attack' && distToEnemyCore < 16 && distToEnemyCore > 5) || (s.mode === 'zombies' && closest < 4);
        case 'flash':
        case 'shimmer':
        case 'grounded':
        case 'callhome':
        case 'dadjoke':
        case 'bearhug':
          return false; // the family is for people only (bots never play them)
        case 'glide':
          return !p.carrying && ((closest < 3 && s.mode !== 'zombies') || (m.role === 'attack' && distToEnemyCore > 16 && distToEnemyCore < 45) || (s.mode === 'zombies' && closest < 2));
        case 'leap':
          return !p.carrying && ((closest < 3 && s.mode !== 'zombies') || (m.role === 'attack' && distToEnemyCore > 22 && distToEnemyCore < 60) || (s.mode === 'zombies' && closest < 2));
        default:
          return false;
      }
    };
    const def = CLASSES[p.cls];
    if (s.time >= p.abReadyAt && roll < eager && situational(def.ability.key)) {
      inp.abN++;
      if (def.ability.key === 'glide') {
        const route = m.path.length ? m.path[Math.min(m.path.length - 1, 10)] : m.target;
        m.jetTo = route ? { x: route.x, z: route.z } : { x: enemyCore.x, z: enemyCore.z };
        if (s.mode === 'zombies') m.jetTo = { x: BASE_POS[p.team].x, z: BASE_POS[p.team].z };
      }
    }
    else if (def.ability2 && s.time >= p.ab2ReadyAt && rand(s) < eager && situational(def.ability2.key)) {
      inp.ab2N++;
      if (def.ability2.key === 'leap' || def.ability2.key === 'glide') {
        // fly toward wherever we're going (up to ~30 m along the route), or away from trouble
        const route = m.path.length ? m.path[Math.min(m.path.length - 1, 12)] : m.target;
        m.jetTo = route ? { x: route.x, z: route.z } : { x: enemyCore.x, z: enemyCore.z };
        if (s.mode === 'zombies') m.jetTo = { x: BASE_POS[p.team].x + (rand(s) - 0.5) * 6, z: BASE_POS[p.team].z + (rand(s) - 0.5) * 6 };
      }
    }
    return { ...inp };
  }
}

export const BOT_NAMES = ['Volt', 'Nova', 'Pixel', 'Rook', 'Echo', 'Blitz', 'Zara', 'Kilo', 'Juno', 'Orbit', 'Flux', 'Vega', 'Rune', 'Comet', 'Jinx', 'Sable', 'Onyx', 'Dash', 'Halo', 'Quill'];

export function botTeamFill(human: Team, perTeam: number) {
  // returns setups for the bots so each team has `perTeam` players including the human
  const out: { team: Team }[] = [];
  for (let i = 0; i < perTeam - 1; i++) out.push({ team: human });
  for (let i = 0; i < perTeam; i++) out.push({ team: other(human) });
  return out;
}
