import type { WeaponId } from './weapons';
// Shared types for the FLAGFALL simulation. Used by the browser (solo mode,
// prediction, rendering) and by the authoritative game server.

export type Team = 'red' | 'blue';
export type ClassId = 'scout' | 'engineer' | 'guardian' | 'shadow';
export type Phase = 'countdown' | 'playing' | 'overtime' | 'ended';
export type PowerKind = 'speed' | 'shield' | 'charge';
/** 0 = ground floor, 1 = second story (bridges, overlook and ramps). */
/** Floor: 0 = ground, 1 = skybridges (6 m), 2 = sky spine (12 m). */
export type Level = 0 | 1 | 2;

/** What a client is allowed to tell the server. Nothing else is trusted. */
export interface PlayerInput {
  /** Move vector, each axis clamped to [-1, 1] and length clamped to 1. */
  mx: number;
  mz: number;
  /** Monotonic press counters: an increase means "pressed". Survives dropped packets. */
  tagN: number;
  abN: number;
  ab2N: number;
  /** Press counter for USE (mount / leave a turret). Optional for older clients. */
  useN?: number;
  /** FIRE held down: keeps shooting whenever the gun (or turret) is ready. Optional for older clients. */
  fire?: boolean;
  /** Client sequence number, echoed back for prediction reconciliation. */
  seq: number;
}

export interface PlayerStats {
  tags: number;
  captures: number;
  steals: number;
  returns: number;
  /** times this player was tagged */
  tagged: number;
  turretTags: number;
  abilities: number;
}

export interface Player {
  id: string;
  name: string;
  team: Team;
  cls: ClassId;
  skin: string;
  effect: string;
  x: number;
  z: number;
  level: Level;
  fx: number; // facing unit vector
  fz: number;
  moving: boolean;
  alive: boolean;
  respawnAt: number;
  invulnUntil: number;
  carrying: Team | null; // team colour of the core being carried
  tagReadyAt: number;
  abReadyAt: number;
  ab2ReadyAt: number;
  cloakUntil: number;
  shieldUntil: number;
  speedUntil: number;
  stunUntil: number;
  dashUntil: number;
  /** Guardian force field: immune to tags and turret bolts. */
  fieldUntil: number;
  connected: boolean;
  lastInputAt: number;
  input: PlayerInput;
  lastTagN: number;
  /** Recent positions [x0,z0,x1,z1,...], newest first, for lag-forgiving tags. */
  trail?: number[];
  /** No blaster stuns until this time. */
  zapImmuneUntil?: number;
  /** Seconds spent inside your own flag's ring (pushed out past FLAG_GUARD_TIME). */
  guardT?: number;
  /** Just stole a flag: safe from its defenders until this time while still inside its ring. */
  graceUntil?: number;
  /** Hand blaster (see weapons.ts). */
  weapon: WeaponId;
  /** Frozen solid by a Cryo Ray until this time (also counts as stunned). */
  frozenUntil?: number;
  /** No Cryo freezes until this time. */
  freezeImmuneUntil?: number;
  lastAbN: number;
  lastAb2N: number;
  lastUseN: number;
  /** Id of the turret this player is operating, if any. */
  turret: number | null;
  /** In the air after a jump pad. */
  flight: { x0: number; z0: number; y0: number; x1: number; z1: number; level1: Level; t0: number; dur: number; apex?: number } | null;
  warpReadyAt: number;
  /** When this player fell off an island (0 = not falling). */
  fellAt?: number;
  /** The fall was into lava (sink and burn instead of dropping out of sight). */
  fellInLava?: boolean;
  /** Where this player stood when the server started using input `ackSeq` (for client reconciliation). */
  ackSeq?: number;
  ackX?: number;
  ackZ?: number;
  stats: PlayerStats;
}

export interface Core {
  team: Team;
  state: 'home' | 'carried' | 'dropped';
  x: number;
  z: number;
  level: Level;
  carrier: string | null;
  returnAt: number;
  /** Index into CORE_SPOTS[team]: where this core sits when it's home. */
  spot: number;
  /** Home position (the current spawn spot). */
  hx: number;
  hz: number;
  hlevel: Level;
}

export interface Rect {
  x: number;
  z: number;
  hw: number; // half width (x)
  hd: number; // half depth (z)
}

export interface Ramp extends Rect {
  axis: 'x' | 'z';
  /** +1 / -1: direction along `axis` in which the ramp goes DOWN (toward its low end). */
  dir: 1 | -1;
  /** Floor at the low end (default 0). The high end is the floor above. */
  level?: Level;
}

/** A walkable deck on an upper floor. */
export interface Platform extends Rect {
  /** Floor this deck is on (default 1). */
  level?: Level;
}

export interface Barrier extends Rect {
  id: number;
  team: Team;
  level: Level;
  expiresAt: number;
}

export interface Trap {
  id: number;
  team: Team;
  owner: string;
  x: number;
  z: number;
  level: Level;
  expiresAt: number;
}

export interface Turret {
  id: number;
  x: number;
  z: number;
  operator: string | null;
  aimX: number;
  aimZ: number;
  /** Gun tilt in radians (+ up, − down). Optional for older snapshots. */
  pitch?: number;
  heat: number;
  readyAt: number;
  overheatedUntil: number;
}

export interface Bolt {
  id: number;
  team: Team;
  owner: string;
  /** Turret that fired it, or null for a hand blaster shot. */
  turret: number | null;
  /** Hand blaster that fired it. */
  weapon?: WeaponId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  expiresAt: number;
}

/** Shadow's hologram: looks exactly like its owner to the other team. */
export interface Decoy {
  id: number;
  owner: string;
  team: Team;
  cls: ClassId;
  name: string;
  skin: string;
  x: number;
  z: number;
  level: Level;
  fx: number;
  fz: number;
  expiresAt: number;
}

