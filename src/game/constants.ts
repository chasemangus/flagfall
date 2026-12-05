import type { ClassId, Level, Platform, Ramp, Rect, Team } from './types';
import { DEFAULT_MAP, MAPS } from './maps';
import type { Circle, CoreSpot, JumpPad, LaserGate, MapDef, MapId, PowerSpawn, TurretDef, WarpPair } from './maps/types';
import { blueSpots } from './maps/util';

export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;

/** Height of the second story (skybridges, terraces, centre overlook). */
export const UPPER_Y = 6;
/** Height of the third story (sky spine + crown). */
export const TOP_Y = 12;
/** Deck height of each floor. */
export const FLOOR_Y: Record<Level, number> = { 0: 0, 1: UPPER_Y, 2: TOP_Y };
export const LEVELS: Level[] = [0, 1, 2];

export const PLAYER_RADIUS = 0.6;
export const BASE_RADIUS = 4;

export const WIN_SCORE = 3;
export const COUNTDOWN_TIME = 3.5;
export const MATCH_TIME = 360;
export const OVERTIME_TIME = 60;

export const TAG_RANGE = 2.9; // centre-to-centre (bodies are 0.6 m radius, so ~1.7 m of reach)
export const TAG_COOLDOWN = 0.9;
/** Running this close (centre to centre) to someone you're allowed to tag tags them automatically. */
export const AUTO_TAG_RANGE = 2.2;
export const WHIFF_COOLDOWN = 0.25;
export const TAG_TRAIL_TICKS = 6;
export const RESPAWN_TIME = 3;
export const RESPAWN_INVULN = 1.5;
export const SHIELD_BREAK_INVULN = 0.6;

export const CORE_PICKUP_RANGE = 1.3;
/** No camping on a flag: a ring this wide (radius, m) around a flag sitting at home… */
export const FLAG_ZONE_R = 4.5;
/** …that its own team may only stand in this long before being pushed out… */
export const FLAG_GUARD_TIME = 2;
/** …at this speed (m/s). Inside the ring, raiders can't be tagged or shot by its defenders. */
export const FLAG_PUSH_SPEED = 7;
/** Just grabbed the flag: this long (s) of protection while still inside its ring, to get moving. */
export const FLAG_GRAB_GRACE = 1.2;
export const CORE_RETURN_TIME = 10;
export const CARRY_SPEED_MULT = 0.9;
export const DISCONNECT_TIMEOUT = 4; // seconds without input before a player counts as disconnected

export const POWERUP_RESPAWN = 15;
export const POWERUP_RANGE = 1.2;
export const SPEED_BOOST_TIME = 6;
export const SPEED_BOOST_MULT = 2; // speed power-up: double your normal speed
export const POWER_SHIELD_TIME = 8;

export const TRAP_STUN = 1.6;
export const TRAP_LIFETIME = 25;
export const TRAP_MAX = 2;
export const TRAP_RADIUS = 0.9;

export const CLOAK_PROXIMITY_REVEAL = 2.2;
export const RADAR_RANGE = 18;
/** Skybridge decks have boost strips: faster on the second story (not on ramps). */
export const UPPER_SPEED_MULT = 1.15;

export interface ClassDef {
  id: ClassId;
  name: string;
  tagline: string;
  speed: number;
  ability: { key: string; name: string; desc: string; cooldown: number; duration: number };
  ability2?: { key: string; name: string; desc: string; cooldown: number; duration: number };
  color: string;
}

