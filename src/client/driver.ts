import type { GameEvent, GameView, Team } from '../game/types';

export type Action = 'tag' | 'ability' | 'ability2' | 'use' | 'emote';
export type DriverStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface FrameResult {
  view: GameView;
  /** Events that arrived since the previous frame (for sounds, particles, toasts). */
  events: GameEvent[];
}

/** The game screen talks to the game through this: solo (local sim) or online (server). */
export interface GameDriver {
  readonly myId: string;
  readonly myTeam: Team;
  start(): void;
  stop(): void;
  setMove(mx: number, mz: number): void;
  press(action: Action): void;
  /** FIRE held down (automatic fire). */
  setFire?(held: boolean): void;
  /** Gun pitch (radians, + = up), from the camera tilt. */
  setAim?(pitch: number): void;
  frame(nowMs: number): FrameResult | null;
  status(): DriverStatus;
}