export interface PowerUp {
  id: number;
  kind: PowerKind;
  x: number;
  z: number;
  level: Level;
  active: boolean;
  respawnAt: number;
}

export type GameEvent =
  | { t: 'tag'; by: string; victim: string; dropped: Team | null; turret?: boolean }
  | { t: 'blink'; by: string; x1: number; z1: number; x2: number; z2: number; y: number }
  | { t: 'decoyPop'; id: number; by: string | null; x: number; z: number; y: number }
  | { t: 'launch'; by: string; pad: number }
  | { t: 'warp'; by: string; x1: number; z1: number; x2: number; z2: number }
  | { t: 'mount'; by: string; turret: number }
  | { t: 'dismount'; by: string; turret: number }
  | { t: 'fire'; by: string; turret: number }
  | { t: 'overheat'; turret: number }
  | { t: 'whiff'; by: string }
  | { t: 'blast'; by: string }
  | { t: 'zapped'; by: string; victim: string }
  | { t: 'frozen'; by: string; victim: string }
  | { t: 'guardPush'; id: string }
  | { t: 'explosion'; by: string; team: Team; x: number; y: number; z: number; r: number }
  | { t: 'beam'; by: string; team: Team; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
  | { t: 'shieldBlock'; by: string; victim: string }
  | { t: 'steal'; by: string; core: Team }
  | { t: 'pickup'; by: string; core: Team }
  | { t: 'capture'; by: string; team: Team }
  | { t: 'return'; by: string; core: Team }
  | { t: 'autoReturn'; core: Team }
  | { t: 'drop'; by: string; core: Team }
  | { t: 'ability'; by: string; kind: string; team: Team }
  | { t: 'denied'; by: string }
  | { t: 'trapped'; victim: string; trapTeam: Team }
  | { t: 'powerup'; by: string; kind: PowerKind }
  | { t: 'respawn'; id: string }
  | { t: 'fell'; id: string; x: number; z: number; dropped: Team | null; lava?: boolean }
  | { t: 'phase'; phase: Phase }
  | { t: 'win'; team: Team | null };

export interface GameState {
  time: number;
  tick: number;
  phase: Phase;
  phaseEndsAt: number;
  scores: Record<Team, number>;
  winner: Team | null | undefined; // undefined = not decided, null = draw
  players: Record<string, Player>;
  cores: Record<Team, Core>;
  barriers: Barrier[];
  traps: Trap[];
  powerups: PowerUp[];
  turrets: Turret[];
  bolts: Bolt[];
  decoys: Decoy[];
  revealUntil: Record<Team, number>;
  winScore: number;
  matchTime: number;
  coreSpawn: 'roam' | 'base';
  /** The map this match is played on. */
  mapId: string;
  nextId: number;
  rng: number; // deterministic RNG seed
  events: GameEvent[]; // events produced during the most recent step()
}

/** What one team is allowed to see. Built by toView(); the only thing sent over the wire. */
export interface PlayerView {
  id: string;
  name: string;
  team: Team;
  cls: ClassId;
  skin: string;
  effect: string;
  x: number;
  z: number;
  level: Level;
  /** Height above the ground floor (a floor height, or in between while on a ramp). */
  y: number;
  fx: number;
  fz: number;
  moving: boolean;
  alive: boolean;
  respawnAt: number;
  invuln: boolean;
  carrying: Team | null;
  cloaked: boolean;
  /** Cloaked enemy the viewer cannot see: x/z are zeroed and must not be rendered. */
  hidden: boolean;
  shielded: boolean;
  speedy: boolean;
  stunned: boolean;
  frozen?: boolean;
  weapon?: WeaponId;
  dashing: boolean;
  field: boolean;
  airborne: boolean;
  /** The jump-pad arc while airborne, so clients can draw the flight smoothly every frame. */
  flight?: { x0: number; z0: number; y0: number; x1: number; z1: number; level1: Level; t0: number; dur: number; apex?: number };
  /** Only ever true in the owner's team view: lets teammates see it's a hologram. */
  decoy?: boolean;
  revealed: boolean;
  connected: boolean;
  tagReadyAt: number;
  abReadyAt: number;
  ab2ReadyAt: number;
  seq: number;
  /** Position when the server began applying input `seq` (lets the owner's phone compare like with like). */
  ax?: number;
  az?: number;
  turret: number | null;
  stats: PlayerStats;
}

export interface GameView {
  time: number;
  tick: number;
  phase: Phase;
  phaseEndsAt: number;
  scores: Record<Team, number>;
  winner: Team | null | undefined;
  viewer: Team;
  players: PlayerView[];
  cores: Core[];
  barriers: Barrier[];
  traps: Trap[];
  powerups: PowerUp[];
  turrets: Turret[];
  bolts: Bolt[];
  /** Holograms, rendered like players. */
  decoys: PlayerView[];
  winScore: number;
  coreSpawn: 'roam' | 'base';
  /** The map this match is played on. */
  mapId: string;
  revealActive: boolean;
  events: GameEvent[];
}

export interface PlayerSetup {
  id: string;
  name: string;
  team: Team;
  cls: ClassId;
  /** Cosmetic only. */
  skin?: string;
  effect?: string;
  /** Hand blaster picked in the garage (see weapons.ts). */
  weapon?: string;
}

export interface GameOptions {
  winScore?: number;
  matchTime?: number;
  /** 'roam' (default): cores spawn at random spots and move after each capture. 'base': classic, always at base. */
  coreSpawn?: 'roam' | 'base';
  /** Which map to play (see src/game/maps). Defaults to Neon Skyline. */
  map?: string;
}
