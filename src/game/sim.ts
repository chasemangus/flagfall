// FLAGFALL authoritative simulation. Pure and deterministic: no Date.now(),
// no Math.random(), no DOM. The game server runs this; solo mode runs the
// same code locally; the client also borrows the movement code for prediction.

import { HILL_TARGET_DEFAULT, hillTick, makeHill } from './modes/koth';
import { ZOMBIE_DOWN_TIME, ZOMBIE_NAME, ZOMBIE_SPEED, makeWaves, zombiesPost, zombiesPre, type ZombieApi } from './modes/zombies';
import { AIM_VERT_ASSIST, clampAim, throughDeck } from './aim';
import { carRects, makeTraffic, stepTraffic } from './traffic';
import { DEFAULT_WEAPON, FREEZE_IMMUNE, isWeaponId, weaponOf, type WeaponDef } from './weapons';
import {
  AEGIS_RADIUS,
  BASE_POS,
  CORE_SPOTS,
  MAP_ID,
  useMap,
  MAP_MODE,
  BASE_RADIUS,
  CARRY_SPEED_MULT,
  CLASSES,
  CLOAK_PROXIMITY_REVEAL,
  CORE_PICKUP_RANGE,
  FLAG_ZONE_R,
  FLAG_GUARD_TIME,
  FLAG_PUSH_SPEED,
  FLAG_GRAB_GRACE,
  CORE_RETURN_TIME,
  COUNTDOWN_TIME,
  DASH_MULT,
  DASH_TIME,
  DISCONNECT_TIMEOUT,
  DT,
  HALF_D,
  HALF_W,
  MATCH_TIME,
  OVERTIME_TIME,
  PLAYER_RADIUS,
  POWERUP_RANGE,
  POWERUP_RESPAWN,
  POWERUP_SPAWNS,
  POWER_SHIELD_TIME,
  RADAR_RANGE,
  RESPAWN_INVULN,
  RESPAWN_TIME,
  SHIELD_BREAK_INVULN,
  SPEED_BOOST_MULT,
  SPEED_BOOST_TIME,
  TAG_COOLDOWN,
  AUTO_TAG_RANGE,
  BLASTER_STUN,
  BLASTER_STUN_IMMUNE,
  TAG_TRAIL_TICKS,
  TAG_RANGE,
  TRAP_MAX,
  TRAP_RADIUS,
  TRAP_STUN,
  TURRETS,
  TURRET_ASSIST_DEG,
  TURRET_COOL_RATE,
  TURRET_HEAT_MAX,
  TURRET_MOUNT_RANGE,
  TURRET_MUZZLE_FWD,
  TURRET_MUZZLE_Y,
  TURRET_OVERHEAT,
  TURRET_SHOT_GAP,
  TURRET_SPREAD_DEG,
  TURRET_COOL_DELAY,
  TURRET_TURN_CURVE,
  TURRET_TURN_DEADZONE,
  TURRET_PITCH_MIN,
  TURRET_PITCH_MAX,
  TURRET_PITCH_RATE,
  TURRET_PITCH_ASSIST,
  TURRET_TURN_MAX,
  UPPER_Y,
  LAVA,
  CLIFF_H,
  TOP_Y,
  RAMPS,
  BOLT_HIT_RADIUS,
  BOLT_RANGE,
  BOLT_SPEED,
  BLINK_DIST,
  FLOOR_Y,
  JET_CLIMB,
  JET_LAND,
  JET_RISE,
  JET_SPEED_MULT,
  DANCE_TIME,
  DANCERS,
  GLIDE_RISE,
  GLIDE_SPEED_MULT,
  LASSO_CONE_DEG,
  LASSO_RANGE,
  ROAR_RADIUS,
  STAMPEDE_STUN,
  LASSO_WINDUP,
  FLASH_CONE_DEG,
  FLASH_RANGE,
  SHIMMER_SPEED_MULT,
  GROUNDED_RANGE,
  DAD_JOKE_RADIUS,
  DAD_JOKE_SLOW,
  BEAR_HUG_RANGE,
  TAILWIND_RADIUS,
  TOWERS,
  SLAM_RADIUS,
  DECOY_SPEED,
  UPPER_SPEED_MULT,
  WIN_SCORE,
} from './constants';
import { activeGates, columnHeight, heightAt, layerOf, moveBody, onDeck, onGround, onPlatform, onUpper, pushOut, rampAt, resolveGround, settle, inBounds, inLava } from './levels';
import { MAP_DEF, padLaunches, FALL_RESPAWN, ISLANDS, jumpApex, JUMP_PAD_RADIUS, PILLARS, WALLS, WARPS, WARP_COOLDOWN, WARP_RADIUS } from './constants';
import type {
  Bolt,
  Core,
  ZombieKind,
  Barrier,
  Decoy,
  GameEvent,
  GameOptions,
  GameState,
  GameView,
  JetFlight,
  Level,
  Player,
  PlayerInput,
  PlayerSetup,
  PlayerView,
  Rect,
  Team,
} from './types';

export const other = (t: Team): Team => (t === 'red' ? 'blue' : 'red');
const dist2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) ** 2 + (az - bz) ** 2;
/** Height of a player / core / trap above the ground floor. */
export const yOf = (o: { x: number; z: number; level: Level }) => heightAt(o.x, o.z, o.level);
const layer = (o: { x: number; z: number; level: Level }) => layerOf(yOf(o));
const sameLayer = (a: { x: number; z: number; level: Level }, b: { x: number; z: number; level: Level }) =>
  layer(a) === layer(b);
/** 3D distance squared (horizontal + height), for area effects like Aegis and cloak reveal. */
const dist3 = (a: { x: number; z: number; level: Level }, b: { x: number; z: number; level: Level }) =>
  dist2(a.x, a.z, b.x, b.z) + (yOf(a) - yOf(b)) ** 2;

export function emptyInput(): PlayerInput {
  return { mx: 0, mz: 0, tagN: 0, abN: 0, ab2N: 0, useN: 0, seq: 0 };
}

export function spawnPoint(team: Team, index: number, count: number) {
  const base = BASE_POS[team];
  const n = Math.max(count, 1);
  const angle = (index / n) * Math.PI * 2 + (team === 'red' ? 0 : Math.PI);
  // bigger teams spread out on a wider ring so nobody spawns inside a teammate
  const radius = n <= 4 ? 2.4 : 3.3;
  return { x: base.x + Math.cos(angle) * radius, z: base.z + Math.sin(angle) * radius };
}

function makePlayer(s: PlayerSetup, index: number, count: number): Player {
  const sp = spawnPoint(s.team, index, count);
  return {
    id: s.id,
    name: s.name.slice(0, 16),
    team: s.team,
    cls: s.cls,
    skin: s.skin ?? 'standard',
    effect: s.effect ?? 'none',
    weapon: isWeaponId(s.weapon) ? s.weapon : DEFAULT_WEAPON,
    x: sp.x,
    z: sp.z,
    level: 0,
    fx: s.team === 'red' ? 1 : -1,
    fz: 0,
    moving: false,
    alive: true,
    respawnAt: 0,
    invulnUntil: 0,
    carrying: null,
    tagReadyAt: 0,
    abReadyAt: 0,
    ab2ReadyAt: 0,
    cloakUntil: 0,
    shieldUntil: 0,
    speedUntil: 0,
    stunUntil: 0,
    dashUntil: 0,
    fieldUntil: 0,
    connected: true,
    lastInputAt: 0,
    input: emptyInput(),
    lastTagN: 0,
    lastAbN: 0,
    lastAb2N: 0,
    lastUseN: 0,
    lastEmoteN: 0,
    shimmerUntil: 0,
    lassoAt: 0,
    slowUntil: 0,
    danceUntil: 0,
    stampedeUntil: 0,
    turret: null,
    flight: null,
    warpReadyAt: 0,
    stats: { tags: 0, captures: 0, steals: 0, returns: 0, tagged: 0, turretTags: 0, abilities: 0 },
  };
}

function homeCore(team: Team, spot: number): Core {
  const h = CORE_SPOTS[team][spot];
  return { team, state: 'home', x: h.x, z: h.z, level: h.level, carrier: null, returnAt: 0, spot, hx: h.x, hz: h.z, hlevel: h.level };
}

/** Spread small/sequential seeds out so the first random draws already differ (xorshift needs mixing). */
function scrambleSeed(seed: number): number {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0 || 1;
}

/** Pick a fresh spawn spot for a core (never the one it just left). */
function pickSpot(s: GameState, team: Team, current: number): number {
  if (s.coreSpawn === 'base') return 0;
  const n = CORE_SPOTS[team].length;
  if (current < 0) return Math.floor(rand(s) * n) % n;
  return (current + 1 + (Math.floor(rand(s) * (n - 1)) % (n - 1))) % n;
}

/** Make sure the active map is this match's map (cheap when it already is). */
export function ensureMap(s: { mapId: string; mode?: string }) {
  if (MAP_ID !== s.mapId || MAP_MODE !== (s.mode === 'zombies' ? 'zombies' : 'ctf')) useMap(s.mapId, s.mode ?? 'ctf');
}

export function createGame(setups: PlayerSetup[], seed = 1, opts: GameOptions = {}): GameState {
  const mode = opts.mode === 'koth' || opts.mode === 'zombies' ? opts.mode : 'ctf';
  const mapId = useMap(opts.map, mode).id;
  // Zombie Survival is co-op: everyone is on red, the undead are blue
  if (mode === 'zombies') setups = setups.map((s) => ({ ...s, team: 'red' as Team }));
  const players: Record<string, Player> = {};
  for (const team of ['red', 'blue'] as Team[]) {
    const members = setups.filter((s) => s.team === team);
    members.forEach((s, i) => {
      players[s.id] = makePlayer(s, i, members.length);
    });
  }
  const state: GameState = {
    time: 0,
    tick: 0,
    phase: 'countdown',
    phaseEndsAt: COUNTDOWN_TIME,
    scores: { red: 0, blue: 0 },
    winner: undefined,
    players,
    cores: { red: homeCore('red', 0), blue: homeCore('blue', 0) },
    barriers: [],
    traps: [],
    powerups: POWERUP_SPAWNS.map((p, i) => ({ id: i + 1, kind: p.kind, x: p.x, z: p.z, level: p.level, active: true, respawnAt: 0 })),
    turrets: TURRETS.map((t) => ({
      id: t.id,
      x: t.x,
      z: t.z,
      operator: null,
      // seats start facing out over the field
      aimX: 0,
      aimZ: t.z < 0 ? 1 : -1,
      pitch: 0,
      heat: 0,
      readyAt: 0,
      overheatedUntil: 0,
    })),
    bolts: [],
    decoys: [],
    ...(MAP_DEF.traffic ? { cars: makeTraffic(MAP_DEF) } : {}),
    winScore: Math.max(1, Math.min(10, Math.round(opts.winScore ?? WIN_SCORE))),
    // Zombie Survival has no clock: it lasts until the squad is overrun
    matchTime: mode === 'zombies' ? 360000 : Math.max(60, Math.min(900, opts.matchTime ?? MATCH_TIME)),
    revealUntil: { red: 0, blue: 0 },
    nextId: 100,
    rng: scrambleSeed(seed),
    events: [],
    coreSpawn: opts.coreSpawn === 'base' ? 'base' : 'roam',
    mapId,
    mode,
    ...(mode === 'koth' ? { hill: makeHill(opts.hillTarget ?? HILL_TARGET_DEFAULT) } : {}),
    ...(mode === 'zombies' ? { zombies: makeWaves() } : {}),
  };
  for (const team of ['red', 'blue'] as Team[]) state.cores[team] = homeCore(team, pickSpot(state, team, -1));
  return state;
}

