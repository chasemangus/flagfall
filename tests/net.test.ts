// Stage 5: multiplayer synchronization, reconnection and security tests.
// Drives the real MatchRunner (server) and NetClientCore (phone) through a
// simulated network with latency + jitter. Run: npm run test:net

import assert from 'node:assert/strict';
import { MatchRunner, type MatchResult } from '../server/match';
import { NetClientCore } from '../src/client/netCore';
import { fillWithBots } from '../server/roster';
import { isWeaponId } from '../src/game/weapons';
import { BotBrain } from '../src/game/bots';
import { DT, RAMPS } from '../src/game/constants';
import { toView } from '../src/game/sim';
import type { GameView, PlayerInput, PlayerSetup, Team } from '../src/game/types';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
}

/** Deterministic PRNG for jitter. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

interface Pkt {
  at: number;
  run: () => void;
}

class Harness {
  now = 0; // ms
  queue: Pkt[] = [];
  runner: MatchRunner;
  clients = new Map<string, NetClientCore>();
  offline = new Set<string>(); // phones with no network
  views = new Map<string, GameView[]>();
  lastDelivery = new Map<string, number>();
  result: MatchResult | null = null;
  private rand: () => number;
  private serverAcc = 0;

  constructor(
    public setups: PlayerSetup[],
    public latency = 60,
    public jitter = 30,
    snapshotHz = 10,
    seed = 3,
  ) {
    this.rand = rng(seed);
    this.runner = new MatchRunner(
      setups,
      { sendTeam: (team, view) => this.deliverSnapshot(team, view) },
      (r) => (this.result = r),
      { snapshotHz, seed, linger: 1, abandonAfter: 20 },
    );
    for (const s of setups) {
      this.views.set(s.id, []);
      this.clients.set(
        s.id,
        new NetClientCore(s.id, s.team, (inp) => this.deliverInput(s.id, inp), 10),
      );
    }
  }

  private delay(key: string) {
    // websocket = ordered delivery per connection
    const t = Math.max(this.now + this.latency + this.rand() * this.jitter, (this.lastDelivery.get(key) ?? 0) + 0.01);
    this.lastDelivery.set(key, t);
    return t;
  }

  private deliverSnapshot(team: Team, view: GameView) {
    const payload = JSON.parse(JSON.stringify(view)) as GameView; // exactly what goes over the wire
    for (const s of this.setups) {
      if (s.team !== team || this.offline.has(s.id)) continue;
      this.queue.push({
        at: this.delay(`down:${s.id}`),
        run: () => {
          this.views.get(s.id)!.push(payload);
          this.clients.get(s.id)!.receive(payload, this.now);
        },
      });
    }
  }

  deliverInput(id: string, inp: PlayerInput) {
    if (this.offline.has(id)) return;
    const payload = JSON.parse(JSON.stringify(inp));
    this.queue.push({ at: this.delay(`up:${id}`), run: () => this.runner.handleInput(id, payload, this.now) });
  }

  /** Advance simulated time; phones render at 60fps, server ticks at 30Hz. */
  advance(ms: number, perFrame?: (now: number) => void) {
    const end = this.now + ms;
    let nextFrame = Math.ceil(this.now / 16.667) * 16.667;
    while (this.now < end) {
      const step = 1;
      this.now += step;
      this.queue.sort((a, b) => a.at - b.at);
      while (this.queue.length && this.queue[0].at <= this.now) this.queue.shift()!.run();
      this.serverAcc += step / 1000;
      while (this.serverAcc >= DT) {
        this.serverAcc -= DT;
        this.runner.tick();
      }
      if (this.now >= nextFrame) {
        nextFrame += 16.667;
        perFrame?.(this.now);
        for (const [id, c] of this.clients) if (!this.offline.has(id)) c.update(this.now);
      }
    }
  }
}

const four: PlayerSetup[] = [
  { id: 'r1', name: 'R1', team: 'red', cls: 'scout' },
  { id: 'r2', name: 'R2', team: 'red', cls: 'engineer' },
  { id: 'b1', name: 'B1', team: 'blue', cls: 'guardian' },
  { id: 'b2', name: 'B2', team: 'blue', cls: 'shadow' },
];

console.log('FLAGFALL network tests');

