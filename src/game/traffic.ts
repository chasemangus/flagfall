// Street traffic (Metro City): cars drive closed loops along the right-hand lane, keep their
// distance from the car ahead, and stop for anyone standing in their way. Simulated with the
// match so cars are solid for everyone (you can't walk through them); clients draw them from
// the route + distance the game sends.
import { DT } from './constants';
import type { MapDef } from './maps/types';
import type { Rect } from './types';

export interface CarState {
  /** Which loop it drives. */
  r: number;
  /** Distance along that loop (m). */
  d: number;
  v: number;
  vmax: number;
  /** Seconds it's been held up (lets it creep through a jammed junction). */
  wait?: number;
}
export interface Route {
  pts: { x: number; z: number }[];
  len: number[];
  total: number;
}

const LANE_OFF = 1.75; // lane centre from the road's centre line
const CORNER_R = 3.2;
export const CAR_LEN = 4.4;
export const CAR_W = 1.9;

/** A closed loop of road-centre corners -> a smooth right-hand-lane path. */
function lanePath(corners: [number, number][]): Route {
  const n = corners.length;
  const seg = corners.map((c, i) => {
    const d = corners[(i + 1) % n];
    const dx = d[0] - c[0];
    const dz = d[1] - c[1];
    const l = Math.hypot(dx, dz) || 1;
    const u = { x: dx / l, y: dz / l };
    // right of travel (y up): (-uz, ux)
    const ox = -u.y * LANE_OFF;
    const oz = u.x * LANE_OFF;
    return { a: { x: c[0] + ox, y: c[1] + oz }, b: { x: d[0] + ox, y: d[1] + oz }, u };
  });
  const add = (p: { x: number; y: number }, u: { x: number; y: number }, k: number) => ({ x: p.x + u.x * k, y: p.y + u.y * k });
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = seg[i];
    const nx = seg[(i + 1) % n];
    const a = add(s.a, s.u, CORNER_R);
    const b = add(s.b, s.u, -CORNER_R);
    pts.push({ x: a.x, z: a.y }, { x: b.x, z: b.y });
    const c = { x: (s.b.x + nx.a.x) / 2, y: (s.b.y + nx.a.y) / 2 };
    const p2 = add(nx.a, nx.u, CORNER_R);
    for (let k = 1; k < 6; k++) {
      const t = k / 6;
      pts.push({
        x: (1 - t) * (1 - t) * b.x + 2 * (1 - t) * t * c.x + t * t * p2.x,
        z: (1 - t) * (1 - t) * b.y + 2 * (1 - t) * t * c.y + t * t * p2.y,
      });
    }
  }
  const len = [0];
  for (let i = 1; i <= pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i % pts.length];
    len.push(len[i - 1] + Math.hypot(q.x - p.x, q.z - p.z));
  }
  return { pts, len, total: len[len.length - 1] };
}

const routeCache = new Map<string, Route[]>();
export function routesOf(def: MapDef): Route[] {
  let r = routeCache.get(def.id);
  if (!r) routeCache.set(def.id, (r = (def.traffic?.loops ?? []).map(lanePath)));
  return r;
}

/** The cars at the start of a match, spread evenly round their loops. */
export function makeTraffic(def: MapDef): CarState[] {
  const routes = routesOf(def);
  const cars: CarState[] = [];
  (def.traffic?.cars ?? []).forEach((n, r) => {
    for (let k = 0; k < n; k++) {
      const vmax = 7 + ((r * 3 + k * 5) % 7) * 0.45;
      cars.push({ r, d: (routes[r].total * k) / n, v: vmax, vmax });
    }
  });
  return cars;
}

/** Position and heading of a car `d` metres along its loop. */
export function carPose(route: Route, d: number) {
  d = ((d % route.total) + route.total) % route.total;
  let lo = 0;
  let hi = route.len.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (route.len[mid] <= d) lo = mid;
    else hi = mid;
  }
  const a = route.pts[lo];
  const b = route.pts[(lo + 1) % route.pts.length];
  const seg = route.len[lo + 1] - route.len[lo] || 1;
  const k = (d - route.len[lo]) / seg;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  return { x: a.x + dx * k, z: a.z + dz * k, dx: dx / l, dz: dz / l };
}