/** Validate and store client input. Anything malformed is rejected. */
export function setInput(state: GameState, id: string, raw: unknown): boolean {
  const p = state.players[id];
  if (!p || !raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  let mx = num(r.mx);
  let mz = num(r.mz);
  const tagN = num(r.tagN);
  const abN = num(r.abN);
  const ab2N = num(r.ab2N);
  const useN = r.useN === undefined ? p.input.useN ?? 0 : num(r.useN);
  const emoteN = r.emoteN === undefined ? p.input.emoteN ?? 0 : num(r.emoteN);
  const seq = num(r.seq);
  if ([mx, mz, tagN, abN, ab2N, useN, emoteN, seq].some((v) => Number.isNaN(v))) return false;
  mx = Math.max(-1, Math.min(1, mx));
  mz = Math.max(-1, Math.min(1, mz));
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  // Ignore stale/out-of-order packets (seq must not go backwards).
  if (seq < p.input.seq) return false;
  p.input = {
    mx,
    mz,
    tagN: Math.floor(tagN),
    abN: Math.floor(abN),
    ab2N: Math.floor(ab2N),
    useN: Math.floor(useN),
    emoteN: Math.floor(emoteN),
    seq: Math.floor(seq),
    ...(r.fire === true ? { fire: true } : {}),
    ...(typeof r.aim === 'number' && Number.isFinite(r.aim) && r.aim !== 0 ? { aim: clampAim(r.aim) } : {}),
  };
  // A newer packet with a smaller press counter means the client restarted
  // (page reload / reconnect): re-baseline so their next press registers.
  if (p.input.tagN < p.lastTagN) p.lastTagN = p.input.tagN;
  if (p.input.abN < p.lastAbN) p.lastAbN = p.input.abN;
  if (p.input.ab2N < p.lastAb2N) p.lastAb2N = p.input.ab2N;
  if ((p.input.useN ?? 0) < p.lastUseN) p.lastUseN = p.input.useN ?? 0;
  if ((p.input.emoteN ?? 0) < (p.lastEmoteN ?? 0)) p.lastEmoteN = p.input.emoteN ?? 0;
  p.lastInputAt = state.time;
  if (!p.connected) p.connected = true;
  return true;
}

// ---------------------------------------------------------------- movement

export function circleRectOverlap(x: number, z: number, r: number, rect: Rect) {
  const cx = Math.max(rect.x - rect.hw, Math.min(x, rect.x + rect.hw));
  const cz = Math.max(rect.z - rect.hd, Math.min(z, rect.z + rect.hd));
  return dist2(x, z, cx, cz) < r * r;
}

/** Resolve a circle against rectangles + arena bounds (ground floor). */
export function resolveCollisions(x: number, z: number, rects: Rect[], r = PLAYER_RADIUS) {
  return pushOut(x, z, rects, true, r);
}

export function speedOf(
  p: Pick<Player, 'cls' | 'carrying'> & { speedy: boolean; dashing: boolean; deck?: boolean },
): number {
  let s = CLASSES[p.cls].speed;
  if (p.deck) s *= UPPER_SPEED_MULT;
  // boosts don't stack: the power-up and Speed Burst each double your speed, together still double
  s *= Math.max(p.speedy ? SPEED_BOOST_MULT : 1, p.dashing ? DASH_MULT : 1);
  if (p.carrying) s *= CARRY_SPEED_MULT;
  return s;
}

function playerSpeed(state: GameState, p: Player) {
  if (p.zombie) return speedOf({ cls: 'scout', carrying: null, speedy: false, dashing: false, deck: false }) * ZOMBIE_SPEED[p.zombie.kind] * ((p.slowUntil ?? 0) > state.time ? DAD_JOKE_SLOW : 1);
  const base = speedOf({
    cls: p.cls,
    carrying: p.carrying,
    speedy: p.speedUntil > state.time,
    dashing: p.dashUntil > state.time,
    deck: onDeck(p.x, p.z, p.level),
  });
  // Anna's Shimmer: quicker while it lasts (not on top of a sprint)
  const shimmer = (p.shimmerUntil ?? 0) > state.time && !(p.dashUntil > state.time) ? SHIMMER_SPEED_MULT : 1;
  const slow = (p.slowUntil ?? 0) > state.time ? DAD_JOKE_SLOW : 1;
  return base * shimmer * slow;
}

export { moveBody } from './levels';

// ---------------------------------------------------------------- helpers

const onHalfOf = (x: number, team: Team) => (team === 'red' ? x < 0 : x > 0);
const isCloaked = (s: GameState, p: Player) => p.cloakUntil > s.time;
const isStunned = (s: GameState, p: Player) => p.stunUntil > s.time;
const isInvuln = (s: GameState, p: Player) => p.invulnUntil > s.time || p.fieldUntil > s.time;

function emit(s: GameState, e: GameEvent) {
  s.events.push(e);
}

function dropCore(s: GameState, p: Player) {
  if (!p.carrying) return;
  const core = s.cores[p.carrying];
  core.state = 'dropped';
  core.carrier = null;
  core.x = p.x;
  core.z = p.z;
  core.level = p.level;
  core.returnAt = s.time + CORE_RETURN_TIME;
  emit(s, { t: 'drop', by: p.id, core: p.carrying });
  p.carrying = null;
}

function sendCoreHome(core: Core) {
  core.state = 'home';
  core.carrier = null;
  core.x = core.hx;
  core.z = core.hz;
  core.level = core.hlevel;
  core.returnAt = 0;
}

function endMatch(s: GameState, winner: Team | null) {
  s.phase = 'ended';
  s.winner = winner;
  s.phaseEndsAt = s.time;
  emit(s, { t: 'phase', phase: 'ended' });
  emit(s, { t: 'win', team: winner });
}

function tagPlayer(s: GameState, attacker: Player, victim: Player, viaTurret = false) {
  const dropped = victim.carrying;
  dropCore(s, victim);
  leaveTurret(s, victim);
  victim.alive = false;
  victim.respawnAt = s.time + (attacker.zombie ? ZOMBIE_DOWN_TIME : RESPAWN_TIME);
  victim.cloakUntil = 0;
  victim.shieldUntil = 0;
  victim.dashUntil = 0;
  victim.fieldUntil = 0;
  victim.stats.tagged++;
  if (viaTurret) attacker.stats.turretTags++;
  victim.stunUntil = 0;
  victim.frozenUntil = 0;
  attacker.stats.tags++;
  emit(s, viaTurret ? { t: 'tag', by: attacker.id, victim: victim.id, dropped, turret: true } : { t: 'tag', by: attacker.id, victim: victim.id, dropped });
}

/** Any hit that would tag someone. Zombies lose health instead and stay down for good. */
function hitPlayer(s: GameState, attacker: Player, victim: Player, viaTurret = false, dmg = 1) {
  const z = victim.zombie;
  if (!z) {
    tagPlayer(s, attacker, victim, viaTurret);
    return;
  }
  z.hp -= dmg;
  if (z.hp > 0) {
    emit(s, { t: 'zombieHit', by: attacker.id, victim: victim.id, hp: z.hp / z.maxHp });
    return;
  }
  victim.alive = false;
  victim.respawnAt = Number.POSITIVE_INFINITY;
  z.removeAt = s.time + 1.6;
  attacker.stats.tags++;
  if (viaTurret) attacker.stats.turretTags++;
  if (s.zombies) s.zombies.kills++;
  emit(s, viaTurret ? { t: 'tag', by: attacker.id, victim: victim.id, dropped: null, turret: true } : { t: 'tag', by: attacker.id, victim: victim.id, dropped: null });
}

/** Zombie Survival: a new zombie shambles in. */
function spawnZombie(s: GameState, kind: ZombieKind, x: number, z: number, hp: number): Player {
  const id = `z${s.nextId++}`;
  const p = makePlayer({ id, name: ZOMBIE_NAME[kind], team: 'blue', cls: kind === 'brute' ? 'guardian' : kind === 'runner' ? 'scout' : 'engineer', skin: 'zombie' }, 0, 1);
  const r = resolveGround(x, z, obstaclesOf(s));
  p.x = r.x;
  p.z = r.z;
  p.zombie = { kind, hp, maxHp: hp, biteAt: s.time + 0.8 };
  p.lastInputAt = s.time;
  p.invulnUntil = s.time + 0.6; // rising from the ground
  s.players[id] = p;
  return p;
}

function zombieApi(s: GameState): ZombieApi {
  return {
    emit: (e) => emit(s, e),
    rand: () => rand(s),
    spawn: (kind, x, z, hp) => spawnZombie(s, kind, x, z, hp),
    bite: (z, h) => {
      if (h.shieldUntil > s.time) {
        h.shieldUntil = s.time;
        h.invulnUntil = s.time + SHIELD_BREAK_INVULN;
        emit(s, { t: 'shieldBlock', by: z.id, victim: h.id });
      } else tagPlayer(s, z, h);
    },
    sameLayer: (a, b) => sameLayer(a, b),
    invuln: (p) => isInvuln(s, p),
    stunned: (p) => isStunned(s, p),
  };
}

/** Stepped off an island into the void: the core you carried goes straight back to its spot. */
function fallOff(s: GameState, p: Player, lava = false) {
  const dropped = p.carrying;
  if (dropped) {
    sendCoreHome(s.cores[dropped]);
    p.carrying = null;
    emit(s, { t: 'autoReturn', core: dropped });
  }
  leaveTurret(s, p);
  p.alive = false;
  p.fellAt = s.time;
  p.fellInLava = lava;
  p.respawnAt = s.time + FALL_RESPAWN;
  p.cloakUntil = 0;
  p.shieldUntil = 0;
  p.dashUntil = 0;
  p.fieldUntil = 0;
  p.stunUntil = 0;
  p.frozenUntil = 0;
  if (p.zombie) {
    // a zombie that wanders off an edge or into the lava is gone for good
    p.respawnAt = Number.POSITIVE_INFINITY;
    p.zombie.removeAt = s.time + 1.6;
  }
  emit(s, { t: 'fell', id: p.id, x: round2(p.x), z: round2(p.z), dropped, ...(lava ? { lava: true } : {}) });
}

// ---------------------------------------------------------------- turrets

function leaveTurret(s: GameState, p: Player) {
  if (p.turret === null) return;
  const t = s.turrets.find((x) => x.id === p.turret);
  if (t && t.operator === p.id) t.operator = null;
  // step off the seat onto the bridge
  const def = TURRETS.find((d) => d.id === p.turret);
  if (def) {
    const r = settle({ x: def.exit.x, z: def.exit.z, level: 1 }, obstaclesOf(s));
    p.x = r.x;
    p.z = r.z;
    p.level = 1;
  }
  emit(s, { t: 'dismount', by: p.id, turret: p.turret });
  p.turret = null;
}

/** The free turret this player could mount right now, if any. */
export function mountableTurret(s: GameState, p: Player) {
  if (!p.alive || p.level !== 1 || p.carrying || p.turret !== null || isStunned(s, p)) return undefined;
  return s.turrets.find(
    (t) => !t.operator && dist2(p.x, p.z, t.x, t.z) <= TURRET_MOUNT_RANGE * TURRET_MOUNT_RANGE && p.level === 1 && yOf(p) > UPPER_Y - 0.1,
  );
}

function pressUse(s: GameState, p: Player) {
  if (p.turret !== null) return leaveTurret(s, p);
  const t = mountableTurret(s, p);
  if (!t) {
    emit(s, { t: 'denied', by: p.id });
    return;
  }
  t.operator = p.id;
  p.turret = t.id;
  // sit down in the seat
  p.x = t.x;
  p.z = t.z;
  p.level = 1;
  p.cloakUntil = Math.min(p.cloakUntil, s.time);
  p.fx = t.aimX;
  p.fz = t.aimZ;
  emit(s, { t: 'mount', by: p.id, turret: t.id });
}

/** Point where a bolt leaves the barrel. */
/**
 * Swing a turret's aim from a stick input (world space, so "sideways" is relative to where the
 * gun points, which is where the camera looks). The sideways part sets the turn speed on a
 * curve, so a small push makes a fine adjustment and a full push swings fast. Pushing back
 * past sideways (behind the gun) turns at full speed toward that side.
 */
export function steerAim(
  aimX: number,
  aimZ: number,
  mx: number,
  mz: number,
  dt: number,
  pitch = 0,
): { aimX: number; aimZ: number; pitch: number } {
  // the stick is read relative to the barrel: left/right swings the guns, up/down tilts them
  const side = aimX * mz - aimZ * mx; // + means the stick points to the left of the barrel (counter-clockwise)
  const ahead = aimX * mx + aimZ * mz; // + = stick pushed along the barrel (up on screen)
  let np = pitch;
  const ka = Math.abs(ahead);
  if (ka > TURRET_TURN_DEADZONE) {
    const kk = Math.min(1, (ka - TURRET_TURN_DEADZONE) / (1 - TURRET_TURN_DEADZONE));
    np = Math.max(TURRET_PITCH_MIN, Math.min(TURRET_PITCH_MAX, pitch + Math.sign(ahead) * TURRET_PITCH_RATE * Math.pow(kk, TURRET_TURN_CURVE) * dt));
  }
  let k = Math.abs(side);
  if (k < TURRET_TURN_DEADZONE) return { aimX, aimZ, pitch: np };
  k = Math.min(1, (k - TURRET_TURN_DEADZONE) / (1 - TURRET_TURN_DEADZONE));
  const a = Math.sign(side) * TURRET_TURN_MAX * Math.pow(k, TURRET_TURN_CURVE) * dt;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const nx = aimX * c - aimZ * sn;
  const nz = aimX * sn + aimZ * c;
  const l = Math.hypot(nx, nz) || 1;
  return { aimX: nx / l, aimZ: nz / l, pitch: np };
}

export function muzzleOf(t: { x: number; z: number; aimX: number; aimZ: number }) {
  return { x: t.x + t.aimX * TURRET_MUZZLE_FWD, y: UPPER_Y + TURRET_MUZZLE_Y, z: t.z + t.aimZ * TURRET_MUZZLE_FWD };
}

function fireTurret(s: GameState, p: Player) {
  const t = s.turrets.find((x) => x.id === p.turret);
  if (!t || s.time < t.readyAt || s.time < t.overheatedUntil) return;
  const m = muzzleOf(t);
  const pitch = t.pitch ?? 0;
  // Aim assist: lock onto the best visible enemy in a cone around the barrel, on either floor.
  const cos = Math.cos((TURRET_ASSIST_DEG * Math.PI) / 180);
  let best: Player | null = null;
  let bestScore = Infinity;
  for (const e of Object.values(s.players)) {
    if (e.team === p.team || !e.alive || hiddenFrom(s, e, p.team)) continue;
    const dx = e.x - m.x;
    const dz = e.z - m.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5 || d > BOLT_RANGE) continue;
    const c = (dx * t.aimX + dz * t.aimZ) / d;
    if (c < cos) continue;
    // …and only near where the guns are tilted (so tilting picks the floor you're shooting at)
    const tp = Math.atan2(yOf(e) + 1 - m.y, d);
    if (Math.abs(tp - pitch) > TURRET_PITCH_ASSIST) continue;
    const score = d * (2 - c) * (1 + Math.abs(tp - pitch) * 2);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  let vx = t.aimX * BOLT_SPEED * Math.cos(pitch);
  let vz = t.aimZ * BOLT_SPEED * Math.cos(pitch);
  let vy = BOLT_SPEED * Math.sin(pitch);
  if (best) {
    const dx = best.x - m.x;
    const dz = best.z - m.z;
    const d = Math.hypot(dx, dz);
    const time = d / BOLT_SPEED;
    vx = (dx / d) * BOLT_SPEED;
    vz = (dz / d) * BOLT_SPEED;
    vy = (yOf(best) + 1 - m.y) / time;
  }
  // automatic fire isn't laser-accurate: a little spread on every shot
  const sp = (rand(s) - 0.5) * 2 * ((TURRET_SPREAD_DEG * Math.PI) / 180);
  const cs = Math.cos(sp);
  const sn = Math.sin(sp);
  [vx, vz] = [vx * cs - vz * sn, vx * sn + vz * cs];
  s.bolts.push({
    id: s.nextId++,
    team: p.team,
    owner: p.id,
    turret: t.id,
    x: m.x,
    y: m.y,
    z: m.z,
    vx,
    vy,
    vz,
    expiresAt: s.time + BOLT_RANGE / BOLT_SPEED,
  });
  t.readyAt = s.time + TURRET_SHOT_GAP;
  t.heat += 1;
  emit(s, { t: 'fire', by: p.id, turret: t.id });
  if (t.heat >= TURRET_HEAT_MAX) {
    t.heat = 0;
    t.overheatedUntil = s.time + TURRET_OVERHEAT;
    emit(s, { t: 'overheat', turret: t.id });
  }
}

// walls stop low shots; support pillars run all the way up to the decks
let blockersFor: unknown = null;
let blockersCache: (Rect & { top: number })[] = [];
/** Things that stop turret bolts on the active map (walls low down, columns up to their deck). */
function boltBlockers() {
  if (blockersFor !== WALLS) {
    blockersFor = WALLS;
    blockersCache = WALLS.map((w) => ({ ...w, top: 1.5 })).concat(PILLARS.map((p) => ({ ...p, top: columnHeight(p) - 0.2 })));
  }
  return blockersCache;
}

function updateBolts(s: GameState) {
  for (let i = s.bolts.length - 1; i >= 0; i--) {
    const b = s.bolts[i];
    const hand = b.turret === null;
    const hitR = hand ? weaponOf(b.weapon).hitRadius : BOLT_HIT_RADIUS;
    // sub-step so fast bolts can't skip through a player
    const steps = 3;
    let gone = false;
    for (let k = 0; k < steps && !gone; k++) {
      const py = b.y;
      b.x += (b.vx * DT) / steps;
      b.y += (b.vy * DT) / steps;
      b.z += (b.vz * DT) / steps;
      if (hand && throughDeck(py, b.y, b.x, b.z)) gone = true; // a deck floor is in the way
      else if (b.y < 0.05 || Math.abs(b.x) > HALF_W + 2 || Math.abs(b.z) > HALF_D + 2) gone = true;
      else if (b.y < CLIFF_H && !inBounds(b.x, b.z)) gone = true; // into the cliffs round a shaped arena
      else if (boltBlockers().some((w) => b.y < w.top && Math.abs(b.x - w.x) <= w.hw && Math.abs(b.z - w.z) <= w.hd)) gone = true;
      else if (hand && blockedByBarrier(s, b)) gone = true;
      else if (hand && weaponOf(b.weapon).blast) {
        // a bomb bursts on the first enemy (or hologram) it touches
        const touch =
          s.decoys.some((d) => d.team !== b.team && dist2(b.x, b.z, d.x, d.z) + (b.y - (yOf(d) + 1)) ** 2 <= hitR ** 2) ||
          Object.values(s.players).some(
            (v) => v.team !== b.team && v.alive && !v.flight && dist2(b.x, b.z, v.x, v.z) + (b.y - (yOf(v) + 1)) ** 2 <= hitR ** 2,
          );
        if (touch) gone = true;
        continue;
      }
      else {
        const holo = s.decoys.find((d) => d.team !== b.team && dist2(b.x, b.z, d.x, d.z) + (b.y - (yOf(d) + 1)) ** 2 <= hitR ** 2);
        if (holo) {
          popDecoy(s, holo, b.owner);
          gone = true;
          break;
        }
        for (const v of Object.values(s.players)) {
          if (v.team === b.team || !v.alive || v.flight) continue;
          const d2 = dist2(b.x, b.z, v.x, v.z) + (b.y - (yOf(v) + 1)) ** 2;
          if (d2 > hitR * hitR) continue;
          gone = true;
          const shooter = s.players[b.owner];
          if (hand) {
            if (shooter) blasterHit(s, shooter, v, weaponOf(b.weapon));
            break;
          }
          if (isInvuln(s, v)) break;
          if (v.shieldUntil > s.time) {
            v.shieldUntil = s.time;
            v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
            emit(s, { t: 'shieldBlock', by: b.owner, victim: v.id });
          } else if (shooter && !flagSafe(s, v, b.team)) hitPlayer(s, shooter, v, true);
          break;
        }
      }
    }
    if (gone || s.time >= b.expiresAt) {
      // bombs go off wherever they stop: on a body, a wall, the floor, or at the end of their range
      if (hand && weaponOf(b.weapon).blast) explode(s, b, weaponOf(b.weapon));
      s.bolts.splice(i, 1);
    }
  }
}

/** Nova Launcher burst: every enemy (and hologram) within the radius, on roughly the same height, is hit. */
function explode(s: GameState, b: Bolt, w: WeaponDef) {
  const r = w.blast ?? 0;
  emit(s, { t: 'explosion', by: b.owner, team: b.team, x: round2(b.x), y: round2(b.y), z: round2(b.z), r });
  const shooter = s.players[b.owner];
  for (const d of [...s.decoys]) {
    if (d.team !== b.team && dist2(b.x, b.z, d.x, d.z) <= r * r && Math.abs(yOf(d) + 1 - b.y) < 2.2) popDecoy(s, d, b.owner);
  }
  if (!shooter) return;
  for (const v of Object.values(s.players)) {
    if (v.team === b.team || !v.alive || v.flight) continue;
    if (dist2(b.x, b.z, v.x, v.z) > r * r || Math.abs(yOf(v) + 1 - b.y) > 2.2) continue; // floors shield the blast
    blasterHit(s, shooter, v, w);
  }
}

/** Guardian barriers and live laser gates stop hand-blaster shots on their floor. */
function blockedByBarrier(s: GameState, b: { x: number; y: number; z: number }) {
  for (const r of obstaclesOf(s) as (Rect & { level?: Level })[]) {
    if (Math.abs(b.x - r.x) > r.hw || Math.abs(b.z - r.z) > r.hd) continue;
    const base = (r.level ?? 0) === 0 ? 0 : r.level === 1 ? UPPER_Y : TOP_Y;
    if (b.y >= base && b.y <= base + 2.2) return true;
  }
  return false;
}

/**
 * A tag is legal on the attacker's half of the map, or anywhere against a core carrier.
 * Core carriers cannot tag (they need escorts).
 */
/**
 * Closest the victim has been to the attacker over the last few ticks. Online,
 * each player sees others slightly in the past, so a tag aimed at what you saw
 * still lands.
 */
export function tagDist2(a: Player, v: Player) {
  let d = dist2(a.x, a.z, v.x, v.z);
  const t = v.trail;
  if (t) for (let i = 0; i + 1 < t.length; i += 2) d = Math.min(d, dist2(a.x, a.z, t[i], t[i + 1]));
  return d;
}

/** Inside `team`'s flag ring (only while that flag is sitting at home). */
export function inFlagZone(s: GameState, o: { x: number; z: number; level: Level }, team: Team) {
  if (s.mode !== 'ctf') return false;
  const c = s.cores[team];
  return c.state === 'home' && sameLayer(o, c) && dist2(o.x, o.z, c.x, c.z) <= FLAG_ZONE_R * FLAG_ZONE_R;
}

/** A raider reaching for the flag: safe from that flag's defenders while inside its ring (not once they hold a flag). */
export const flagSafe = (s: GameState, v: Player, byTeam: Team) => {
  if (v.team === byTeam) return false;
  if (v.carrying === null) return inFlagZone(s, v, byTeam);
  // just grabbed it: a moment's grace to get moving, while still inside the ring
  const c = s.cores[byTeam];
  return (v.graceUntil ?? 0) > s.time && v.carrying === byTeam && dist2(v.x, v.z, c.hx, c.hz) <= FLAG_ZONE_R * FLAG_ZONE_R;
};

export function canTag(s: GameState, a: Player, v: Player) {
  return (
    !a.carrying &&
    !a.flight &&
    !v.flight &&
    v.team !== a.team &&
    v.alive &&
    !isInvuln(s, v) &&
    !flagSafe(s, v, a.team) &&
    sameLayer(a, v) &&
    tagDist2(a, v) <= TAG_RANGE * TAG_RANGE &&
    (s.mode !== 'ctf' || onHalfOf(v.x, a.team) || v.carrying !== null || v.turret !== null)
  );
}

/** Barriers plus any laser gates that are switched on right now. */
export function obstaclesOf(s: { barriers: Barrier[]; time: number; cars?: GameState['cars'] }) {
  const g = activeGates(s.time);
  let out = g.length ? (s.barriers as (Rect & { level?: Level })[]).concat(g) : (s.barriers as (Rect & { level?: Level })[]);
  if (s.cars?.length) out = out.concat(carRects(MAP_DEF, s.cars)); // traffic is solid
  return out;
}

/** Where a jump-pad flight is at time t (parabolic arc). */
/** Jet Pack height at time t: climb, cruise (with a slight bob), then come down to what's below. */
export function jetY(j: JetFlight, t: number) {
  const u = t - j.start;
  const T = j.end - j.start;
  const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
  if (u < JET_CLIMB) return j.y0 + (j.cruise - j.y0) * ease(u / JET_CLIMB);
  if (u > T - JET_LAND) return j.cruise + (j.land - j.cruise) * ease((u - (T - JET_LAND)) / JET_LAND);
  return j.cruise + Math.sin((u - JET_CLIMB) * 2.4) * 0.18;
}

export function flightPos(f: NonNullable<Player['flight']>, t: number) {
  const k = Math.max(0, Math.min(1, (t - f.t0) / f.dur));
  if (f.jet) return { x: f.x0 + (f.x1 - f.x0) * k, z: f.z0 + (f.z1 - f.z0) * k, y: jetY(f.jet, t), done: t >= f.jet.end };
  const y1 = heightAt(f.x1, f.z1, f.level1);
  return {
    x: f.x0 + (f.x1 - f.x0) * k,
    z: f.z0 + (f.z1 - f.z0) * k,
    y: f.y0 + (y1 - f.y0) * k + Math.sin(Math.PI * k) * (f.apex ?? jumpApex(Math.hypot(f.x1 - f.x0, f.z1 - f.z0))),
    done: k >= 1,
  };
}

function popDecoy(s: GameState, d: Decoy, by: string | null) {
  const i = s.decoys.indexOf(d);
  if (i >= 0) s.decoys.splice(i, 1);
  emit(s, { t: 'decoyPop', id: d.id, by, x: d.x, z: d.z, y: yOf(d) });
}

function updateDecoys(s: GameState) {
  for (let i = s.decoys.length - 1; i >= 0; i--) {
    const d = s.decoys[i];
    if (s.time >= d.expiresAt) {
      popDecoy(s, d, null);
      continue;
    }
    const r = moveBody(d, d.fx, d.fz, DECOY_SPEED, DT, obstaclesOf(s));
    if (Math.hypot(r.x - d.x, r.z - d.z) < DECOY_SPEED * DT * 0.3) {
      // blocked: turn 90° (keeps the illusion of a runner dodging)
      const fx = d.fx;
      d.fx = -d.fz;
      d.fz = fx;
    }
    d.x = r.x;
    d.z = r.z;
    d.level = r.level;
    if (d.level === 0 && (!onGround(d.x, d.z) || inLava(d.x, d.z))) popDecoy(s, d, null); // ran off an island / into lava
  }
}

/** Find a free spot up to `dist` ahead on the player's floor (for teleporting). */
/** The surface a jet-pack flyer at height y would come down on: the highest deck below them, else
 *  the ground (null over the void or lava). */
function jetSurface(x: number, z: number, y: number): { level: Level; h: number } | null {
  for (const l of [2, 1] as Level[]) {
    if (!onUpper(x, z, l) || rampAt(x, z, l) !== undefined) continue;
    const h = heightAt(x, z, l);
    if (h <= y + 0.3) return { level: l, h };
  }
  if (onGround(x, z, 0.3) && !inLava(x, z, 0.1)) return { level: 0, h: 0 };
  return null;
}

/** Is a flyer at (x, z, height y) inside something solid that tall? Walls and barriers are only
 *  shoulder-high; columns and buildings go up to their tops; towers all the way. */
function jetBlocked(x: number, z: number, y: number): boolean {
  if (Math.abs(x) > HALF_W - 0.6 || Math.abs(z) > HALF_D - 0.6) return true;
  const r = PLAYER_RADIUS;
  for (const c of PILLARS) if (y < columnHeight(c) + 0.2 && circleRectOverlap(x, z, r, c)) return true;
  for (const t of TOWERS) if (Math.hypot(x - t.x, z - t.z) < t.r + r) return true;
  if (y < 1.6) for (const w of WALLS) if (circleRectOverlap(x, z, r, w)) return true;
  return false;
}

/** One tick of jet-pack flight: steer with the stick, slide along anything tall, keep the client's
 *  extrapolation honest, and touch down when the fuel runs out. */
function stepJet(s: GameState, p: Player) {
  const f = p.flight!;
  const j = f.jet!;
  const y = jetY(j, s.time);
  const { mx, mz } = p.input;
  const mag = p.connected ? Math.hypot(mx, mz) : 0;
  const go = mag > 0.05;
  const sp = go ? CLASSES[p.cls].speed * (j.mult ?? JET_SPEED_MULT) : 0;
  const vx = go ? (mx / Math.max(1, mag)) * sp : 0;
  const vz = go ? (mz / Math.max(1, mag)) * sp : 0;
  const nx = p.x + vx * DT;
  const nz = p.z + vz * DT;
  if (!jetBlocked(nx, p.z, y)) p.x = nx;
  if (!jetBlocked(p.x, nz, y)) p.z = nz;
  if (go) {
    p.fx = mx / mag;
    p.fz = mz / mag;
  }
  p.moving = go;
  const under = jetSurface(p.x, p.z, y);
  if (under) {
    j.land = under.h;
    f.level1 = under.level;
  }
  // re-aim the arc for clients: straight on at this speed until the end
  const left = Math.max(DT, j.end - s.time);
  f.x0 = p.x;
  f.z0 = p.z;
  f.t0 = s.time;
  f.dur = left;
  f.x1 = Math.max(-HALF_W + 1, Math.min(HALF_W - 1, p.x + vx * left));
  f.z1 = Math.max(-HALF_D + 1, Math.min(HALF_D - 1, p.z + vz * left));
  if (s.time < j.end) return;
  // touch down
  const land = jetSurface(p.x, p.z, y + 0.5);
  if (land) {
    p.level = land.level;
    p.flight = null;
    const r = settle(p, obstaclesOf(s));
    p.x = r.x;
    p.z = r.z;
    return;
  }
  // over the void or lava: drift to the nearest safe spot
  for (let rad = 1; rad <= 16; rad += 1)
    for (let a = 0; a < 16; a++) {
      const x = p.x + Math.cos((a / 16) * Math.PI * 2) * rad;
      const z = p.z + Math.sin((a / 16) * Math.PI * 2) * rad;
      const spot = jetSurface(x, z, y + 0.5);
      if (spot && !jetBlocked(x, z, spot.h + 0.5)) {
        p.flight = { x0: p.x, z0: p.z, y0: y, x1: x, z1: z, level1: spot.level, t0: s.time, dur: 0.35 + rad * 0.04, apex: 0.6 };
        return;
      }
    }
  p.level = 0;
  p.flight = null; // nothing anywhere near: down you go
}

/** Ashlynn's Lasso lands: the nearest enemy in front, on this floor, within range, is yanked in. */
function throwLasso(s: GameState, p: Player) {
  const ab = CLASSES[p.cls].ability;
      // Boots' Lasso: the nearest enemy in front, on this floor, within range
      const cos = Math.cos((LASSO_CONE_DEG * Math.PI) / 180);
      const y = yOf(p);
      let best: Player | null = null;
      let bestD = Infinity;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || hiddenFrom(s, v, p.team) || Math.abs(yOf(v) - y) > 1.6) continue;
        const dx = v.x - p.x;
        const dz = v.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.3 || d > LASSO_RANGE || (dx * p.fx + dz * p.fz) / d < cos) continue;
        if (d < bestD) (best = v), (bestD = d);
      }
      if (!best || isInvuln(s, best)) {
        emit(s, { t: 'lassoMiss', by: p.id, x: p.x, z: p.z, y, fx: p.fx, fz: p.fz });
        return;
      }
      const v = best;
      if (v.shieldUntil > s.time) {
        v.shieldUntil = s.time;
        v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
        emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
        return;
      }
      const x1 = v.x;
      const z1 = v.z;
      // yank them to just in front of Boots (as far along the rope as there's room)
      for (let k = 1.6; k <= bestD; k += 0.4) {
        const tx = p.x + ((v.x - p.x) / bestD) * k;
        const tz = p.z + ((v.z - p.z) / bestD) * k;
        const r = settle({ x: tx, z: tz, level: p.level }, obstaclesOf(s));
        if (Math.hypot(r.x - tx, r.z - tz) < 0.05 && (p.level > 0 ? onUpper(tx, tz, p.level) : onGround(tx, tz, 0.3) && !inLava(tx, tz))) {
          v.x = r.x;
          v.z = r.z;
          v.level = p.level;
          break;
        }
      }
      v.trail = [];
      v.stunUntil = Math.max(v.stunUntil, s.time + ab.duration);
      v.cloakUntil = 0;
      dropCore(s, v);
      leaveTurret(s, v);
      emit(s, { t: 'lasso', by: p.id, victim: v.id, x1, z1, x2: v.x, z2: v.z, y });
    }

