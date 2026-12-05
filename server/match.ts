// One authoritative match. Knows nothing about Supabase: the transport is
// injected, which lets tests drive it with simulated latency and bad actors.

import { DT } from '../src/game/constants';
import { BotBrain, type BotStyle } from '../src/game/bots';
import { createGame, setInput, step, toView } from '../src/game/sim';
import type { GameEvent, GameMode, GameState, GameView, PlayerSetup, Team } from '../src/game/types';

export interface MatchTransport {
  sendTeam(team: Team, view: GameView): void;
}

export interface MatchResult {
  winner: Team | null;
  scores: Record<Team, number>;
  aborted: boolean;
  durationS: number;
  players: { id: string; name: string; team: Team; cls: string; stats: GameState['players'][string]['stats'] }[];
}

export interface MatchOptions {
  snapshotHz?: number;
  seed?: number;
  /** End the match if every player has been disconnected this long (seconds). */
  abandonAfter?: number;
  /** Keep broadcasting the final state this long so late clients see the result. */
  linger?: number;
  maxInputsPerSecond?: number;
  /** Map id (see src/game/maps); defaults to Neon Skyline. */
  map?: string;
  /** Game mode; defaults to Capture the Flag. */
  mode?: GameMode;
  /** King of the Hill points to win. */
  hillTarget?: number;
  /** Match rules the host picked (Capture the Flag: captures to win, length, where flags spawn). */
  winScore?: number;
  matchTime?: number;
  coreSpawn?: 'roam' | 'base';
  /** Server-run bots filling empty slots: which player ids they drive, and how well. */
  bots?: { ids: string[]; skill: number; style?: BotStyle };
}

export class MatchRunner {
  readonly state: GameState;
  private snapEvery: number;
  private pendingEvents: GameEvent[] = [];
  private allGoneSince: number | null = null;
  private endedAt: number | null = null;
  private finished = false;
  private inputBudget = new Map<string, { windowStart: number; count: number }>();
  private opts: Required<Omit<MatchOptions, 'map' | 'bots' | 'mode' | 'hillTarget' | 'winScore' | 'matchTime' | 'coreSpawn'>>;
  private brain: BotBrain | null = null;
  private botIds = new Set<string>();
  rejectedInputs = 0;

  constructor(
    setups: PlayerSetup[],
    private transport: MatchTransport,
    private onFinish: (r: MatchResult) => void,
    opts: MatchOptions = {},
  ) {
    this.opts = {
      snapshotHz: opts.snapshotHz ?? 10,
      seed: opts.seed ?? (Math.random() * 2 ** 31) | 0,
      abandonAfter: opts.abandonAfter ?? 60,
      linger: opts.linger ?? 4,
      maxInputsPerSecond: opts.maxInputsPerSecond ?? 40,
    };
    this.state = createGame(setups, this.opts.seed, {
      map: opts.map,
      mode: opts.mode,
      hillTarget: opts.hillTarget,
      winScore: opts.winScore,
      matchTime: opts.matchTime,
      coreSpawn: opts.coreSpawn,
    });
    if (opts.bots?.ids.length) {
      this.botIds = new Set(opts.bots.ids.filter((id) => this.state.players[id]));
      this.brain = new BotBrain(opts.bots.skill, opts.bots.style);
      for (const id of this.botIds) this.brain.register(this.state, id, this.botIds);
    }
    this.snapEvery = Math.max(1, Math.round(1 / DT / this.opts.snapshotHz));
  }

  /** Raw, untrusted payload from a player's private input channel. */
  handleInput(userId: string, payload: unknown, nowMs = Date.now()) {
    if (this.finished || !this.state.players[userId] || this.botIds.has(userId)) {
      this.rejectedInputs++;
      return false;
    }
    // Flood protection per player
    const b = this.inputBudget.get(userId) ?? { windowStart: nowMs, count: 0 };
    if (nowMs - b.windowStart >= 1000) {
      b.windowStart = nowMs;
      b.count = 0;
    }
    b.count++;
    this.inputBudget.set(userId, b);
    if (b.count > this.opts.maxInputsPerSecond) {
      this.rejectedInputs++;
      return false;
    }
    const ok = setInput(this.state, userId, payload);
    if (!ok) this.rejectedInputs++;
    return ok;
  }

  get isFinished() {
    return this.finished;
  }

  /** Advance one fixed tick. */
  tick() {
    if (this.finished) return;
    const s = this.state;
    if (this.brain) for (const id of this.botIds) setInput(s, id, this.brain.think(s, id));
    this.pendingEvents.push(...step(s));

    // Abandonment (bots don't count: when every person has left, the match ends)
    const anyone = Object.values(s.players).some((p) => p.connected && !this.botIds.has(p.id));
    if (!anyone && s.phase !== 'ended') {
      this.allGoneSince ??= s.time;
      if (s.time - this.allGoneSince > this.opts.abandonAfter) {
        this.finish(true);
        return;
      }
    } else this.allGoneSince = null;

    if (s.phase === 'ended') this.endedAt ??= s.time;
    const lingerOver = this.endedAt !== null && s.time - this.endedAt >= this.opts.linger;

    if (s.tick % this.snapEvery === 0 || lingerOver || (this.endedAt !== null && this.endedAt === s.time)) {
      this.broadcast();
    }
    if (lingerOver) this.finish(false);
  }

  broadcast() {
    const events = this.pendingEvents;
    this.pendingEvents = [];
    for (const team of ['red', 'blue'] as Team[]) this.transport.sendTeam(team, toView(this.state, team, events));
  }

  finish(aborted: boolean) {
    if (this.finished) return;
    this.finished = true;
    const s = this.state;
    this.onFinish({
      winner: aborted ? null : (s.winner ?? null),
      scores: { ...s.scores },
      aborted,
      durationS: s.time,
      players: Object.values(s.players).map((p) => ({ id: p.id, name: p.name, team: p.team, cls: p.cls, stats: { ...p.stats } })),
    });
  }
}
