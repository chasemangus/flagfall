// Run: npx tsx tests/maps.test.ts
// Checks every map in the registry: fair (point-symmetric) layout, nothing overlapping, ramps
// that start and end on real decks, clear spawns, everything reachable by bots from both bases,
// every ramp walkable, and a bot match that plays out with captures.
import assert from 'node:assert/strict';
import { METRO_LAWNS, METRO_ROADS, METRO_TREES } from '../src/game/maps/metro';
import { BotBrain, findPath } from '../src/game/bots';
import {
  BASE_POS,
  BASE_RADIUS,
  CORE_SPOTS,
  DT,
  HALF_D,
  HALF_W,
  JUMP_PADS,
  padLaunches,
  LASER_GATES,
  LAVA,
  ISLANDS,
  MAX_PER_TEAM,
  PILLARS,
  PLATFORMS,
  POWERUP_SPAWNS,
  RAMPS,
  TOWERS,
  TURRETS,
  UPPER_Y,
  TOP_Y,
  WALLS,
  WARPS,
  useMap,
} from '../src/game/constants';
import { columnHeight, heightAt, inBounds, inRect, onGround, onPlatform, onUpper, platLevel, rampHigh } from '../src/game/levels';
import { MAPS, MAP_IDS } from '../src/game/maps';
import { rampLanding } from '../src/game/maps/clearance';
import { createGame, emptyInput, setInput, spawnPoint, step, toView, yOf } from '../src/game/sim';
import type { GameView, Level, Rect } from '../src/game/types';
import { MatchRunner } from '../server/match';
import { NetClientCore } from '../src/client/netCore';
import { LocalDriver } from '../src/client/localDriver';
import { MAP_ID } from '../src/game/constants';

