// Shapes of map data. Every map provides one MapDef; the game switches the active map at the
// start of each match (see useMap in constants.ts).
import type { Level, Platform, PowerKind, Ramp, Rect, Team } from '../types';

export type MapId = 'neon' | 'glacier' | 'desert' | 'volcano' | 'jungle' | 'sky' | 'metro';
export type ThemeId = MapId;

export interface CoreSpot {
  x: number;
  z: number;
  level: Level;
  name: string;
}

export interface TurretDef {
  id: number;
  /** Seat position (inside its nook, off the walkway). */
  x: number;
  z: number;
  /** Where the gunner steps off onto the deck when leaving the seat. */
  exit: { x: number; z: number };
}

export interface Circle {
  x: number;
  z: number;
  r: number;
}

/** Jump pads launch you along an arc to a landing spot (often upstairs). */
export interface JumpPad {
  id: number;
  x: number;
  z: number;
  /** The floor the pad sits on (default the ground): a deck pad launches you off that deck. */
  level?: Level;
  to: { x: number; z: number; level: Level };
  dur: number;
  /** Two-way: there's a pad at `to` as well, and each end launches you to the other (you land a
   *  couple of metres past the far pad, never on it). */
  both?: boolean;
  /** Arc height override (default grows with distance; see jumpApex). */
  apex?: number;
}

/** Timed barriers (laser gates / flame jets / ice walls…) seal a lane: on for `on` s of every `period`. */
export interface LaserGate extends Rect {
  id: number;
  period: number;
  on: number;
  offset: number;
}

/** Warp portals: step in at one end, come out at the other (not while carrying a core). */
export interface WarpPair {
  id: number;
  a: { x: number; z: number };
  b: { x: number; z: number };
}

export interface PowerSpawn {
  x: number;
  z: number;
  kind: PowerKind;
  level: Level;
}

export interface MapDef {
  id: MapId;
  name: string;
  /** One line for the map picker. */
  blurb: string;
  /** Size tag shown in the picker. */
  size: 'Small' | 'Medium' | 'Large' | 'Huge';
  theme: ThemeId;
  /** Arena: x in [-halfW, halfW], z in [-halfD, halfD]. */
  halfW: number;
  halfD: number;
  /** Zombie Survival only: where the squad's (red) base sits instead of base.red. */
  zombieBase?: { x: number; z: number };
  /** Zombie Survival only: low cover walls round the squad base (added to walls in that mode). */
  zombieCover?: Rect[];
  base: Record<Team, { x: number; z: number }>;
  /** Ground-floor cover (solid on the ground floor). */
  walls: Rect[];
  /** Floating islands: if set, the ground floor exists ONLY inside these shapes (circles have `r`,
   *  rects have hw/hd). Step off them at ground level and you fall (respawn like a tag). Decks and
   *  ramps above the void are fine — railings keep you on them. */
  islands?: (Rect | Circle)[];
  /** Arena outline: if set, the ground floor is ONLY inside these shapes (circles have `r`, rects
   *  hw/hd), walled in by tall cliffs that stop players, bots and shots. Unlike islands, you can't
   *  fall: the cliffs just block. Lets an arena be any shape instead of a plain rectangle. */
  bounds?: (Rect | Circle)[];
  /** Lava: blocks walking on the ground floor but lies flat (you can see and shoot across). */
  lava?: Rect[];
  /** Upper-floor decks (level 1 by default). */
  platforms: Platform[];
  ramps: Ramp[];
  /** Support columns (solid on the ground floor); `top` = floor they hold up. `building`: a solid
   *  block of that height that holds nothing up (city buildings). */
  pillars: (Rect & { top?: Level; building?: boolean })[];
  /** Round obstacles (solid on the ground floor). */
  towers: Circle[];
  jumpPads: JumpPad[];
  gates: LaserGate[];
  warps: WarpPair[];
  powerups: PowerSpawn[];
  /** Red's core spots; blue gets the same spots rotated 180° about the centre. */
  coreSpots: CoreSpot[];
  turrets: TurretDef[];
  /** Ground lanes the renderer paints (z positions), purely visual. */
  lanes: number[];
  /** Street traffic: closed loops of road-centre corners and how many cars drive each. */
  traffic?: { loops: [number, number][][]; cars: number[] };
  /** How the two halves match: 'rotate' (default, 180° about the centre) or 'mirror' (across x = 0). */
  symmetry?: 'rotate' | 'mirror';
  /** Camera far plane / fog distance hint for the renderer. */
  viewDist?: number;
}