function blinkTarget(s: GameState, p: Player, dist: number) {
  for (let d = dist; d >= 1.5; d -= 0.5) {
    const tx = p.x + p.fx * d;
    const tz = p.z + p.fz * d;
    if (p.level > 0) {
      if (onUpper(tx, tz, p.level)) {
        const r = settle({ x: tx, z: tz, level: p.level }, obstaclesOf(s));
        if (Math.hypot(r.x - tx, r.z - tz) < 0.05) return r;
      }
    } else {
      const r = resolveGround(tx, tz, obstaclesOf(s));
      if (!onGround(tx, tz, 0.8) || inLava(tx, tz, -0.8)) continue; // never teleport into the void or the lava
      if (Math.hypot(r.x - tx, r.z - tz) < 0.02 && !RAMPS.some((q) => (q.level ?? 0) === 0 && Math.abs(tx - q.x) <= q.hw && Math.abs(tz - q.z) <= q.hd)) return { x: r.x, z: r.z, level: 0 as Level };
    }
  }
  return null;
}

/**
 * Who a blaster shot would lock onto: the nearest visible enemy on your floor inside the
 * aim cone, preferring someone you can actually tag. Exported for bots and the HUD.
 */
export function blasterTarget(s: GameState, p: Player, w: WeaponDef = weaponOf(p.weapon)): Player | null {
  const cos = Math.cos((w.assistDeg * Math.PI) / 180);
  let best: Player | null = null;
  let bestScore = Infinity;
  for (const e of Object.values(s.players)) {
    if (e.team === p.team || !e.alive || e.flight || hiddenFrom(s, e, p.team)) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3 || d > w.range) continue;
    const c = (dx * p.fx + dz * p.fz) / d;
    if (c < cos) continue;
    // only near where the gun is tilted (close up, a little more forgiving)
    const tp = Math.atan2(yOf(e) - yOf(p), d);
    if (Math.abs(tp - (p.input.aim ?? 0)) > AIM_VERT_ASSIST + (d < 4 ? 0.35 : 0)) continue;
    // the Cryo Ray is just as useful on anyone; the others prefer someone they can tag
    const legal = w.freeze > 0 || onHalfOf(e.x, p.team) || e.carrying !== null || e.turret !== null;
    const frozenAlready = w.freeze > 0 && ((e.frozenUntil ?? 0) > s.time || (e.freezeImmuneUntil ?? 0) > s.time);
    const score = d * (2 - c) * (legal ? 1 : 2.5) * (frozenAlready ? 4 : 1);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

/** Press TAG: point-blank it's an instant tag, otherwise it fires a blaster bolt. */
/**
 * Close-range tag on the nearest legal target within `range` (a hologram closer than any real
 * target soaks it up). Returns false if there was nobody to tag.
 */
function meleeTag(s: GameState, p: Player, range: number): boolean {
  let best: Player | null = null;
  let bestD = Infinity;
  for (const v of Object.values(s.players)) {
    if (!canTag(s, p, v)) continue;
    const d = tagDist2(p, v);
    if (d <= range * range && d < bestD) {
      bestD = d;
      best = v;
    }
  }
  const decoy = s.decoys.find(
    (d) => d.team !== p.team && d.level === p.level && dist2(p.x, p.z, d.x, d.z) <= Math.min(bestD, range * range),
  );
  if (!best && !decoy) return false;
  if (isCloaked(s, p)) p.cloakUntil = s.time; // attacking reveals you
  p.tagReadyAt = s.time + TAG_COOLDOWN;
  if (decoy) {
    popDecoy(s, decoy, p.id);
    return true;
  }
  if (best!.shieldUntil > s.time) {
    best!.shieldUntil = s.time;
    best!.invulnUntil = s.time + SHIELD_BREAK_INVULN;
    emit(s, { t: 'shieldBlock', by: p.id, victim: best!.id });
    return true;
  }
  hitPlayer(s, p, best!);
  return true;
}

const canAct = (s: GameState, p: Player) => p.alive && !isStunned(s, p) && !p.carrying && !p.flight && p.turret === null;

/** Press TAG: point-blank it's an instant tag, otherwise it fires your blaster. */
function pressTag(s: GameState, p: Player) {
  if (!canAct(s, p) || s.time < p.tagReadyAt) return;
  if (meleeTag(s, p, TAG_RANGE)) return;
  if (isCloaked(s, p)) p.cloakUntil = s.time; // shooting reveals you too
  p.tagReadyAt = s.time + weaponOf(p.weapon).cooldown;
  fireBlaster(s, p);
}

/** Running into someone you're allowed to tag tags them, no button needed. */
function autoTag(s: GameState, p: Player) {
  // Capture the Flag only: halves decide who tags whom. With no halves (King of the Hill) a bump would
  // be a coin flip, so there you tag by firing; zombies bite instead.
  if (s.mode !== 'ctf' || !canAct(s, p) || s.time < p.tagReadyAt) return;
  meleeTag(s, p, AUTO_TAG_RANGE);
}

function fireBlaster(s: GameState, p: Player) {
  const w = weaponOf(p.weapon);
  const y0 = yOf(p) + 1;
  // aim: straight ahead, or at the locked-on target
  let ax = p.fx;
  let az = p.fz;
  let slope = Math.tan(p.input.aim ?? 0); // rise per metre: along the gun's tilt
  const target = blasterTarget(s, p, w);
  if (target) {
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    ax = dx / d;
    az = dz / d;
    slope = (yOf(target) + 1 - y0) / d;
  }
  const al = Math.hypot(ax, az) || 1;
  ax /= al;
  az /= al;
  emit(s, { t: 'blast', by: p.id });
  if (w.kind === 'beam') {
    fireBeam(s, p, w, ax, az, slope, y0);
    return;
  }
  for (let i = 0; i < w.pellets; i++) {
    const u = w.pellets === 1 ? 0 : i / (w.pellets - 1) - 0.5; // -0.5 .. 0.5
    // fan (rotate the aim) or side-by-side (offset sideways)
    const ang = u * ((w.spreadDeg * Math.PI) / 180);
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    const dx = ax * c - az * sn;
    const dz = ax * sn + az * c;
    const off = u * w.gap;
    s.bolts.push({
      id: s.nextId++,
      team: p.team,
      owner: p.id,
      turret: null,
      weapon: w.id,
      // start just in front of the muzzle so it can't hit a wall you're hugging from behind
      x: p.x + dx * 0.5 - az * off,
      y: y0,
      z: p.z + dz * 0.5 + ax * off,
      vx: dx * w.speed,
      vy: slope * w.speed,
      vz: dz * w.speed,
      expiresAt: s.time + w.range / w.speed,
    });
  }
}

/** Beam Lance: an instant line that stops at the first wall, barrier, hologram or enemy. */
function fireBeam(s: GameState, p: Player, w: WeaponDef, ax: number, az: number, slope: number, y0: number) {
  const STEP = 0.25;
  const x0 = p.x + ax * 0.5;
  const z0 = p.z + az * 0.5;
  let end = w.range;
  // walls and barriers
  for (let d = 0; d <= w.range; d += STEP) {
    const pt = { x: x0 + ax * d, y: y0 + slope * d, z: z0 + az * d };
    if (pt.y < 0.05 || (d > 0 && throughDeck(y0 + slope * (d - STEP), pt.y, pt.x, pt.z)) || (pt.y < CLIFF_H && !inBounds(pt.x, pt.z)) || boltBlockers().some((b) => pt.y < b.top && Math.abs(pt.x - b.x) <= b.hw && Math.abs(pt.z - b.z) <= b.hd) || blockedByBarrier(s, pt)) {
      end = d;
      break;
    }
  }
  // first body along the line
  const along = (ox: number, oz: number, oy: number) => {
    const t = (ox - x0) * ax + (oz - z0) * az;
    if (t < 0 || t > end) return null;
    const px = x0 + ax * t;
    const pz = z0 + az * t;
    const py = y0 + slope * t;
    return dist2(px, pz, ox, oz) + (py - oy) ** 2 <= w.hitRadius * w.hitRadius ? t : null;
  };
  let hitT = Infinity;
  let victim: Player | null = null;
  let holo: Decoy | null = null;
  for (const v of Object.values(s.players)) {
    if (v.team === p.team || !v.alive || v.flight) continue;
    const t = along(v.x, v.z, yOf(v) + 1);
    if (t !== null && t < hitT) {
      hitT = t;
      victim = v;
    }
  }
  for (const d of s.decoys) {
    if (d.team === p.team) continue;
    const t = along(d.x, d.z, yOf(d) + 1);
    if (t !== null && t < hitT) {
      hitT = t;
      holo = d;
      victim = null;
    }
  }
  if (hitT < Infinity) end = hitT;
  emit(s, {
    t: 'beam',
    by: p.id,
    team: p.team,
    x0: round2(x0),
    y0: round2(y0),
    z0: round2(z0),
    x1: round2(x0 + ax * end),
    y1: round2(y0 + slope * end),
    z1: round2(z0 + az * end),
  });
  if (holo) popDecoy(s, holo, p.id);
  else if (victim) blasterHit(s, p, victim, w);
}

/** What a hand-blaster hit does to an enemy. */
function blasterHit(s: GameState, shooter: Player, v: Player, w: WeaponDef) {
  if (isInvuln(s, v) || flagSafe(s, v, shooter.team)) return;
  if (v.shieldUntil > s.time) {
    v.shieldUntil = s.time;
    v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
    emit(s, { t: 'shieldBlock', by: shooter.id, victim: v.id });
    return;
  }
  if (w.freeze > 0) {
    // frozen solid wherever they are; teammates can then tag them
    if (s.time < (v.freezeImmuneUntil ?? 0)) return;
    v.frozenUntil = s.time + w.freeze;
    v.stunUntil = Math.max(v.stunUntil, v.frozenUntil);
    v.freezeImmuneUntil = v.frozenUntil + FREEZE_IMMUNE;
    emit(s, { t: 'frozen', by: shooter.id, victim: v.id });
    return;
  }
  if (s.mode !== 'ctf' || onHalfOf(v.x, shooter.team) || v.carrying !== null || v.turret !== null) {
    hitPlayer(s, shooter, v);
    return;
  }
  // can't tag them on their own half, but a laser to the chest still stings
  if (s.time >= (v.zapImmuneUntil ?? 0)) {
    v.stunUntil = Math.max(v.stunUntil, s.time + BLASTER_STUN);
    v.zapImmuneUntil = s.time + BLASTER_STUN + BLASTER_STUN_IMMUNE;
    emit(s, { t: 'zapped', by: shooter.id, victim: v.id });
  }
}

function useAbility(s: GameState, p: Player, secondary: boolean) {
  if (!p.alive || isStunned(s, p)) return;
  const def = CLASSES[p.cls];
  const ab = secondary ? def.ability2 : def.ability;
  if (!ab) return;
  const readyAt = secondary ? p.ab2ReadyAt : p.abReadyAt;
  if (s.time < readyAt) return;

  const commit = () => {
    if (secondary) p.ab2ReadyAt = s.time + ab.cooldown;
    else p.abReadyAt = s.time + ab.cooldown;
    p.stats.abilities++;
    emit(s, { t: 'ability', by: p.id, kind: ab.key, team: p.team });
  };

  switch (ab.key) {
    case 'pulse': {
      s.revealUntil[p.team] = s.time + ab.duration;
      p.dashUntil = s.time + DASH_TIME;
      commit();
      return;
    }
    case 'burst': {
      p.dashUntil = s.time + ab.duration;
      commit();
      return;
    }
    case 'field': {
      p.fieldUntil = s.time + ab.duration;
      commit();
      return;
    }
    case 'phantom': {
      if (p.carrying) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      const dest = blinkTarget(s, p, BLINK_DIST);
      if (!dest) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      p.trail = []; // teleported: no tagging the old spot
      s.decoys = s.decoys.filter((d) => d.owner !== p.id);
      s.decoys.push({
        id: s.nextId++,
        owner: p.id,
        team: p.team,
        cls: p.cls,
        name: p.name,
        skin: p.skin,
        x: p.x,
        z: p.z,
        level: p.level,
        fx: p.fx,
        fz: p.fz,
        expiresAt: s.time + ab.duration,
      });
      const y = yOf(p);
      emit(s, { t: 'blink', by: p.id, x1: p.x, z1: p.z, x2: dest.x, z2: dest.z, y });
      p.x = dest.x;
      p.z = dest.z;
      p.level = dest.level;
      p.cloakUntil = Math.max(p.cloakUntil, s.time + 1.2);
      commit();
      return;
    }
    case 'slam': {
      // Vanguard's Shockwave: every enemy close by on the same floor is taken out on the spot
      // (anywhere on the map; spawn protection, Force Field and a shield still save you)
      const y = yOf(p);
      let hits = 0;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || Math.abs(yOf(v) - y) > 1.6) continue;
        if (Math.hypot(v.x - p.x, v.z - p.z) > SLAM_RADIUS || isInvuln(s, v)) continue;
        if (v.shieldUntil > s.time) {
          v.shieldUntil = s.time;
          v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
          emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
          continue;
        }
        hits++;
        hitPlayer(s, p, v, false, v.zombie ? v.zombie.hp : 1);
      }
      emit(s, { t: 'slam', by: p.id, x: p.x, z: p.z, y, hits });
      commit();
      return;
    }
    case 'glide':
    case 'leap': {
      // Vanguard's Jet Pack / Sky's Take Off: steerable flight (see stepJet)
      if (p.carrying) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      const y0 = yOf(p);
      p.flight = {
        x0: p.x,
        z0: p.z,
        y0,
        x1: p.x,
        z1: p.z,
        level1: p.level,
        t0: s.time,
        dur: ab.duration,
        jet: ab.key === 'glide'
          ? { start: s.time, end: s.time + ab.duration, y0, cruise: y0 + GLIDE_RISE, land: y0, mult: GLIDE_SPEED_MULT }
          : { start: s.time, end: s.time + ab.duration, y0, cruise: y0 + JET_RISE, land: y0 },
      };
      p.cloakUntil = Math.min(p.cloakUntil, s.time);
      p.trail = [];
      emit(s, { t: 'leap', by: p.id, x1: p.x, z1: p.z, x2: p.x, z2: p.z, y: y0 });
      commit();
      return;
    }
    case 'roar': {
      // Rex's Big Roar: everyone close on this floor freezes (and lets go of the flag)
      const y = yOf(p);
      let hits = 0;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || Math.abs(yOf(v) - y) > 1.6) continue;
        if (Math.hypot(v.x - p.x, v.z - p.z) > ROAR_RADIUS || isInvuln(s, v)) continue;
        if (v.shieldUntil > s.time) {
          v.shieldUntil = s.time;
          v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
          emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
          continue;
        }
        hits++;
        v.stunUntil = Math.max(v.stunUntil, s.time + ab.duration);
        v.cloakUntil = 0;
        dropCore(s, v);
        leaveTurret(s, v);
      }
      emit(s, { t: 'roar', by: p.id, x: p.x, z: p.z, y, hits });
      commit();
      return;
    }
    case 'buddy': {
      // Rex's Decoy Buddy: a running hologram, without the teleport
      s.decoys = s.decoys.filter((d) => d.owner !== p.id);
      s.decoys.push({ id: s.nextId++, owner: p.id, team: p.team, cls: p.cls, name: p.name, skin: p.skin, x: p.x, z: p.z, level: p.level, fx: p.fx, fz: p.fz, expiresAt: s.time + ab.duration });
      commit();
      return;
    }
    case 'tailwind': {
      // Sky's Tailwind: her and everyone on her team close by sprint
      for (const m of Object.values(s.players)) {
        if (m.team === p.team && m.alive && !m.zombie && dist3(m, p) <= TAILWIND_RADIUS * TAILWIND_RADIUS) m.dashUntil = Math.max(m.dashUntil, s.time + ab.duration);
      }
      emit(s, { t: 'tailwind', by: p.id, x: p.x, z: p.z, y: yOf(p) });
      commit();
      return;
    }
    case 'lasso': {
      // Ashlynn's Lasso: a quick twirl overhead, then the throw (see throwLasso)
      p.lassoAt = s.time + LASSO_WINDUP;
      commit();
      return;
    }
    case 'grounded': {
      // Mom's You're Grounded!: the closest enemy on this floor is frozen to the spot
      const y = yOf(p);
      let best: Player | null = null;
      let bestD = Infinity;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || hiddenFrom(s, v, p.team) || Math.abs(yOf(v) - y) > 1.6) continue;
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d <= GROUNDED_RANGE && d < bestD) (best = v), (bestD = d);
      }
      if (!best || isInvuln(s, best)) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      const v = best;
      if (v.shieldUntil > s.time) {
        v.shieldUntil = s.time;
        v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
        emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
        commit();
        return;
      }
      v.frozenUntil = s.time + ab.duration;
      v.stunUntil = Math.max(v.stunUntil, v.frozenUntil);
      v.freezeImmuneUntil = v.frozenUntil + FREEZE_IMMUNE;
      v.cloakUntil = 0;
      dropCore(s, v);
      leaveTurret(s, v);
      emit(s, { t: 'grounded', by: p.id, victim: v.id, x1: p.x, z1: p.z, x2: v.x, z2: v.z, y });
      commit();
      return;
    }
    case 'callhome': {
      // Mom's Call Home: straight back to the base
      if (p.carrying || p.turret !== null) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      const team = Object.values(s.players).filter((o) => o.team === p.team && !o.zombie);
      const sp = spawnPoint(p.team, Math.max(0, team.indexOf(p)), team.length);
      const r = settle({ x: sp.x, z: sp.z, level: 0 }, obstaclesOf(s));
      emit(s, { t: 'callHome', by: p.id, x1: p.x, z1: p.z, x2: r.x, z2: r.z, y: yOf(p) });
      p.x = r.x;
      p.z = r.z;
      p.level = 0;
      p.trail = [];
      commit();
      return;
    }
    case 'dadjoke': {
      // Dad's joke: everyone close groans and slows right down
      const y = yOf(p);
      let hits = 0;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || Math.abs(yOf(v) - y) > 1.6 || isInvuln(s, v)) continue;
        if (Math.hypot(v.x - p.x, v.z - p.z) > DAD_JOKE_RADIUS) continue;
        hits++;
        v.slowUntil = s.time + ab.duration;
      }
      emit(s, { t: 'dadJoke', by: p.id, x: p.x, z: p.z, y, hits });
      commit();
      return;
    }
    case 'bearhug': {
      // Dad's Bear Hug: the closest enemy right next to him is held tight
      const y = yOf(p);
      let best: Player | null = null;
      let bestD = Infinity;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || Math.abs(yOf(v) - y) > 1.6) continue;
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d <= BEAR_HUG_RANGE && d < bestD) (best = v), (bestD = d);
      }
      if (!best || isInvuln(s, best)) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      const v = best;
      if (v.shieldUntil > s.time) {
        v.shieldUntil = s.time;
        v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
        emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
        commit();
        return;
      }
      v.stunUntil = Math.max(v.stunUntil, s.time + ab.duration);
      v.cloakUntil = 0;
      dropCore(s, v);
      leaveTurret(s, v);
      emit(s, { t: 'bearHug', by: p.id, victim: v.id });
      commit();
      return;
    }
    case 'flash': {
      // Anna's Flash Selfie: everyone in front of her on this floor is dazzled
      const cos = Math.cos((FLASH_CONE_DEG * Math.PI) / 180);
      const y = yOf(p);
      let hits = 0;
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || Math.abs(yOf(v) - y) > 1.6) continue;
        const dx = v.x - p.x;
        const dz = v.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > FLASH_RANGE || (d > 0.8 && (dx * p.fx + dz * p.fz) / d < cos) || isInvuln(s, v)) continue;
        if (v.shieldUntil > s.time) {
          v.shieldUntil = s.time;
          v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
          emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
          continue;
        }
        hits++;
        v.stunUntil = Math.max(v.stunUntil, s.time + ab.duration);
        v.cloakUntil = 0;
        dropCore(s, v);
        leaveTurret(s, v);
      }
      emit(s, { t: 'flash', by: p.id, x: p.x, z: p.z, y, fx: p.fx, fz: p.fz, hits });
      commit();
      return;
    }
    case 'shimmer': {
      if (p.carrying) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      p.cloakUntil = s.time + ab.duration;
      p.shimmerUntil = s.time + ab.duration;
      commit();
      return;
    }
    case 'stampede': {
      p.dashUntil = Math.max(p.dashUntil, s.time + ab.duration);
      p.stampedeUntil = s.time + ab.duration;
      commit();
      return;
    }
    case 'cloak': {
      if (p.carrying) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      p.cloakUntil = s.time + ab.duration;
      commit();
      return;
    }
    case 'aegis': {
      for (const m of Object.values(s.players)) {
        if (m.team === p.team && m.alive && dist3(m, p) <= AEGIS_RADIUS * AEGIS_RADIUS) {
          m.shieldUntil = Math.max(m.shieldUntil, s.time + ab.duration);
        }
      }
      commit();
      return;
    }
    case 'barrier': {
      const horizontal = Math.abs(p.fz) > Math.abs(p.fx);
      const rect: Rect = {
        x: Math.max(-HALF_W + 1, Math.min(HALF_W - 1, p.x + p.fx * 2.2)),
        z: Math.max(-HALF_D + 1, Math.min(HALF_D - 1, p.z + p.fz * 2.2)),
        hw: horizontal ? 2.2 : 0.35,
        hd: horizontal ? 0.35 : 2.2,
      };
      const lvl = p.level;
      const blocked =
        (lvl > 0 && (rampAt(p.x, p.z, lvl) !== undefined || !onPlatform(rect.x, rect.z, lvl))) ||
        Object.values(s.players).some(
          (o) => o.alive && o.level === lvl && circleRectOverlap(o.x, o.z, PLAYER_RADIUS + 0.05, rect),
        ) ||
        (lvl === 0 && (['red', 'blue'] as Team[]).some((t) => circleRectOverlap(BASE_POS[t].x, BASE_POS[t].z, 2.5, rect)));
      if (blocked) {
        emit(s, { t: 'denied', by: p.id });
        return;
      }
      const mine = s.barriers.filter((b) => b.team === p.team);
      if (mine.length >= 4) s.barriers.splice(s.barriers.indexOf(mine[0]), 1);
      s.barriers.push({ ...rect, id: s.nextId++, team: p.team, level: lvl, expiresAt: s.time + ab.duration });
      commit();
      return;
    }
    case 'trap': {
      const mine = s.traps.filter((t) => t.owner === p.id);
      if (mine.length >= TRAP_MAX) s.traps.splice(s.traps.indexOf(mine[0]), 1);
      s.traps.push({ id: s.nextId++, team: p.team, owner: p.id, x: p.x, z: p.z, level: p.level, expiresAt: s.time + ab.duration });
      commit();
      return;
    }
  }
}

