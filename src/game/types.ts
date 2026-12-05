import type { WeaponId } from './weapons';
// Shared types for the FLAGFALL simulation. Used by the browser (solo mode,
// prediction, rendering) and by the authoritative game server.

export type Team = 'red' | 'blue';
/** Vanguard's jet pack: a steerable flight. Height follows this profile; x/z are re-aimed every tick
 *  (x0/z0/t0 = now, x1/z1 = where you'd be at `end` at the current speed) so clients can extrapolate. */
export interface JetFlight {
  start: number;
  end: number;
  y0: number;
  cruise: number;
  /** height of the surface currently below (where you'd touch down) */
  land: number;
  /** flying speed vs running (default JET_SPEED_MULT) */
  mult?: number;
}
export type ClassId = 'rex' | 'sky' | 'boots' | 'anna' | 'mom' | 'dad' | 'scout' | 'engineer' | 'guardian' | 'shadow' | 'vanguard';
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
  /** dance emote presses (counter, like the others) */
  emoteN?: number;
  /** FIRE held down: keeps shooting whenever the gun (or turret) is ready. Optional for older clients. */
  fire?: boolean;
  /** Gun pitch in radians (+ = up), from the camera tilt. Optional for older clients (level). */
  aim?: number;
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

/** Capture the Flag (default), King of the Hill, or co-op Zombie Survival. */
export type GameMode = 'ctf' | 'koth' | 'zombies';
export type ZombieKind = 'walker' | 'runner' | 'brute';

/** King of the Hill: one glowing zone that scores for whoever holds it alone, and moves every so often. */
export interface Hill {
  spots: { x: number; z: number; level: Level }[];
  idx: number;
  x: number;
  z: number;
  level: Level;
  r: number;
  /** Team scoring right now (alone in the zone), or null. */
  owner: Team | null;
  contested: boolean;
  /** When the hill moves to its next spot. */
  moveAt: number;
  /** Fraction of a point banked toward the next one. */
  acc: number;
  /** Points to win. */
  target: number;
}

/** Zombie Survival: wave bookkeeping. */
export interface ZombieWaves {
  wave: number;
  state: 'break' | 'wave';
  /** Next wave starts at (during a break). */
  nextAt: number;
  /** Zombies still to come this wave. */
  toSpawn: number;
  spawnAt: number;
  kills: number;
  /** Zombies alive right now. */
  alive: number;
  /** The squad base's health (zombies attack it; at 0 the run is over). */
  baseHp: number;
  baseMax: number;
  /** How the run ended. */
  lost?: 'squad' | 'base';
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
  /** Zombie Survival: set on the undead (AI-driven, never respawn). */
  zombie?: { kind: ZombieKind; hp: number; maxHp: number; biteAt: number; /** heading for the base rather than hunting survivors */ base?: boolean; removeAt?: number; px?: number; pz?: number; pt?: number };
  lastAbN: number;
  lastAb2N: number;
  lastUseN: number;
  lastEmoteN?: number;
  /** dancing (the kids' emote) until this time; moving or acting stops it */
  danceUntil?: number;
  /** Boots' Stampede: running into enemies knocks them down until this time */
  stampedeUntil?: number;
  /** Anna's Shimmer: faster until this time */
  shimmerUntil?: number;
  /** Ashlynn's Lasso: twirling, it flies at this time */
  lassoAt?: number;
  /** Dad's joke: groaning, at half speed until this time */
  slowUntil?: number;
  /** Id of the turret this player is operating, if any. */
  turret: number | null;
  /** In the air after a jump pad. */
  flight: { x0: number; z0: number; y0: number; x1: number; z1: number; level1: Level; t0: number; dur: number; apex?: number; jet?: JetFlight } | null;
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
  | { t: 'slam'; by: string; x: number; z: number; y: number; hits: number }
  | { t: 'roar'; by: string; x: number; z: number; y: number; hits: number }
  | { t: 'tailwind'; by: string; x: number; z: number; y: number }
  | { t: 'lasso'; by: string; victim: string; x1: number; z1: number; x2: number; z2: number; y: number }
  | { t: 'bump'; by: string; victim: string }
  | { t: 'lassoMiss'; by: string; x: number; z: number; y: number; fx: number; fz: number }
  | { t: 'grounded'; by: string; victim: string; x1: number; z1: number; x2: number; z2: number; y: number }
  | { t: 'callHome'; by: string; x1: number; z1: number; x2: number; z2: number; y: number }
  | { t: 'dadJoke'; by: string; x: number; z: number; y: number; hits: number }
  | { t: 'bearHug'; by: string; victim: string }
  | { t: 'flash'; by: string; x: number; z: number; y: number; fx: number; fz: number; hits: number }
  | { t: 'leap'; by: string; x1: number; z1: number; x2: number; z2: number; y: number }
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
  | { t: 'hillMoved'; x: number; z: number; level: Level }
  | { t: 'hillOwner'; team: Team | null; contested: boolean }
  | { t: 'wave'; wave: number; count: number }
  | { t: 'waveClear'; wave: number; heal?: number }
  | { t: 'baseHit'; by: string; x: number; z: number; hp: number }
  | { t: 'zombieHit'; by: string; victim: string; hp: number }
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
  /** Street traffic (maps with traffic only). */
  cars?: import('./traffic').CarState[];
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
  mode: GameMode;
  hill?: Hill;
  zombies?: ZombieWaves;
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
  /** Gun pitch (radians, + = up); absent = level. */
  aim?: number;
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
  /** Zombie Survival: this is a zombie (and its health, 0..1). */
  zombie?: ZombieKind;
  hp?: number;
  dashing: boolean;
  field: boolean;
  /** doing the dance emote */
  dancing?: boolean;
  airborne: boolean;
  /** The jump-pad arc while airborne, so clients can draw the flight smoothly every frame. */
  flight?: { x0: number; z0: number; y0: number; x1: number; z1: number; level1: Level; t0: number; dur: number; apex?: number; jet?: JetFlight };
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
  /** Street traffic: loop, distance along it, speed (clients run the cars on between updates). */
  cars?: { r: number; d: number; v: number }[];
  winScore: number;
  coreSpawn: 'roam' | 'base';
  /** The map this match is played on. */
  mapId: string;
  mode?: GameMode;
  hill?: Omit<Hill, 'spots'>;
  zombies?: ZombieWaves;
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
  /** Game mode (default Capture the Flag). Zombie Survival puts every player on red. */
  mode?: GameMode;
  /** King of the Hill: points to win (default 100). */
  hillTarget?: number;
}