test('clients connect, receive per-team snapshots, and go live', () => {
  const h = new Harness(four);
  assert.equal(h.clients.get('r1')!.status(h.now), 'connecting');
  h.advance(1000);
  for (const [id, c] of h.clients) {
    assert.equal(c.status(h.now), 'live', id);
    const vs = h.views.get(id)!;
    assert.ok(vs.length >= 8, `${id} got ${vs.length} snapshots`);
    assert.ok(vs.every((v) => v.viewer === h.setups.find((s) => s.id === id)!.team));
  }
});

test('prediction tracks the authoritative position within latency bounds', () => {
  const h = new Harness(four, 70, 40);
  const c = h.clients.get('r1')!;
  h.advance(4000); // countdown done
  assert.equal(h.runner.state.phase, 'playing');
  let maxErr = 0;
  const plan = (t: number) => (t < 2000 ? [1, 0] : t < 3000 ? [0, 1] : t < 3600 ? [-0.7, -0.7] : [0, 0]);
  const t0 = h.now;
  h.advance(3600, (now) => {
    const [mx, mz] = plan(now - t0);
    c.setMove(mx, mz);
    const pred = c.predicted();
    const srv = h.runner.state.players.r1;
    if (pred && now - t0 > 300) maxErr = Math.max(maxErr, Math.hypot(pred.x - srv.x, pred.z - srv.z));
  });
  // While moving the client is ahead of the server by ~one-way latency * speed (~0.8m) by design.
  assert.ok(maxErr < 2.0, `max prediction error while moving ${maxErr.toFixed(2)}`);
  h.advance(1500, () => c.setMove(0, 0));
  const pred = c.predicted()!;
  const srv = h.runner.state.players.r1;
  const settle = Math.hypot(pred.x - srv.x, pred.z - srv.z);
  assert.ok(settle < 0.05, `settled error ${settle.toFixed(3)}`);
  console.log(`    max moving error ${maxErr.toFixed(2)}m, settled error ${settle.toFixed(3)}m`);
});

test('prediction stays in sync running up a ramp, across a bridge and back down', () => {
  const h = new Harness(four, 70, 40);
  h.advance(4000);
  const c = h.clients.get('r1')!;
  const s = h.runner.state;
  const ramp = RAMPS[1]; // a rear-bridge ramp, low end toward mid-field
  s.players.r1.x = ramp.x - ramp.hw - 2;
  s.players.r1.z = ramp.z;
  h.advance(1500, () => c.setMove(0, 0)); // let the client settle on the teleported spot
  let maxErr = 0;
  let levelMismatchFrames = 0;
  let frames = 0;
  const t0 = h.now;
  h.advance(4000, (now) => {
    c.setMove(now - t0 < 2500 ? 1 : -1, 0);
    const pred = c.predicted();
    const srv = s.players.r1;
    if (!pred) return;
    frames++;
    maxErr = Math.max(maxErr, Math.hypot(pred.x - srv.x, pred.z - srv.z));
    if (pred.level !== srv.level) levelMismatchFrames++;
  });
  h.advance(1500, () => c.setMove(0, 0));
  const pred = c.predicted()!;
  assert.ok(maxErr < 2.2, `max error ${maxErr.toFixed(2)}`);
  assert.ok(levelMismatchFrames / frames < 0.08, `floor disagreed on ${levelMismatchFrames}/${frames} frames`);
  assert.equal(pred.level, s.players.r1.level, 'agree on the floor after settling');
  console.log(`    ramp run: max error ${maxErr.toFixed(2)}m, floor mismatch ${levelMismatchFrames}/${frames} frames (latency edges)`);
});