export const CLASSES: Record<ClassId, ClassDef> = {
  rex: {
    id: 'rex',
    name: 'Connor',
    tagline: 'Brave as a lion. His roar stops everyone in their tracks.',
    speed: 9.2,
    ability: {
      key: 'roar',
      name: 'Lion Roar',
      desc: 'A lion-sized ROAR! Enemies within 6m are stunned for 1.5s and drop the flag.',
      cooldown: 13,
      duration: 1.5,
    },
    ability2: {
      key: 'buddy',
      name: 'Decoy Buddy',
      desc: 'A hologram of you runs off ahead for 4s to fool defenders.',
      cooldown: 10,
      duration: 4,
    },
    color: '#7cff5a',
  },
  sky: {
    id: 'sky',
    name: 'Abby',
    tagline: 'Arms out, ready for take-off. Flies over everything.',
    speed: 9.6,
    ability: {
      key: 'glide',
      name: 'Take Off',
      desc: 'Fly for 3s: soar over walls and gaps and steer anywhere, then touch down (even on a deck).',
      cooldown: 12,
      duration: 3,
    },
    ability2: {
      key: 'tailwind',
      name: 'Tailwind',
      desc: 'You and teammates within 7m sprint at double speed for 3s.',
      cooldown: 14,
      duration: 3,
    },
    color: '#5ad1ff',
  },
  boots: {
    id: 'boots',
    name: 'Ashlynn',
    tagline: 'Cowgirl with a lasso. Ropes in runaways.',
    speed: 9.2,
    ability: {
      key: 'lasso',
      name: 'Lasso',
      desc: 'Twirl the lasso and throw: the nearest enemy in front of you (10m) is yanked right up to you, stunned 1.2s, flag dropped.',
      cooldown: 11,
      duration: 1.2,
    },
    ability2: {
      key: 'stampede',
      name: 'Stampede',
      desc: 'Charge at double speed for 2.5s. Anyone you run into is knocked down for 1s.',
      cooldown: 12,
      duration: 2.5,
    },
    color: '#ffb347',
  },
  anna: {
    id: 'anna',
    name: 'Anna',
    tagline: 'Picture perfect. One flash and you never saw her coming.',
    speed: 9.4,
    ability: {
      key: 'flash',
      name: 'Flash Selfie',
      desc: 'Her phone flash dazzles every enemy in front of her within 9m: stunned for 1.4s and they drop the flag.',
      cooldown: 12,
      duration: 1.4,
    },
    ability2: {
      key: 'shimmer',
      name: 'Shimmer',
      desc: 'Turn invisible and move 1.5× faster for 3s. Not while carrying a flag.',
      cooldown: 13,
      duration: 3,
    },
    color: '#ff5fa2',
  },
  mom: {
    id: 'mom',
    name: 'Mom',
    tagline: 'Rules the house. Nobody moves until she says so.',
    speed: 9.2,
    ability: {
      key: 'grounded',
      name: "You're Grounded!",
      desc: 'The nearest enemy within 12m is frozen solid for 2.5s and drops the flag.',
      cooldown: 14,
      duration: 2.5,
    },
    ability2: {
      key: 'callhome',
      name: 'Call Home',
      desc: "Zip straight back to your team's base. Not while carrying a flag.",
      cooldown: 18,
      duration: 0,
    },
    color: '#2dd4bf',
  },
  dad: {
    id: 'dad',
    name: 'Dad',
    tagline: 'Big hugs and worse jokes. Both stop you cold.',
    speed: 9.0,
    ability: {
      key: 'dadjoke',
      name: 'Dad Joke',
      desc: 'Enemies within 8m groan so hard they move at half speed for 3s.',
      cooldown: 12,
      duration: 3,
    },
    ability2: {
      key: 'bearhug',
      name: 'Bear Hug',
      desc: 'Wrap up the nearest enemy within 3.5m: held for 2s and they drop the flag.',
      cooldown: 10,
      duration: 2,
    },
    color: '#818cf8',
  },
  scout: {
    id: 'scout',
    name: 'Scout',
    tagline: 'Fastest runner. Pulse reveals every enemy.',
    speed: 10.2,
    ability: {
      key: 'pulse',
      name: 'Radar Pulse',
      desc: 'Reveal all enemies (even cloaked) to your team for 5s and dash briefly.',
      cooldown: 12,
      duration: 5,
    },
    ability2: {
      key: 'burst',
      name: 'Speed Burst',
      desc: 'Sprint at double speed for 3s.',
      cooldown: 10,
      duration: 3,
    },
    color: '#ffd23f',
  },
  engineer: {
    id: 'engineer',
    name: 'Engineer',
    tagline: 'Builds barriers and hidden traps.',
    speed: 8.8,
    ability: {
      key: 'barrier',
      name: 'Barrier',
      desc: 'Raise a wall in front of you for 8s.',
      cooldown: 9,
      duration: 8,
    },
    ability2: {
      key: 'trap',
      name: 'Trap',
      desc: 'Drop a hidden trap (max 2). Stuns enemies and knocks the flag loose.',
      cooldown: 5,
      duration: TRAP_LIFETIME,
    },
    color: '#4cc9f0',
  },
  guardian: {
    id: 'guardian',
    name: 'Guardian',
    tagline: 'Tanky. Shields nearby teammates.',
    speed: 8.1,
    ability: {
      key: 'aegis',
      name: 'Aegis',
      desc: 'Shield yourself and teammates within 6m for 5s. A shield blocks one tag.',
      cooldown: 15,
      duration: 5,
    },
    ability2: {
      key: 'field',
      name: 'Force Field',
      desc: 'Become immune to tags and turret shots for 2.5s.',
      cooldown: 18,
      duration: 2.5,
    },
    color: '#3ddc97',
  },
  shadow: {
    id: 'shadow',
    name: 'Shadow',
    tagline: 'Turns invisible to slip past defenders.',
    speed: 9.2,
    ability: {
      key: 'cloak',
      name: 'Cloak',
      desc: 'Become invisible to enemies for 5s. Grabbing a flag or tagging breaks it.',
      cooldown: 14,
      duration: 5,
    },
    ability2: {
      key: 'phantom',
      name: 'Phantom Step',
      desc: 'Teleport 7m ahead and leave a running hologram of yourself behind.',
      cooldown: 12,
      duration: 4,
    },
    color: '#b388ff',
  },
  vanguard: {
    id: 'vanguard',
    name: 'Vanguard',
    tagline: 'Jet-pack trooper. Slams the ground to wipe out anyone close.',
    speed: 8.6,
    ability: {
      key: 'slam',
      name: 'Shockwave',
      desc: 'Slam the ground: every enemy within 8m on your floor is taken out instantly (a shield still blocks it).',
      cooldown: 14,
      duration: 1.3,
    },
    ability2: {
      key: 'leap',
      name: 'Jet Pack',
      desc: 'Fly for 5s: climb high, steer anywhere over walls and gaps, then touch down (even on a deck). No shooting or flag carrying in the air.',
      cooldown: 15,
      duration: 5,
    },
    color: '#ff8c42',
  },
};

