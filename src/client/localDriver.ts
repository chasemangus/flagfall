// Solo practice: runs the real simulation in the browser with bots.

import { BotBrain } from '../game/bots';
import { DT } from '../game/constants';
import { createGame, eventVisible, flightPos, setInput, step, toView, yOf } from '../game/sim';
import type { BotStyle } from '../game/bots';
import type { GameEvent, GameOptions, GameState, PlayerInput, PlayerSetup, Team } from '../game/types';
import type { Action, DriverStatus, FrameResult, GameDriver } from './driver';

export class LocalDriver implements GameDriver {
  readonly myTeam: Team;
  private state: GameState;
  private brain: BotBrain;
  private input: PlayerInput = { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: 0 };
  private acc = 0;
  private last = 0;
  private pending: GameEvent[] = [];
  private prev = new Map<string, { x: number; z: number; y: number }>();
  private running = false;

  constructor(
    setups: PlayerSetup[],
    readonly myId: string,
    skill: number,
    opts: GameOptions & { botStyle?: BotStyle } = {},
  ) {
    this.state = createGame(setups, (Math.random() * 2 ** 31) | 0, opts);
    this.myTeam = this.state.players[myId].team;
    this.brain = new BotBrain(skill, opts.botStyle);
    const bots = new Set(setups.filter((s) => s.id !== myId).map((s) => s.id));
    for (const id of bots) this.brain.register(this.state, id, bots);
  }

  start() {
    this.running = true;
    this.last = 0;
  }
  stop() {
    this.running = false;
  }
  status(): DriverStatus {
    return 'live';
  }
  setMove(mx: number, mz: number) {
    this.input.mx = mx;
    this.input.mz = mz;
  }
  setFire(held: boolean) {
    this.input.fire = held || undefined;
  }
  setAim(pitch: number) {
    this.input.aim = Math.abs(pitch) < 0.01 ? undefined : Math.round(pitch * 100) / 100;
  }
  press(a: Action) {
    if (a === 'tag') this.input.tagN++;
    else if (a === 'ability') this.input.abN++;
    else if (a === 'use') this.input.useN = (this.input.useN ?? 0) + 1;
    else if (a === 'emote') this.input.emoteN = (this.input.emoteN ?? 0) + 1;
    else this.input.ab2N++;
  }

  frame(now: number): FrameResult | null {
    if (!this.running) return null;
    if (!this.last) this.last = now;
    this.acc += Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const s = this.state;
    while (this.acc >= DT) {
      this.acc -= DT;
      for (const p of Object.values(s.players)) this.prev.set(p.id, { x: p.x, z: p.z, y: p.flight ? flightPos(p.flight, s.time).y : yOf(p) });
      this.input.seq++;
      setInput(s, this.myId, this.input);
      for (const id of this.brain.mem.keys()) setInput(s, id, this.brain.think(s, id));
      this.pending.push(...step(s));
    }
    const events = this.pending.filter((e) => eventVisible(s, e, this.myTeam));
    this.pending = [];
    const view = toView(s, this.myTeam, []);
    // Smooth rendering between 30Hz ticks.
    const alpha = this.acc / DT;
    for (const p of view.players) {
      if (p.flight && !p.hidden) {
        // in the air: sample the exact arc at this frame's moment, not a straight line between ticks
        const fp = flightPos(p.flight, s.time - DT * (1 - alpha));
        p.x = fp.x;
        p.z = fp.z;
        p.y = fp.y;
        continue;
      }
      const pr = this.prev.get(p.id);
      if (pr && !p.hidden && p.alive && Math.hypot(pr.x - p.x, pr.z - p.z) < 3) {
        p.x = pr.x + (p.x - pr.x) * alpha;
        p.z = pr.z + (p.z - pr.z) * alpha;
        p.y = pr.y + (p.y - pr.y) * alpha;
      }
    }
    for (const c of view.cores) {
      if (c.state === 'carried' && c.carrier) {
        const cp = view.players.find((p) => p.id === c.carrier);
        if (cp && !cp.hidden) {
          c.x = cp.x;
          c.z = cp.z;
        }
      }
    }
    return { view, events };
  }
}