test('turret over the network: mount, hold still, aim, fire, hit, leave', () => {
  const h = new Harness(four, 60, 30);
  h.advance(4000);
  const s = h.runner.state;
  const c = h.clients.get('r1')!;
  const t = s.turrets[0];
  s.players.r1.x = t.x - 1.2;
  s.players.r1.z = t.z;
  s.players.r1.level = 1;
  s.players.b1.x = t.x;
  s.players.b1.z = -6; // out on the field in front of the nook
  s.players.b1.level = 1;
  h.advance(800, () => c.setMove(0, 0));
  c.press('use');
  h.advance(400);
  assert.equal(s.players.r1.turret, t.id, 'mounted via the network');
  const x0 = s.players.r1.x;
  h.advance(600, () => c.setMove(0, 1)); // joystick now aims instead of moving
  assert.equal(s.players.r1.x, x0);
  assert.ok(t.aimZ > 0.99);
  const pred = c.predicted()!;
  assert.ok(Math.abs(pred.x - x0) < 0.05, 'client prediction holds still while mounted');
  // holding the stick up also tilted the guns up; let go and level them on a target at deck height
  h.advance(200, () => c.setMove(0, 0));
  t.pitch = 0;
  c.press('tag');
  h.advance(1200, () => c.setMove(0, 0));
  assert.equal(s.players.b1.alive, false, 'blasted');
  const seen = h.views.get('b1')!.some((v) => v.events.some((e) => e.t === 'tag' && e.victim === 'b1' && e.turret));
  assert.ok(seen, 'victim saw the turret tag event');
  assert.ok(h.views.get('r2')!.some((v) => v.bolts.length > 0), 'bolts are in snapshots');
  c.press('use');
  h.advance(400, () => c.setMove(0, 0));
  assert.equal(s.players.r1.turret, null, 'left the turret');
});

test('other players are smoothly interpolated close to server truth', () => {
  const h = new Harness(four, 60, 30);
  h.advance(4000);
  const mover = h.clients.get('r2')!;
  const watcher = h.clients.get('r1')!;
  const truth: { t: number; x: number; z: number }[] = [];
  let maxJump = 0;
  let lastX: number | null = null;
  let maxErr = 0;
  h.advance(3000, (now) => {
    mover.setMove(Math.sin(now / 400), Math.cos(now / 400));
    const s = h.runner.state.players.r2;
    truth.push({ t: now, x: s.x, z: s.z });
    const res = watcher.update(now);
    const seen = res?.view.players.find((p) => p.id === 'r2');
    if (!seen) return;
    if (lastX !== null) maxJump = Math.max(maxJump, Math.abs(seen.x - lastX));
    lastX = seen.x;
    // Compare with where the server had r2 ~ (render delay + latency) ago: best match in the last 600ms.
    const recent = truth.filter((p) => p.t >= now - 600);
    const best = Math.min(...recent.map((p) => Math.hypot(p.x - seen.x, p.z - seen.z)));
    maxErr = Math.max(maxErr, best);
  });
  assert.ok(maxJump < 0.35, `no teleporting between frames (max ${maxJump.toFixed(2)}m)`);
  assert.ok(maxErr < 0.4, `interpolated path matches server path (max ${maxErr.toFixed(2)}m)`);
});

test('brief disconnect: player frozen, core dropped, then seamlessly reconnects', () => {
  const h = new Harness(four);
  h.advance(4000);
  // Give b1 the red core, then drop b1's network
  const s = h.runner.state;
  // (cores roam, so go to wherever the red core is parked)
  s.players.b1.x = s.cores.red.x;
  s.players.b1.z = s.cores.red.z;
  s.players.b1.level = s.cores.red.level;
  h.advance(200);
  assert.equal(s.players.b1.carrying, 'red');
  h.offline.add('b1');
  h.advance(5000);
  assert.equal(s.players.b1.connected, false, 'server noticed the disconnect');
  assert.equal(s.cores.red.state === 'dropped' || s.cores.red.state === 'home', true, 'core no longer carried');
  const red = h.views.get('r1')!.at(-1)!;
  assert.equal(red.players.find((p) => p.id === 'b1')!.connected, false, 'others see the offline status');
  h.offline.delete('b1');
  h.advance(1500);
  assert.equal(s.players.b1.connected, true, 'reconnected after inputs resume');
  assert.equal(h.clients.get('b1')!.status(h.now), 'live');
});

test('client reload mid-match resumes with a fresh client (press counters continue)', () => {
  const h = new Harness(four);
  h.advance(4000);
  const c1 = h.clients.get('r1')!;
  for (let i = 0; i < 3; i++) c1.press('tag');
  h.advance(500);
  // Simulate a page reload: brand new client object for the same user
  const fresh = new NetClientCore('r1', 'red', (inp) => h.deliverInput('r1', inp), 10);
  h.clients.set('r1', fresh);
  h.advance(600);
  assert.equal(fresh.status(h.now), 'live');
  const before = h.runner.state.players.r1.tagReadyAt;
  fresh.press('tag');
  h.advance(800); // an unanswered press stays armed ~0.45 s, then whiffs
  assert.ok(h.runner.state.players.r1.tagReadyAt > before, 'new presses after reload still register');
});

