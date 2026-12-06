// Transport-agnostic online client: snapshot buffering + interpolation for
// everyone else, client-side prediction for your own runner, and an input
// send policy. The server stays authoritative: prediction only affects what
// you see, and is continually corrected toward the server's position.

import { MAP_ID, MAP_MODE, useMap as selectMap } from '../game/constants';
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
  private offset: number | null = null; // serverTime - localTime (seconds), best estimate
  /** The offset actually used for rendering: follows `offset` gently so time never jumps. */
  private viewOffset: number | null = null;
  private interval = 0.1; // estimated seconds between snapshots
  private pendingEvents: GameEvent[] = [];
  private pred: { x: number; z: number; level: Level } | null = null;
  /** Correction still to blend into the prediction (spread over a few frames, never one jump). */
  private corr = { x: 0, z: 0 };
  /** Last predicted run speed (m/s): tolerances scale with it. */
  private lastSpeed = 8;
  /** Seq of the input that told the server I stopped; until it's acknowledged, snapshots still show me walking. */
  private stopSeq = 0;
  /** My turret aim, steered locally between snapshots. */
  private predAim: { id: number; aimX: number; aimZ: number; pitch: number } | null = null;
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

  setFire(held: boolean) {
    if (!!this.input.fire === held) return;
    this.input.fire = held || undefined;
    this.actionPending = true; // tell the server right away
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
    this.actionPending = true;
  }

  /** Steady input rate while moving (the direct link can take more than the Supabase fallback). */
  setInputHz(hz: number) {
    this.inputHz = hz;
  }

  /** Continue press counters after a reload so the server sees new presses. */
  resumeFrom(view: GameView) {
    const me = view.players.find((p) => p.id === this.myId);
    if (me && me.seq > this.input.seq) this.input.seq = me.seq;
  }

  receive(v: GameView, nowMs: number) {
    if (this.latest && v.tick <= this.latest.tick) return; // duplicate / out of order
    // Prediction uses the shared map data; keep it on the server's map.
    const vm = v.mode === 'zombies' ? 'zombies' : 'ctf';
    if (v.mapId && (v.mapId !== MAP_ID || vm !== MAP_MODE)) selectMap(v.mapId, vm);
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
      this.corr = { x: 0, z: 0 };
      this.history = [];
      return;
    }
    const idx = this.history.findIndex((h) => h.seq === me.seq);
    const ref = idx >= 0 ? this.history[idx] : null;
    // error = where the server put me minus where I expected to be (including what's still blending in)
    // Compare like with like: where the server stood when it began applying input `seq` (ax/az)
    // against where I stood when I sent it. (Older servers only send their current position.)
    const sx = ref && me.ax !== undefined ? me.ax : me.x;
    const sz = ref && me.az !== undefined ? me.az : me.z;
    const ex = sx - (ref ? ref.x : this.pred.x);
    const ez = sz - (ref ? ref.z : this.pred.z);
    const e = Math.hypot(ex, ez);
    // Network timing wobble makes a small error normal, and a bigger one the faster you run.
    const speed = this.lastSpeed;
    if (e > Math.max(4, speed * 0.55)) {
      // Way off (blocked by a barrier, knocked back, teleported…): snap.
      this.pred = { x: me.x, z: me.z, level: me.level };
      this.corr = { x: 0, z: 0 };
      this.history = [];
      return;
    }
    const DEADZONE = 0.35 + speed * 0.035;
    if (e > DEADZONE) {
      // Aim to remove the part of the error beyond the deadzone, blended in over the next frames.
      // (Replaces any unfinished correction rather than adding to it: that error is measured again here.)
      const k = (e - DEADZONE) / e;
      this.corr = { x: ex * k, z: ez * k };
    } else this.corr = { x: 0, z: 0 };
    if (idx >= 0) this.history = this.history.slice(idx + 1);
  }

  /** Blend part of the pending correction into the prediction (and the expectations still in flight). */
  private applyCorrection(dt: number) {
    if (!this.pred || (!this.corr.x && !this.corr.z)) return;
    const f = 1 - Math.exp(-dt * 7); // ~2/3 of it within 150 ms, smoothly
    const dx = this.corr.x * f;
    const dz = this.corr.z * f;
    this.pred.x += dx;
    this.pred.z += dz;
    for (const h of this.history) {
      h.x += dx;
      h.z += dz;
    }
    this.corr.x -= dx;
    this.corr.z -= dz;
    if (Math.hypot(this.corr.x, this.corr.z) < 0.005) this.corr = { x: 0, z: 0 };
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

    const meLatest = L?.players.find((p) => p.id === this.myId);
    const stickMoving = Math.hypot(this.input.mx, this.input.mz) > 0.05;

    // --- input send policy: starts/stops go out at once, steering changes up to 20×/s,
    //     a steady stream while running, and a heartbeat while idle
    const gap = 1000 / this.inputHz;
    const since = nowMs - this.lastSendMs;
    const sentMoving = !!this.lastSent && Math.hypot(this.lastSent.mx, this.lastSent.mz) > 0.05;
    const startedOrStopped = !!this.lastSent && sentMoving !== stickMoving;
    const changed =
      !this.lastSent ||
      Math.abs(this.lastSent.mx - this.input.mx) + Math.abs(this.lastSent.mz - this.input.mz) > 0.12 ||
      Math.abs((this.lastSent.aim ?? 0) - (this.input.aim ?? 0)) > 0.03;
    const due =
      this.actionPending ||
      (startedOrStopped && since >= 16) ||
      (changed && since >= 50) ||
      (stickMoving && since >= gap) ||
      since >= 400;
    if (due) {
      this.input.seq++;
      const payload = { ...this.input };
      if (!stickMoving && sentMoving) this.stopSeq = payload.seq;
      // Where I stand right now is where the server will stand when it starts applying this input:
      // it reports that spot back (ax/az), so the two can be compared exactly.
      if (this.pred) {
        this.history.push({ seq: payload.seq, x: this.pred.x, z: this.pred.z });
        if (this.history.length > 60) this.history.shift();
      }
      this.send(payload);
      this.lastSent = payload;
      this.lastSendMs = nowMs;
      this.actionPending = false;
    }

    // --- prediction for my runner: replay exactly the input the server has been sent
    const mx = this.lastSent?.mx ?? 0;
    const mz = this.lastSent?.mz ?? 0;
    const moving = Math.hypot(mx, mz) > 0.05;
    if (stickMoving) {
      const m = Math.hypot(this.input.mx, this.input.mz);
      this.facing = { x: this.input.mx / m, z: this.input.mz / m };
    }
    if (L && meLatest && this.pred && canMove(L, meLatest)) {
      const speed = speedOf({
        cls: meLatest.cls,
        carrying: meLatest.carrying,
        speedy: meLatest.speedy,
        dashing: meLatest.dashing,
        deck: onDeck(this.pred.x, this.pred.z, this.pred.level),
      });
      this.lastSpeed = speed;
      if (moving) {
        this.applyCorrection(dt);
        this.pred = moveBody(this.pred, mx, mz, speed, dt, [...L.barriers, ...activeGates(L.time)]);
      } else if (meLatest.seq >= this.stopSeq) {
        // Standing still and the server has seen me stop: ease onto where it stopped me (and its floor).
        const k = Math.min(1, dt * 6);
        this.pred.x += (meLatest.x - this.pred.x) * k;
        this.pred.z += (meLatest.z - this.pred.z) * k;
        this.corr = { x: 0, z: 0 };
        if (Math.hypot(meLatest.x - this.pred.x, meLatest.z - this.pred.z) < 0.3) this.pred.level = meLatest.level;
      }
      // (Stopped but not yet acknowledged: hold still. Snapshots in flight still show me walking,
      //  first behind and then ahead of here; chasing them made the runner hop back and forth.)
    }

    if (!L || this.offset === null) return null;

    // --- interpolation for everything else
    // Ease the render clock toward the latest offset estimate (at most ±6% speed) instead of jumping,
    // so other players never skip ahead when an unusually fast snapshot arrives.
    if (this.viewOffset === null || Math.abs(this.offset - this.viewOffset) > 0.5) this.viewOffset = this.offset;
    else {
      const step = Math.max(-dt * 0.06, Math.min(dt * 0.06, this.offset - this.viewOffset));
      this.viewOffset += step;
    }
    const renderT = nowMs / 1000 + this.viewOffset - (this.interval * 1.6 + 0.03);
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
      if (fl && renderT < fl.t0 && !fl.jet) p.airborne = false;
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
        if (!this.predAim || this.predAim.id !== t.id) this.predAim = { id: t.id, aimX: t.aimX, aimZ: t.aimZ, pitch: t.pitch ?? 0 };
        const next = steerAim(this.predAim.aimX, this.predAim.aimZ, this.input.mx, this.input.mz, dt, this.predAim.pitch);
        if (Math.abs(next.pitch - (t.pitch ?? 0)) > 0.25) next.pitch += ((t.pitch ?? 0) - next.pitch) * 0.2;
        const agree = next.aimX * t.aimX + next.aimZ * t.aimZ;
        if (agree < Math.cos(0.35)) {
          next.aimX += (t.aimX - next.aimX) * 0.2;
          next.aimZ += (t.aimZ - next.aimZ) * 0.2;
          const l = Math.hypot(next.aimX, next.aimZ) || 1;
          next.aimX /= l;
          next.aimZ /= l;
        }
        this.predAim = { id: t.id, ...next };
        view.turrets = view.turrets.map((x) => (x === t ? { ...t, aimX: next.aimX, aimZ: next.aimZ, pitch: next.pitch } : x));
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
