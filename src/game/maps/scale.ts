// Grow (or shrink) a whole map on the ground plane: every position and footprint is scaled by
// `k`; heights stay as they are, so ramps get longer and gentler and decks get roomier.
import type { MapDef } from './types';

export function scaleMap(m: MapDef, k: number): MapDef {
  const p = <T extends { x: number; z: number }>(o: T): T => ({ ...o, x: o.x * k, z: o.z * k });
  const r = <T extends { x: number; z: number; hw: number; hd: number }>(o: T): T => ({ ...p(o), hw: o.hw * k, hd: o.hd * k });
  const c = <T extends { x: number; z: number; r: number }>(o: T): T => ({ ...p(o), r: o.r * k });
  const shape = <T extends object>(o: T): T => ('r' in o ? c(o as never) : r(o as never)) as T;
  return {
    ...m,
    halfW: m.halfW * k,
    halfD: m.halfD * k,
    base: { red: p(m.base.red), blue: p(m.base.blue) },
    walls: m.walls.map(r),
    islands: m.islands?.map(shape),
    bounds: m.bounds?.map(shape),
    lava: m.lava?.map(r),
    platforms: m.platforms.map(r),
    ramps: m.ramps.map(r),
    pillars: m.pillars.map(r),
    towers: m.towers.map(c),
    jumpPads: m.jumpPads.map((j) => ({ ...p(j), to: p(j.to), dur: j.dur * Math.sqrt(k) })),
    gates: m.gates.map((g) => { const s = r(g); return { ...s, hw: s.hw - 0.01, hd: s.hd - 0.01 }; }), // a hair smaller: still touch, never overlap
    warps: m.warps.map((w) => ({ ...w, a: p(w.a), b: p(w.b) })),
    powerups: m.powerups.map(p),
    coreSpots: m.coreSpots.map(p),
    turrets: m.turrets.map((t) => ({ ...p(t), exit: p(t.exit) })),
    lanes: m.lanes.map((z) => z * k),
    viewDist: m.viewDist ? m.viewDist * k : undefined,
  };
}