test('security: forged fields, NaN, flooding and impersonation are rejected', () => {
  const h = new Harness(four);
  h.advance(4000);
  const s = h.runner.state;
  const x0 = s.players.r1.x;
  const scores = { ...s.scores };
  const ok = h.runner.handleInput(
    'r1',
    { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 1e6, x: 30, z: 0, scores: { red: 99 }, carrying: 'blue', alive: true },
    h.now,
  );
  assert.ok(ok, 'well-formed input is accepted but extra fields are ignored');
  h.advance(100);
  assert.equal(Math.round(s.players.r1.x * 100), Math.round(x0 * 100));
  assert.deepEqual(s.scores, scores);
  assert.equal(s.players.r1.carrying, null);
  assert.equal(h.runner.handleInput('r1', { mx: NaN, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 2e6 }, h.now), false);
  assert.equal(h.runner.handleInput('r1', { mx: Infinity, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 2e6 }, h.now), false);
  assert.equal(h.runner.handleInput('r1', '{"mx":1}', h.now), false);
  assert.equal(h.runner.handleInput('intruder', { mx: 1, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 1 }, h.now), false);
  let accepted = 0;
  for (let i = 0; i < 500; i++) {
    if (h.runner.handleInput('r2', { mx: 1, mz: 0, tagN: i, abN: 0, ab2N: 0, seq: 3e6 + i }, h.now + 1)) accepted++;
  }
  assert.ok(accepted <= 40, `flood limited to 40/s (accepted ${accepted})`);
  // Huge press counter = at most one action per tick and still gated by cooldowns
  h.runner.handleInput('b1', { mx: 0, mz: 0, tagN: 1e9, abN: 1e9, ab2N: 1e9, seq: 4e6 }, h.now + 2000);
  h.advance(100);
  assert.ok(s.players.b1.abReadyAt > s.time, 'ability fired once and is now on cooldown');
});

test('security: a team never receives hidden enemy data (cloak positions, enemy traps)', () => {
  const ids = ['r1', 'r2', 'r3', 'r4', 'b1', 'b2', 'b3', 'b4'];
  const classes = ['shadow', 'engineer', 'scout', 'guardian'] as const;
  const setups: PlayerSetup[] = ids.map((id, i) => ({ id, name: id, team: i < 4 ? 'red' : 'blue', cls: classes[i % 4] }));
  const h = new Harness(setups, 50, 20, 10, 11);
  const brain = new BotBrain(0.7);
  for (const id of ids) brain.register(h.runner.state, id);
  let hiddenChecks = 0;
  let trapChecks = 0;
  // Bots act through the real input path; check every snapshot each team receives.
  const original = h.runner.broadcast.bind(h.runner);
  h.runner.broadcast = () => {
    const s = h.runner.state;
    for (const team of ['red', 'blue'] as Team[]) {
      const v = toView(s, team, []);
      for (const p of v.players) {
        const real = s.players[p.id];
        if (real.team !== team && real.cloakUntil > s.time && p.hidden) {
          hiddenChecks++;
          assert.equal(p.x, 0);
          assert.equal(p.z, 0);
        }
      }
      for (const tr of v.traps) {
        if (tr.team !== team) {
          assert.ok(s.revealUntil[team] > s.time, 'enemy traps only visible during a radar pulse');
        }
      }
      trapChecks += s.traps.filter((t) => t.team !== team).length;
    }
    original();
  };
  const lastTag = new Map<string, number>();
  const r = rng(99);
  h.advance(60_000, () => {
    for (const id of ids) {
      const inp = brain.think(h.runner.state, id);
      const c = h.clients.get(id)!;
      c.setMove(inp.mx, inp.mz);
      if (inp.tagN !== (lastTag.get(id) ?? 0)) c.press('tag');
      lastTag.set(id, inp.tagN);
      if (r() < 0.01) c.press('ability');
      if (r() < 0.01) c.press('ability2');
    }
  });
  // And on what actually arrived on each phone:
  let wireHidden = 0;
  for (const s of setups) {
    for (const v of h.views.get(s.id)!) {
      for (const p of v.players) if (p.hidden) {
        wireHidden++;
        assert.equal(p.team === s.team, false, 'teammates are never hidden');
        assert.ok(p.x === 0 && p.z === 0, 'hidden enemy has no position on the wire');
      }
      for (const tr of v.traps) assert.ok(tr.team === s.team || v.revealActive, 'no enemy traps on the wire');
      for (const p of v.players) if (p.team !== s.team) assert.equal(p.abReadyAt, 0, 'enemy cooldowns not leaked');
    }
  }
  console.log(`    checked ${hiddenChecks} hidden-enemy, ${trapChecks} enemy-trap entries; ${wireHidden} hidden on the wire`);
  assert.ok(hiddenChecks > 0, 'the scenario actually exercised cloaking');
});