// ---------------------------------------------------------------- step

export function step(s: GameState): GameEvent[] {
  ensureMap(s);
  s.time = Math.round((s.time + DT) * 1e6) / 1e6;
  s.tick++;
  s.events = [];

  // Phase transitions
  if (s.phase === 'countdown' && s.time >= s.phaseEndsAt) {
    s.phase = 'playing';
    s.phaseEndsAt = s.time + s.matchTime;
    emit(s, { t: 'phase', phase: 'playing' });
  } else if (s.phase === 'playing' && s.time >= s.phaseEndsAt) {
    if (s.scores.red !== s.scores.blue) endMatch(s, s.scores.red > s.scores.blue ? 'red' : 'blue');
    else {
      s.phase = 'overtime';
      s.phaseEndsAt = s.time + OVERTIME_TIME;
      emit(s, { t: 'phase', phase: 'overtime' });
    }
  } else if (s.phase === 'overtime' && s.time >= s.phaseEndsAt) {
    endMatch(s, null);
  }

  const live = s.phase === 'playing' || s.phase === 'overtime';
  // traffic drives all match long (and brakes for anyone in the road)
  if (s.cars) stepTraffic(MAP_DEF, s.cars, Object.values(s.players).filter((p) => p.alive && p.level === 0 && !p.flight));
  const zapi = s.mode === 'zombies' ? zombieApi(s) : null;
  if (live && zapi) zombiesPre(s, zapi); // waves, spawns, and where every zombie walks
  // Who acts first in a tick rotates, so nobody always wins a simultaneous tag by list order.
  const listed = Object.values(s.players);
  const off = listed.length ? s.tick % listed.length : 0;
  const players = off ? listed.slice(off).concat(listed.slice(0, off)) : listed;

  for (const p of players) {
    // Remember where everyone was (lag-forgiving tags).
    if (p.alive && !p.flight) {
      const t = (p.trail ??= []);
      t.unshift(p.x, p.z);
      if (t.length > TAG_TRAIL_TICKS * 2) t.length = TAG_TRAIL_TICKS * 2;
    } else if (p.trail?.length) p.trail = [];
    // Connection tracking (server-side truth; clients cannot claim to be connected)
    if (p.connected && s.time - p.lastInputAt > DISCONNECT_TIMEOUT) {
      p.connected = false;
      dropCore(s, p);
      leaveTurret(s, p);
    }
    // Zombies don't respawn: once their fall / collapse plays out, they're gone
    if (p.zombie && !p.alive) {
      if (s.time >= (p.zombie.removeAt ?? 0)) delete s.players[p.id];
      continue;
    }
    // Respawn
    if (!p.alive && s.time >= p.respawnAt) {
      const team = players.filter((o) => o.team === p.team);
      const sp = spawnPoint(p.team, team.indexOf(p), team.length);
      const r = resolveGround(sp.x, sp.z, obstaclesOf(s));
      p.x = r.x;
      p.z = r.z;
      p.level = 0;
      p.alive = true;
      p.fellAt = 0;
      p.fellInLava = false;
      p.invulnUntil = s.time + RESPAWN_INVULN;
      emit(s, { t: 'respawn', id: p.id });
    }

    if (!live) {
      // Swallow button presses during countdown / after the end.
      p.lastTagN = p.input.tagN;
      p.lastAbN = p.input.abN;
      p.lastAb2N = p.input.ab2N;
      p.lastUseN = p.input.useN ?? 0;
      p.moving = false;
      continue;
    }

    if (p.turret !== null && (!p.alive || isStunned(s, p))) leaveTurret(s, p);

    // In the air after a jump pad: follow the arc, no actions.
    if (p.flight?.jet) {
      stepJet(s, p);
      p.lastTagN = p.input.tagN;
      p.lastAbN = p.input.abN;
      p.lastAb2N = p.input.ab2N;
      p.lastUseN = p.input.useN ?? 0;
      continue;
    }
    if (p.flight) {
      const fp = flightPos(p.flight, s.time);
      p.x = fp.x;
      p.z = fp.z;
      p.moving = true;
      if (fp.done) {
        p.level = p.flight.level1;
        p.flight = null;
        const r = settle(p, obstaclesOf(s));
        p.x = r.x;
        p.z = r.z;
      }
      p.lastTagN = p.input.tagN;
      p.lastAbN = p.input.abN;
      p.lastAb2N = p.input.ab2N;
      p.lastUseN = p.input.useN ?? 0;
      continue;
    }

    // Remember where we stood when a new input first takes effect (phones reconcile against this).
    if (p.ackSeq !== p.input.seq) {
      p.ackSeq = p.input.seq;
      p.ackX = p.x;
      p.ackZ = p.z;
    }

    // Movement (or aiming, while on a turret)
    if (p.turret !== null) {
      const t = s.turrets.find((x) => x.id === p.turret)!;
      const { mx, mz } = p.input;
      const aim = steerAim(t.aimX, t.aimZ, mx, mz, DT, t.pitch ?? 0);
      t.aimX = aim.aimX;
      t.aimZ = aim.aimZ;
      t.pitch = aim.pitch;
      p.fx = t.aimX;
      p.fz = t.aimZ;
      p.moving = false;
    } else if (p.alive && !isStunned(s, p) && p.connected) {
      const { mx, mz } = p.input;
      const mag = Math.hypot(mx, mz);
      if (mag > 0.05) {
        const r = moveBody(p, mx, mz, playerSpeed(s, p), DT, obstaclesOf(s));
        p.x = r.x;
        p.z = r.z;
        p.level = r.level;
        p.fx = mx / mag;
        p.fz = mz / mag;
        p.moving = true;
      } else p.moving = false;
    } else p.moving = false;

    // Jump pads (on their own floor) and warp portals (ground floor)
    if (p.alive && p.turret === null && !isStunned(s, p)) {
      const pad = padLaunches().find((j) => j.level === p.level && dist2(p.x, p.z, j.x, j.z) <= JUMP_PAD_RADIUS * JUMP_PAD_RADIUS);
      if (pad) {
        p.flight = { x0: p.x, z0: p.z, y0: yOf(p), x1: pad.to.x, z1: pad.to.z, level1: pad.to.level, t0: s.time, dur: pad.dur, apex: pad.apex };
        p.cloakUntil = Math.min(p.cloakUntil, s.time);
        p.fx = pad.to.x - p.x;
        p.fz = pad.to.z - p.z;
        const l = Math.hypot(p.fx, p.fz) || 1;
        p.fx /= l;
        p.fz /= l;
        emit(s, { t: 'launch', by: p.id, pad: pad.id });
        continue;
      }
      if (p.level === 0 && !p.carrying && s.time >= p.warpReadyAt) {
        for (const w of WARPS) {
          for (const [from, to] of [
            [w.a, w.b],
            [w.b, w.a],
          ] as const) {
            if (dist2(p.x, p.z, from.x, from.z) > WARP_RADIUS * WARP_RADIUS) continue;
            // come out a step away from the exit portal, toward mid-field
            const d = Math.hypot(to.x, to.z) || 1;
            const r = resolveGround(to.x - (to.x / d) * 1.7, to.z - (to.z / d) * 1.7, obstaclesOf(s));
            emit(s, { t: 'warp', by: p.id, x1: p.x, z1: p.z, x2: r.x, z2: r.z });
            p.x = r.x;
            p.z = r.z;
            p.warpReadyAt = s.time + WARP_COOLDOWN;
            p.trail = [];
            break;
          }
          if (s.time < p.warpReadyAt) break;
        }
      }
    }

    // Ashlynn's Lasso: after the twirl, throw it (a stun or a knock-out in the meantime cancels it)
    if (p.lassoAt) {
      if (!p.alive || isStunned(s, p) || p.flight) p.lassoAt = 0;
      else if (s.time >= p.lassoAt) {
        p.lassoAt = 0;
        throwLasso(s, p);
      }
    }

    // Boots' Stampede: anyone she runs into goes flying
    if ((p.stampedeUntil ?? 0) > s.time && p.alive && !isStunned(s, p)) {
      for (const v of Object.values(s.players)) {
        if (v.team === p.team || !v.alive || v.flight || v.level !== p.level || isInvuln(s, v) || isStunned(s, v)) continue;
        const dx = v.x - p.x;
        const dz = v.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > Math.max(AUTO_TAG_RANGE, TAG_RANGE) + 0.3) continue; // she gets there before anyone can tag her
        if (v.shieldUntil > s.time) {
          v.shieldUntil = s.time;
          v.invulnUntil = s.time + SHIELD_BREAK_INVULN;
          emit(s, { t: 'shieldBlock', by: p.id, victim: v.id });
          continue;
        }
        v.stunUntil = s.time + STAMPEDE_STUN;
        dropCore(s, v);
        leaveTurret(s, v);
        const ux = d > 0.05 ? dx / d : -p.fz;
        const uz = d > 0.05 ? dz / d : p.fx;
        const r = settle({ x: v.x + ux * 1.8, z: v.z + uz * 1.8, level: v.level }, obstaclesOf(s));
        if (v.level === 0 ? onGround(r.x, r.z, 0.3) && !inLava(r.x, r.z) : onUpper(r.x, r.z, v.level)) {
          v.x = r.x;
          v.z = r.z;
        }
        emit(s, { t: 'bump', by: p.id, victim: v.id });
      }
    }

    // Dance emote (the kids): stops as soon as you move, act or get hit
    if ((p.input.emoteN ?? 0) > (p.lastEmoteN ?? 0)) {
      p.lastEmoteN = p.input.emoteN ?? 0;
      if (DANCERS.includes(p.cls) && p.alive && !p.zombie && p.turret === null && !isStunned(s, p)) p.danceUntil = (p.danceUntil ?? 0) > s.time ? 0 : s.time + DANCE_TIME;
    }
    if ((p.danceUntil ?? 0) > s.time && (p.moving || !p.alive || isStunned(s, p) || p.input.tagN > p.lastTagN || p.input.fire || p.input.abN > p.lastAbN || p.input.ab2N > p.lastAb2N)) p.danceUntil = 0;

    // Actions (edge-triggered via counters)
    if ((p.input.useN ?? 0) > p.lastUseN) {
      p.lastUseN = p.input.useN ?? 0;
      pressUse(s, p);
    }
    if (p.input.tagN > p.lastTagN) {
      p.lastTagN = p.input.tagN;
      if (p.turret !== null) fireTurret(s, p);
      else pressTag(s, p);
    } else if (p.input.fire && p.connected) {
      // FIRE held: automatic fire, as fast as the turret or blaster allows
      if (p.turret !== null) fireTurret(s, p);
      else pressTag(s, p);
    }
    autoTag(s, p);
    if (p.input.abN > p.lastAbN) {
      p.lastAbN = p.input.abN;
      if (p.turret === null) useAbility(s, p, false);
    }
    if (p.input.ab2N > p.lastAb2N) {
      p.lastAb2N = p.input.ab2N;
      if (p.turret === null) useAbility(s, p, true);
    }
  }

  // Anyone standing on the ground floor outside every island falls.
  // No camping on your own flag: a couple of seconds inside its ring, then you're pushed out.
  if (live) {
    for (const p of players) {
      if (!p.alive || p.flight || p.turret !== null) {
        p.guardT = 0;
        continue;
      }
      if (inFlagZone(s, p, p.team)) {
        const before = p.guardT ?? 0;
        p.guardT = before + DT;
        if (p.guardT > FLAG_GUARD_TIME) {
          if (before <= FLAG_GUARD_TIME) emit(s, { t: 'guardPush', id: p.id });
          const c = s.cores[p.team];
          let dx = p.x - c.x;
          let dz = p.z - c.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.05) {
            dx = p.team === 'red' ? 1 : -1; // standing right on it: out toward the middle
            dz = 0;
          } else {
            dx /= d;
            dz /= d;
          }
          // straight out if that's safe; otherwise the nearest direction that still leads away
          // from the flag without walking into a wall, the lava or off an island edge
          const obs = obstaclesOf(s);
          for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
            const cs = Math.cos(turn);
            const sn = Math.sin(turn);
            const r = moveBody(p, dx * cs - dz * sn, dx * sn + dz * cs, FLAG_PUSH_SPEED, DT, obs);
            const moved = Math.hypot(r.x - p.x, r.z - p.z) > FLAG_PUSH_SPEED * DT * 0.3;
            const safe = r.level > 0 || (onGround(r.x, r.z, 0.3) && !inLava(r.x, r.z, -0.3));
            if (moved && safe && dist2(r.x, r.z, c.x, c.z) >= dist2(p.x, p.z, c.x, c.z)) {
              p.x = r.x;
              p.z = r.z;
              p.level = r.level;
              break;
            }
          }
        }
      } else p.guardT = Math.max(0, (p.guardT ?? 0) - DT * 2);
    }
  }

  if (live && (ISLANDS.length || LAVA.length)) {
    for (const p of players) {
      if (!p.alive || p.flight || p.level !== 0 || p.turret !== null) continue;
      if (ISLANDS.length && !onGround(p.x, p.z)) fallOff(s, p);
      else if (LAVA.length && inLava(p.x, p.z)) fallOff(s, p, true); // walked into the lava: burned
    }
  }

  if (live) {
    // Traps
    for (let i = s.traps.length - 1; i >= 0; i--) {
      const tr = s.traps[i];
      const victim = players.find(
        (p) =>
          p.team !== tr.team &&
          p.alive &&
          !p.flight &&
          !isInvuln(s, p) &&
          sameLayer(p, tr) &&
          dist2(p.x, p.z, tr.x, tr.z) <= (TRAP_RADIUS + PLAYER_RADIUS) ** 2,
      );
      if (victim) {
        victim.stunUntil = s.time + TRAP_STUN;
        victim.cloakUntil = 0;
        dropCore(s, victim);
        leaveTurret(s, victim);
        s.traps.splice(i, 1);
        emit(s, { t: 'trapped', victim: victim.id, trapTeam: tr.team });
      }
    }

    // King of the Hill / Zombie Survival
    if (s.mode === 'koth') {
      let won = hillTick(s, DT, (e) => emit(s, e));
      // overtime: the next point decides it
      if (!won && s.phase === 'overtime' && s.scores.red !== s.scores.blue) won = s.scores.red > s.scores.blue ? 'red' : 'blue';
      if (won) {
        endMatch(s, won);
        return s.events;
      }
    }
    if (zapi && zombiesPost(s, zapi)) {
      endMatch(s, 'blue'); // overrun
      return s.events;
    }

    // Cores (Capture the Flag only)
    for (const team of s.mode === 'ctf' ? (['red', 'blue'] as Team[]) : []) {
      const core = s.cores[team];
      if (core.state === 'carried') {
        const c = core.carrier ? s.players[core.carrier] : undefined;
        if (!c || c.carrying !== team) {
          // Safety net: carrier vanished
          core.state = 'dropped';
          core.carrier = null;
          core.returnAt = s.time + CORE_RETURN_TIME;
        } else {
          core.x = c.x;
          core.z = c.z;
          core.level = c.level;
          const home = BASE_POS[c.team];
          if (c.level === 0 && dist2(c.x, c.z, home.x, home.z) <= BASE_RADIUS * BASE_RADIUS) {
            c.carrying = null;
            c.stats.captures++;
            s.scores[c.team]++;
            // the captured core reappears somewhere new on its own half
            const spot = pickSpot(s, team, core.spot);
            const h = CORE_SPOTS[team][spot];
            core.spot = spot;
            core.hx = h.x;
            core.hz = h.z;
            core.hlevel = h.level;
            sendCoreHome(core);
            emit(s, { t: 'capture', by: c.id, team: c.team });
            if (s.scores[c.team] >= s.winScore || s.phase === 'overtime') {
              endMatch(s, c.team);
              return s.events;
            }
          }
        }
        continue;
      }
      if (core.state === 'dropped' && s.time >= core.returnAt) {
        sendCoreHome(core);
        emit(s, { t: 'autoReturn', core: team });
        continue;
      }
      // Home or dropped: look for someone touching it
      for (const p of players) {
        if (!p.alive || isStunned(s, p) || !p.connected || p.turret !== null || p.flight) continue;
        if (!sameLayer(p, core) || dist2(p.x, p.z, core.x, core.z) > CORE_PICKUP_RANGE * CORE_PICKUP_RANGE) continue;
        if (p.team === team) {
          if (core.state === 'dropped') {
            sendCoreHome(core);
            p.stats.returns++;
            emit(s, { t: 'return', by: p.id, core: team });
            break;
          }
        } else if (!p.carrying) {
          const wasHome = core.state === 'home';
          core.state = 'carried';
          core.carrier = p.id;
          p.carrying = team;
          p.cloakUntil = Math.min(p.cloakUntil, s.time);
          if (wasHome) {
            p.stats.steals++;
            p.graceUntil = s.time + FLAG_GRAB_GRACE;
          }
          emit(s, wasHome ? { t: 'steal', by: p.id, core: team } : { t: 'pickup', by: p.id, core: team });
          break;
        }
      }
    }

    // Turrets cool down; bolts fly
    // Heat only bleeds off after a short pause in firing, so sustained fire overheats.
    for (const t of s.turrets) if (s.time > t.readyAt + TURRET_COOL_DELAY) t.heat = Math.max(0, t.heat - TURRET_COOL_RATE * DT);
    updateBolts(s);
    updateDecoys(s);

    // Power-ups
    for (const pu of s.powerups) {
      if (!pu.active) {
        if (s.time >= pu.respawnAt) pu.active = true;
        continue;
      }
      const p = players.find(
        (q) => q.alive && !q.flight && !q.zombie && sameLayer(q, pu) && dist2(q.x, q.z, pu.x, pu.z) <= (POWERUP_RANGE + PLAYER_RADIUS) ** 2,
      );
      if (!p) continue;
      pu.active = false;
      pu.respawnAt = s.time + POWERUP_RESPAWN;
      if (pu.kind === 'speed') p.speedUntil = s.time + SPEED_BOOST_TIME;
      else if (pu.kind === 'shield') p.shieldUntil = Math.max(p.shieldUntil, s.time + POWER_SHIELD_TIME);
      else {
        p.abReadyAt = s.time;
        p.ab2ReadyAt = s.time;
      }
      emit(s, { t: 'powerup', by: p.id, kind: pu.kind });
    }
  }

  // Expiry
  s.barriers = s.barriers.filter((b) => b.expiresAt > s.time);
  s.traps = s.traps.filter((t) => t.expiresAt > s.time);
  if (live) {
    // A barrier that expires/appears may overlap someone: keep everyone out of walls.
    for (const p of players) {
      if (!p.alive) continue;
      if (p.flight || p.turret !== null) continue;
      const r = settle(p, obstaclesOf(s));
      p.x = r.x;
      p.z = r.z;
      p.level = r.level;
    }
  }
  return s.events;
}