export const CLASS_IDS: ClassId[] = ['rex', 'sky', 'boots', 'anna', 'mom', 'dad', 'scout', 'engineer', 'guardian', 'shadow', 'vanguard'];
/** Characters with dance moves (the emote button, idle dances, victory dances). */
export const DANCERS: ClassId[] = ['rex', 'sky', 'boots', 'anna', 'mom', 'dad'];
export const DANCE_TIME = 6;
/** Characters bots may play: everyone except the family (Connor, Abby, Ashlynn, Anna, Mom and Dad are for people only). */
export const BOT_CLASSES: ClassId[] = CLASS_IDS.filter((c) => !DANCERS.includes(c));
/** Connor's Lion Roar reach (m). Abby's Take Off height (m) / speed, Tailwind reach (m). Ashlynn's Lasso range (m) and cone. */
export const ROAR_RADIUS = 6;
export const GLIDE_RISE = 6;
export const GLIDE_SPEED_MULT = 1.5;
export const TAILWIND_RADIUS = 7;
export const LASSO_RANGE = 10;
export const LASSO_CONE_DEG = 40;
/** the twirl overhead before the lasso flies (s) */
export const LASSO_WINDUP = 0.6;
export const STAMPEDE_STUN = 1;
/** Anna's Flash Selfie: reach (m) and cone half-angle. Shimmer speed boost. */
export const FLASH_RANGE = 9;
export const FLASH_CONE_DEG = 50;
export const SHIMMER_SPEED_MULT = 1.5;
/** Mom's You're Grounded! reach (m). Dad's Dad Joke reach (m) and slow; Bear Hug reach (m). */
export const GROUNDED_RANGE = 12;
export const DAD_JOKE_RADIUS = 8;
export const DAD_JOKE_SLOW = 0.5;
export const BEAR_HUG_RANGE = 3.5;
/** Vanguard's Shockwave: reach (m). */
export const SLAM_RADIUS = 8;
/** Jet Pack: height above where you took off (m), climb time (s), landing time (s), speed vs running. */
export const JET_RISE = 8;
export const JET_CLIMB = 0.8;
export const JET_LAND = 1.0;
export const JET_SPEED_MULT = 1.35;
export const AEGIS_RADIUS = 6;
export const DASH_TIME = 1.5;
export const DASH_MULT = 2; // Speed Burst: double your normal speed (doesn't stack with the power-up)
export const BLINK_DIST = 7;
export const DECOY_SPEED = 9.2; // the hologram runs like a Shadow

export const TEAM_COLORS: Record<Team, { main: string; glow: string; hex: number; glowHex: number }> = {
  red: { main: '#ff3b5c', glow: '#ff8fa3', hex: 0xff3b5c, glowHex: 0xff8fa3 },
  blue: { main: '#2f80ff', glow: '#8ec5ff', hex: 0x2f80ff, glowHex: 0x8ec5ff },
};