test('full 4v4 match over the network ends identically for every phone', () => {
  const ids = ['r1', 'r2', 'r3', 'r4', 'b1', 'b2', 'b3', 'b4'];
  const classes = ['scout', 'engineer', 'guardian', 'shadow'] as const;
  const setups: PlayerSetup[] = ids.map((id, i) => ({ id, name: id, team: i < 4 ? 'red' : 'blue', cls: classes[i % 4] }));
  const h = new Harness(setups, 80, 50, 10, 5);
  // Server-side bot brains decide intent; intent travels phone -> server like a real thumb on a joystick.
  const brain = new BotBrain(0.8);
  for (const id of ids) brain.register(h.runner.state, id);
  const lastTag = new Map<string, number>();
  const lastAb = new Map<string, number>();
  let guard = 0;
  while (!h.result && guard++ < 520) {
    h.advance(1000, () => {
      for (const id of ids) {
        const inp = brain.think(h.runner.state, id);
        const c = h.clients.get(id)!;
        c.setMove(inp.mx, inp.mz);
        if (inp.tagN !== (lastTag.get(id) ?? 0)) c.press('tag');
        if (inp.abN !== (lastAb.get(id) ?? 0)) c.press('ability');
        lastTag.set(id, inp.tagN);
        lastAb.set(id, inp.abN);
      }
    });
  }
  assert.ok(h.result, 'match finished');
  const r = h.result!;
  console.log(`    result: ${r.winner ?? 'draw'} ${r.scores.red}-${r.scores.blue} after ${r.durationS.toFixed(0)}s`);
  h.advance(500);
  for (const id of ids) {
    const last = h.views.get(id)!.at(-1)!;
    assert.equal(last.phase, 'ended', `${id} saw the end`);
    assert.deepEqual(last.scores, r.scores, `${id} has the authoritative score`);
    assert.equal(last.winner ?? null, r.winner);
  }
});

test('abandoned match (everyone offline) is aborted by the server', () => {
  const h = new Harness(four);
  h.advance(4000);
  for (const s of four) h.offline.add(s.id);
  h.advance(26_000);
  assert.ok(h.result?.aborted, 'aborted');
});

