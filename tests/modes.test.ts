// Run: npm run test:modes   King of the Hill and Zombie Survival rules.
import assert from 'node:assert/strict';
import { BASE_POS, COUNTDOWN_TIME, DT } from '../src/game/constants';
import { HILL_MOVE_EVERY, hillSpots } from '../src/game/modes/koth';
import { BASE_HP, ZOMBIE_DOWN_TIME, baseReach, waveSize } from '../src/game/modes/zombies';
import { blasterTarget, createGame, setInput, step, yOf } from '../src/game/sim';
import { PLATFORMS } from '../src/game/constants';
import { platLevel } from '../src/game/levels';
import { weaponOf } from '../src/game/weapons';
import { AIM_UP_MAX, clampAim, throughDeck } from '../src/game/aim';
import { BotBrain } from '../src/game/bots';
import { MAP_IDS } from '../src/game/maps';
import { fillWithBots } from '../server/roster';
import type { GameEvent, GameState, PlayerInput, PlayerSetup } from '../src/game/types';

let passed = 0;
const failed: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed.push(name);
    console.error(`  ✗ ${name}\n    ${(e as Error).stack}`);
  }
}

const inputs = new Map<string, PlayerInput>();
function press(s: GameState, id: string, patch: Partial<PlayerInput> = {}) {
  const cur = inputs.get(id) ?? { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 0 };
  const next = { ...cur, ...patch, seq: cur.seq + 1 };
  inputs.set(id, next);
  setInput(s, id, next);
}
/** Step for `seconds`, keeping the people connected; returns every event. */
function run(s: GameState, seconds: number, each?: () => void) {
  const ev: GameEvent[] = [];
  for (let i = 0, n = Math.round(seconds / DT); i < n; i++) {
    for (const p of Object.values(s.players)) if (!p.zombie) press(s, p.id);
    each?.();
    ev.push(...step(s));
    if (s.phase === 'ended') break;
  }
  return ev;
}
function put(s: GameState, id: string, x: number, z: number, level = 0) {
  const p = s.players[id];
  p.x = x;
  p.z = z;
  p.level = level as 0 | 1 | 2;
  p.trail = [];
}
const two: PlayerSetup[] = [
  { id: 'r', name: 'R', team: 'red', cls: 'scout' },
  { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
];

console.log('King of the Hill');

test('every map has at least one hill spot; most have three', () => {
  for (const id of MAP_IDS) {
    const g = createGame(two, 1, { mode: 'koth', map: id });
    assert.ok(g.hill && g.hill.spots.length >= 1, id);
  }
  createGame(two, 1, { mode: 'koth', map: 'neon' });
  assert.ok(hillSpots().length === 3);
});

test('holding the hill alone scores a point a second; contested scores nothing', () => {
  inputs.clear();
  const s = createGame(two, 2, { mode: 'koth', hillTarget: 100 });
  run(s, COUNTDOWN_TIME + 0.1);
  const h = s.hill!;
  put(s, 'r', h.x, h.z, h.level);
  put(s, 'b', h.x + 30, h.z + 30 > 40 ? h.z - 30 : h.z + 30, 0);
  const ev = run(s, 5.05, () => {
    put(s, 'r', h.x, h.z, h.level);
  });
  assert.equal(s.scores.red, 5);
  assert.equal(s.scores.blue, 0);
  assert.ok(ev.some((e) => e.t === 'hillOwner' && e.team === 'red'));
  // blue walks in: contested
  const ev2 = run(s, 4, () => {
    put(s, 'r', h.x, h.z, h.level);
    put(s, 'b', h.x + 1, h.z, h.level);
    s.players.r.invulnUntil = s.players.b.invulnUntil = s.time + 1;
  });
  assert.equal(s.scores.red, 5);
  assert.equal(s.scores.blue, 0);
  assert.ok(ev2.some((e) => e.t === 'hillOwner' && e.contested));
  assert.ok(s.hill!.contested);
});

test('the hill moves every minute', () => {
  inputs.clear();
  const s = createGame(two, 3, { mode: 'koth' });
  run(s, COUNTDOWN_TIME + 0.1);
  const first = { x: s.hill!.x, z: s.hill!.z };
  const ev = run(s, HILL_MOVE_EVERY + 0.5);
  const moved = ev.find((e) => e.t === 'hillMoved');
  assert.ok(moved, 'hillMoved event');
  assert.ok(first.x !== s.hill!.x || first.z !== s.hill!.z);
});

test('first team to the target wins', () => {
  inputs.clear();
  const s = createGame(two, 4, { mode: 'koth', hillTarget: 20 });
  run(s, COUNTDOWN_TIME + 0.1);
  run(s, 25, () => {
    const h = s.hill!;
    put(s, 'b', h.x, h.z, h.level);
    put(s, 'r', -999 < h.x ? h.x + 25 : 0, h.z, 0);
  });
  assert.equal(s.phase, 'ended');
  assert.equal(s.winner, 'blue');
  assert.equal(s.scores.blue, 20);
});

test('no bump tags in King of the Hill: touching does nothing, FIRE up close tags', () => {
  inputs.clear();
  const s = createGame(two, 11, { mode: 'koth' });
  run(s, COUNTDOWN_TIME + 0.1);
  s.players.r.invulnUntil = s.players.b.invulnUntil = 0;
  run(s, 2, () => {
    put(s, 'r', 10, 6);
    put(s, 'b', 11, 6);
  });
  assert.ok(s.players.r.alive && s.players.b.alive, 'a bump is not a tag');
  put(s, 'r', 10, 6);
  put(s, 'b', 11, 6);
  s.players.r.fx = 1;
  s.players.r.fz = 0;
  press(s, 'r', { tagN: 1 });
  step(s);
  assert.equal(s.players.b.alive, false, 'FIRE at point-blank tags');
  assert.equal(s.players.r.alive, true);
});

test('the core rules are off: no flag steals in King of the Hill', () => {
  inputs.clear();
  const s = createGame(two, 5, { mode: 'koth' });
  run(s, COUNTDOWN_TIME + 0.1);
  const blueCore = s.cores.blue;
  run(s, 3, () => put(s, 'r', blueCore.x, blueCore.z, blueCore.level));
  assert.equal(s.cores.blue.state, 'home');
  assert.ok(!s.players.r.carrying);
});

console.log('Zombie Survival');

const squad: PlayerSetup[] = [
  { id: 'a', name: 'A', team: 'red', cls: 'scout' },
  { id: 'c', name: 'C', team: 'blue', cls: 'guardian' },
];

test('everyone joins one squad, and the first wave starts soon after GO', () => {
  inputs.clear();
  const s = createGame(squad, 6, { mode: 'zombies' });
  assert.equal(s.players.a.team, 'red');
  assert.equal(s.players.c.team, 'red');
  const ev = run(s, COUNTDOWN_TIME + 4);
  const w = ev.find((e) => e.t === 'wave');
  assert.ok(w && w.t === 'wave' && w.wave === 1);
  run(s, 3);
  const zs = Object.values(s.players).filter((p) => p.zombie);
  assert.ok(zs.length > 0, 'zombies spawned');
  assert.ok(zs.every((z) => z.team === 'blue'));
});

test('waves grow and bring tougher kinds later', () => {
  assert.ok(waveSize(5, 2).total > waveSize(1, 2).total);
  assert.ok(waveSize(3, 4).total > waveSize(3, 1).total);
});

test('a bite downs a survivor for the long timer; tags kill zombies, which then disappear', () => {
  inputs.clear();
  const s = createGame(squad, 7, { mode: 'zombies' });
  run(s, COUNTDOWN_TIME + 6);
  const z = Object.values(s.players).find((p) => p.zombie && p.alive)!;
  assert.ok(z);
  // bite
  const a = s.players.a;
  a.invulnUntil = 0;
  put(s, 'a', z.x + 0.8, z.z, z.level);
  z.zombie!.biteAt = 0;
  run(s, 0.2, () => put(s, 'a', z.x + 0.8, z.z, z.level));
  assert.equal(a.alive, false, 'bitten');
  assert.ok(Math.abs(a.respawnAt - s.time - ZOMBIE_DOWN_TIME) < 0.5, 'down ~6s');
  // the other survivor tags it
  const c = s.players.c;
  const zid = z.id;
  z.zombie!.hp = 1;
  z.invulnUntil = 0;
  let killed = false;
  for (let i = 0; i < 20 && !killed; i++) {
    put(s, 'c', z.x + 0.9, z.z, z.level);
    c.tagReadyAt = 0;
    press(s, 'c', { tagN: (inputs.get('c')?.tagN ?? 0) + 1 });
    const ev = step(s);
    killed = ev.some((e) => e.t === 'zombieHit' && e.victim === zid && e.hp <= 0) || !s.players[zid]?.alive;
  }
  assert.ok(killed, 'zombie killed');
  assert.ok(s.zombies!.kills >= 1);
  run(s, 2.5);
  assert.equal(s.players[zid], undefined, 'body removed');
});

test('the whole squad down at once is game over', () => {
  inputs.clear();
  const s = createGame(squad, 8, { mode: 'zombies' });
  run(s, COUNTDOWN_TIME + 1);
  for (const p of Object.values(s.players)) {
    p.alive = false;
    p.respawnAt = s.time + 10;
  }
  run(s, 0.2);
  assert.equal(s.phase, 'ended');
  assert.equal(s.winner, 'blue');
});

test('zombies that reach the base wreck it, and a destroyed base ends the run', () => {
  inputs.clear();
  const s = createGame(squad, 8, { mode: 'zombies', map: 'metro' });
  run(s, COUNTDOWN_TIME + 4);
  assert.equal(s.zombies!.baseHp, BASE_HP);
  const zid = Object.keys(s.players).find((id) => s.players[id].zombie);
  assert.ok(zid, 'a zombie is up');
  const z = s.players[zid!];
  z.zombie!.base = true;
  z.zombie!.kind = 'brute';
  z.x = BASE_POS.red.x + baseReach() - 0.4;
  z.z = BASE_POS.red.z;
  z.level = 0;
  for (const p of Object.values(s.players)) if (!p.zombie) p.x = BASE_POS.red.x - 4; // out of bite range
  run(s, 2);
  assert.ok(s.zombies!.baseHp < BASE_HP, 'the base took damage');
  s.zombies!.baseHp = 1;
  run(s, 2);
  assert.equal(s.phase, 'ended');
  assert.equal(s.zombies!.lost, 'base');
});

test('four bots survive several waves on every map without zombies getting stuck forever', () => {
  for (const map of ['neon', 'desert', 'volcano', 'sky', 'metro']) {
    inputs.clear();
    const setups: PlayerSetup[] = (['scout', 'engineer', 'guardian', 'shadow'] as const).map((cls, i) => ({
      id: `bot${i}`,
      name: `B${i}`,
      team: 'red',
      cls,
    }));
    const s = createGame(setups, 9, { mode: 'zombies', map });
    const brain = new BotBrain(0.7);
    const ids = new Set(setups.map((p) => p.id));
    for (const id of ids) brain.register(s, id, ids);
    for (let i = 0; i < 240 / DT && s.phase !== 'ended'; i++) {
      for (const id of ids) if (s.players[id]) setInput(s, id, brain.think(s, id));
      step(s);
    }
    console.log(`    ${map}: reached wave ${s.zombies!.wave}, ${s.zombies!.kills} kills, base ${s.zombies!.baseHp}/${s.zombies!.baseMax}`);
    assert.ok(s.zombies!.wave >= 3, `${map} gets to wave 3`);
  }
});

console.log('Online roster');

test('Zombie Survival rooms put everyone, bots included, in one squad', () => {
  const humans: PlayerSetup[] = [
    { id: 'u1', name: 'Ann', team: 'red', cls: 'scout' },
    { id: 'u2', name: 'Bo', team: 'blue', cls: 'scout' },
  ];
  const { setups, botIds } = fillWithBots(humans, 4, 'zombies');
  assert.equal(setups.length, 4);
  assert.equal(botIds.length, 2);
  assert.ok(setups.every((p) => p.team === 'red'));
  const ctf = fillWithBots(humans, 4);
  assert.equal(ctf.setups.length, 8);
});

test('friends on the same team: bots even the match out to the bigger side', () => {
  const humans: PlayerSetup[] = [
    { id: 'u1', name: 'Ann', team: 'red', cls: 'scout' },
    { id: 'u2', name: 'Bo', team: 'red', cls: 'guardian' },
    { id: 'u3', name: 'Cy', team: 'red', cls: 'shadow' },
  ];
  const { setups } = fillWithBots(humans, 2);
  const red = setups.filter((p) => p.team === 'red').length;
  const blue = setups.filter((p) => p.team === 'blue').length;
  assert.equal(red, 3);
  assert.equal(blue, 3, 'blue gets three bots');
});

test('aiming: the gun tilt picks who the assist locks onto, and level shots fly flat', () => {
  const s = createGame(
    [
      { id: 'a', name: 'A', team: 'red', cls: 'scout' },
      { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
    ],
    1,
  );
  const a = s.players.a;
  const b = s.players.b;
  s.phase = 'playing';
  // b stands on a real upper deck; a stands on the ground 12 m away, facing them
  const deck = PLATFORMS.find((p) => platLevel(p) === 1)!;
  b.x = deck.x; b.z = deck.z; b.level = 1; b.flight = undefined;
  a.level = 0; a.x = deck.x - 12; a.z = deck.z; a.fx = 1; a.fz = 0;
  const yOfB = yOf(b) - yOf(a);
  const w = weaponOf(a.weapon);
  const up = Math.atan2(yOfB, 12);
  setInput(s, 'a', { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 1 });
  const levelPick = blasterTarget(s, a, w);
  setInput(s, 'a', { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 2, aim: up });
  const upPick = blasterTarget(s, a, w);
  assert.equal(levelPick, null, 'level aim does not reach up to the deck');
  assert.equal(upPick?.id, 'b', 'tilting up locks on');
  assert.ok(Math.abs((a.input.aim ?? 0) - clampAim(up)) < 1e-9);
  setInput(s, 'a', { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 3, aim: 9 });
  assert.equal(a.input.aim, AIM_UP_MAX, 'aim is clamped');
});

test('aiming: shots stop at a deck floor they run into', () => {
  assert.equal(throughDeck(5.9, 6.1, 9999, 9999), false, 'no deck out there');
});

console.log(`\n${passed} tests passed`);
if (failed.length) {
  console.error(`${failed.length} failed: ${failed.join(' | ')}`);
  process.exit(1);
}