/** One tick: brake for any car in the way (same lane or crossing at a junction) and for anyone
 *  standing in the lane ahead. At a junction the car already in the other's path waits; if both
 *  are in each other's way the lower-numbered one goes first, and a car that has waited a few
 *  seconds edges on through crossing traffic so nothing jams for good. */
export function stepTraffic(def: MapDef, cars: CarState[], people: { x: number; z: number }[]) {
  const routes = routesOf(def);
  const pose = cars.map((c) => carPose(routes[c.r], c.d));
  /** Is car j in car i's path (ahead, within the lane width), and how far ahead? */
  const inPath = (i: number, j: number) => {
    const p = pose[i];
    const q = pose[j];
    // where the other car is now and where it'll be in a moment (catches cars pulling across)
    let best = -1;
    for (const t of [0, 0.5, 1]) {
      const qx = q.x + q.dx * cars[j].v * t;
      const qz = q.z + q.dz * cars[j].v * t;
      const dx = qx - p.x;
      const dz = qz - p.z;
      const ahead = dx * p.dx + dz * p.dz;
      if (ahead < 0.3 || ahead > 10) continue;
      // how wide the other car looks across our path depends on how it's turned
      const across = Math.abs(dx * p.dz - dz * p.dx);
      const cross = Math.abs(q.dx * p.dz - q.dz * p.dx); // 0 = same / opposite way, 1 = crossing
      const halfW = CAR_W / 2 + (CAR_W / 2) * (1 - cross) + (CAR_LEN / 2) * cross;
      if (across < halfW + 0.5 && (best < 0 || ahead < best)) best = ahead;
    }
    return best;
  };
  cars.forEach((c, i) => {
    const p = pose[i];
    let want = c.vmax;
    c.wait ??= 0;
    for (let j = 0; j < cars.length; j++) {
      if (j === i) continue;
      const ahead = inPath(i, j);
      if (ahead < 0) continue;
      const q = pose[j];
      const sameWay = q.dx * p.dx + q.dz * p.dz > 0.5;
      if (!sameWay && ahead > 4.5) {
        // crossing or oncoming, not yet close: who has right of way?
        const theyWaitForUs = inPath(j, i) >= 0;
        if (theyWaitForUs && j > i && cars[j].v > 0.5) continue; // both on course to meet: the lower number goes
        if (c.wait > 4 && cars[j].v > 0.5) continue; // waited long enough and they're moving: creep on
      }
      want = Math.min(want, Math.max(0, (ahead - 6.2) * 2));
    }
    for (const o of people) {
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      const ahead = dx * p.dx + dz * p.dz;
      const side = Math.abs(dx * p.dz - dz * p.dx);
      if (ahead > -1 && ahead < 9 && side < 1.9) want = Math.min(want, Math.max(0, (ahead - 3.2) * 1.6));
    }
    c.wait = want < 0.5 ? c.wait + DT : 0;
    const route = routes[c.r];
    c.v += Math.max(-16 * DT, Math.min(5 * DT, want - c.v));
    c.d = (c.d + c.v * DT) % route.total;
  });
}

/** Each car's footprint as a box you bump into (the box round the turned car). */
export function carRects(def: MapDef, cars: CarState[]): (Rect & { level: 0 })[] {
  const routes = routesOf(def);
  return cars.map((c) => {
    const p = carPose(routes[c.r], c.d);
    const ax = Math.abs(p.dx);
    const az = Math.abs(p.dz);
    return { x: p.x, z: p.z, hw: (ax * CAR_LEN + az * CAR_W) / 2, hd: (az * CAR_LEN + ax * CAR_W) / 2, level: 0 };
  });
}