// ---------------------------------------------------------------- smoothness over a jittery mobile network
/** A real server match and a phone client with 60–150 ms one-way delay (random per message). */
function jitteryMatch(map: string, seed: number, drive: (t: number) => [number, number], secs: number) {
  let rng = seed;
  const rand = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
  const lat = () => 60 + rand() * 90;
  const toClient: { at: number; v: GameView }[] = [];
  const toServer: { at: number; i: PlayerInput }[] = [];
  let simMs = 0;
  const r = new MatchRunner(
    [
      { id: 'a', name: 'A', team: 'red', cls: 'scout' },
      { id: 'b', name: 'B', team: 'blue', cls: 'scout' },
    ],
    { sendTeam: (t, v) => t === 'red' && toClient.push({ at: simMs + lat(), v: JSON.parse(JSON.stringify(v)) }) },
    () => {},
    { map, seed: 3 },
  );
  const core = new NetClientCore('a', 'red', (i) => toServer.push({ at: simMs + lat(), i: { ...i } }), 10);
  const frames: { t: number; me: { x: number; z: number }; opp: { x: number; z: number }; stick: [number, number] }[] = [];
  for (let f = 0; f < 60 * secs; f++) {
    const now = f * (1000 / 60);
    while (simMs + DT * 1000 <= now) {
      simMs += DT * 1000;
      toServer.sort((p, q) => p.at - q.at);
      while (toServer.length && toServer[0].at <= simMs) r.handleInput('a', toServer.shift()!.i, simMs);
      const tb = simMs / 1000;
      r.handleInput('b', { mx: Math.cos(tb * 0.9), mz: Math.sin(tb * 0.9), tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: f }, simMs);
      r.tick();
    }
    toClient.sort((p, q) => p.at - q.at);
    while (toClient.length && toClient[0].at <= now) core.receive(toClient.shift()!.v, now);
    const stick = drive(now / 1000);
    core.setMove(stick[0], stick[1]);
    const v = core.update(now)?.view;
    const me = v?.players.find((p) => p.id === 'a');
    const opp = v?.players.find((p) => p.id === 'b');
    if (me && opp && r.state.phase === 'playing' && me.alive && opp.alive) frames.push({ t: now / 1000, me: { x: me.x, z: me.z }, opp: { x: opp.x, z: opp.z }, stick });
  }
  return frames;
}
const kink = (a: { x: number; z: number }, b: { x: number; z: number }, c: { x: number; z: number }) =>
  Math.hypot(b.x - (a.x + c.x) / 2, b.z - (a.z + c.z) / 2);

test('online: my runner and the other players stay smooth over a jittery mobile network', () => {
  const fr = jitteryMatch('neon', 7, (t) => [Math.cos(t * 1.3), Math.sin(t * 1.3)], 20);
  let worstMe = 0;
  let worstOpp = 0;
  for (let i = 1; i < fr.length - 1; i++) {
    worstMe = Math.max(worstMe, kink(fr[i - 1].me, fr[i].me, fr[i + 1].me));
    worstOpp = Math.max(worstOpp, kink(fr[i - 1].opp, fr[i].opp, fr[i + 1].opp));
  }
  // a smooth curve at 10 m/s bends by ~0.003 m per frame; corrections used to jump 0.4–0.7 m
  assert.ok(worstMe < 0.2, `my runner never jumps (worst ${worstMe.toFixed(3)} m)`);
  assert.ok(worstOpp < 0.1, `the other player never skips (worst ${worstOpp.toFixed(3)} m)`);
});

test('online: stopping is clean — no hopping back and forth while standing still', () => {
  // run 1.1 s, stand 1.5 s, in four directions
  const drive = (t: number): [number, number] => {
    if (t % 2.6 >= 1.1) return [0, 0];
    const d = [[1, 0], [0, 1], [-1, 0], [0, -1]][Math.floor(t / 2.6) % 4];
    return [d[0], d[1]];
  };
  const fr = jitteryMatch('neon', 11, drive, 26);
  let reversals = 0;
  let worstStep = 0;
  let prev: { x: number; z: number } | null = null;
  for (let i = 1; i < fr.length; i++) {
    // (skip the countdown boundary: a runner already moving when the match starts eases onto the server once)
    const still = fr[i].t > 6 && fr[i].stick[0] === 0 && fr[i].stick[1] === 0 && fr[i].t % 2.6 > 1.15;
    if (!still) {
      prev = null;
      continue;
    }
    const st = { x: fr[i].me.x - fr[i - 1].me.x, z: fr[i].me.z - fr[i - 1].me.z };
    worstStep = Math.max(worstStep, Math.hypot(st.x, st.z));
    if (prev && Math.hypot(st.x, st.z) > 0.005 && Math.hypot(prev.x, prev.z) > 0.005 && st.x * prev.x + st.z * prev.z < 0) reversals++;
    prev = st;
  }
  assert.equal(reversals, 0, 'never pulled back and forth after stopping');
  assert.ok(worstStep < 0.15, `any settling is a gentle ease, not a jump (worst ${worstStep.toFixed(3)} m per frame)`);
});