let failures = 0;
let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}\n      ${(e as Error).message}`);
  }
}
const grow = (r: Rect, m: number): Rect => ({ x: r.x, z: r.z, hw: r.hw + m, hd: r.hd + m });
const overlaps = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.z - b.z) < a.hd + b.hd;
const circleHitsRect = (c: { x: number; z: number; r: number }, r: Rect) => {
  const dx = Math.max(Math.abs(c.x - r.x) - r.hw, 0);
  const dz = Math.max(Math.abs(c.z - r.z) - r.hd, 0);
  return dx * dx + dz * dz < c.r * c.r;
};
const groundRamps = () => RAMPS.filter((r) => (r.level ?? 0) === 0);
/** Is a ground spot clear of every solid thing (with a margin)? */
function groundClear(x: number, z: number, m: number) {
  if (Math.abs(x) > HALF_W - m || Math.abs(z) > HALF_D - m) return false;
  if (!onGround(x, z, m)) return false; // floating islands: must be solid ground, away from the edge
  for (const w of [...WALLS, ...PILLARS, ...LAVA, ...groundRamps(), ...LASER_GATES]) if (inRect(x, z, grow(w, m))) return false;
  for (const t of TOWERS) if (Math.hypot(x - t.x, z - t.z) < t.r + m) return false;
  return true;
}
/** Has a 180°-rotated twin in the list (for fairness). */
let MIRROR = false; // the current map pairs its halves across x = 0 instead of by 180° rotation
function hasTwin<T extends { x: number; z: number }>(list: T[], item: T, same: (a: T, b: T) => boolean = () => true) {
  // (a mirrored map's pieces may also pair by rotation, e.g. Metro City's corner bases)
  return list.some((o) => Math.abs(o.x + item.x) < 1e-6 && (Math.abs(o.z + item.z) < 1e-6 || (MIRROR && Math.abs(o.z - item.z) < 1e-6)) && same(item, o));
}

console.log(`FLAGFALL map tests (${MAP_IDS.length} maps)`);
for (const id of MAP_IDS) {
  const def = useMap(id);
  MIRROR = def.symmetry === 'mirror';
  console.log(`\n${def.name} (${def.size}, ${def.halfW * 2} × ${def.halfD * 2} m)`);

  test('fair: every piece has a twin rotated 180° about the centre', () => {
    assert.ok(Math.abs(BASE_POS.red.x + BASE_POS.blue.x) < 1e-6 && (Math.abs(BASE_POS.red.z + BASE_POS.blue.z) < 1e-6 || (MIRROR && Math.abs(BASE_POS.red.z - BASE_POS.blue.z) < 1e-6)), 'bases');
    const sz = (a: Rect, b: Rect) => Math.abs(a.hw - b.hw) < 1e-6 && Math.abs(a.hd - b.hd) < 1e-6;
    for (const w of WALLS) assert.ok(hasTwin(WALLS, w, sz), `wall at ${w.x},${w.z}`);
    for (const w of LAVA) assert.ok(hasTwin(LAVA, w, sz), `lava at ${w.x},${w.z}`);
    for (const p of PILLARS) assert.ok(hasTwin(PILLARS, p, sz), `pillar at ${p.x},${p.z}`);
    for (const p of PLATFORMS) assert.ok(hasTwin(PLATFORMS, p, (a, b) => sz(a, b) && platLevel(a) === platLevel(b)), `deck at ${p.x},${p.z}`);
    for (const r of RAMPS) assert.ok(hasTwin(RAMPS, r, (a, b) => sz(a, b) && a.axis === b.axis && (MIRROR && a.axis === 'z' ? a.dir === b.dir : a.dir === -b.dir) && (a.level ?? 0) === (b.level ?? 0)), `ramp at ${r.x},${r.z}`);
    for (const t of TOWERS) assert.ok(hasTwin(TOWERS, t, (a, b) => a.r === b.r), `tower at ${t.x},${t.z}`);
    for (const j of JUMP_PADS) assert.ok(hasTwin(JUMP_PADS, j, (a, b) => a.to.x === -b.to.x && (MIRROR ? a.to.z === b.to.z : a.to.z === -b.to.z) && a.to.level === b.to.level), `jump pad ${j.id}`);
    for (const g of LASER_GATES) assert.ok(hasTwin(LASER_GATES, g, sz), `gate ${g.id}`);
    // (anything on the centre line x = 0 is the same distance from both bases, so it needs no twin)
    for (const p of POWERUP_SPAWNS) assert.ok(p.x === 0 || hasTwin(POWERUP_SPAWNS, p, (a, b) => a.kind === b.kind && a.level === b.level), `power-up at ${p.x},${p.z}`);
    for (const t of TURRETS) assert.ok(hasTwin(TURRETS, t), `turret ${t.id}`);
    for (const w of WARPS) assert.ok(WARPS.some((o) => Math.abs(o.a.x + w.a.x) < 1e-6 && Math.abs(o.a.z + w.a.z) < 1e-6 && Math.abs(o.b.x + w.b.x) < 1e-6 && Math.abs(o.b.z + w.b.z) < 1e-6), `warp ${w.id}`);
  });

  if (ISLANDS.length)
    test('islands: fair, inside the arena, and everything on the ground floor stands on one', () => {
      for (const i of ISLANDS) {
        const isC = 'r' in i;
        assert.ok(
          ISLANDS.some((o) => Math.abs(o.x + i.x) < 1e-6 && Math.abs(o.z + i.z) < 1e-6 && ('r' in o) === isC && (isC ? (o as { r: number }).r === (i as { r: number }).r : (o as Rect).hw === (i as Rect).hw && (o as Rect).hd === (i as Rect).hd)),
          `island at ${i.x},${i.z} has a twin`,
        );
        const ex = isC ? (i as { r: number }).r : (i as Rect).hw;
        const ez = isC ? (i as { r: number }).r : (i as Rect).hd;
        assert.ok(Math.abs(i.x) + ex <= HALF_W && Math.abs(i.z) + ez <= HALF_D, `island at ${i.x},${i.z} inside the arena`);
      }
      const corners = (r: Rect) => [[r.x - r.hw, r.z - r.hd], [r.x + r.hw, r.z - r.hd], [r.x - r.hw, r.z + r.hd], [r.x + r.hw, r.z + r.hd], [r.x, r.z]];
      for (const w of [...WALLS, ...PILLARS, ...LASER_GATES]) for (const [x, z] of corners(w)) assert.ok(onGround(x, z), `cover at ${w.x},${w.z} hangs over the void`);
      for (const t of TOWERS) assert.ok(onGround(t.x, t.z, t.r), `tower at ${t.x},${t.z} hangs over the void`);
      for (const r of RAMPS.filter((q) => (q.level ?? 0) === 0)) {
        const lx = r.axis === 'x' ? r.x + r.dir * (r.hw + 2.5) : r.x;
        const lz = r.axis === 'z' ? r.z + r.dir * (r.hd + 2.5) : r.z;
        assert.ok(onGround(lx, lz, 1), `ramp at ${r.x},${r.z} starts over the void`);
      }
      for (const j of JUMP_PADS) {
        // the 2 m run-up before a pad must be on the island too
        const d = Math.hypot(j.to.x - j.x, j.to.z - j.z) || 1;
        assert.ok(onGround(j.x - ((j.to.x - j.x) / d) * 2.1, j.z - ((j.to.z - j.z) / d) * 2.1, 0.7), `pad ${j.id} run-up over the void`);
      }
    });

  test('inside the arena; bases are open ground on opposite halves', () => {
    const all: Rect[] = [...WALLS, ...PILLARS, ...PLATFORMS, ...RAMPS, ...LASER_GATES];
    for (const r of all) assert.ok(Math.abs(r.x) + r.hw <= HALF_W + 1e-6 && Math.abs(r.z) + r.hd <= HALF_D + 1e-6, `piece at ${r.x},${r.z} sticks out of the arena`);
    for (const t of ['red', 'blue'] as const) {
      const b = BASE_POS[t];
      assert.ok(t === 'red' ? b.x < -20 : b.x > 20, `${t} base on its own half`);
      for (const [dx, dz] of [[0, 0], [BASE_RADIUS * 0.6, 0], [-BASE_RADIUS * 0.6, 0], [0, BASE_RADIUS * 0.6], [0, -BASE_RADIUS * 0.6]])
        assert.ok(groundClear(b.x + dx, b.z + dz, 0.6), `${t} base pad blocked near ${b.x + dx},${b.z + dz}`);
    }
  });

  test('spawns: up to 8 per team land on clear ground', () => {
    for (const t of ['red', 'blue'] as const)
      for (const n of [1, 4, MAX_PER_TEAM])
        for (let i = 0; i < n; i++) {
          const sp = spawnPoint(t, i, n);
          assert.ok(groundClear(sp.x, sp.z, 0.6), `${t} spawn ${i + 1}/${n} at ${sp.x.toFixed(1)},${sp.z.toFixed(1)} is blocked`);
        }
  });

  test('ramps: ground ramps sit on clear ground; upper ramps start on a deck; every ramp reaches the deck above', () => {
    for (const r of RAMPS) {
      const low = (r.level ?? 0) as Level;
      const where = `ramp at ${r.x},${r.z}`;
      if (low === 0) {
        for (const w of [...WALLS, ...PILLARS, ...LAVA, ...LASER_GATES]) assert.ok(!overlaps(r, w), `${where} overlaps ground cover at ${w.x},${w.z}`);
        for (const t of TOWERS) assert.ok(!circleHitsRect(t, r), `${where} overlaps a tower`);
        // its open low end must be walkable ground
        const lx = r.axis === 'x' ? r.x + r.dir * (r.hw + 1.2) : r.x;
        const lz = r.axis === 'z' ? r.z + r.dir * (r.hd + 1.2) : r.z;
        assert.ok(groundClear(lx, lz, 0.4), `${where}: the way in at its low end is blocked`);
      } else {
        const lx = r.axis === 'x' ? r.x + r.dir * (r.hw + 1) : r.x;
        const lz = r.axis === 'z' ? r.z + r.dir * (r.hd + 1) : r.z;
        assert.ok(onPlatform(lx, lz, low), `${where} starts on a floor-${low} deck`);
      }
      const tx = r.axis === 'x' ? r.x - r.dir * (r.hw - 0.25) : r.x;
      const tz = r.axis === 'z' ? r.z - r.dir * (r.hd - 0.25) : r.z;
      assert.ok(onPlatform(tx, tz, (low + 1) as Level), `${where} reaches a floor-${low + 1} deck`);
    }
    for (const r of groundRamps()) for (const o of groundRamps()) if (r !== o) assert.ok(!overlaps(r, o), `ramps at ${r.x},${r.z} and ${o.x},${o.z} overlap`);
  });

  if (id === 'metro')
    test('Metro City: flags never spawn on or near a street', () => {
      for (const c of CORE_SPOTS.red.concat(CORE_SPOTS.blue))
        for (const r of METRO_ROADS)
          assert.ok(!(Math.abs(c.x - r.x) <= r.hw + 3.5 && Math.abs(c.z - r.z) <= r.hd + 3.5), `flag spot "${c.name}" at ${c.x},${c.z} is by a street`);
    });

  if (def.zombieBase)
    test('Zombie Survival base: open ground, clear of jump pads, used only in zombies', () => {
      const zb = def.zombieBase!;
      assert.ok(groundClear(zb.x, zb.z, 3), `zombie base at ${zb.x},${zb.z} is blocked`);
      for (const p of JUMP_PADS) assert.ok(Math.hypot(zb.x - p.x, zb.z - p.z) > 5, `zombie base too close to jump pad ${p.id}`);
      for (const w of def.zombieCover ?? []) {
        for (const p of JUMP_PADS) assert.ok(!inRect(p.x, p.z, grow(w, 2)), `fort wall at ${w.x},${w.z} on jump pad ${p.id}`);
        for (const o of [...WALLS, ...PILLARS]) assert.ok(!overlaps(grow(w, 1), o), `fort wall at ${w.x},${w.z} hits scenery at ${o.x},${o.z}`);
      }
      useMap(id, 'zombies');
      assert.deepEqual(BASE_POS.red, zb);
      for (const n of [1, 2, 4, 6, 8])
        for (let i = 0; i < n; i++) {
          const sp = spawnPoint('red', i, n);
          assert.ok(groundClear(sp.x, sp.z, 0.6), `squad spawn ${i + 1}/${n} at ${sp.x.toFixed(1)},${sp.z.toFixed(1)} is blocked`);
        }
      useMap(id, 'ctf');
      assert.notDeepEqual(BASE_POS.red, zb);
    });

  if (id === 'metro')
    test('Metro City: every tree stands on a lawn', () => {
      for (const t of METRO_TREES)
        assert.ok(METRO_LAWNS.some((l) => Math.abs(t.x - l.x) <= l.hw - t.r && Math.abs(t.z - l.z) <= l.hd - t.r), `tree at ${t.x},${t.z} is off the grass`);
    });

  test('columns hold up a walkway and never poke through one', () => {
    for (const pl of PILLARS) {
      if (pl.building) continue; // a solid city building, not a column
      const top = (pl.top ?? 1) as 1 | 2;
      assert.ok(onUpper(pl.x, pl.z, top) || (top === 2 && onUpper(pl.x, pl.z, 1)), `column at ${pl.x},${pl.z} holds nothing up`);
      for (let lvl = 1; lvl < top; lvl++)
        for (const [dx, dz] of [[0, 0], [pl.hw, pl.hd], [-pl.hw, -pl.hd], [pl.hw, -pl.hd], [-pl.hw, pl.hd]])
          assert.ok(!onUpper(pl.x + dx, pl.z + dz, lvl as 1), `column at ${pl.x},${pl.z} pokes through floor ${lvl}`);
      const h = columnHeight(pl);
      for (const lvl of [1, 2] as const) if (onUpper(pl.x, pl.z, lvl)) assert.ok(h <= heightAt(pl.x, pl.z, lvl) + 1e-6, `column at ${pl.x},${pl.z} too tall`);
    }
  });

  test('features: pads, warps, gates, towers, power-ups and core spots are clear and usable', () => {
    for (const j of padLaunches()) {
      if (j.level) assert.ok(onPlatform(j.x, j.z, j.level) && onPlatform(j.x + 1.1, j.z + 1.1, j.level) && onPlatform(j.x - 1.1, j.z - 1.1, j.level), `deck pad ${j.id} off its deck`);
      else assert.ok(groundClear(j.x, j.z, 1.1), `jump pad ${j.id} blocked`);
      for (const r of groundRamps()) assert.ok(!inRect(j.x, j.z, grow(r, 1.6)), `jump pad ${j.id} too close to a ramp`);
      if (j.to.level === 0) assert.ok(groundClear(j.to.x, j.to.z, 0.7), `pad ${j.id} lands in something`);
      else assert.ok(onPlatform(j.to.x, j.to.z, j.to.level), `pad ${j.id} lands off its deck`);
    }
    for (const w of WARPS) for (const e of [w.a, w.b]) assert.ok(groundClear(e.x, e.z, 1), `warp ${w.id} end at ${e.x},${e.z} blocked`);
    for (const t of TOWERS) for (const w of [...WALLS, ...PILLARS]) assert.ok(!circleHitsRect({ ...t, r: t.r + 0.8 }, w), `tower at ${t.x},${t.z} jammed against ${w.x},${w.z}`);
    for (const g of LASER_GATES) for (const w of [...WALLS, ...PILLARS]) assert.ok(!overlaps(g, w), `gate ${g.id} overlaps cover`);
    for (const p of POWERUP_SPAWNS) {
      if (p.level === 0) assert.ok(groundClear(p.x, p.z, 0.7), `power-up at ${p.x},${p.z} blocked`);
      else assert.ok(onPlatform(p.x, p.z, p.level), `power-up at ${p.x},${p.z} not on a floor-${p.level} deck`);
    }
    for (const team of ['red', 'blue'] as const) {
      assert.ok(CORE_SPOTS[team].length >= 5, `${team} has at least 5 core spots`);
      for (const c of CORE_SPOTS[team]) {
        assert.ok(team === 'red' ? c.x < -6 : c.x > 6, `${team} core spot "${c.name}" on its own half`);
        if (c.level === 0) assert.ok(groundClear(c.x, c.z, 1.2), `${team} core spot "${c.name}" blocked`);
        else assert.ok(onPlatform(c.x, c.z, c.level), `${team} core spot "${c.name}" not on a deck`);
        for (const j of JUMP_PADS) assert.ok(Math.hypot(c.x - j.x, c.z - j.z) > 2.5 || c.level !== 0, `core spot "${c.name}" on a pad`);
      }
    }
    for (const t of TURRETS) assert.ok(onPlatform(t.x, t.z, 1) && onPlatform(t.exit.x, t.exit.z, 1), `turret ${t.id} seat/exit on a deck`);
  });

  test('bots can reach every deck, power-up, core spot, pad landing and turret from both bases', () => {
    const targets: { x: number; z: number; level: Level; what: string }[] = [
      ...POWERUP_SPAWNS.map((p) => ({ ...p, what: `power-up at ${p.x},${p.z}` })),
      ...PLATFORMS.map((p) => ({ x: p.x, z: p.z, level: platLevel(p), what: `deck at ${p.x},${p.z}` })).filter((t) => onPlatform(t.x, t.z, t.level)),
      ...JUMP_PADS.map((j) => ({ ...j.to, what: `pad ${j.id} landing` })),
      ...TURRETS.map((t) => ({ x: t.exit.x, z: t.exit.z, level: 1 as Level, what: `turret ${t.id}` })),
      ...(['red', 'blue'] as const).flatMap((team) => CORE_SPOTS[team].map((c) => ({ ...c, what: `${team} core spot "${c.name}"` }))),
      { ...BASE_POS.red, level: 0, what: 'red base' },
      { ...BASE_POS.blue, level: 0, what: 'blue base' },
    ];
    for (const team of ['red', 'blue'] as const) {
      const from = { x: BASE_POS[team].x, z: BASE_POS[team].z, level: 0 as Level };
      for (const t of targets) {
        const path = findPath(from, { x: t.x, z: t.z, level: t.level }, { exhaustive: true });
        const end = path[path.length - 1];
        assert.ok(end && end.level === t.level && Math.hypot(end.x - t.x, end.z - t.z) < 1.6, `${team} base cannot reach ${t.what}`);
      }
    }
  });

  test('every ramp can be walked up to the top and back down', () => {
    for (const r of RAMPS) {
      const s = createGame([
        { id: 'r', name: 'R', team: 'red', cls: 'engineer' },
        { id: 'b', name: 'B', team: 'blue', cls: 'engineer' },
      ], 1, { map: id });
      for (let i = 0; i < 120; i++) step(s); // past the countdown
      const p = s.players.r;
      const low = (r.level ?? 0) as Level;
      const ax = r.axis === 'x';
      const lowE = (ax ? r.x : r.z) + r.dir * (ax ? r.hw : r.hd);
      Object.assign(p, { x: ax ? lowE + r.dir * 1.5 : r.x, z: ax ? r.z : lowE + r.dir * 1.5, level: low, invulnUntil: 1e9 });
      let seq = 0;
      const push = (mx: number, mz: number, secs: number) => {
        for (let i = 0; i < secs / DT; i++) {
          setInput(s, 'r', { ...emptyInput(), mx, mz, seq: ++seq });
          setInput(s, 'b', { ...emptyInput(), seq });
          step(s);
        }
      };
      const len = (ax ? r.hw : r.hd) * 2;
      const t = (len + 2.5) / 8.8; // engineer speed
      push(ax ? -r.dir : 0, ax ? 0 : -r.dir, t);
      const where = `ramp at ${r.x},${r.z}`;
      assert.equal(p.level, low + 1, `${where}: climbed to floor ${low + 1}`);
      assert.ok(Math.abs(yOf(p) - (low ? TOP_Y : UPPER_Y)) < 1e-6, `${where}: reached the deck at the top`);
      push(ax ? r.dir : 0, ax ? 0 : r.dir, t);
      assert.equal(p.level, low, `${where}: walked back down`);
    }
  });

  test('nothing stands in front of a ramp (walls, gates, towers keep the landing clear)', () => {
    for (const r of RAMPS.filter((q) => (q.level ?? 0) === 0)) {
      const z = rampLanding(r);
      const hit = (b: { x: number; z: number; hw: number; hd: number }) => Math.abs(b.x - z.x) < b.hw + z.hw - 0.01 && Math.abs(b.z - z.z) < b.hd + z.hd - 0.01;
      for (const w of WALLS) assert.ok(!hit(w), `wall at ${w.x},${w.z} blocks the ramp at ${r.x},${r.z}`);
      for (const g of LASER_GATES) assert.ok(!hit(g), `gate ${g.id} blocks the ramp at ${r.x},${r.z}`);
      for (const t of TOWERS) assert.ok(!hit({ x: t.x, z: t.z, hw: t.r, hd: t.r }), `tower at ${t.x},${t.z} blocks the ramp at ${r.x},${r.z}`);
    }
  });

  test('a bot match plays out with steals and captures', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    let steals = 0;
    let caps = 0;
    let falls = 0;
    // Defence-heavy maps can have the odd 0-0 match, so a second seed gets a go if the first had no capture.
    for (const seed of [3, 4]) {
      const s = createGame(ids.map((pid, i) => ({ id: pid, name: pid, team: i < 3 ? 'red' : 'blue', cls: (['scout', 'engineer', 'guardian', 'shadow'] as const)[i % 4] })), seed, { map: id });
      const brain = new BotBrain(0.7);
      ids.forEach((pid) => brain.register(s, pid));
      while (s.phase !== 'ended' && s.time < 400) {
        ids.forEach((pid) => setInput(s, pid, brain.think(s, pid)));
        for (const e of step(s)) {
          if (e.t === 'steal') steals++;
          if (e.t === 'capture') caps++;
          if (e.t === 'fell') falls++;
        }
      }
      console.log(`      (3v3 bots, seed ${seed}: ${s.time.toFixed(0)} s, ${s.scores.red}-${s.scores.blue}, ${steals} steals, ${caps} captures${ISLANDS.length ? `, ${falls} falls` : ''})`);
      if (caps > 0) break;
    }
    assert.equal(falls, 0, 'bots never walk off an island');
    assert.ok(steals >= 3, 'cores get stolen');
    assert.ok(caps >= 1, 'someone captures');
  });
}

// ---------------------------------------------------------------- online: several maps in one server
{
  const setups = [
    { id: 'a', name: 'A', team: 'red' as const, cls: 'scout' as const },
    { id: 'b', name: 'B', team: 'blue' as const, cls: 'guardian' as const },
  ];
  const drive = (r: MatchRunner, t: number) => {
    // wander in a figure so players hit map-specific walls/ramps
    const a = t * 0.013;
    r.handleInput('a', { mx: Math.cos(a), mz: Math.sin(a * 1.7), tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: t }, t * 34);
    r.handleInput('b', { mx: -Math.cos(a * 0.8), mz: Math.cos(a), tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: t }, t * 34);
  };
  const trace = (r: MatchRunner) => ['a', 'b'].map((id) => `${r.state.players[id].x.toFixed(4)},${r.state.players[id].z.toFixed(4)},${r.state.players[id].level}`).join('|');
  const quiet = { sendTeam() {} };
  test('server: matches on different maps can tick side by side', () => {
    const solo = new MatchRunner(setups, quiet, () => undefined, { seed: 7, map: 'volcano' });
    const soloTrace: string[] = [];
    for (let t = 0; t < 900; t++) {
      drive(solo, t);
      solo.tick();
      soloTrace.push(trace(solo));
    }
    const a = new MatchRunner(setups, quiet, () => undefined, { seed: 7, map: 'volcano' });
    const b = new MatchRunner(setups, quiet, () => undefined, { seed: 7, map: 'jungle' });
    let diverged = false;
    for (let t = 0; t < 900; t++) {
      drive(a, t);
      drive(b, t);
      b.tick();
      a.tick();
      assert.equal(trace(a), soloTrace[t], `volcano match matches its solo run at tick ${t}`);
      if (trace(b) !== soloTrace[t]) diverged = true;
    }
    assert.equal(a.state.mapId, 'volcano');
    assert.equal(b.state.mapId, 'jungle');
    assert.ok(diverged, 'the jungle match really is a different layout');
  });
  test('server: snapshots carry the map and the client follows it', () => {
    let last: GameView | null = null;
    const r = new MatchRunner(setups, { sendTeam: (team, v) => team === 'red' && (last = v) }, () => undefined, { seed: 3, map: 'glacier' });
    useMap('neon');
    for (let t = 0; t < 12; t++) r.tick();
    assert.ok(last, 'got a snapshot');
    assert.equal((last as unknown as GameView).mapId, 'glacier');
    useMap('desert');
    const core = new NetClientCore('a', 'red', () => undefined);
    core.receive(last as unknown as GameView, 1000);
    assert.equal(MAP_ID, 'glacier', 'client switched its map data');
  });
}

// ---------------------------------------------------------------- falling off floating islands
{
  const two = () => {
    const s = createGame(
      [
        { id: 'r', name: 'R', team: 'red', cls: 'scout' },
        { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
      ],
      1,
      { map: 'sky', coreSpawn: 'base' },
    );
    for (let i = 0; i < 120; i++) step(s); // past the countdown
    return s;
  };
  let seq = 0;
  const walk = (s: ReturnType<typeof two>, mx: number, mz: number, secs: number) => {
    const ev: string[] = [];
    for (let i = 0; i < secs / DT; i++) {
      setInput(s, 'r', { ...emptyInput(), mx, mz, seq: ++seq });
      setInput(s, 'b', { ...emptyInput(), seq });
      for (const e of step(s)) ev.push(e.t);
    }
    return ev;
  };
  test('sky: walking off an island edge drops you into the void, then you respawn at base', () => {
    const s = two();
    const p = s.players.r;
    Object.assign(p, { x: -122, z: 17, level: 0, invulnUntil: 0 }); // near the south edge of the base island
    const ev = walk(s, 0, 1, 1);
    assert.ok(ev.includes('fell'), 'fell');
    assert.equal(p.alive, false);
    const v = toView(s, 'red');
    walk(s, 0, 0, 0.5);
    const v2 = toView(s, 'red');
    const me = (vv: typeof v) => vv.players.find((q) => q.id === 'r')!;
    assert.ok(me(v2).y < me(v).y && me(v2).y < -1, `tumbles downward in the view (y ${me(v2).y})`);
    walk(s, 0, 0, 3);
    assert.equal(p.alive, true, 'respawned');
    assert.ok(Math.hypot(p.x - BASE_POS.red.x, p.z - BASE_POS.red.z) < 5, 'back at base');
    assert.ok(onGround(p.x, p.z), 'on solid ground');
  });
  test('sky: a carried core flies straight back to its spot when the carrier falls', () => {
    const s = two();
    const p = s.players.r;
    const core = s.cores.blue;
    Object.assign(p, { x: core.x, z: core.z, level: 0 });
    walk(s, 0, 0, 0.2);
    assert.equal(p.carrying, 'blue', 'picked it up');
    Object.assign(p, { x: 122, z: -18 }); // edge of the blue base island
    const ev = walk(s, 0, -1, 1);
    assert.ok(ev.includes('fell') && ev.includes('autoReturn'));
    assert.equal(core.state, 'home');
    assert.equal(p.carrying, null);
  });
  test('sky: railings keep you on a sky bridge over the void', () => {
    const s = two();
    const p = s.players.r;
    Object.assign(p, { x: -60, z: -10, level: 1 }); // middle of a long bridge
    const ev = walk(s, 0, 1, 2);
    assert.ok(!ev.includes('fell'), 'did not fall');
    assert.equal(p.level, 1);
    assert.ok(p.alive);
  });
  test('sky: jump-pad flights cross the void safely and land on the far island', () => {
    const s = two();
    const p = s.players.r;
    const pad = JUMP_PADS.find((j) => j.x === -54 && j.z === -60)!; // outer island → neutral island
    Object.assign(p, { x: pad.x + 2.5, z: pad.z, level: 0 });
    const ev = walk(s, -1, 0, 0.4);
    assert.ok(ev.includes('launch'), 'launched');
    const ev2 = walk(s, 0, 0, pad.dur + 0.3);
    assert.ok(!ev2.includes('fell'), 'no fall mid-flight');
    assert.ok(p.alive && !p.flight && Math.hypot(p.x - pad.to.x, p.z - pad.to.z) < 1, 'landed');
  });
  test('maps without islands never make you fall at the edge', () => {
    const s = createGame([
      { id: 'r', name: 'R', team: 'red', cls: 'scout' },
      { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
    ], 1, { map: 'volcano' });
    for (let i = 0; i < 120; i++) step(s);
    Object.assign(s.players.r, { x: -40, z: 30 });
    const ev = walk(s as ReturnType<typeof two>, 0, 1, 2);
    assert.ok(!ev.includes('fell'));
  });
}

// ---------------------------------------------------------------- shaped arenas
for (const id of MAP_IDS.filter((m) => MAPS[m].bounds)) {
  test(`${id}: cliffs wall in the shaped arena — no running or shooting through them`, () => {
    const s = createGame(
      [
        { id: 'r', name: 'R', team: 'red', cls: 'scout' },
        { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
      ],
      1,
      { map: id },
    );
    for (let i = 0; i < 120; i++) step(s);
    const r = s.players.r;
    // run hard toward each corner of the old rectangle (now cliffs) from the middle
    for (const [mx, mz] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
      [0, 1],
      [0, -1],
    ]) {
      Object.assign(r, { x: 0, z: mz ? 6 * mz : 0, level: 0, alive: true });
      for (let i = 0; i < 300; i++) {
        setInput(s, 'r', { ...emptyInput(), mx: mx * Math.SQRT1_2 * (mz ? 1 : Math.SQRT2), mz: mz * Math.SQRT1_2, seq: 10000 + i });
        setInput(s, 'b', { ...emptyInput(), seq: 10000 + i });
        step(s);
        if (r.level !== 0 || !r.alive) break;
        assert.ok(inBounds(r.x, r.z, -0.05), `left the arena at ${r.x.toFixed(1)},${r.z.toFixed(1)}`);
      }
    }
    // a shot fired at the cliffs dies there
    Object.assign(r, { x: 0, z: 0, level: 0 });
    s.bolts.push({ id: 999, team: 'red', owner: 'r', turret: null, weapon: 'pulse', x: HALF_W * 0.6, y: 1, z: HALF_D * 0.6, vx: 20, vy: 0, vz: 20, expiresAt: s.time + 5 });
    let gone = false;
    for (let i = 0; i < 90 && !gone; i++) {
      step(s);
      gone = !s.bolts.some((b) => b.id === 999);
    }
    assert.ok(gone, 'the cliff stopped the shot');
  });
}

// ---------------------------------------------------------------- lava burns
test('volcano: walking into the lava burns you; a carried flag flies home; you respawn at base', () => {
  const s = createGame(
    [
      { id: 'r', name: 'R', team: 'red', cls: 'scout' },
      { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
    ],
    1,
    { map: 'volcano', coreSpawn: 'base' },
  );
  for (let i = 0; i < 120; i++) step(s);
  assert.equal(s.phase, 'playing');
  const pool = LAVA.find((l) => l.x > 10)!; // a side pool on blue's half
  const r = s.players.r;
  Object.assign(r, { x: pool.x - pool.hw - 1.5, z: pool.z, level: 0, carrying: 'blue' });
  s.cores.blue.state = 'carried';
  s.cores.blue.carrier = 'r';
  let burned = false;
  let lavaFlag = false;
  for (let i = 0; i < 60 && !burned; i++) {
    setInput(s, 'r', { ...emptyInput(), mx: 1, mz: 0, seq: 1000 + i });
    setInput(s, 'b', { ...emptyInput(), seq: 1000 + i });
    for (const e of step(s)) if (e.t === 'fell') {
      burned = true;
      lavaFlag = !!e.lava;
    }
  }
  setInput(s, 'r', { ...emptyInput(), seq: 5000 }); // let go of the stick
  assert.ok(burned, 'walked in and burned (lava is no longer a wall)');
  assert.ok(lavaFlag, 'the event says it was lava');
  assert.equal(r.alive, false);
  assert.equal(s.cores.blue.state, 'home', 'the flag flew home');
  for (let i = 0; i < 10; i++) step(s);
  const sunk = toView(s, 'red').players.find((p) => p.id === 'r')!;
  assert.ok(sunk.y < 0 && sunk.y > -3, 'sinks into the lava rather than dropping out of the world');
  for (let i = 0; i < 120; i++) step(s);
  assert.equal(r.alive, true, 'respawned');
  assert.ok(Math.hypot(r.x - BASE_POS.red.x, r.z - BASE_POS.red.z) < BASE_RADIUS + 3, 'back at base');
});

// ---------------------------------------------------------------- smooth jump-pad flights on screen
test('jump-pad flights draw as a smooth arc every frame (solo)', () => {
  for (const map of MAP_IDS) {
    const d = new LocalDriver([
      { id: 'me', name: 'Me', team: 'red', cls: 'scout' },
      { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
    ], 'me', 0.5, { map });
    useMap(map);
    const st = (d as unknown as { state: ReturnType<typeof createGame> }).state;
    d.start();
    let now = 1000;
    for (let i = 0; i < 240; i++) d.frame((now += 1000 / 60));
    const pad = JUMP_PADS[0];
    const dx = pad.to.x - pad.x;
    const dz = pad.to.z - pad.z;
    const l = Math.hypot(dx, dz) || 1;
    Object.assign(st.players.me, { x: pad.x - (dx / l) * 1.6, z: pad.z - (dz / l) * 1.6, level: 0 });
    d.setMove(dx / l, dz / l);
    const ys: number[] = [];
    for (let i = 0; i < 400; i++) {
      const me = d.frame((now += 1000 / 60))!.view.players.find((p) => p.id === 'me')!;
      if (me.airborne) ys.push(me.y);
      else if (ys.length) break;
    }
    assert.ok(ys.length > 20, `${map}: flew (${ys.length} frames)`);
    let worst = 0;
    for (let i = 4; i < ys.length - 4; i++) worst = Math.max(worst, Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2]));
    assert.ok(worst < 0.06, `${map}: arc is smooth (worst frame-to-frame change in vertical speed ${worst.toFixed(3)} m)`);
  }
});

void MAPS;
void heightAt;
void rampHigh;
console.log(failures ? `\n${failures} failed, ${passed} passed` : `\n${passed} tests passed`);
if (failures) process.exit(1);
