'use client';

// Online driver around NetClientCore.
// Main path: a direct WebSocket to the game server (NEXT_PUBLIC_GAME_WS_URL). The first message
// carries this player's Supabase access token; the server checks it and only sends this team's view.
// Fallback (no URL configured, or the link is down): Supabase Realtime private channels
//   receive:  ff:<CODE>:<team>        (server -> team only; RLS)
//   send:     ffin:<CODE>:<user_id>   (only this user may send; RLS)
// Both receive paths feed the same core, which drops duplicate snapshots by tick.

import type { RealtimeChannel } from '@supabase/supabase-js';
import type { GameView, PlayerInput, Team } from '../game/types';
import { authorizeRealtime, getSupabase } from '../lib/supabase';
import type { Action, DriverStatus, FrameResult, GameDriver } from './driver';
import { NetClientCore } from './netCore';

const INPUT_HZ = Number(process.env.NEXT_PUBLIC_INPUT_HZ) || 10;
/** Inputs per second while moving over the direct link. */
const DIRECT_INPUT_HZ = 20;
const GAME_WS_URL = process.env.NEXT_PUBLIC_GAME_WS_URL ?? '';

export class NetDriver implements GameDriver {
  private core: NetClientCore;
  private stateCh: RealtimeChannel | null = null;
  private inputCh: RealtimeChannel | null = null;
  private inputReady = false;
  private stopped = false;
  private resubTimer: ReturnType<typeof setTimeout> | null = null;
  private lastStaleCheck = 0;
  private ws: WebSocket | null = null;
  private wsReady = false;
  private wsTimer: ReturnType<typeof setTimeout> | null = null;
  private wsBackoff = 500;
  private lastWsMsg = 0;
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
    if (GAME_WS_URL) void this.connectDirect();
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  stop() {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.resubTimer) clearTimeout(this.resubTimer);
    this.teardown();
    this.closeDirect();
  }

  /** Whether match traffic is on the direct link right now (for a HUD hint / tests). */
  get direct() {
    return this.wsReady;
  }

  private closeDirect() {
    if (this.wsTimer) clearTimeout(this.wsTimer);
    this.wsTimer = null;
    const ws = this.ws;
    this.ws = null;
    this.setDirect(false);
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }

  private setDirect(on: boolean) {
    this.wsReady = on;
    this.core.setInputHz(on ? DIRECT_INPUT_HZ : INPUT_HZ);
  }

  private retryDirect(ms = this.wsBackoff) {
    if (this.stopped || this.core.ended() || this.wsTimer) return;
    this.wsTimer = setTimeout(() => {
      this.wsTimer = null;
      void this.connectDirect();
    }, ms);
    this.wsBackoff = Math.min(5000, this.wsBackoff * 1.6);
  }

  private async connectDirect() {
    if (this.stopped || this.core.ended()) return;
    this.closeDirect();
    let token: string;
    try {
      token = (await authorizeRealtime()).access_token;
    } catch {
      this.retryDirect();
      return;
    }
    if (this.stopped) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(GAME_WS_URL);
    } catch {
      this.retryDirect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', code: this.code, token }));
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let msg: { t?: string; v?: GameView; reason?: string };
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this.lastWsMsg = performance.now();
      if (msg.t === 's' && msg.v) this.core.receive(msg.v, performance.now());
      else if (msg.t === 'ok') {
        this.wsBackoff = 500;
        this.setDirect(true);
      } else if (msg.t === 'err') {
        // no_match: the server hasn't started the match yet (or it just ended); auth: token refresh, then retry
        if (msg.reason === 'auth') void getSupabase().auth.refreshSession().catch(() => undefined);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setDirect(false);
      this.retryDirect(); // meanwhile the Supabase channels carry the match
    };
    ws.onerror = () => undefined;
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
    const ws = this.ws;
    if (this.wsReady && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: 'i', p: inp }));
      return;
    }
    if (!this.inputCh || !this.inputReady) return;
    void this.inputCh.send({ type: 'broadcast', event: 'i', payload: inp });
  }

  private checkStale(now: number, force = false) {
    if (this.core.ended()) return;
    if (!force && now - this.lastStaleCheck < 1000) return;
    this.lastStaleCheck = now;
    // direct link open but silent for a while: drop it and dial again
    if (this.wsReady && now - this.lastWsMsg > 2500) {
      this.closeDirect();
      this.retryDirect(0);
    }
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
