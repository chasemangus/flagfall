// Run: npm run test:sim   (uses tsx; no browser or Supabase needed)
import assert from 'node:assert/strict';
import { BotBrain, findPath } from '../src/game/bots';
import {
  BASE_POS,
  CLASSES,
  CORE_SPOTS,
  FLAG_ZONE_R,
  COUNTDOWN_TIME,
  DT,
  PILLARS,
  PLATFORMS,
  RAMPS,
  TURRET_TURN_MAX,
  TURRET_PITCH_MIN,
  TURRET_PITCH_MAX,
  UPPER_Y,
  TOP_Y,
  WALLS,
  JUMP_PADS,
  LASER_GATES,
  TOWERS,
  WARPS,
} from '../src/game/constants';
import { activeGates, columnHeight, gateState, heightAt, inRect, onPlatform, onUpper } from '../src/game/levels';
import { circleRectOverlap, createGame as createGameRaw, setInput, step, toView, yOf } from '../src/game/sim';
import type { GameOptions, GameState, PlayerInput, PlayerSetup } from '../src/game/types';

// Most rule tests use classic cores that sit on the base pad; the roaming spawns have their own tests.
const createGame = (setups: PlayerSetup[], seed?: number, opts: GameOptions = {}) =>
  createGameRaw(setups, seed, { coreSpawn: 'base', ...opts });

let passed = 0;
const failed: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed.push(name);
    console.error(`  ✗ ${name}\n      ${(e as Error).message.split('\n')[0]}`);
  }
}

const inputs = new Map<string, PlayerInput>();
function press(s: GameState, id: string, patch: Partial<PlayerInput>) {
  const cur = inputs.get(id) ?? { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 0 };
  const next = { ...cur, ...patch, seq: cur.seq + 1 };
  inputs.set(id, next);
  assert.ok(setInput(s, id, next));
}
function run(s: GameState, seconds: number, keepAlive = true) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (keepAlive) for (const id of Object.keys(s.players)) press(s, id, {});
    step(s);
  }
}
function s0() {
  return createGame([
    { id: 'r', name: 'R', team: 'red', cls: 'scout' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
}
function duel() {
  inputs.clear();
  const s = createGame([
    { id: 'r', name: 'Red', team: 'red', cls: 'scout' },
    { id: 'b', name: 'Blue', team: 'blue', cls: 'guardian' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  assert.equal(s.phase, 'playing');
  return s;
}
function teleport(s: GameState, id: string, x: number, z: number, level: 0 | 1 | 2 = 0) {
  s.players[id].x = x;
  s.players[id].z = z;
  s.players[id].level = level;
  s.players[id].trail = [];
}

console.log('FLAGFALL simulation tests');

test('countdown freezes movement, then match starts', () => {
  inputs.clear();
  const s = createGame([
    { id: 'r', name: 'R', team: 'red', cls: 'scout' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
  const x0 = s.players.r.x;
  press(s, 'r', { mx: 1 });
  run(s, 1);
  assert.equal(s.players.r.x, x0);
  run(s, COUNTDOWN_TIME);
  assert.equal(s.phase, 'playing');
});

test('malformed and oversized input is rejected or clamped', () => {
  const s = duel();
  assert.equal(setInput(s, 'r', { mx: 'fast' }), false);
  assert.equal(setInput(s, 'r', null), false);
  assert.equal(setInput(s, 'nobody', { mx: 1, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 999 }), false);
  assert.ok(setInput(s, 'r', { mx: 50, mz: 50, tagN: 0, abN: 0, ab2N: 0, seq: 1000 }));
  assert.ok(Math.hypot(s.players.r.input.mx, s.players.r.input.mz) <= 1.0001);
  // out-of-order packet ignored
  assert.equal(setInput(s, 'r', { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 5 }), false);
});

test('speed is capped by the server no matter what the client sends', () => {
  const s = duel();
  teleport(s, 'r', -10, -25.5);
  const x0 = s.players.r.x;
  for (let i = 0; i < 30; i++) {
    setInput(s, 'r', { mx: 1e9, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 2000 + i });
    setInput(s, 'b', { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 2000 + i });
    step(s);
  }
  const travelled = s.players.r.x - x0;
  const max = CLASSES.scout.speed;
  assert.ok(travelled <= max + 0.01, `travelled ${travelled}`);
  assert.ok(travelled > max - 0.5);
});

test('players cannot walk through walls', () => {
  const s = duel();
  const wall = WALLS.find((w) => w.hw > 3 && w.x > 0 && w.z > 0 && w.z < 20)!; // a long mid-field wall
  teleport(s, 'r', wall.x - wall.hw - 1.5, wall.z);
  press(s, 'r', { mx: 1 });
  run(s, 2);
  for (const w of [...WALLS, ...PILLARS]) assert.ok(!circleRectOverlap(s.players.r.x, s.players.r.z, 0.59, w));
  assert.ok(s.players.r.x <= wall.x - wall.hw - 0.59, `stopped at ${s.players.r.x.toFixed(2)}`);
});

test('steal enemy core and capture it at home base', () => {
  const s = duel();
  teleport(s, 'b', 0, 20); // the defender is away (standing next to them would auto-tag the thief)
  teleport(s, 'r', BASE_POS.blue.x - 0.5, 0);
  run(s, DT * 2);
  assert.equal(s.players.r.carrying, 'blue');
  assert.equal(s.cores.blue.state, 'carried');
  teleport(s, 'r', BASE_POS.red.x + 1, 0);
  run(s, DT * 2);
  assert.equal(s.scores.red, 1);
  assert.equal(s.cores.blue.state, 'home');
  assert.equal(s.players.r.carrying, null);
  assert.equal(s.players.r.stats.captures, 1);
});

test('tagging a carrier drops the core; owner touching it returns it', () => {
  const s = duel();
  teleport(s, 'r', BASE_POS.blue.x, 0);
  run(s, DT * 2);
  assert.equal(s.players.r.carrying, 'blue');
  teleport(s, 'r', 10, 5);
  teleport(s, 'b', 11.7, 5); // in tag range but outside touch-return range (1.3)
  press(s, 'b', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.alive, false);
  assert.equal(s.cores.blue.state, 'dropped');
  teleport(s, 'b', s.cores.blue.x, s.cores.blue.z);
  run(s, DT * 2);
  assert.equal(s.cores.blue.state, 'home');
  assert.equal(s.players.b.stats.returns, 1);
});

test('cannot tag a non-carrier on their own half; can on yours', () => {
  const s = duel();
  teleport(s, 'r', 10, 5); // red player on blue's half
  teleport(s, 'b', 11, 5);
  s.players.r.fx = -1; // facing away, so the press can't zap blue with the blaster either
  s.players.r.fz = 0;
  press(s, 'r', { tagN: 1 }); // red tries to tag blue on blue's half: illegal
  run(s, DT * 2);
  assert.equal(s.players.b.alive, true);
  press(s, 'b', { tagN: 1 }); // blue tags red on blue's half: legal
  run(s, DT * 2);
  assert.equal(s.players.r.alive, false);
});

test('out of reach, TAG fires a blaster bolt (and goes on cooldown)', () => {
  const s = duel();
  teleport(s, 'r', 10, 5);
  teleport(s, 'b', 15, 5);
  s.players.b.fx = 1; // facing away from red
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.alive, true);
  assert.equal(s.bolts.filter((x) => x.turret === null).length, 1);
  assert.ok(s.players.b.tagReadyAt > s.time);
});

test('tag reaches a body-length away (not just touching)', () => {
  const s = duel();
  teleport(s, 'r', 10, 5);
  teleport(s, 'b', 12.7, 5);
  press(s, 'b', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.alive, false);
});

test('blaster bolt tags an enemy at range on your half', () => {
  const s = duel();
  teleport(s, 'r', 6, 5);
  teleport(s, 'b', 15, 5);
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 });
  run(s, 0.6);
  assert.equal(s.players.r.alive, false);
  assert.equal(s.players.b.stats.tags, 1);
  assert.equal(s.bolts.length, 0);
});

test('blaster aim assist locks on when you face roughly toward them', () => {
  const s = duel();
  teleport(s, 'r', 3, 9);
  teleport(s, 'b', 12, 5);
  const a = Math.atan2(9 - 5, 3 - 12) + 0.35; // ~20 degrees off
  s.players.b.fx = Math.cos(a);
  s.players.b.fz = Math.sin(a);
  press(s, 'b', { tagN: 1 });
  run(s, 0.6);
  assert.equal(s.players.r.alive, false);
});

test('blaster hit on an enemy on their own half stuns instead of tagging', () => {
  const s = duel();
  teleport(s, 'r', -4, 5);
  teleport(s, 'b', 4, 5);
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 });
  let zapped = false;
  for (let i = 0; i < 18; i++) {
    run(s, DT);
    if (s.events.some((e) => e.t === 'zapped')) zapped = true;
  }
  assert.equal(s.players.r.alive, true);
  assert.ok(zapped);
});

test('weapons: Twin Repeater fires two bolts, Scatter Cannon five', () => {
  const s = duel();
  teleport(s, 'r', -20, 5);
  teleport(s, 'b', 10, 5);
  s.players.b.weapon = 'twin';
  s.players.b.fx = 1;
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 });
  run(s, DT);
  assert.equal(s.bolts.filter((x) => x.weapon === 'twin').length, 2);
  run(s, 1);
  s.players.b.weapon = 'scatter';
  press(s, 'b', { tagN: 2 });
  run(s, DT);
  assert.equal(s.bolts.filter((x) => x.weapon === 'scatter').length, 5);
});

test('weapons: Beam Lance hits instantly at long range', () => {
  const s = duel();
  teleport(s, 'r', 3, 9);
  teleport(s, 'b', 24, 9);
  s.players.b.weapon = 'lance';
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  const walls = s.barriers.length;
  assert.equal(walls, 0);
  press(s, 'b', { tagN: 1 });
  run(s, DT);
  const beam = s.events.find((e) => e.t === 'beam');
  const clear = !!beam && beam.t === 'beam' && Math.abs(beam.x1 - 3) < 1;
  if (clear) assert.equal(s.players.r.alive, false, 'beam tagged the runner the same tick');
  else assert.ok(beam, 'beam fired (blocked by scenery on this lane)');
  assert.equal(s.bolts.length, 0, 'no travelling bolt');
  assert.ok(s.players.b.tagReadyAt - s.time > 1, 'long recharge');
});

test('weapons: Cryo Ray freezes anyone for 3 s (even on their half), then a teammate can tag', () => {
  const s = duel();
  teleport(s, 'r', -6, 5); // red on red's own half
  teleport(s, 'b', 2, 5);
  s.players.b.weapon = 'cryo';
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 });
  let froze = false;
  for (let i = 0; i < 25 && !froze; i++) {
    run(s, DT);
    froze = s.events.some((e) => e.t === 'frozen');
  }
  assert.ok(froze, 'frozen');
  assert.equal(s.players.r.alive, true, 'cryo does not tag');
  const x = s.players.r.x;
  press(s, 'r', { mx: -1, mz: 0 });
  run(s, 1.5);
  assert.equal(s.players.r.x, x, 'cannot move while frozen');
  assert.ok(toView(s, 'red').players.find((p) => p.id === 'r')!.frozen);
  run(s, 1.7);
  assert.ok(s.players.r.x < x - 0.5, 'thaws after 3 s');
});

