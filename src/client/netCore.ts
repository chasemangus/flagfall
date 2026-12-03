// Transport-agnostic online client: snapshot buffering + interpolation for
// everyone else, client-side prediction for your own runner, and an input
// send policy. The server stays authoritative: prediction only affects what
// you see, and is continually corrected toward the server's position.

import { MAP_ID, useMap as selectMap } from '../game/constants';
import { activeGates, heightAt, onDeck } from '../game/levels';
import { flightPos, moveBody, speedOf, steerAim } from '../game/sim';
import type { Level } from '../game/types';
import type { GameEvent, GameView, PlayerInput, PlayerView, Team } from '../game/types';
import type { Action, DriverStatus, FrameResult } from './driver';

interface HistoryEntry {
  seq: number;
  x: number;
  z: number;
}

const live = (v: GameView) => v.phase === 'playing' || v.phase === 'overtime';
const canMove = (v: GameView, me: PlayerView) =>
  live(v) && me.alive && !me.stunned && me.connected && me.turret === null && !me.airborne;

export class NetClientCore {
  private buffer: GameView[] = [];
  private latest: GameView | null = null;
  private lastRecvMs = 0;
  private offset: number | null = null; // serverTime - localTime (seconds)
  private interval = 0.1; // estimated seconds between snapshots
  private pendingEvents: GameEvent[] = [];
  private pred: { x: number; z: number; level: Level } | null = null;
  /** My turret aim, steered locally between snapshots. */
  private predAim: { id: number; aimX: number; aimZ: number } | null = null;
  private history: HistoryEntry[] = [];
  private input: PlayerInput = { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: 0 };
  private lastSent: PlayerInput | null = null;
  private lastSendMs = 0;
  private actionPending = false;
  private lastFrameMs = 0;
  private facing = { x: 1, z: 0 };

  constructor(
    readonly myId: string,
    readonly myTeam: Team,
    private send: (input: PlayerInput) => void,
    private inputHz = 10,
  ) {}

  setMove(mx: number, mz: number) {
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    this.input.mx = mx;
    this.input.mz = mz;
  }

  press(a: Action) {
    if (a === 'tag') this.input.tagN++;
    else if (a === 'ability') this.input.abN++;
    else if (a === 'use') this.input.useN = (this.input.useN ?? 0) + 1;
    else this.input.ab2N++;
    this.actionPending = true;
  }

  /** Continue press counters after a reload so the server sees new presses. */
  resumeFrom(view: GameView) {
    const me = view.players.find((p) => p.id === this.myId);
    if (me && me.seq > this.input.seq) this.input.seq = me.seq;
  }

  receive(v: GameView, nowMs: number) {
    if (this.latest && v.tick <= this.latest.tick) return; // duplicate / out of order
    // Prediction uses the shared map data; keep it on the server's map.
    if (v.mapId && v.mapId !== MAP_ID) selectMap(v.mapId);
    if (!this.latest) this.resumeFrom(v);
    if (this.latest) {
      const d = v.time - this.latest.time;
      if (d > 0 && d < 1) this.interval = this.interval * 0.85 + d * 0.15;
    }
    const sample = v.time - nowMs / 1000;
    this.offset = this.offset === null ? sample : Math.max(sample, this.offset - 0.002);
    this.buffer.push(v);
    while (this.buffer.length > 40 || (this.buffer.length > 2 && v.time - this.buffer[0].time > 2)) this.buffer.shift();
    this.latest = v;
    this.lastRecvMs = nowMs;
    this.pendingEvents.push(...v.events);
    this.reconcile(v);
  }

