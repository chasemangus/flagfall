'use client';

// Online driver: Supabase Realtime transport around NetClientCore.
//   receive:  private channel  ff:<CODE>:<team>        (server -> team only; RLS)
//   send:     private channel  ffin:<CODE>:<user_id>   (only this user may send; RLS)

import type { RealtimeChannel } from '@supabase/supabase-js';
import type { GameView, PlayerInput, Team } from '../game/types';
import { authorizeRealtime, getSupabase } from '../lib/supabase';
import type { Action, DriverStatus, FrameResult, GameDriver } from './driver';
import { NetClientCore } from './netCore';

const INPUT_HZ = Number(process.env.NEXT_PUBLIC_INPUT_HZ) || 10;

export class NetDriver implements GameDriver {
  private core: NetClientCore;
  private stateCh: RealtimeChannel | null = null;
  private inputCh: RealtimeChannel | null = null;
  private inputReady = false;
  private stopped = false;
  private resubTimer: ReturnType<typeof setTimeout> | null = null;
  private lastStaleCheck = 0;
  private onVisibility = () => {
    if (document.visibilityState === 'visible') this.checkStale(performance.now(), true);
  };

  constructor(
    private code: string,
    readonly myId: string,
    readonly myTeam: Team,
  ) {
    this.core = new NetClientCore(myId, myTeam, (inp) => this.sendInput(inp), INPUT_HZ);
  }

  start() {
    this.stopped = false;
    void this.subscribe();
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  stop() {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.resubTimer) clearTimeout(this.resubTimer);
    this.teardown();
  }

  private teardown() {
    const sb = getSupabase();
    if (this.stateCh) void sb.removeChannel(this.stateCh);
    if (this.inputCh) void sb.removeChannel(this.inputCh);
    this.stateCh = null;
    this.inputCh = null;
    this.inputReady = false;
  }

  private async subscribe() {
    if (this.stopped) return;
    this.teardown();
    try {
      await authorizeRealtime(); // refreshes the JWT used for private channel RLS
    } catch {
      this.scheduleResubscribe();
      return;
    }
    const sb = getSupabase();
    const stateCh = sb.channel(`ff:${this.code}:${this.myTeam}`, { config: { private: true } });
    stateCh.on('broadcast', { event: 's' }, ({ payload }) => {
      this.core.receive(payload as GameView, performance.now());
    });
    stateCh.subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') this.scheduleResubscribe();
    });
    const inputCh = sb.channel(`ffin:${this.code}:${this.myId}`, {
      config: { private: true, broadcast: { self: false, ack: false } },
    });
    inputCh.subscribe((status) => {
      this.inputReady = status === 'SUBSCRIBED';
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') this.scheduleResubscribe();
    });
    this.stateCh = stateCh;
    this.inputCh = inputCh;
  }

  private scheduleResubscribe() {
    if (this.stopped || this.resubTimer) return;
    this.resubTimer = setTimeout(() => {
      this.resubTimer = null;
      void this.subscribe();
    }, 1500);
  }

  private sendInput(inp: PlayerInput) {
    if (!this.inputCh || !this.inputReady) return;
    void this.inputCh.send({ type: 'broadcast', event: 'i', payload: inp });
  }

  private checkStale(now: number, force = false) {
    if (this.core.ended()) return;
    if (!force && now - this.lastStaleCheck < 1000) return;
    this.lastStaleCheck = now;
    if (this.core.status(now) === 'reconnecting' || force) {
      if (force && this.core.status(now) === 'live') return;
      this.scheduleResubscribe();
    }
  }

  setMove(mx: number, mz: number) {
    this.core.setMove(mx, mz);
  }
  press(a: Action) {
    this.core.press(a);
  }
  setFire(held: boolean) {
    this.core.setFire(held);
  }
  setAim(pitch: number) {
    this.core.setAim(pitch);
  }
  status(): DriverStatus {
    return this.core.status(performance.now());
  }
  frame(now: number): FrameResult | null {
    this.checkStale(now);
    return this.core.update(now);
  }
}