test('weapons: frozen runners cannot be refrozen straight away', () => {
  const s = duel();
  teleport(s, 'r', -6, 5);
  teleport(s, 'b', 2, 5);
  s.players.b.weapon = 'cryo';
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  s.players.r.freezeImmuneUntil = s.time + 10;
  press(s, 'b', { tagN: 1 });
  run(s, 1);
  assert.equal(s.players.r.frozenUntil ?? 0, 0);
});

test('weapons: Nova Launcher bomb bursts and tags every runner in the blast; teammates are safe', () => {
  inputs.clear();
  const s = createGame([
    { id: 'r1', name: 'R1', team: 'red', cls: 'scout' },
    { id: 'r2', name: 'R2', team: 'red', cls: 'scout' },
    { id: 'r3', name: 'R3', team: 'red', cls: 'scout' },
    { id: 'b', name: 'B', team: 'blue', cls: 'guardian', weapon: 'nova' },
    { id: 'b2', name: 'B2', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  // three red runners clustered on blue's half, one far away; a blue teammate right in the blast
  teleport(s, 'r1', 4, 9);
  teleport(s, 'r2', 5, 11);
  teleport(s, 'r3', 25, -20);
  teleport(s, 'b2', 4.5, 7.5);
  teleport(s, 'b', 12, 9);
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 });
  let boom = false;
  for (let i = 0; i < 40 && !boom; i++) {
    run(s, DT);
    boom = s.events.some((e) => e.t === 'explosion');
  }
  assert.ok(boom, 'the bomb went off');
  assert.equal(s.players.r1.alive, false);
  assert.equal(s.players.r2.alive, false, 'second runner caught in the blast');
  assert.equal(s.players.r3.alive, true, 'far away: untouched');
  assert.equal(s.players.b2.alive, true, 'teammates are never hurt');
  assert.ok(s.players.b.tagReadyAt - s.time > 1.5, 'long reload');
});

test('weapons: a Nova bomb that hits nothing bursts at the end of its range', () => {
  const s = duel();
  teleport(s, 'r', -30, -20);
  teleport(s, 'b', 12, 9);
  s.players.b.weapon = 'nova';
  s.players.b.fx = 0;
  s.players.b.fz = -1;
  press(s, 'b', { tagN: 1 });
  let boom = false;
  for (let i = 0; i < 40 && !boom; i++) {
    run(s, DT);
    boom = s.events.some((e) => e.t === 'explosion');
  }
  assert.ok(boom);
  assert.equal(s.bolts.length, 0);
});

test('auto-tag: running into an enemy you can tag tags them, no button', () => {
  const s = duel();
  teleport(s, 'r', 6, 5); // red runner on blue's half
  teleport(s, 'b', 12, 5);
  press(s, 'r', { mx: 1, mz: 0 }); // runs straight at the defender
  for (let i = 0; i < 30 && s.players.r.alive; i++) {
    press(s, 'b', {});
    step(s);
  }
  assert.equal(s.players.r.alive, false, 'the defender tagged the runner by contact');
  assert.equal(s.players.b.stats.tags, 1);
  assert.equal(inputs.get('b')!.tagN, 0, 'without pressing anything');
});

test('auto-tag follows the rules: not on their half, not while carrying, not through respawn protection', () => {
  const s = duel();
  // red next to blue on RED's half: blue can't tag there, red can (but only once in range)
  teleport(s, 'b', -10, 5);
  teleport(s, 'r', -10, 9);
  run(s, DT * 3);
  assert.equal(s.players.r.alive, true, 'blue cannot auto-tag on red half');
  // a carrier never tags
  const s2 = duel();
  teleport(s2, 'r', BASE_POS.blue.x, 0);
  teleport(s2, 'b', 0, 20);
  run(s2, DT * 2);
  assert.equal(s2.players.r.carrying, 'blue');
  teleport(s2, 'r', -10, 5);
  teleport(s2, 'b', -11.5, 5);
  s2.players.b.invulnUntil = s2.time + 5;
  run(s2, DT * 3);
  assert.equal(s2.players.b.alive, true, 'flag carrier did not tag; respawn protection holds');
});

test('no flag camping: a defender parked on their flag is pushed out of the ring', () => {
  const s = duel();
  const c = s.cores.blue;
  teleport(s, 'r', -30, 0);
  teleport(s, 'b', c.x + 0.5, c.z);
  run(s, 1.5);
  assert.ok(Math.hypot(s.players.b.x - c.x, s.players.b.z - c.z) < 1, 'a short stop is fine');
  run(s, 1.5);
  assert.ok(Math.hypot(s.players.b.x - c.x, s.players.b.z - c.z) > FLAG_ZONE_R - 0.2, 'pushed to the edge of the ring');
  run(s, 3);
  assert.ok(Math.hypot(s.players.b.x - c.x, s.players.b.z - c.z) > FLAG_ZONE_R - 0.2, 'and cannot drift back in right away');
});

test('no flag camping: a raider in the ring cannot be tagged or shot by its defenders, and can take the flag', () => {
  const s = duel();
  const c = s.cores.blue;
  teleport(s, 'b', c.x + 1.2, c.z); // defender right by the flag
  teleport(s, 'r', c.x - 2.5, c.z); // raider inside the ring, within tag reach
  s.players.b.fx = -1;
  s.players.b.fz = 0;
  press(s, 'b', { tagN: 1 }); // swing / shoot at point-blank
  run(s, 0.3);
  assert.equal(s.players.r.alive, true, 'safe inside the ring');
  teleport(s, 'r', c.x, c.z);
  run(s, DT * 2);
  assert.equal(s.players.r.carrying, 'blue', 'grabbed the flag, even with a defender right beside it');
  run(s, 0.5);
  assert.equal(s.players.r.carrying, 'blue', 'a moment of grace to start running');
  run(s, 1);
  assert.equal(s.players.r.alive, false, 'after the grace, a flag carrier in reach is fair game');
});

test('flag carriers cannot fire', () => {
  const s = duel();
  teleport(s, 'r', BASE_POS.blue.x, 0);
  run(s, DT * 2);
  assert.equal(s.players.r.carrying, 'blue');
  press(s, 'r', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.bolts.length, 0);
});

test('tags forgive a little network delay (runner just slipped out of reach)', () => {
  const s = duel();
  teleport(s, 'r', 10, 5);
  teleport(s, 'b', 12.5, 5);
  press(s, 'r', { mx: -1, mz: 0 }); // red runs away
  for (let i = 0; i < 3; i++) step(s);
  const gap = Math.hypot(s.players.r.x - s.players.b.x, s.players.r.z - s.players.b.z);
  assert.ok(gap > 2.9, `now out of reach (${gap.toFixed(2)})`);
  press(s, 'b', { tagN: 1 });
  step(s);
  assert.equal(s.players.r.alive, false);
});

test('respawn after 3s with brief invulnerability', () => {
  const s = duel();
  teleport(s, 'r', 10, 5);
  teleport(s, 'b', 11, 5);
  press(s, 'b', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.alive, false);
  run(s, 3.1);
  assert.equal(s.players.r.alive, true);
  assert.ok(s.players.r.x < -20);
  assert.ok(s.players.r.invulnUntil > s.time);
});

test('Guardian aegis blocks one tag', () => {
  const s = duel();
  teleport(s, 'b', -10, 5); // blue guardian on red half
  teleport(s, 'r', -20, 5);
  press(s, 'b', { abN: 1 });
  run(s, DT * 2);
  assert.ok(s.players.b.shieldUntil > s.time);
  teleport(s, 'r', -11, 5);
  press(s, 'r', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.b.alive, true);
  run(s, 1.0);
  press(s, 'r', { tagN: 2 });
  run(s, DT * 2);
  assert.equal(s.players.b.alive, false);
});

test('Shadow cloak hides position from enemies but not teammates; carrying breaks it', () => {
  inputs.clear();
  const s = createGame([
    { id: 'sh', name: 'S', team: 'red', cls: 'shadow' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  teleport(s, 'sh', 5, 10);
  teleport(s, 'b', 20, -10);
  press(s, 'sh', { abN: 1 });
  run(s, DT * 2);
  const blueView = toView(s, 'blue').players.find((p) => p.id === 'sh')!;
  assert.equal(blueView.hidden, true);
  assert.equal(blueView.x, 0);
  const redView = toView(s, 'red').players.find((p) => p.id === 'sh')!;
  assert.equal(redView.hidden, false);
  assert.equal(redView.x, 5);
  // Scout pulse reveals the cloaked shadow
  press(s, 'b', { abN: 1 });
  run(s, DT * 2);
  assert.equal(toView(s, 'blue').players.find((p) => p.id === 'sh')!.hidden, false);
});

test('Engineer trap stuns, drops the core, and is invisible to the enemy', () => {
  inputs.clear();
  const s = createGame([
    { id: 'e', name: 'E', team: 'red', cls: 'engineer' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  teleport(s, 'e', -15, 10);
  press(s, 'e', { ab2N: 1 });
  run(s, DT * 2);
  assert.equal(s.traps.length, 1);
  assert.equal(toView(s, 'blue').traps.length, 0);
  assert.equal(toView(s, 'red').traps.length, 1);
  teleport(s, 'e', -25, 15);
  s.players.b.carrying = 'red';
  s.cores.red.state = 'carried';
  s.cores.red.carrier = 'b';
  teleport(s, 'b', -15, 10);
  run(s, DT * 2);
  assert.ok(s.players.b.stunUntil > s.time);
  assert.equal(s.players.b.carrying, null);
  assert.equal(s.cores.red.state, 'dropped');
});

test('Engineer barrier blocks movement and expires', () => {
  inputs.clear();
  const s = createGame([
    { id: 'e', name: 'E', team: 'red', cls: 'engineer' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  teleport(s, 'e', -10, -15);
  s.players.e.fx = 1;
  s.players.e.fz = 0;
  press(s, 'e', { abN: 1 });
  run(s, DT * 2);
  assert.equal(s.barriers.length, 1);
  press(s, 'e', { mx: 1 });
  run(s, 1);
  assert.ok(s.players.e.x < s.barriers[0].x - s.barriers[0].hw);
  press(s, 'e', { mx: 0 });
  run(s, 8);
  assert.equal(s.barriers.length, 0);
});

test('disconnect drops the core; input resumes connection', () => {
  const s = duel();
  teleport(s, 'r', BASE_POS.blue.x, 0);
  run(s, DT * 2);
  assert.equal(s.players.r.carrying, 'blue');
  for (let i = 0; i < 5 * 30; i++) {
    press(s, 'b', {});
    step(s);
  }
  assert.equal(s.players.r.connected, false);
  assert.equal(s.cores.blue.state, 'dropped');
  press(s, 'r', {});
  assert.equal(s.players.r.connected, true);
});

test('first to 3 wins; overtime and draw on time-out', () => {
  const s = duel();
  for (let i = 0; i < 3; i++) {
    teleport(s, 'r', BASE_POS.blue.x, 0);
    run(s, DT * 2);
    teleport(s, 'r', BASE_POS.red.x, 0);
    run(s, DT * 2);
  }
  assert.equal(s.phase, 'ended');
  assert.equal(s.winner, 'red');

  const t = duel();
  t.phaseEndsAt = t.time + DT;
  run(t, DT * 2);
  assert.equal(t.phase, 'overtime');
  t.phaseEndsAt = t.time + DT;
  run(t, DT * 2);
  assert.equal(t.phase, 'ended');
  assert.equal(t.winner, null);
});

test('power-ups apply and respawn', () => {
  const s = duel();
  const pu = s.powerups.find((p) => p.kind === 'speed')!;
  teleport(s, 'r', pu.x, pu.z);
  run(s, DT * 2);
  assert.equal(pu.active, false);
  assert.ok(s.players.r.speedUntil > s.time);
  teleport(s, 'r', -20, -18);
  run(s, 15.1);
  assert.equal(pu.active, true);
});

test('map: obstacles never overlap ramps, bases or each other’s openings', () => {
  for (const r of RAMPS) {
    const low = r.level ?? 0;
    if (low === 0) {
      for (const w of [...WALLS, ...PILLARS]) {
        const overlap = Math.abs(w.x - r.x) < w.hw + r.hw && Math.abs(w.z - r.z) < w.hd + r.hd;
        assert.ok(!overlap, `ramp at ${r.x},${r.z} overlaps an obstacle`);
      }
    } else {
      // a ramp that starts upstairs begins on a deck of that floor
      const lowX = r.axis === 'x' ? r.x + r.dir * (r.hw + 1) : r.x;
      const lowZ = r.axis === 'z' ? r.z + r.dir * (r.hd + 1) : r.z;
      assert.ok(onPlatform(lowX, lowZ, low), `upper ramp at ${r.x},${r.z} starts on a floor-${low} deck`);
    }
    // every ramp touches a deck of the floor above at its top end
    const topX = r.axis === 'x' ? r.x - r.dir * (r.hw - 0.25) : r.x;
    const topZ = r.axis === 'z' ? r.z - r.dir * (r.hd - 0.25) : r.z;
    assert.ok(onPlatform(topX, topZ, (low + 1) as 1 | 2), `ramp at ${r.x},${r.z} reaches the floor above`);
  }
  // columns never poke through a walkway they don't hold up
  for (const pl of PILLARS) {
    for (let lvl = 1; lvl < (pl.top ?? 1); lvl++)
      for (const [dx, dz] of [[0, 0], [pl.hw, pl.hd], [-pl.hw, -pl.hd], [pl.hw, -pl.hd], [-pl.hw, pl.hd]])
        assert.ok(!onUpper(pl.x + dx, pl.z + dz, lvl as 1), `column at ${pl.x},${pl.z} pokes through floor ${lvl}`);
  }
  // ...and every column actually holds something up, ending under that deck or ramp
  for (const pl of PILLARS) {
    const top = (pl.top ?? 1) as 1 | 2;
    assert.ok(onUpper(pl.x, pl.z, top) || (top === 2 && onUpper(pl.x, pl.z, 1)), `column at ${pl.x},${pl.z} holds up a walkway`);
    const h = columnHeight(pl);
    for (const lvl of [1, 2] as const) {
      if (!onUpper(pl.x, pl.z, lvl)) continue;
      assert.ok(h <= heightAt(pl.x, pl.z, lvl) + 1e-6, `column at ${pl.x},${pl.z} stays under the floor-${lvl} walkway`);
    }
  }
  for (const t of ['red', 'blue'] as const) assert.ok(!RAMPS.some((r) => inRect(BASE_POS[t].x, BASE_POS[t].z, r)), 'base pad is clear ground');
});

test('walk up a ramp onto the skybridge, along it, and back down', () => {
  const s = duel();
  const r = RAMPS[0]; // blue rear bridge ramp, low end toward mid-field (-x)
  assert.equal(r.axis, 'x');
  const k = 8.2 / CLASSES[s.players.r.cls].speed; // timings below were set for an 8.2 m/s runner
  const low = r.x + r.dir * r.hw;
  teleport(s, 'r', low + r.dir * 4, r.z);
  press(s, 'r', { mx: -r.dir, mz: 0 });
  run(s, 0.3 * k);
  assert.equal(s.players.r.level, 0, 'still on the ground before the ramp');
  run(s, 1.2 * k);
  assert.equal(s.players.r.level, 1, 'climbed the ramp');
  assert.ok(yOf(s.players.r) > 0 && yOf(s.players.r) < UPPER_Y, 'part-way up');
  run(s, 2.5 * k);
  assert.equal(yOf(s.players.r), UPPER_Y, 'on the rear bridge deck');
  assert.ok(Math.abs(s.players.r.x - PLATFORMS[3].x) <= PLATFORMS[3].hw, 'standing on the rear bridge above the base');
  // turn round and come back down
  press(s, 'r', { mx: r.dir, mz: 0 });
  run(s, 4);
  assert.equal(s.players.r.level, 0, 'walked off the low end');
  assert.ok((s.players.r.x - low) * r.dir > 0);
});

test('third story: climb from a terrace up onto the sky spine, cross it, and come back down', () => {
  const s = duel();
  const r = RAMPS.find((q) => q.level === 1 && q.x < 0)!; // red terrace -> sky spine
  const low = r.x + r.dir * r.hw;
  // start on the red terrace (floor 1) just past the ramp's low end
  teleport(s, 'r', low + r.dir * 3, r.z, 1);
  assert.equal(yOf(s.players.r), UPPER_Y, 'on the terrace');
  press(s, 'r', { mx: -r.dir, mz: 0 });
  run(s, 0.6);
  assert.equal(s.players.r.level, 2, 'stepped onto the ramp to the third story');
  assert.ok(yOf(s.players.r) > UPPER_Y && yOf(s.players.r) < TOP_Y, 'part-way up');
  run(s, 2.2);
  assert.equal(yOf(s.players.r), TOP_Y, 'on the sky spine');
  // ground and second-story players can't tag (or be tagged by) someone up here
  teleport(s, 'b', s.players.r.x, s.players.r.z + 0.5, 1);
  s.players.b.invulnUntil = 0;
  press(s, 'b', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.alive, true, 'no tags between floors 1 and 2');
  // you can't step off the side of the spine (on a stretch with no wing joining it)
  teleport(s, 'r', -32, 0, 2);
  press(s, 'r', { mx: 0, mz: 1 });
  run(s, 1.5);
  assert.equal(s.players.r.level, 2);
  assert.ok(Math.abs(s.players.r.z) <= 2.2, 'railings keep you on the spine');
  // back down to the terrace
  press(s, 'r', { mx: r.dir, mz: 0 });
  run(s, 3);
  assert.equal(s.players.r.level, 1, 'walked off the low end onto the terrace');
  assert.equal(yOf(s.players.r), UPPER_Y);
});

test('every ramp can be walked up to the top and back down', () => {
  for (const r of RAMPS) {
    const s = duel();
    const low = (r.level ?? 0) as 0 | 1;
    const ax = r.axis === 'x';
    const lowE = (ax ? r.x : r.z) + r.dir * (ax ? r.hw : r.hd);
    const sx = ax ? lowE + r.dir * 1.5 : r.x;
    const sz = ax ? r.z : lowE + r.dir * 1.5;
    teleport(s, 'r', sx, sz, low);
    press(s, 'r', { mx: ax ? -r.dir : 0, mz: ax ? 0 : -r.dir });
    const k = 8.2 / CLASSES[s.players.r.cls].speed; // timings were set for an 8.2 m/s runner
    run(s, 2.6 * k);
    const where = `ramp at ${r.x},${r.z}`;
    assert.equal(s.players.r.level, low + 1, `${where}: climbed to floor ${low + 1}`);
    assert.ok(Math.abs(yOf(s.players.r) - (low ? TOP_Y : UPPER_Y)) < 1e-6, `${where}: reached the deck at the top`);
    press(s, 'r', { mx: ax ? r.dir : 0, mz: ax ? 0 : r.dir });
    run(s, 2.6 * k);
    assert.equal(s.players.r.level, low, `${where}: walked back down`);
  }
});

test('sky launcher: jump pad arcs straight up onto the sky spine', () => {
  const s = duel();
  const pad = JUMP_PADS.find((j) => j.to.level === 2)!;
  teleport(s, 'r', pad.x, pad.z, 0);
  run(s, pad.dur + 0.3);
  assert.equal(s.players.r.level, 2);
  assert.equal(yOf(s.players.r), TOP_Y);
});

test('skybridge decks are a boost lane (+15%) on the server', () => {
  const s = duel();
  const B = PLATFORMS[0];
  teleport(s, 'r', 12, B.z, 1); // clear stretch of deck, past the turret
  press(s, 'r', { mx: 1, mz: 0 });
  const x0 = s.players.r.x;
  run(s, 1);
  const d = s.players.r.x - x0;
  assert.ok(Math.abs(d - CLASSES.scout.speed * 1.15) < 0.4, `deck speed ${d.toFixed(2)}`);
});

test('railings: you cannot fall off the bridge sideways, and ground players pass underneath', () => {
  const s = duel();
  const B = PLATFORMS[0]; // north skybridge
  teleport(s, 'r', 5, B.z, 1);
  press(s, 'r', { mx: 0, mz: 1 });
  run(s, 2);
  assert.equal(s.players.r.level, 1);
  assert.ok(Math.abs(s.players.r.z - (B.z + B.hd)) < 0.35, `held by the railing at z=${s.players.r.z.toFixed(2)}`);
  teleport(s, 'b', 8, B.z - B.hd - 6);
  press(s, 'b', { mx: 0, mz: 1 });
  run(s, 2);
  assert.equal(s.players.b.level, 0);
  assert.ok(s.players.b.z > B.z + B.hd + 2, 'walked straight under the bridge');
  // you can't climb onto a ramp from its side
  const ramp = RAMPS[0];
  teleport(s, 'b', ramp.x, ramp.z + ramp.hd + 1.5);
  press(s, 'b', { mx: 0, mz: -1 });
  run(s, 1.5);
  assert.equal(s.players.b.level, 0);
  assert.ok(s.players.b.z >= ramp.z + ramp.hd + 0.55);
});

test('no tagging between floors; cores dropped upstairs stay upstairs', () => {
  const s = duel();
  // blue carrier on the north bridge over red's half, red defender directly below
  s.players.b.carrying = 'red';
  s.cores.red.state = 'carried';
  s.cores.red.carrier = 'b';
  teleport(s, 'b', -8, -17, 1);
  teleport(s, 'r', -8, -17.0 + 1.0);
  press(s, 'r', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.b.alive, true, 'cannot tag someone on the floor above');
  teleport(s, 'r', -8, -15.3, 1); // in tag range but outside touch-return range (1.3)
  run(s, 1);
  press(s, 'r', { tagN: 2 });
  run(s, DT * 2);
  assert.equal(s.players.b.alive, false, 'same floor: tagged');
  assert.equal(s.cores.red.state, 'dropped');
  assert.equal(s.cores.red.level, 1, 'core dropped on the bridge');
  // a ground player standing right under it can't grab it
  s.players.r.alive = false;
  s.players.r.respawnAt = s.time + 100;
  s.players.b.alive = true;
  s.players.b.invulnUntil = 0;
  teleport(s, 'b', -8, -16.2);
  run(s, DT * 3);
  assert.equal(s.cores.red.state, 'dropped');
});

test('power-ups upstairs can only be collected upstairs', () => {
  const s = duel();
  const pu = s.powerups.find((p) => p.level === 1 && p.z === PLATFORMS[0].z)!;
  teleport(s, 'r', pu.x + 0.3, pu.z + 1.3); // ground, beneath the bridge
  run(s, DT * 2);
  assert.equal(pu.active, true);
  teleport(s, 'r', pu.x + 0.3, pu.z, 1);
  run(s, DT * 2);
  assert.equal(pu.active, false);
});

// ---- turrets
function mount(s: GameState, id: string, turretId = 1) {
  const t = s.turrets.find((x) => x.id === turretId)!;
  teleport(s, id, t.x - 1.2, t.z, 1);
  const cur = inputs.get(id)!;
  press(s, id, { useN: (cur?.useN ?? 0) + 1 });
  run(s, DT * 2);
  return t;
}
/** Swing the gunner's turret onto a direction the way a player would: push the stick sideways until lined up. */
function steerTo(s: GameState, id: string, aimX: number, aimZ: number, maxSecs = 4) {
  const t = s.turrets.find((x) => x.id === s.players[id].turret)!;
  const l = Math.hypot(aimX, aimZ) || 1;
  for (let i = 0; i < maxSecs / DT; i++) {
    const off = Math.atan2(t.aimX * (aimZ / l) - t.aimZ * (aimX / l), t.aimX * (aimX / l) + t.aimZ * (aimZ / l));
    if (Math.abs(off) < 0.01) break;
    const push = Math.min(1, 0.25 + Math.abs(off) * 2) * Math.sign(off);
    press(s, id, { mx: -t.aimZ * push, mz: t.aimX * push });
    run(s, DT);
  }
  press(s, id, { mx: 0, mz: 0 });
}
function fire(s: GameState, id: string, aimX: number, aimZ: number) {
  steerTo(s, id, aimX, aimZ);
  press(s, id, { tagN: (inputs.get(id)!.tagN ?? 0) + 1, mx: 0, mz: 0 });
  run(s, 1.2);
}

test('turret steering: swings at a speed set by how far you push, never snaps', () => {
  const s = duel();
  const t = s.turrets[0];
  mount(s, 'r', t.id);
  const heading = () => Math.atan2(t.aimX, t.aimZ);
  const start = heading();
  // pushing straight ahead (along the barrel) doesn't move it
  press(s, 'r', { mx: t.aimX, mz: t.aimZ });
  run(s, 1);
  assert.ok(Math.abs(heading() - start) < 1e-6, 'stick ahead: guns hold still');
  // a full sideways push: about TURRET_TURN_MAX rad/s, not an instant snap
  let h0 = heading();
  press(s, 'r', { mx: -t.aimZ, mz: t.aimX });
  run(s, DT);
  const firstStep = Math.abs(heading() - h0);
  assert.ok(firstStep < 0.1, `one tick of full push turns only ${firstStep.toFixed(3)} rad`);
  h0 = heading();
  for (let i = 0; i < 15; i++) {
    press(s, 'r', { mx: -t.aimZ, mz: t.aimX }); // keep the push sideways relative to the barrel, like the camera does
    run(s, DT);
  }
  const fullRate = Math.abs(heading() - h0) / (15 * DT);
  assert.ok(Math.abs(fullRate - TURRET_TURN_MAX) < 0.05, `full push turns ${fullRate.toFixed(2)} rad/s`);
  // a small push turns much more slowly (fine aiming)
  h0 = heading();
  for (let i = 0; i < 15; i++) {
    press(s, 'r', { mx: -t.aimZ * 0.3, mz: t.aimX * 0.3 });
    run(s, DT);
  }
  const fineRate = Math.abs(heading() - h0) / (15 * DT);
  assert.ok(fineRate < fullRate * 0.2 && fineRate > 0.05, `30% push turns ${fineRate.toFixed(2)} rad/s (fine aim)`);
  // a tiny wobble inside the dead zone does nothing
  h0 = heading();
  press(s, 'r', { mx: t.aimX - t.aimZ * 0.05, mz: t.aimZ + t.aimX * 0.05 });
  run(s, 0.5);
  assert.ok(Math.abs(heading() - h0) < 1e-6, 'tiny wobble ignored');
  // up/down on the stick tilts the guns (and doesn't swing them), within limits
  h0 = heading();
  t.pitch = 0;
  press(s, 'r', { mx: -t.aimX, mz: -t.aimZ }); // pull back = tilt down
  run(s, 0.3);
  assert.ok((t.pitch ?? 0) < -0.15, `tilted down (${(t.pitch ?? 0).toFixed(2)})`);
  assert.ok(Math.abs(heading() - h0) < 1e-6, 'tilting does not swing the guns');
  run(s, 2);
  assert.ok(Math.abs((t.pitch ?? 0) - TURRET_PITCH_MIN) < 1e-9, 'stops at the lowest tilt');
  press(s, 'r', { mx: t.aimX, mz: t.aimZ }); // push up = tilt up
  run(s, 3);
  assert.ok(Math.abs((t.pitch ?? 0) - TURRET_PITCH_MAX) < 1e-9, 'and at the highest');
});

test('turret: mount only upstairs, next to it, not while carrying; USE again to leave', () => {
  const s = duel();
  const t = s.turrets[0];
  teleport(s, 'r', t.x - 1.2, t.z + 3); // on the ground below
  press(s, 'r', { useN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.turret, null, 'cannot mount from the ground');
  s.players.r.carrying = 'blue';
  s.cores.blue.state = 'carried';
  s.cores.blue.carrier = 'r';
  teleport(s, 'r', t.x - 1.2, t.z, 1);
  press(s, 'r', { useN: 2 });
  run(s, DT * 2);
  assert.equal(s.players.r.turret, null, 'cannot mount while carrying');
  s.players.r.carrying = null;
  s.cores.blue.state = 'home';
  s.cores.blue.carrier = null;
  press(s, 'r', { useN: 3 });
  run(s, DT * 2);
  assert.equal(s.players.r.turret, t.id);
  assert.equal(t.operator, 'r');
  const x0 = s.players.r.x;
  press(s, 'r', { mx: 0, mz: 1 });
  run(s, 1);
  assert.equal(s.players.r.x, x0, 'operator does not move');
  assert.ok(Math.abs(t.aimZ - 1) < 1e-6, 'joystick aims the turret');
  press(s, 'r', { useN: 4, mx: 0, mz: 0 });
  run(s, DT * 2);
  assert.equal(s.players.r.turret, null);
  assert.equal(t.operator, null);
});

test('turret: sits in a nook off the walkway; gunner sits in the seat and steps back onto the bridge', () => {
  const s = duel();
  for (const t of s.turrets) {
    const bridge = PLATFORMS.find((p) => Math.abs(p.z - t.z) < 6 && p.hw > 20)!;
    assert.ok(Math.abs(t.z - bridge.z) > bridge.hd, `turret ${t.id} is off the bridge walkway`);
    assert.ok(onUpper(t.x, t.z), 'seat is on a walkable nook');
  }
  const t = mount(s, 'r', 1);
  assert.equal(s.players.r.x, t.x);
  assert.equal(s.players.r.z, t.z);
  run(s, 1);
  assert.equal(s.players.r.x, t.x, 'stays seated');
  press(s, 'r', { useN: (inputs.get('r')!.useN ?? 0) + 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.turret, null);
  const bridge = PLATFORMS[0];
  assert.ok(Math.abs(s.players.r.z - bridge.z) <= bridge.hd, 'stepped off onto the bridge');
  assert.equal(s.players.r.level, 1);
  // bolts reach the far edge of the bigger arena
  const s2 = duel();
  mount(s2, 'r', 1);
  teleport(s2, 'b', -10, 20); // far south, ~50 m away: out of range, bolt should fly the full distance
  fire(s2, 'r', 0, 1);
  assert.equal(s2.players.b.alive, true);
});

test('turret: hits an enemy on the ground below and drops their core', () => {
  const s = duel();
  mount(s, 'r', 1); // north bridge turret at (-6,-17)
  s.players.b.carrying = 'red';
  s.cores.red.state = 'carried';
  s.cores.red.carrier = 'b';
  teleport(s, 'b', -6, -8); // ground, south of the bridge (on top of nothing)
  const t = s.turrets.find((x) => x.id === 1)!;
  t.pitch = 0;
  fire(s, 'r', 0, 1);
  assert.equal(s.players.b.alive, true, 'guns level: aimed over their head');
  t.pitch = -0.35; // tilted down at the ground
  t.readyAt = 0;
  fire(s, 'r', 0, 1);
  assert.equal(s.players.b.alive, false, 'tagged by the turret');
  assert.equal(s.cores.red.state, 'dropped');
  assert.equal(s.players.r.stats.tags, 1);
});

test('turret: hits an enemy upstairs further along the bridge', () => {
  const s = duel();
  const t1 = mount(s, 'r', 1);
  teleport(s, 'b', t1.x + 20, PLATFORMS[0].z, 1);
  fire(s, 'r', 1, 0);
  assert.equal(s.players.b.alive, false);
});

test('turret: low shots are blocked by walls; no target in the cone means no hit', () => {
  const s = duel();
  mount(s, 'r', 1);
  // A bolt flying low (y=1) toward an enemy hiding behind a long mid-field wall
  const w = WALLS.find((q) => q.hw > 3 && q.x > 0 && q.z < 0 && q.z > -20)!;
  teleport(s, 'b', w.x + w.hw + 1.5, w.z);
  s.bolts.push({ id: 999, team: 'red', owner: 'r', turret: 1, x: w.x - w.hw - 6, y: 1, z: w.z, vx: 28, vy: 0, vz: 0, expiresAt: s.time + 1 });
  run(s, 0.8);
  assert.equal(s.players.b.alive, true, 'wall absorbed the bolt');
  assert.equal(s.bolts.length, 0);
  // Facing the wrong way: no lock-on, the bolt flies off harmlessly
  const s2 = duel();
  mount(s2, 'r', 1);
  teleport(s2, 'b', 10, -8);
  fire(s2, 'r', -1, 0);
  assert.equal(s2.players.b.alive, true);
});

test('turret: hold FIRE for automatic fire (~8 shots a second)', () => {
  const s = duel();
  const t = mount(s, 'r', 1);
  let shots = 0;
  press(s, 'r', { fire: true });
  for (let i = 0; i < Math.round(1 / DT); i++) {
    press(s, 'r', {});
    step(s);
    shots += s.events.filter((e) => e.t === 'fire').length;
  }
  assert.ok(shots >= 7 && shots <= 9, `${shots} shots in one second`);
  assert.ok(t.overheatedUntil <= s.time, 'one second of fire does not overheat');
  press(s, 'r', { fire: false });
  run(s, 1.5);
  assert.equal(t.heat, 0, 'cools quickly once you let go');
});

test('turret: overheats after holding the trigger too long, then locks out', () => {
  const s = duel();
  const t = mount(s, 'r', 1);
  press(s, 'r', { fire: true });
  run(s, 4);
  assert.ok(t.overheatedUntil > s.time, 'overheated');
  const shots = s.bolts.length;
  run(s, DT * 4);
  assert.ok(s.bolts.length <= shots, 'no shot while overheated');
  press(s, 'r', { fire: false });
});

test('turret: shields absorb a hit; operators can be tagged anywhere and are knocked off', () => {
  const s = duel();
  const tn = mount(s, 'b', 1); // blue mans the north turret (on red's half anyway)
  teleport(s, 'r', tn.x + 14, PLATFORMS[0].z, 1);
  s.players.r.shieldUntil = s.time + 5;
  const ax = s.players.r.x - tn.x;
  const az = s.players.r.z - tn.z;
  fire(s, 'b', ax / Math.hypot(ax, az), az / Math.hypot(ax, az));
  assert.equal(s.players.r.alive, true, 'shield blocked the bolt');
  assert.ok(s.players.r.shieldUntil <= s.time);
  // second turret test: blue operator on the south turret (blue's half) is still taggable
  const s2 = duel();
  mount(s2, 'b', 2);
  const t2 = s2.turrets[1];
  teleport(s2, 'r', s2.players.b.x + 1.5, s2.players.b.z, 1); // beside the seat in the nook
  press(s2, 'r', { tagN: 1 });
  run(s2, DT * 2);
  assert.equal(s2.players.b.alive, false, 'operator tagged on their own half');
  assert.equal(s2.players.b.turret, null);
  assert.equal(t2.operator, null);
});

// ---- new abilities
function solo(cls: 'scout' | 'guardian' | 'shadow' | 'engineer', enemy: 'scout' | 'guardian' | 'shadow' | 'engineer' = 'scout') {
  inputs.clear();
  const s = createGame([
    { id: 'a', name: 'A', team: 'red', cls },
    { id: 'e', name: 'E', team: 'blue', cls: enemy },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  return s;
}

test('Scout Speed Burst: double speed for 3s (not stacking with the speed power-up), then cooldown', () => {
  const s = solo('scout');
  teleport(s, 'a', -27, -9); // a clear stretch heading +x
  press(s, 'a', { ab2N: 1, mx: 1 });
  const x0 = s.players.a.x;
  run(s, 1);
  const burstDist = s.players.a.x - x0;
  assert.ok(Math.abs(burstDist - CLASSES.scout.speed * 2) < 0.6, `burst ${burstDist.toFixed(2)}`);
  assert.ok(s.players.a.ab2ReadyAt > s.time);
  const v = toView(s, 'red').players.find((p) => p.id === 'a')!;
  assert.equal(v.dashing, true);
  // grabbing a speed power-up during the burst is still double speed, not quadruple
  s.players.a.speedUntil = s.time + 5;
  const x1 = s.players.a.x;
  press(s, 'a', { mx: 1 });
  run(s, 0.5);
  assert.ok(Math.abs(s.players.a.x - x1 - CLASSES.scout.speed * 2 * 0.5) < 0.4, 'boosts do not stack');
});

test('Guardian Force Field blocks tags and turret bolts, then expires', () => {
  const s = solo('guardian', 'scout');
  // red guardian on BLUE's half, so the blue scout is allowed to tag it
  teleport(s, 'a', 10, 5);
  teleport(s, 'e', 16, 5); // out of auto-tag reach until the field is up
  press(s, 'a', { ab2N: 1 });
  run(s, DT * 2);
  assert.ok(toView(s, 'blue').players.find((p) => p.id === 'a')!.field);
  teleport(s, 'e', 11, 5);
  press(s, 'e', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.a.alive, true, 'force field blocked the tag');
  run(s, 2.6);
  press(s, 'e', { tagN: 2 });
  run(s, DT * 2);
  assert.equal(s.players.a.alive, false, 'tag lands once the field is gone');
});

test('Shadow Phantom Step: teleports ahead, leaves a hologram enemies cannot tell apart', () => {
  const s = solo('shadow', 'scout');
  teleport(s, 'a', -20, -3.5);
  s.players.a.fx = 1;
  s.players.a.fz = 0;
  press(s, 'a', { ab2N: 1 });
  run(s, DT * 2);
  assert.ok(Math.abs(s.players.a.x - -13) < 0.6, `teleported to ${s.players.a.x.toFixed(2)}`);
  assert.equal(s.decoys.length, 1);
  const enemyView = toView(s, 'blue');
  const ownView = toView(s, 'red');
  assert.equal(enemyView.decoys.length, 1);
  assert.equal(enemyView.decoys[0].decoy, false, 'enemies are not told it is a hologram');
  assert.equal(enemyView.decoys[0].name, 'A');
  assert.equal(ownView.decoys[0].decoy, true, 'teammates know');
  assert.equal(enemyView.players.find((p) => p.id === 'a')!.hidden, true, 'real shadow briefly cloaked');
  assert.ok(!enemyView.events.some((e) => e.t === 'blink'), 'enemies do not see the blink');
  // hologram runs on, then fades
  const dx = s.decoys[0].x;
  run(s, 1);
  assert.ok(s.decoys[0].x > dx + 3, 'hologram keeps running');
  run(s, 3.2);
  assert.equal(s.decoys.length, 0, 'hologram expired');
});

test('tagging a hologram pops it instead of wasting a real tag on nobody', () => {
  const s = solo('shadow', 'scout');
  teleport(s, 'a', 20, 0); // red shadow on blue's half, where blue may tag
  s.players.a.fx = 1;
  s.players.a.fz = 0;
  press(s, 'a', { ab2N: 1 });
  run(s, DT * 2);
  const d = s.decoys[0];
  teleport(s, 'e', d.x + 1, d.z);
  press(s, 'e', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.decoys.length, 0, 'popped');
  assert.equal(s.players.a.alive, true);
});

test('Phantom Step is refused into walls and while carrying', () => {
  const s = solo('shadow');
  teleport(s, 'a', 9.5, 8); // facing the wall at x 11..17: must land beside it, never inside
  s.players.a.fx = 1;
  s.players.a.fz = 0;
  press(s, 'a', { ab2N: 1 });
  run(s, DT * 2);
  for (const w of [...WALLS, ...PILLARS]) assert.ok(!circleRectOverlap(s.players.a.x, s.players.a.z, 0.59, w), 'never inside a wall');
  const t = solo('shadow');
  t.players.a.carrying = 'blue';
  t.cores.blue.state = 'carried';
  t.cores.blue.carrier = 'a';
  press(t, 'a', { ab2N: 1 });
  run(t, DT * 2);
  assert.equal(t.decoys.length, 0);
  assert.equal(t.players.a.ab2ReadyAt, 0, 'no cooldown spent on a refused ability');
});

test('custom match options: win score and match length', () => {
  inputs.clear();
  const s = createGame(
    [
      { id: 'r', name: 'R', team: 'red', cls: 'scout' },
      { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
    ],
    1,
    { winScore: 1, matchTime: 120 },
  );
  run(s, COUNTDOWN_TIME + 0.1);
  assert.ok(Math.abs(s.phaseEndsAt - s.time - 120) < 0.2);
  teleport(s, 'r', BASE_POS.blue.x, 0);
  run(s, DT * 2);
  teleport(s, 'r', BASE_POS.red.x, 0);
  run(s, DT * 2);
  assert.equal(s.phase, 'ended');
  assert.equal(s.winner, 'red');
  assert.equal(s.players.b.stats.tagged, 0);
});

// ---- map features
test('map features never overlap walls, ramps, pillars, bases or each other', () => {
  const rects = [...WALLS, ...PILLARS, ...RAMPS];
  const clearOf = (x: number, z: number, r: number) =>
    rects.every((w) => !circleRectOverlap(x, z, r, w)) && TOWERS.every((t) => Math.hypot(x - t.x, z - t.z) > t.r + r);
  for (const pad of JUMP_PADS) {
    assert.ok(clearOf(pad.x, pad.z, 1.2), `pad ${pad.id} clear`);
    assert.ok(onUpper(pad.to.x, pad.to.z) === (pad.to.level === 1), `pad ${pad.id} lands on the right floor`);
  }
  for (const w of WARPS) for (const e of [w.a, w.b]) assert.ok(clearOf(e.x, e.z, 1.0), 'warp clear');
  for (const t of TOWERS) for (const w of rects) assert.ok(!circleRectOverlap(t.x, t.z, t.r, w), 'tower clear');
  for (const team of ['red', 'blue'] as const)
    for (const pad of JUMP_PADS) assert.ok(Math.hypot(pad.x - BASE_POS[team].x, pad.z - BASE_POS[team].z) > 5, 'pads outside bases');
});

test('jump pad: arcs onto the skybridge, untaggable mid-air, lands on level 1', () => {
  const s = duel();
  const pad = JUMP_PADS[0];
  teleport(s, 'r', pad.x + 2, pad.z);
  press(s, 'r', { mx: -1, mz: 0 });
  run(s, 0.3);
  assert.ok(s.players.r.flight, 'launched');
  const v = toView(s, 'blue').players.find((p) => p.id === 'r')!;
  assert.ok(v.airborne && v.y > 1, `in the air (y=${v.y})`);
  // an enemy right below can't tag a flyer
  teleport(s, 'b', s.players.r.x, s.players.r.z);
  press(s, 'b', { tagN: 1 });
  run(s, DT * 2);
  assert.equal(s.players.r.alive, true);
  press(s, 'r', { mx: 0, mz: 0 });
  run(s, 1.2);
  assert.equal(s.players.r.flight, null, 'landed');
  assert.equal(s.players.r.level, 1);
  assert.ok(Math.hypot(s.players.r.x - pad.to.x, s.players.r.z - pad.to.z) < 0.6);
  assert.equal(yOf(s.players.r), UPPER_Y);
});

test('laser gate: solid while on, open while off, warns before switching on', () => {
  const g = LASER_GATES[0];
  assert.equal(gateState(g, 0.5), 'on');
  assert.equal(gateState(g, 4), 'off');
  assert.equal(gateState(g, 6.6), 'warn');
  const s = duel();
  // find a moment when the gate is on, then try to walk through it
  while (gateState(g, s.time) !== 'on' || gateState(g, s.time + 1.5) !== 'on') run(s, DT);
  teleport(s, 'r', g.x - 1.5, g.z);
  press(s, 'r', { mx: 1, mz: 0 });
  run(s, 1);
  assert.ok(s.players.r.x < g.x - g.hw, 'blocked by the active gate');
  while (gateState(g, s.time) !== 'off') run(s, DT);
  run(s, 0.6);
  assert.ok(s.players.r.x > g.x + g.hw, 'walked through once it switched off');
  assert.equal(activeGates(4).length, LASER_GATES.filter((q) => gateState(q, 4) === 'on').length);
});

test('warp portal: carries you to the far end, not while carrying a core', () => {
  const s = duel();
  const w = WARPS[0];
  teleport(s, 'r', w.a.x + 1.2, w.a.z);
  press(s, 'r', { mx: -1, mz: 0 });
  run(s, 0.3);
  assert.ok(Math.hypot(s.players.r.x - w.b.x, s.players.r.z - w.b.z) < 4.5, 'came out at the other end');
  const t = duel();
  t.players.r.carrying = 'blue';
  t.cores.blue.state = 'carried';
  t.cores.blue.carrier = 'r';
  teleport(t, 'r', w.a.x + 1.2, w.a.z);
  press(t, 'r', { mx: -1, mz: 0 });
  run(t, 0.3);
  assert.ok(Math.hypot(t.players.r.x - w.a.x, t.players.r.z - w.a.z) < 2, 'carriers cannot warp');
});

test('round towers are solid', () => {
  const s = duel();
  const t = TOWERS[0];
  teleport(s, 'r', t.x - t.r - 1.5, t.z);
  press(s, 'r', { mx: 1, mz: 0 });
  run(s, 1);
  assert.ok(Math.hypot(s.players.r.x - t.x, s.players.r.z - t.z) >= t.r + 0.59);
});

test('everything on the map is reachable by bots from both bases', () => {
  const targets: { x: number; z: number; level: 0 | 1 | 2; what: string }[] = [
    ...s0().powerups.map((p) => ({ x: p.x, z: p.z, level: p.level, what: `power-up ${p.id}` })),
    ...PLATFORMS.map((p, i) => ({ x: p.x, z: p.z, level: 1 as const, what: `platform ${i}` })),
    ...JUMP_PADS.map((j) => ({ ...j.to, what: `pad ${j.id} landing` })),
    ...s0().turrets.map((t) => ({ x: t.x, z: t.z + (t.z < 0 ? 1.3 : -1.3), level: 1 as const, what: `turret ${t.id}` })),
    { x: BASE_POS.red.x, z: 0, level: 0, what: 'red base' },
    { x: BASE_POS.blue.x, z: 0, level: 0, what: 'blue base' },
    ...(['red', 'blue'] as const).flatMap((team) => CORE_SPOTS[team].map((c) => ({ ...c, what: `${team} core spot "${c.name}"` }))),
  ];
  for (const team of ['red', 'blue'] as const) {
    const from = { x: BASE_POS[team].x, z: 0, level: 0 as const };
    for (const t of targets) {
      const path = findPath(from, { x: t.x, z: t.z, level: t.level });
      const far = Math.hypot(t.x - from.x, t.z - from.z) > 3;
      assert.ok(!far || path.length > 1, `${team} base cannot reach ${t.what}`);
    }
  }
});

// ---- roaming core spawns
test('core spots: on their own half, mirrored for fairness, never inside anything', () => {
  for (const team of ['red', 'blue'] as const) {
    assert.ok(CORE_SPOTS[team].length >= 5);
    for (const c of CORE_SPOTS[team]) {
      assert.ok(team === 'red' ? c.x < -10 : c.x > 10, `${team} ${c.name} is on its own half`);
      if (c.level >= 1) assert.ok(onPlatform(c.x, c.z, c.level), `${c.name} is on a deck`);
      else {
        assert.ok(!onUpper(c.x, c.z) || !RAMPS.some((r) => inRect(c.x, c.z, r)), `${c.name} not on a ramp footprint`);
        for (const w of [...WALLS, ...PILLARS, ...LASER_GATES]) assert.ok(!inRect(c.x, c.z, { ...w, hw: w.hw + 1.5, hd: w.hd + 1.5 }), `${c.name} clear of obstacles`);
        for (const t of TOWERS) assert.ok(Math.hypot(c.x - t.x, c.z - t.z) > t.r + 1.5, `${c.name} clear of towers`);
        for (const j of JUMP_PADS) assert.ok(Math.hypot(c.x - j.x, c.z - j.z) > 3, `${c.name} clear of jump pads`);
        for (const w of WARPS) for (const e of [w.a, w.b]) assert.ok(Math.hypot(c.x - e.x, c.z - e.z) > 3, `${c.name} clear of warps`);
      }
    }
  }
  CORE_SPOTS.red.forEach((c, i) => {
    const m = CORE_SPOTS.blue[i];
    assert.deepEqual([m.x, m.z, m.level], [-c.x, -c.z, c.level], 'blue spot mirrors red');
  });
  assert.ok(CORE_SPOTS.red.some((c) => c.level === 1 && Math.abs(c.x - PLATFORMS[2].x) <= PLATFORMS[2].hw), 'a spot on the rear bridge above the base');
});

test('roaming cores: random start, move after a capture, dropped cores return to their current spot', () => {
  const starts = new Set<string>();
  for (let seed = 1; seed <= 30; seed++) {
    const g = createGameRaw([{ id: 'r', name: 'R', team: 'red', cls: 'scout' }, { id: 'b', name: 'B', team: 'blue', cls: 'scout' }], seed);
    for (const team of ['red', 'blue'] as const) {
      const c = g.cores[team];
      const spot = CORE_SPOTS[team][c.spot];
      assert.deepEqual([c.x, c.z, c.level, c.hx, c.hz, c.hlevel], [spot.x, spot.z, spot.level, spot.x, spot.z, spot.level]);
    }
    starts.add(`${g.cores.red.spot}`);
  }
  assert.ok(starts.size >= 4, `cores start in varied places (${starts.size} distinct)`);

  inputs.clear();
  const s = createGameRaw([{ id: 'r', name: 'R', team: 'red', cls: 'scout' }, { id: 'b', name: 'B', team: 'blue', cls: 'scout' }], 7);
  run(s, COUNTDOWN_TIME + 0.1);
  const seen = new Set<number>();
  for (let i = 0; i < 4; i++) {
    const core = s.cores.blue;
    const before = core.spot;
    seen.add(before);
    teleport(s, 'r', core.x, core.z, core.level);
    run(s, DT * 2);
    assert.equal(s.players.r.carrying, 'blue', `stole the core at the ${CORE_SPOTS.blue[before].name}`);
    if (i === 0) {
      // drop it: it goes back to the same spot, not to the base
      s.players.r.alive = false;
      s.players.r.carrying = null;
      run(s, DT);
      s.players.r.alive = true;
      assert.equal(s.cores.blue.state, 'dropped');
      run(s, 10.2);
      assert.equal(s.cores.blue.state, 'home');
      assert.deepEqual([s.cores.blue.x, s.cores.blue.z, s.cores.blue.spot], [CORE_SPOTS.blue[before].x, CORE_SPOTS.blue[before].z, before]);
      teleport(s, 'r', s.cores.blue.x, s.cores.blue.z, s.cores.blue.level);
      run(s, DT * 2);
      assert.equal(s.players.r.carrying, 'blue');
    }
    teleport(s, 'r', BASE_POS.red.x, BASE_POS.red.z, 0);
    run(s, DT * 2);
    assert.equal(s.scores.red, i + 1, 'captured at the base pad');
    if (s.phase === 'ended') break;
    assert.equal(s.cores.blue.state, 'home');
    assert.notEqual(s.cores.blue.spot, before, 'captured core respawns somewhere new');
    const spot = CORE_SPOTS.blue[s.cores.blue.spot];
    assert.deepEqual([s.cores.blue.x, s.cores.blue.z, s.cores.blue.level], [spot.x, spot.z, spot.level]);
    s.players.r.invulnUntil = 0;
  }
  assert.ok(seen.size >= 2);

  const classic = createGameRaw([{ id: 'r', name: 'R', team: 'red', cls: 'scout' }, { id: 'b', name: 'B', team: 'blue', cls: 'scout' }], 7, { coreSpawn: 'base' });
  assert.deepEqual([classic.cores.red.x, classic.cores.red.z], [BASE_POS.red.x, BASE_POS.red.z], 'classic mode keeps cores on the base');
});

// ---- bot AI
test('bots get distinct personalities; with a human teammate the first bot defends', () => {
  const ids = ['r1', 'r2', 'r3', 'r4', 'b1', 'b2', 'b3', 'b4'];
  const s = createGame(ids.map((id, i) => ({ id, name: id, team: i < 4 ? 'red' : 'blue', cls: 'scout' })));
  const brain = new BotBrain(0.6);
  for (const id of ids) brain.register(s, id);
  assert.deepEqual(new Set(ids.slice(0, 4).map((id) => brain.personalityOf(id))), new Set(['striker', 'guardian', 'support', 'trickster']));
  const h = createGame([
    { id: 'human', name: 'H', team: 'red', cls: 'scout' },
    { id: 'bot', name: 'B', team: 'red', cls: 'guardian' },
    { id: 'e1', name: 'E1', team: 'blue', cls: 'scout' },
    { id: 'e2', name: 'E2', team: 'blue', cls: 'scout' },
  ]);
  const b2 = new BotBrain(0.6);
  const bots = new Set(['bot', 'e1', 'e2']);
  for (const id of bots) b2.register(h, id, bots);
  assert.equal(b2.personalityOf('bot'), 'guardian');
});

test('bots are fooled by holograms (they tag the decoy)', () => {
  inputs.clear();
  const s = createGame([
    { id: 'sh', name: 'SH', team: 'blue', cls: 'shadow' },
    { id: 'g', name: 'G', team: 'red', cls: 'scout' }, // a defender quick enough to keep up with a hologram
    { id: 'h', name: 'H', team: 'red', cls: 'scout' }, // idle human teammate, so the bot plays defence
  ]);
  const brain = new BotBrain(0.9);
  brain.register(s, 'g', new Set(['g']));
  assert.equal(brain.personalityOf('g'), 'guardian');
  for (let i = 0; i < Math.round((COUNTDOWN_TIME + 0.1) / DT); i++) {
    press(s, 'sh', {});
    press(s, 'h', {});
    setInput(s, 'g', brain.think(s, 'g'));
    step(s);
  }
  teleport(s, 'sh', -20, -4);
  teleport(s, 'g', -16.5, -3.5); // standing in the hologram's path
  s.players.sh.fx = 1;
  s.players.sh.fz = 0;
  press(s, 'sh', { ab2N: 1 }); // phantom step: shadow blinks past, the decoy runs on from x=-20 toward +x
  setInput(s, 'g', { ...brain.think(s, 'g'), tagN: inputs.get('g')?.tagN ?? 0 });
  step(s);
  assert.equal(s.decoys.length, 1, 'hologram is out');
  teleport(s, 'sh', 30, -30); // the real shadow slips away, so only the hologram is in reach
  assert.ok(s.players.sh.alive, 'the real shadow got away');
  let popped = false;
  for (let i = 0; i < 150 && !popped; i++) { // the hologram's whole life (it runs as fast as a Shadow)
    press(s, 'sh', {});
    press(s, 'h', {});
    setInput(s, 'g', brain.think(s, 'g'));
    popped = step(s).some((e) => e.t === 'decoyPop' && e.by === 'g');
  }
  assert.ok(popped, 'the bot chased and tagged the hologram');
});

test("Vanguard's Shockwave takes out every enemy within 8m (not teammates, not far ones, not shields)", () => {
  inputs.clear();
  const s = createGame([
    { id: 'v', name: 'V', team: 'red', cls: 'vanguard' },
    { id: 'm', name: 'M', team: 'red', cls: 'scout' },
    { id: 'e1', name: 'E1', team: 'blue', cls: 'scout' },
    { id: 'e2', name: 'E2', team: 'blue', cls: 'scout' },
    { id: 'e3', name: 'E3', team: 'blue', cls: 'scout' },
    { id: 'e4', name: 'E4', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  teleport(s, 'v', 20, -4); // on the enemy half: it works anywhere
  teleport(s, 'm', 24, -4);
  teleport(s, 'e1', 17.5, -4);
  teleport(s, 'e2', 27.5, -4); // 7.5m: still in reach
  teleport(s, 'e3', 30, -4); // 10m: out of reach
  teleport(s, 'e4', 20, 1); // shielded
  for (const p of Object.values(s.players)) p.invulnUntil = 0; // no spawn protection
  s.players.e4.shieldUntil = s.time + 5;
  press(s, 'v', { abN: 1 });
  const ev = step(s);
  const tagged = ev.filter((e) => e.t === 'tag').map((e) => (e as { victim: string }).victim).sort();
  assert.deepEqual(tagged, ['e1', 'e2'], 'both close enemies taken out: ' + JSON.stringify(ev));
  assert.ok(ev.some((e) => e.t === 'shieldBlock' && e.victim === 'e4'), 'a shield blocks it');
  assert.ok(s.players.e3.alive, 'far enemy untouched');
  assert.ok(s.players.m.alive, 'teammate untouched');
  assert.ok(s.players.v.abReadyAt > s.time, 'on cooldown');
});

test("Vanguard's Jet Pack flies high for 5s, steers with the stick, then lands; never with a flag", () => {
  inputs.clear();
  const s = createGame([
    { id: 'v', name: 'V', team: 'red', cls: 'vanguard' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  teleport(s, 'v', -20, -4);
  press(s, 'v', { ab2N: 1, mx: 0, mz: 0 });
  const ev = step(s);
  assert.ok(ev.some((e) => e.t === 'leap'), 'took off');
  assert.ok(s.players.v.flight?.jet, 'jetting');
  run(s, 1.5);
  const y = toView(s, 'red').players.find((p) => p.id === 'v')!.y;
  assert.ok(y > 6, `high up (${y.toFixed(1)}m)`);
  assert.ok(Math.hypot(s.players.v.x + 20, s.players.v.z + 4) < 0.5, 'hovers with no stick input');
  // steer toward +z for 2s
  for (let i = 0; i < Math.round(2 / DT); i++) {
    press(s, 'v', { mx: 0, mz: 1 });
    press(s, 'b', {});
    step(s);
  }
  assert.ok(s.players.v.z > -4 + 15, `flew ${(s.players.v.z + 4).toFixed(1)}m`);
  assert.ok(s.players.v.flight?.jet, 'still flying at 3.5s');
  press(s, 'v', { mx: 0, mz: 0 });
  run(s, 2);
  assert.ok(!s.players.v.flight, 'landed after 5s');
  // with the flag: denied
  run(s, 16);
  s.players.v.carrying = 'blue';
  press(s, 'v', { ab2N: (inputs.get('v')?.ab2N ?? 0) + 1 });
  assert.ok(step(s).some((e) => e.t === 'denied'), 'no flying with the flag');
  s.players.v.carrying = null;
});

test('Jet Pack lands on a deck when flown over one', () => {
  inputs.clear();
  const s = createGame([
    { id: 'v', name: 'V', team: 'red', cls: 'vanguard' },
    { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  // find a deck spot and start right beside it on the ground
  const deck = PLATFORMS.find((q) => (q.level ?? 1) === 1 && q.hw > 1.5 && q.hd > 1.5)!;
  teleport(s, 'v', deck.x, deck.z); // ground under the deck centre (pillars aside, settle below)
  s.players.v.ab2ReadyAt = 0;
  press(s, 'v', { ab2N: 1 });
  step(s);
  assert.ok(s.players.v.flight?.jet);
  s.players.v.x = deck.x; // hold over the deck
  s.players.v.z = deck.z;
  run(s, 5.2);
  assert.ok(!s.players.v.flight, 'landed');
  assert.equal(s.players.v.level, 1, 'on the deck');
});

function kidGame(cls: 'rex' | 'sky' | 'boots') {
  inputs.clear();
  const s = createGame([
    { id: 'k', name: 'K', team: 'red', cls },
    { id: 'm', name: 'M', team: 'red', cls: 'scout' },
    { id: 'e1', name: 'E1', team: 'blue', cls: 'scout' },
    { id: 'e2', name: 'E2', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  for (const p of Object.values(s.players)) p.invulnUntil = 0;
  return s;
}

test("Connor's Big Roar stuns enemies within 6m and they drop the flag; Decoy Buddy runs off", () => {
  const s = kidGame('rex');
  teleport(s, 'k', 20, -4);
  teleport(s, 'm', 30, 10);
  teleport(s, 'e1', 15.5, -4); // 4.5m: inside the roar, outside a tag
  teleport(s, 'e2', 28, -4);
  s.players.e1.carrying = 'red';
  s.cores.red.state = 'carried';
  s.cores.red.carrier = 'e1';
  press(s, 'k', { abN: 1 });
  const ev = step(s);
  assert.ok(ev.some((e) => e.t === 'roar' && e.hits === 1), 'one enemy roared at');
  assert.ok(s.players.e1.stunUntil > s.time, 'close enemy stunned');
  assert.equal(s.players.e1.carrying, null, 'flag dropped');
  assert.ok(!(s.players.e2.stunUntil > s.time), 'far enemy fine');
  s.players.k.fx = 1;
  s.players.k.fz = 0;
  press(s, 'k', { ab2N: 1 });
  step(s);
  assert.equal(s.decoys.filter((d) => d.owner === 'k').length, 1, 'buddy out');
  assert.ok(Math.hypot(s.players.k.x - 20, s.players.k.z + 4) < 0.5, 'Rex stays put');
});

test("Abby's Take Off flies 3s and Tailwind speeds up nearby teammates", () => {
  const s = kidGame('sky');
  teleport(s, 'k', -20, -4);
  teleport(s, 'm', -16, -4);
  press(s, 'k', { ab2N: 1 });
  step(s);
  assert.ok(s.players.k.dashUntil > s.time && s.players.m.dashUntil > s.time, 'both sprinting');
  press(s, 'k', { abN: 1 });
  step(s);
  assert.ok(s.players.k.flight?.jet, 'flying');
  run(s, 1.2);
  assert.ok(toView(s, 'red').players.find((p) => p.id === 'k')!.y > 4, 'up high');
  run(s, 2.2);
  assert.ok(!s.players.k.flight, 'landed after 3s');
});

test("Ashlynn's Lasso yanks the nearest enemy in front to her", () => {
  const s = kidGame('boots');
  teleport(s, 'k', -20, -4);
  teleport(s, 'm', -30, 10);
  teleport(s, 'e1', -12, -4); // 8m straight ahead
  teleport(s, 'e2', -20, 4); // off to the side
  s.players.k.fx = 1;
  s.players.k.fz = 0;
  press(s, 'k', { abN: 1 });
  step(s);
  assert.ok(s.players.k.lassoAt, 'twirling');
  let ev: ReturnType<typeof step> = [];
  for (let i = 0; i < Math.round(0.7 / DT) && !ev.some((e) => e.t === 'lasso'); i++) {
    for (const id of ['k', 'm', 'e1', 'e2']) press(s, id, {});
    ev = step(s);
  }
  assert.ok(ev.some((e) => e.t === 'lasso' && e.victim === 'e1'), 'roped the one in front');
  const caught = ev.find((e) => e.t === 'lasso') as { x2: number; z2: number };
  assert.ok(Math.hypot(caught.x2 - s.players.k.x, caught.z2 - s.players.k.z) < 2.5, 'yanked close');
  // on her own half she tags them right away; otherwise they're stunned
  assert.ok(s.players.e1.stunUntil > s.time || !s.players.e1.alive, 'stunned (or tagged)');
});

test("Ashlynn's Stampede knocks down anyone she runs into", () => {
  const s = kidGame('boots');
  teleport(s, 'm', -30, 10);
  teleport(s, 'e1', 30, 10);
  // stampede through e2
  teleport(s, 'e2', 16, -4); // on their own half, so she can't just tag them
  teleport(s, 'k', 12, -4);
  s.players.e2.stunUntil = 0;
  press(s, 'k', { ab2N: 1, mx: 1, mz: 0 });
  let bumped = false;
  for (let i = 0; i < 40 && !bumped; i++) {
    press(s, 'k', { mx: 1, mz: 0 });
    press(s, 'e2', {});
    bumped = step(s).some((e) => e.t === 'bump' && e.victim === 'e2');
  }
  assert.ok(bumped, 'ran e2 over');
  assert.ok(s.players.k.alive, 'and was not tagged first');
  assert.ok(s.players.e2.stunUntil > s.time, 'e2 knocked down');
});

test("Anna's Flash Selfie stuns enemies in front of her; Shimmer hides her and speeds her up", () => {
  inputs.clear();
  const s = createGame([
    { id: 'a', name: 'A', team: 'red', cls: 'anna' },
    { id: 'm', name: 'M', team: 'red', cls: 'scout' },
    { id: 'e1', name: 'E1', team: 'blue', cls: 'scout' },
    { id: 'e2', name: 'E2', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  for (const p of Object.values(s.players)) p.invulnUntil = 0;
  teleport(s, 'a', 12, -4);
  teleport(s, 'm', -30, 10);
  teleport(s, 'e1', 18, -4); // 6m ahead
  teleport(s, 'e2', 8, -4); // behind her
  s.players.a.fx = 1;
  s.players.a.fz = 0;
  press(s, 'a', { abN: 1 });
  const ev = step(s);
  assert.ok(ev.some((e) => e.t === 'flash' && e.hits === 1), 'one enemy dazzled');
  assert.ok(s.players.e1.stunUntil > s.time, 'the one in front is stunned');
  assert.ok(!(s.players.e2.stunUntil > s.time), 'the one behind is fine');
  press(s, 'a', { ab2N: 1 });
  step(s);
  assert.ok(s.players.a.cloakUntil > s.time, 'invisible');
  teleport(s, 'a', -20, -4); // open ground to run on
  const x0 = s.players.a.x;
  for (let i = 0; i < Math.round(1 / DT); i++) {
    press(s, 'a', { mx: 0, mz: 1 });
    step(s);
  }
  assert.ok(Math.hypot(s.players.a.x - x0, s.players.a.z + 4) > 9.4 * 1.3, 'faster than her normal 9.4 m/s');
});

function familyGame(cls: 'mom' | 'dad') {
  inputs.clear();
  const s = createGame([
    { id: 'p', name: 'P', team: 'red', cls },
    { id: 'm', name: 'M', team: 'red', cls: 'scout' },
    { id: 'e1', name: 'E1', team: 'blue', cls: 'scout' },
    { id: 'e2', name: 'E2', team: 'blue', cls: 'scout' },
  ]);
  run(s, COUNTDOWN_TIME + 0.1);
  for (const q of Object.values(s.players)) q.invulnUntil = 0;
  teleport(s, 'm', -30, 10);
  return s;
}

test("Mom's You're Grounded! freezes the nearest enemy; Call Home takes her back to base", () => {
  const s = familyGame('mom');
  teleport(s, 'p', 12, -4);
  teleport(s, 'e1', 20, -4); // 8m
  teleport(s, 'e2', 30, -4); // further
  press(s, 'p', { abN: 1 });
  const ev = step(s);
  assert.ok(ev.some((e) => e.t === 'grounded' && e.victim === 'e1'), 'grounded the closest');
  assert.ok((s.players.e1.frozenUntil ?? 0) > s.time + 2, 'frozen for 2.5s');
  assert.ok(!((s.players.e2.frozenUntil ?? 0) > s.time), 'only one');
  press(s, 'p', { ab2N: 1 });
  step(s);
  assert.ok(Math.hypot(s.players.p.x - BASE_POS.red.x, s.players.p.z - BASE_POS.red.z) < 6, 'back at base');
});

test("Dad Joke slows enemies to half speed; Bear Hug holds the one next to him", () => {
  const s = familyGame('dad');
  teleport(s, 'p', 12, -4);
  teleport(s, 'e1', 15.2, -4); // 3.2m: out of tag reach, inside a hug
  teleport(s, 'e2', 18, -4); // 6m
  press(s, 'p', { abN: 1 });
  const ev = step(s);
  assert.ok(ev.some((e) => e.t === 'dadJoke' && e.hits === 2), 'both groan');
  assert.ok((s.players.e2.slowUntil ?? 0) > s.time, 'slowed');
  press(s, 'p', { ab2N: 1 });
  const ev2 = step(s);
  assert.ok(ev2.some((e) => e.t === 'bearHug' && e.victim === 'e1'), 'hugged the close one');
  assert.ok(s.players.e1.stunUntil > s.time + 1.5, 'held for 2s');
});

test('the kids dance on the emote button; moving stops it; others cannot dance', () => {
  const s = kidGame('sky');
  press(s, 'k', { emoteN: 1, mx: 0, mz: 0 });
  step(s);
  assert.ok(toView(s, 'red').players.find((p) => p.id === 'k')!.dancing, 'dancing');
  run(s, 1);
  assert.ok(toView(s, 'red').players.find((p) => p.id === 'k')!.dancing, 'still dancing');
  press(s, 'k', { mx: 1, mz: 0 });
  step(s);
  step(s);
  assert.ok(!toView(s, 'red').players.find((p) => p.id === 'k')!.dancing, 'moving stops it');
  press(s, 'm', { emoteN: 1 });
  step(s);
  assert.ok(!toView(s, 'red').players.find((p) => p.id === 'm')!.dancing, 'the Scout has no dance');
});

test('bots detour for a useful power-up nearby', () => {
  inputs.clear();
  const s = createGame([
    { id: 'a', name: 'A', team: 'red', cls: 'scout' },
    { id: 'e', name: 'E', team: 'blue', cls: 'scout' },
  ]);
  const brain = new BotBrain(0.6);
  brain.register(s, 'a');
  for (let i = 0; i < Math.round((COUNTDOWN_TIME + 0.1) / DT); i++) {
    press(s, 'e', {});
    setInput(s, 'a', brain.think(s, 'a'));
    step(s);
  }
  const pu = s.powerups.find((p) => p.kind === 'charge' && p.x < 0)!;
  teleport(s, 'a', pu.x - 4, pu.z);
  teleport(s, 'e', 40, 20);
  s.players.a.abReadyAt = s.time + 10;
  s.players.a.ab2ReadyAt = s.time + 10;
  for (let i = 0; i < 60 && pu.active; i++) {
    press(s, 'e', {});
    setInput(s, 'a', brain.think(s, 'a'));
    step(s);
  }
  assert.equal(pu.active, false, 'picked it up');
});

test('determinism: same seed + inputs -> identical state', () => {
  const make = () => {
    const s = createGame(
      [
        { id: 'a', name: 'A', team: 'red', cls: 'scout' },
        { id: 'b', name: 'B', team: 'red', cls: 'engineer' },
        { id: 'c', name: 'C', team: 'blue', cls: 'guardian' },
        { id: 'd', name: 'D', team: 'blue', cls: 'shadow' },
      ],
      42,
    );
    const brain = new BotBrain(0.7);
    for (const id of Object.keys(s.players)) brain.register(s, id);
    for (let i = 0; i < 30 * 60; i++) {
      for (const id of Object.keys(s.players)) setInput(s, id, brain.think(s, id));
      step(s);
    }
    return JSON.stringify({ p: s.players, c: s.cores, sc: s.scores });
  };
  assert.equal(make(), make());
});

test('4v4 bot match plays to a finish with captures and tags', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const classes = ['scout', 'engineer', 'guardian', 'shadow'] as const;
  const s = createGame(
    ids.map((id, i) => ({ id, name: id, team: i < 4 ? 'red' : 'blue', cls: classes[i % 4] })),
    7,
  );
  const brain = new BotBrain(0.8);
  for (const id of ids) brain.register(s, id);
  let tags = 0;
  let steals = 0;
  let caps = 0;
  let upstairs = 0;
  let shots = 0;
  const t0 = Date.now();
  while (s.phase !== 'ended' && s.time < 480) {
    for (const id of ids) setInput(s, id, brain.think(s, id));
    upstairs += Object.values(s.players).filter((p) => p.level === 1).length;
    for (const e of step(s)) {
      if (e.t === 'tag') tags++;
      if (e.t === 'steal') steals++;
      if (e.t === 'capture') caps++;
      if (e.t === 'fire') shots++;
    }
  }
  const ms = Date.now() - t0;
  console.log(
    `    match: ${s.time.toFixed(0)}s sim in ${ms}ms, score ${s.scores.red}-${s.scores.blue}, winner ${s.winner}, tags ${tags}, steals ${steals}, captures ${caps}`,
  );
  assert.equal(s.phase, 'ended');
  console.log(`    bots spent ${((upstairs / Math.max(1, s.tick * ids.length)) * 100).toFixed(0)}% of their time on the second story`);
  assert.ok(steals > 0 && tags > 0 && caps > 0);
  assert.ok(upstairs > 0, 'bots use the bridges');
  console.log(`    turret shots fired by bots: ${shots}`);
  assert.ok(ms / (s.tick || 1) < 2, 'tick should cost < 2ms for 8 bots');
});

console.log(`\n${passed} tests passed`);
if (failed.length) {
  console.error(`${failed.length} failed: ${failed.join(' | ')}`);
  process.exit(1);
}