  private reconcile(v: GameView) {
    const me = v.players.find((p) => p.id === this.myId);
    if (!me) return;
    if (!this.pred || !canMove(v, me)) {
      this.pred = { x: me.x, z: me.z, level: me.level };
      this.history = [];
      return;
    }
    const idx = this.history.findIndex((h) => h.seq === me.seq);
    const ref = idx >= 0 ? this.history[idx] : null;
    const ex = me.x - (ref ? ref.x : this.pred.x);
    const ez = me.z - (ref ? ref.z : this.pred.z);
    const e = Math.hypot(ex, ez);
    if (e > 3.5) {
      // Way off (blocked by a barrier, knocked back, etc.): snap.
      this.pred = { x: me.x, z: me.z, level: me.level };
      this.history = [];
      return;
    }
    const DEADZONE = 0.5;
    if (e > DEADZONE) {
      const k = ((e - DEADZONE) / e) * 0.5;
      this.pred.x += ex * k;
      this.pred.z += ez * k;
      for (const h of this.history) {
        h.x += ex * k;
        h.z += ez * k;
      }
    }
    if (idx >= 0) this.history = this.history.slice(idx + 1);
  }

  ended() {
    return this.latest?.phase === 'ended';
  }

  status(nowMs: number): DriverStatus {
    if (!this.latest) return 'connecting';
    if (this.ended()) return 'live';
    return nowMs - this.lastRecvMs > 2500 ? 'reconnecting' : 'live';
  }

  predicted() {
    return this.pred ? { ...this.pred } : null;
  }