// ---------------------------------------------------------------- views


/** Is enemy `p` hidden from team `viewer` (cloaked, not revealed, nobody close)? */
export function hiddenFrom(s: GameState, p: Player, viewer: Team) {
  if (p.team === viewer || !isCloaked(s, p) || !p.alive) return false;
  if (s.revealUntil[viewer] > s.time) return false;
  return !Object.values(s.players).some(
    (o) => o.team === viewer && o.alive && dist3(o, p) <= CLOAK_PROXIMITY_REVEAL ** 2,
  );
}

export function eventVisible(s: GameState, e: GameEvent, viewer: Team) {
  if (e.t === 'ability' && (e.kind === 'trap' || e.kind === 'phantom' || e.kind === 'buddy')) return e.team === viewer;
  if (e.t === 'blink') return s.players[e.by]?.team === viewer;
  if (e.t === 'denied' || e.t === 'whiff') return s.players[e.by]?.team === viewer;
  return true;
}

/**
 * The per-team snapshot. The server never sends a team data it shouldn't have:
 * cloaked enemies have no position, enemy traps are omitted, enemy cooldowns are zeroed.
 */
export function toView(s: GameState, viewer: Team, events: GameEvent[] = s.events): GameView {
  ensureMap(s);
  const revealActive = s.revealUntil[viewer] > s.time;
  const mates = Object.values(s.players).filter((o) => o.team === viewer && o.alive);
  const players: PlayerView[] = Object.values(s.players).map((p) => {
    const friendly = p.team === viewer;
    const hidden = hiddenFrom(s, p, viewer);
    const onRadar =
      friendly || revealActive || mates.some((m) => dist2(m.x, m.z, p.x, p.z) <= RADAR_RANGE * RADAR_RANGE);
    return {
      id: p.id,
      name: p.name,
      team: p.team,
      cls: p.cls,
      skin: p.skin,
      effect: p.effect,
      x: hidden ? 0 : round2(p.x),
      z: hidden ? 0 : round2(p.z),
      level: hidden ? 0 : p.level,
      y: hidden ? 0 : round2(p.flight ? flightPos(p.flight, s.time).y : p.fellAt ? (p.fellInLava ? -Math.min(2.4, 2.2 * (s.time - p.fellAt)) : fallY(s.time - p.fellAt)) : yOf(p)),
      fx: round2(p.fx),
      fz: round2(p.fz),
      ...(p.input.aim ? { aim: round2(p.input.aim) } : {}),
      moving: p.moving,
      alive: p.alive,
      respawnAt: p.respawnAt,
      invuln: isInvuln(s, p),
      carrying: p.carrying,
      cloaked: isCloaked(s, p),
      hidden,
      shielded: p.shieldUntil > s.time,
      speedy: p.speedUntil > s.time,
      stunned: isStunned(s, p),
      ...((p.frozenUntil ?? 0) > s.time ? { frozen: true } : {}),
      ...(p.zombie ? { zombie: p.zombie.kind, hp: round2(p.zombie.hp / p.zombie.maxHp) } : {}),
      weapon: p.weapon,
      dashing: p.dashUntil > s.time,
      field: p.fieldUntil > s.time,
      airborne: !!p.flight,
      dancing: (p.danceUntil ?? 0) > s.time || undefined,
      flight: p.flight && !hidden ? { ...p.flight } : undefined,
      revealed: !hidden && onRadar,
      connected: p.connected,
      tagReadyAt: friendly ? p.tagReadyAt : 0,
      abReadyAt: friendly ? p.abReadyAt : 0,
      ab2ReadyAt: friendly ? p.ab2ReadyAt : 0,
      seq: friendly ? p.input.seq : 0,
      ...(friendly && p.ackSeq === p.input.seq && p.ackX !== undefined ? { ax: round2(p.ackX), az: round2(p.ackZ ?? 0) } : {}),
      turret: p.turret,
      stats: { ...p.stats },
    };
  });
  return {
    time: s.time,
    tick: s.tick,
    phase: s.phase,
    phaseEndsAt: s.phaseEndsAt,
    scores: { ...s.scores },
    winner: s.winner,
    viewer,
    players,
    cores: (['red', 'blue'] as Team[]).map((t) => {
      const c = s.cores[t];
      // A carried core follows its carrier; if that carrier is hidden, hide the core position too.
      const carrier = c.carrier ? s.players[c.carrier] : undefined;
      if (carrier && hiddenFrom(s, carrier, viewer)) return { ...c, x: 0, z: 0, level: 0 as Level };
      return { ...c, x: round2(c.x), z: round2(c.z) };
    }),
    barriers: s.barriers.map((b) => ({ ...b })),
    traps: s.traps.filter((t) => t.team === viewer || revealActive).map((t) => ({ ...t })),
    powerups: s.powerups.map((p) => ({ ...p })),
    turrets: s.turrets.map((t) => ({ ...t })),
    bolts: s.bolts.map((b) => ({ ...b, x: round2(b.x), y: round2(b.y), z: round2(b.z) })),
    decoys: s.decoys.map((d) => decoyView(s, d, viewer)),
    ...(s.cars ? { cars: s.cars.map((c) => ({ r: c.r, d: round2(c.d), v: round2(c.v) })) } : {}),
    winScore: s.winScore,
    coreSpawn: s.coreSpawn,
    mapId: s.mapId,
    ...(s.mode !== 'ctf' ? { mode: s.mode } : {}),
    ...(s.hill ? { hill: (({ spots: _spots, ...h }) => h)(s.hill) } : {}),
    ...(s.zombies ? { zombies: { ...s.zombies } } : {}),
    revealActive,
    events: events.filter((e) => eventVisible(s, e, viewer)),
  };
}