// ---------------------------------------------------------------- the active map
// Every match is played on one map (see src/game/maps). The values below are the CURRENT map's
// data: useMap() swaps them before a match starts (and the server swaps per room before each
// tick), so the rest of the game reads them like plain constants.
export type { CoreSpot, TurretDef, Circle, JumpPad, LaserGate, WarpPair, MapDef, MapId, ThemeId } from './maps/types';

export let MAP_ID: MapId = DEFAULT_MAP;
/** Mode the active map data was set up for (Zombie Survival can move the squad's base). */
export let MAP_MODE: string = 'ctf';
/** Cache key for anything built from the active map data (the map plus the mode's extras). */
export let MAP_KEY: string = DEFAULT_MAP;
export let MAP_DEF: MapDef = MAPS[DEFAULT_MAP];
export let HALF_W = MAP_DEF.halfW;
export let HALF_D = MAP_DEF.halfD;
export let BASE_POS: Record<Team, { x: number; z: number }> = MAP_DEF.base;
export let WALLS: Rect[] = MAP_DEF.walls;
export let PLATFORMS: Platform[] = MAP_DEF.platforms;
export let RAMPS: Ramp[] = MAP_DEF.ramps;
export let PILLARS: (Rect & { top?: Level; building?: boolean })[] = MAP_DEF.pillars;
export let POWERUP_SPAWNS: PowerSpawn[] = MAP_DEF.powerups;
export let CORE_SPOTS: Record<Team, CoreSpot[]> = { red: MAP_DEF.coreSpots, blue: blueSpots(MAP_DEF.coreSpots) };
export let TURRETS: TurretDef[] = MAP_DEF.turrets;
export let TOWERS: Circle[] = MAP_DEF.towers;
export let JUMP_PADS: JumpPad[] = MAP_DEF.jumpPads;
export let LASER_GATES: LaserGate[] = MAP_DEF.gates;
export let WARPS: WarpPair[] = MAP_DEF.warps;
export let LAVA: Rect[] = MAP_DEF.lava ?? [];
/** Floating islands (empty = the whole arena floor is solid ground). */
export let ISLANDS: (Rect | Circle)[] = MAP_DEF.islands ?? [];
/** Arena outline walled by cliffs (empty = the plain rectangle). */
export let BOUNDS: (Rect | Circle)[] = MAP_DEF.bounds ?? [];
/** Height of the cliffs around a shaped arena: blocks shots fired from the ground floor. */
export const CLIFF_H = 3.6;

/** Make `id` the active map (cheap if it already is). Unknown ids fall back to the default map. */
export function useMap(id: string | undefined, mode?: string): MapDef {
  const def = MAPS[(id as MapId) in MAPS ? (id as MapId) : DEFAULT_MAP];
  const m = mode === 'zombies' ? 'zombies' : mode ? 'ctf' : MAP_MODE;
  if (def.id === MAP_ID && def === MAP_DEF && m === MAP_MODE) return def;
  MAP_ID = def.id;
  MAP_DEF = def;
  MAP_MODE = m;
  HALF_W = def.halfW;
  HALF_D = def.halfD;
  // Zombie Survival: the whole squad is red, so its base can sit somewhere central
  BASE_POS = m === 'zombies' && def.zombieBase ? { red: def.zombieBase, blue: def.base.blue } : def.base;
  // Zombie Survival: the squad base's own cover (sandbag walls, the command post)
  WALLS = m === 'zombies' && def.zombieCover ? def.walls.concat(def.zombieCover) : def.walls;
  MAP_KEY = m === 'zombies' ? `${def.id}:zombies` : def.id;
  PLATFORMS = def.platforms;
  RAMPS = def.ramps;
  PILLARS = def.pillars;
  POWERUP_SPAWNS = def.powerups;
  CORE_SPOTS = { red: def.coreSpots, blue: blueSpots(def.coreSpots) };
  TURRETS = def.turrets;
  TOWERS = def.towers;
  JUMP_PADS = def.jumpPads;
  LASER_GATES = def.gates;
  WARPS = def.warps;
  LAVA = def.lava ?? [];
  ISLANDS = def.islands ?? [];
  BOUNDS = def.bounds ?? [];
  return def;
}