  /** Call once per animation frame. Sends input when due and returns the view to render. */
  update(nowMs: number): FrameResult | null {
    const dt = this.lastFrameMs ? Math.min(0.1, (nowMs - this.lastFrameMs) / 1000) : 0;
    this.lastFrameMs = nowMs;
    const L = this.latest;

    // --- prediction for my runner
    const meLatest = L?.players.find((p) => p.id === this.myId);
    const moving = Math.hypot(this.input.mx, this.input.mz) > 0.05;
    let speed = 0;
    if (L && meLatest && this.pred && canMove(L, meLatest)) {
      speed = speedOf({
        cls: meLatest.cls,
        carrying: meLatest.carrying,
        speedy: meLatest.speedy,
        dashing: meLatest.dashing,
        deck: onDeck(this.pred.x, this.pred.z, this.pred.level),
      });
      if (moving) {
        this.pred = moveBody(this.pred, this.input.mx, this.input.mz, speed, dt, [...L.barriers, ...activeGates(L.time)]);
        const m = Math.hypot(this.input.mx, this.input.mz);
        this.facing = { x: this.input.mx / m, z: this.input.mz / m };
      } else {
        // Idle: settle exactly onto the server position (and floor).
        const k = Math.min(1, dt * 6);
        this.pred.x += (meLatest.x - this.pred.x) * k;
        this.pred.z += (meLatest.z - this.pred.z) * k;
        if (Math.hypot(meLatest.x - this.pred.x, meLatest.z - this.pred.z) < 0.3) this.pred.level = meLatest.level;
      }
    }

    // --- input send policy (bounded rate, heartbeat while idle)
    const gap = 1000 / this.inputHz;
    const since = nowMs - this.lastSendMs;
    const startedOrStopped = !!this.lastSent && Math.hypot(this.lastSent.mx, this.lastSent.mz) > 0.05 !== moving;
    const changed =
      !this.lastSent ||
      Math.abs(this.lastSent.mx - this.input.mx) + Math.abs(this.lastSent.mz - this.input.mz) > 0.15;
    const due =
      this.actionPending ||
      (startedOrStopped && since >= 40) ||
      (changed && since >= gap) ||
      (moving && since >= gap) ||
      since >= 400;
    if (due) {
      this.input.seq++;
      const payload = { ...this.input };
      if (this.pred) {
        // Record where we expect to be when the server applies this input
        // (half an input interval ahead) so reconciliation isn't biased.
        const lead = moving ? (speed * gap) / 2000 : 0;
        this.history.push({ seq: payload.seq, x: this.pred.x + this.input.mx * lead, z: this.pred.z + this.input.mz * lead });
        if (this.history.length > 60) this.history.shift();
      }
      this.send(payload);
      this.lastSent = payload;
      this.lastSendMs = nowMs;
      this.actionPending = false;
    }

    if (!L || this.offset === null) return null;

    // --- interpolation for everything else
    const renderT = nowMs / 1000 + this.offset - (this.interval * 1.6 + 0.03);
    let a: GameView = this.buffer[0];
    let b: GameView = this.buffer[0];
    for (let i = 0; i < this.buffer.length; i++) {
      if (this.buffer[i].time <= renderT) a = this.buffer[i];
      if (this.buffer[i].time > renderT) {
        b = this.buffer[i];
        break;
      }
      b = this.buffer[i];
    }
    const span = b.time - a.time;
    const t = span > 0 ? Math.max(0, Math.min(1, (renderT - a.time) / span)) : 1;

    const view: GameView = {
      ...L,
      players: L.players.map((p) => ({ ...p, stats: { ...p.stats } })),
      cores: L.cores.map((c) => ({ ...c })),
      events: [],
    };
    for (const p of view.players) {
      if (p.id === this.myId && this.pred && meLatest && canMove(L, meLatest)) {
        p.x = this.pred.x;
        p.z = this.pred.z;
        p.level = this.pred.level;
        p.y = heightAt(p.x, p.z, p.level);
        p.fx = this.facing.x;
        p.fz = this.facing.z;
        p.moving = moving;
        continue;
      }
      const pa = a.players.find((q) => q.id === p.id);
      const pb = b.players.find((q) => q.id === p.id);
      const fl = pb?.flight ?? pa?.flight;
      if (fl && !p.hidden && renderT >= fl.t0 && renderT <= fl.t0 + fl.dur + 0.12) {
        // mid-flight: draw the exact jump-pad arc (snapshots only sample it 10× a second)
        const fp = flightPos(fl, renderT);
        p.x = fp.x;
        p.z = fp.z;
        p.y = fp.y;
        p.airborne = true;
        p.fx = pb?.fx ?? p.fx;
        p.fz = pb?.fz ?? p.fz;
        p.moving = true;
        continue;
      }
      // still running up to the pad on screen (the newest snapshot already has them in the air)
      if (fl && renderT < fl.t0) p.airborne = false;
      if (pa && pb && !pa.hidden && !pb.hidden && pa.alive && pb.alive && !p.hidden) {
        if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < 4) {
          p.x = pa.x + (pb.x - pa.x) * t;
          p.z = pa.z + (pb.z - pa.z) * t;
          p.y = pa.y + (pb.y - pa.y) * t;
          p.fx = pb.fx;
          p.fz = pb.fz;
          p.moving = pb.moving;
        }
      }
    }
    // While on a turret, swing my aim locally with the same steering the server uses, so it
    // responds instantly; drift back to the server's aim if we disagree by much.
    if (meLatest && meLatest.turret !== null) {
      const t = view.turrets.find((x) => x.id === meLatest.turret);
      if (t) {
        if (!this.predAim || this.predAim.id !== t.id) this.predAim = { id: t.id, aimX: t.aimX, aimZ: t.aimZ };
        const next = steerAim(this.predAim.aimX, this.predAim.aimZ, this.input.mx, this.input.mz, dt);
        const agree = next.aimX * t.aimX + next.aimZ * t.aimZ;
        if (agree < Math.cos(0.35)) {
          next.aimX += (t.aimX - next.aimX) * 0.2;
          next.aimZ += (t.aimZ - next.aimZ) * 0.2;
          const l = Math.hypot(next.aimX, next.aimZ) || 1;
          next.aimX /= l;
          next.aimZ /= l;
        }
        this.predAim = { id: t.id, ...next };
        view.turrets = view.turrets.map((x) => (x === t ? { ...t, aimX: next.aimX, aimZ: next.aimZ } : x));
      }
    } else {
      this.predAim = null;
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
    const events = this.pendingEvents;
    this.pendingEvents = [];
    return { view, events };
  }
}
