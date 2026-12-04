// Hand blasters players pick in the garage. Each trades rate of fire, range and punch differently.
// Every gun follows the same rules for a hit: it tags an enemy on your half (or a flag carrier
// anywhere), and only stuns someone on their own half. The Cryo Ray instead freezes anyone it hits.

export type WeaponId = 'pulse' | 'twin' | 'lance' | 'cryo' | 'scatter' | 'nova';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  tagline: string;
  /** 'bolt' fires travelling shots; 'beam' hits instantly along a line. */
  kind: 'bolt' | 'beam';
  /** Seconds between shots. */
  cooldown: number;
  /** Bolt speed (m/s); unused for beams. */
  speed: number;
  /** How far a shot reaches (m). */
  range: number;
  /** How close a shot must pass to a body (m). */
  hitRadius: number;
  /** Shots per trigger pull. */
  pellets: number;
  /** Total fan angle across the pellets (degrees); 0 = side by side (see `gap`). */
  spreadDeg: number;
  /** Side-by-side spacing for parallel shots (m). */
  gap: number;
  /** Aim-assist cone half-angle (degrees). */
  assistDeg: number;
  /** Seconds a hit freezes the target (any half, no tag). 0 = normal tag/stun gun. */
  freeze: number;
  /** Explosion radius (m): the shot bursts on impact (or at max range) and hits every enemy inside. 0 = no blast. */
  blast?: number;
  /** Bolt / beam colour; null = team colour. */
  color: number | null;
  /** Short line under the gun's card in the garage. */
  short: string;
  /** Showroom colour for the garage (in matches, guns with `color: null` glow in team colours). */
  ui: number;
  /** 1–5 bars for the garage card. */
  bars: { rate: number; range: number; power: number };
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Blaster',
    tagline: 'All-rounder. Rapid laser bolts, easy to aim.',
    kind: 'bolt',
    cooldown: 0.28,
    speed: 26,
    range: 15,
    hitRadius: 0.7,
    pellets: 1,
    spreadDeg: 0,
    gap: 0,
    assistDeg: 30,
    freeze: 0,
    color: null,
    short: 'Balanced & reliable',
    ui: 0xff3b5c,
    bars: { rate: 4, range: 3, power: 2 },
  },
  twin: {
    id: 'twin',
    name: 'Twin Repeater',
    tagline: 'Fires two lasers side by side: twice the chance to connect.',
    kind: 'bolt',
    cooldown: 0.55,
    speed: 28,
    range: 12,
    hitRadius: 0.55,
    pellets: 2,
    spreadDeg: 0,
    gap: 0.9,
    assistDeg: 26,
    freeze: 0,
    color: null,
    short: 'Double the firepower',
    ui: 0x3d8bff,
    bars: { rate: 3, range: 2, power: 3 },
  },
  lance: {
    id: 'lance',
    name: 'Beam Lance',
    tagline: 'A solid beam that hits instantly at long range. Slow to recharge; aim carefully.',
    kind: 'beam',
    cooldown: 1.5,
    speed: 0,
    range: 26,
    hitRadius: 0.45,
    pellets: 1,
    spreadDeg: 0,
    gap: 0,
    assistDeg: 10,
    freeze: 0,
    color: 0xfff1a8,
    short: 'Long-range precision',
    ui: 0xffc83d,
    bars: { rate: 1, range: 5, power: 4 },
  },
  cryo: {
    id: 'cryo',
    name: 'Cryo Ray',
    tagline: 'Slow icy shot that freezes anyone it hits for 3 seconds, on either half. Doesn’t tag.',
    kind: 'bolt',
    cooldown: 1.4,
    speed: 18,
    range: 13,
    hitRadius: 0.85,
    pellets: 1,
    spreadDeg: 0,
    gap: 0,
    assistDeg: 30,
    freeze: 3,
    color: 0x9fe8ff,
    short: 'Slow & freeze',
    ui: 0x4fd8ff,
    bars: { rate: 1, range: 3, power: 5 },
  },
  scatter: {
    id: 'scatter',
    name: 'Scatter Cannon',
    tagline: 'Five-pellet blast. Devastating up close, useless far away.',
    kind: 'bolt',
    cooldown: 0.85,
    speed: 24,
    range: 7.5,
    hitRadius: 0.6,
    pellets: 5,
    spreadDeg: 32,
    gap: 0,
    assistDeg: 34,
    freeze: 0,
    color: 0xffa040,
    short: 'Close-range blast',
    ui: 0xff8a2a,
    bars: { rate: 2, range: 1, power: 5 },
  },
  nova: {
    id: 'nova',
    name: 'Nova Launcher',
    tagline: 'Lobs a slow plasma bomb that bursts on impact and hits everyone in a big radius.',
    kind: 'bolt',
    cooldown: 2.2,
    speed: 15,
    range: 14,
    hitRadius: 0.75,
    pellets: 1,
    spreadDeg: 0,
    gap: 0,
    assistDeg: 26,
    freeze: 0,
    blast: 3.2,
    color: 0xc04dff,
    short: 'Huge blast radius',
    ui: 0xb04dff,
    bars: { rate: 1, range: 3, power: 5 },
  },
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const DEFAULT_WEAPON: WeaponId = 'pulse';

export const weaponOf = (id: string | undefined | null): WeaponDef => WEAPONS[(id ?? '') as WeaponId] ?? WEAPONS[DEFAULT_WEAPON];
export const isWeaponId = (id: unknown): id is WeaponId => typeof id === 'string' && id in WEAPONS;

/** After a freeze you can't be frozen again for this long. */
export const FREEZE_IMMUNE = 3;