/** A hologram presented exactly like a running player; only its own team learns it's fake. */
function decoyView(s: GameState, d: Decoy, viewer: Team): PlayerView {
  const owner = s.players[d.owner];
  const friendly = d.team === viewer;
  const mates = Object.values(s.players).filter((o) => o.team === viewer && o.alive);
  const onRadar =
    friendly || s.revealUntil[viewer] > s.time || mates.some((m) => dist2(m.x, m.z, d.x, d.z) <= RADAR_RANGE * RADAR_RANGE);
  return {
    id: `decoy-${d.id}`,
    name: d.name,
    team: d.team,
    cls: d.cls,
    skin: d.skin,
    effect: owner?.effect ?? 'none',
    x: round2(d.x),
    z: round2(d.z),
    level: d.level,
    y: round2(yOf(d)),
    fx: round2(d.fx),
    fz: round2(d.fz),
    moving: true,
    alive: true,
    respawnAt: 0,
    invuln: false,
    carrying: null,
    cloaked: false,
    hidden: false,
    shielded: false,
    speedy: false,
    stunned: false,
    weapon: owner?.weapon,
    dashing: false,
    field: false,
    airborne: false,
    decoy: friendly,
    revealed: onRadar,
    connected: true,
    tagReadyAt: 0,
    abReadyAt: 0,
    ab2ReadyAt: 0,
    seq: 0,
    turret: null,
    stats: owner ? { ...owner.stats } : { tags: 0, captures: 0, steals: 0, returns: 0, tagged: 0, turretTags: 0, abilities: 0 },
  };
}

/** Height while tumbling into the clouds after falling off an island. */
export function fallY(t: number) {
  return -Math.min(80, 9 * t * t);
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

/** Deterministic RNG for bots (xorshift32). */
export function rand(s: GameState) {
  let x = s.rng;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.rng = x >>> 0;
  return s.rng / 4294967296;
}