// ---------------------------------------------------------------- online rooms filled with bots
test('online bots: empty slots are filled to the chosen size, nobody is ever removed', () => {
  const human = (id: string, team: Team, name = id): PlayerSetup => ({ id, name, team, cls: 'scout' });
  const a = fillWithBots([human('u1', 'red')], 4);
  assert.equal(a.setups.filter((p) => p.team === 'red').length, 4);
  assert.equal(a.setups.filter((p) => p.team === 'blue').length, 4);
  assert.equal(a.botIds.length, 7);
  assert.equal(new Set(a.setups.map((p) => p.id)).size, 8, 'unique ids');
  assert.equal(new Set(a.setups.map((p) => p.name)).size, 8, 'unique names');
  // more people than the chosen size: everyone plays, the other side is filled to match
  const b = fillWithBots([human('u1', 'red'), human('u2', 'red'), human('u3', 'red'), human('u4', 'blue')], 2);
  assert.equal(b.setups.filter((p) => p.team === 'red').length, 3);
  assert.equal(b.setups.filter((p) => p.team === 'blue').length, 3);
  // a bot never takes a person's name
  const c = fillWithBots([human('u1', 'red', 'Volt')], 8);
  assert.ok(!c.setups.some((p) => p.id !== 'u1' && p.name === 'Volt'));
  assert.equal(c.setups.length, 16);
  // bots carry a mix of real blasters; a person's pick is kept
  const guns = new Set(c.setups.filter((p) => p.id !== 'u1').map((p) => p.weapon));
  assert.ok(guns.size >= 3 && [...guns].every((g) => isWeaponId(g)), `bot guns: ${[...guns].join(',')}`);
  const d = fillWithBots([{ ...human('u1', 'red'), weapon: 'lance' }], 2);
  assert.equal(d.setups[0].weapon, 'lance');
  const r = new MatchRunner(d.setups, { sendTeam() {} }, () => undefined, { seed: 1 });
  assert.equal(r.state.players.u1.weapon, 'lance', 'the server match uses the picked gun');
});

test('online bots are never one of the kids', () => {
  for (const cls of ['rex', 'sky', 'boots', 'anna', 'mom', 'dad', 'scout'] as const) {
    const { setups, botIds } = fillWithBots([{ id: 'u1', name: 'Me', team: 'red', cls }], 8);
    for (const id of botIds) assert.ok(!['rex', 'sky', 'boots', 'anna', 'mom', 'dad'].includes(setups.find((p) => p.id === id)!.cls), `bot ${id} is ${setups.find((p) => p.id === id)!.cls}`);
  }
});

test('online bots: the server runs them in a real match; people cannot drive them', () => {
  const { setups, botIds } = fillWithBots([{ id: 'u1', name: 'Me', team: 'red', cls: 'scout' }], 3);
  let result: MatchResult | null = null;
  const r = new MatchRunner(setups, { sendTeam() {} }, (res) => (result = res), {
    map: 'glacier',
    seed: 5,
    bots: { ids: botIds, skill: 0.9 },
  });
  // the person just stands at base, sending heartbeats
  let caps = 0;
  for (let i = 0; i < 30 * 400 && !result; i++) {
    if (i % 12 === 0) r.handleInput('u1', { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: i }, i * 34);
    r.tick();
    caps = r.state.scores.red + r.state.scores.blue;
  }
  const moved = botIds.filter((id) => {
    const p = r.state.players[id];
    return p.stats.steals + p.stats.captures + p.stats.tags + p.stats.returns > 0;
  });
  assert.ok(moved.length >= 3, `bots play (${moved.length} of ${botIds.length} did something)`);
  assert.ok(caps > 0, 'the match produced captures');
  assert.ok(!r.handleInput(botIds[0], { mx: 1, mz: 0, tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: 999999 }, 1), 'a bot cannot be driven from outside');
});

test('online bots: when every person leaves, the match ends instead of bots playing on', () => {
  const { setups, botIds } = fillWithBots([{ id: 'u1', name: 'Me', team: 'red', cls: 'scout' }], 2);
  let result: MatchResult | null = null;
  const r = new MatchRunner(setups, { sendTeam() {} }, (res) => (result = res), { seed: 2, abandonAfter: 10, bots: { ids: botIds, skill: 0.5 } });
  for (let i = 0; i < 30 * 40 && !result; i++) r.tick(); // the person never sends anything
  assert.ok(result, 'match finished');
  assert.equal((result as unknown as MatchResult).aborted, true);
});

console.log(`\n${passed} tests passed`);