export const TURRET_HALF = 0.5; // solid base footprint (upper floor)
export const TURRET_MOUNT_RANGE = 2.4; // reachable from the bridge edge as well as inside the nook
export const TURRET_SHOT_GAP = 0.12; // seconds between shots (automatic: hold FIRE, ~8 shots a second)
export const TURRET_HEAT_MAX = 28; // shots of non-stop fire (~3.4 s) before overheating
export const TURRET_COOL_RATE = 12; // heat lost per second once you ease off the trigger
export const TURRET_COOL_DELAY = 0.3; // seconds after the last shot before it starts cooling
export const TURRET_OVERHEAT = 3; // seconds locked out after overheating
export const TURRET_SPREAD_DEG = 2.5; // random spread on each automatic shot
export const BOLT_SPEED = 34;
export const BOLT_RANGE = 27;
export const BOLT_HIT_RADIUS = 1.05;
// Hand blasters live in weapons.ts (each gun has its own rate, range and punch).
/** A hit on someone you can't tag (they're on their own half) stuns them briefly instead. */
export const BLASTER_STUN = 0.5;
/** After a blaster stun you can't be stunned again by one for this long (no stun-locking). */
export const BLASTER_STUN_IMMUNE = 2;
export const TURRET_ASSIST_DEG = 14; // aim assist cone
/** Turret traverse: push the stick sideways to swing the guns; the further you push, the faster. */
export const TURRET_TURN_MAX = 1.8; // rad/s at full deflection (~100°/s)
export const TURRET_TURN_CURVE = 1.4; // >1 = finer control near the centre of the stick
export const TURRET_TURN_DEADZONE = 0.08;
/** Tilt: push the stick up/down (W/S) to raise or lower the guns. */
export const TURRET_PITCH_MIN = -0.6; // ~35° down: rake the floor below
export const TURRET_PITCH_MAX = 0.35; // ~20° up: reach the deck above
export const TURRET_PITCH_RATE = 0.9; // rad/s at full push
/** Aim assist only locks onto targets within this much (rad, ~12°) of where the guns are tilted. */
export const TURRET_PITCH_ASSIST = 0.21;
export const TURRET_MUZZLE_Y = 1.15; // above the deck (cannons at seated shoulder height)
export const TURRET_MUZZLE_FWD = 1.2;


export const JUMP_PAD_RADIUS = 1.1;

/** Where you can launch from (a two-way pad has two) and where each launch lands. */
export interface PadLaunch {
  id: number;
  x: number;
  z: number;
  level: Level;
  to: { x: number; z: number; level: Level };
  dur: number;
  apex?: number;
}
/** How far past the far pad a two-way flight sets you down. */
export const PAD_OVERSHOOT = 2.4;
let launchCache: { of: JumpPad[]; list: PadLaunch[] } | null = null;
export function padLaunches(): PadLaunch[] {
  if (launchCache?.of === JUMP_PADS) return launchCache.list;
  const list: PadLaunch[] = [];
  for (const j of JUMP_PADS) {
    const from = { x: j.x, z: j.z, level: (j.level ?? 0) as Level };
    if (!j.both) {
      list.push({ id: j.id, ...from, to: j.to, dur: j.dur, apex: j.apex });
      continue;
    }
    const dx = j.to.x - j.x;
    const dz = j.to.z - j.z;
    const l = Math.hypot(dx, dz) || 1;
    const k = PAD_OVERSHOOT / l;
    list.push({ id: j.id, ...from, to: { x: j.to.x + dx * k, z: j.to.z + dz * k, level: j.to.level }, dur: j.dur, apex: j.apex });
    list.push({ id: j.id, x: j.to.x, z: j.to.z, level: j.to.level, to: { x: j.x - dx * k, z: j.z - dz * k, level: from.level }, dur: j.dur, apex: j.apex });
  }
  launchCache = { of: JUMP_PADS, list };
  return list;
}
export const JUMP_APEX = 5;
/** Arc height of a jump-pad flight: long flight routes over the void arc higher. */
export const jumpApex = (dist: number) => Math.max(JUMP_APEX, dist * 0.17);
/** Falling off an island: how long until you respawn (same as being tagged). */
export const FALL_RESPAWN = RESPAWN_TIME;

export const GATE_WARN = 0.8; // flicker warning before switching on

export const WARP_RADIUS = 0.9;
export const WARP_COOLDOWN = 3;

export const MAX_PLAYERS = 16;
export const MAX_PER_TEAM = MAX_PLAYERS / 2;
export const MIN_PLAYERS = 2;
