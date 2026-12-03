// Cosmetic catalogue. Purely visual: nothing here changes speed, abilities or
// scoring, so progression can never be pay-to-win. The team colour always stays
// the dominant armour colour so friend/foe stays readable whatever skin you wear.

export interface Skin {
  id: string;
  name: string;
  /** Unlocked at this player level… */
  level?: number;
  /** …or by earning this achievement. */
  achievement?: string;
  /** Secondary armour / metal parts */
  metal: number;
  /** Visor glow */
  visor: number;
  /** Trim lights; null = use the class colour */
  trim: number | null;
  metalness: number;
  roughness: number;
}

export const SKINS: Skin[] = [
  { id: 'standard', name: 'Standard Issue', level: 1, metal: 0x1a2036, visor: 0x9ff6ff, trim: null, metalness: 0.5, roughness: 0.45 },
  { id: 'neon', name: 'Neon Runner', level: 3, metal: 0x0d0f1f, visor: 0xff4fd8, trim: 0x5ef2ff, metalness: 0.3, roughness: 0.35 },
  { id: 'chrome', name: 'Chrome', level: 6, metal: 0xc9d2e8, visor: 0x39f, trim: null, metalness: 0.95, roughness: 0.12 },
  { id: 'void', name: 'Void Walker', level: 10, metal: 0x07060d, visor: 0xb388ff, trim: 0xb388ff, metalness: 0.6, roughness: 0.3 },
  { id: 'prism', name: 'Prism', level: 15, metal: 0xeaf2ff, visor: 0xffffff, trim: 0xff8a3d, metalness: 0.4, roughness: 0.2 },
  { id: 'gold', name: 'Golden Core', achievement: 'hat_trick', metal: 0xd4a017, visor: 0xfff1a8, trim: 0xffd23f, metalness: 1, roughness: 0.18 },
  { id: 'phantom', name: 'Phantom', achievement: 'untouchable', metal: 0x101826, visor: 0x6ef3ff, trim: 0xffffff, metalness: 0.7, roughness: 0.25 },
];

export interface TrailEffect {
  id: string;
  name: string;
  level?: number;
  achievement?: string;
  /** particle colours; empty = none; 'team' uses the team glow */
  colors: (number | 'team')[];
  /** particles per second while running */
  rate: number;
  life: number;
  rise: number;
}

export const EFFECTS: TrailEffect[] = [
  { id: 'none', name: 'No Trail', level: 1, colors: [], rate: 0, life: 0, rise: 0 },
  { id: 'sparks', name: 'Sparks', level: 2, colors: [0xffd23f, 0xfff1a8], rate: 26, life: 0.4, rise: 1.5 },
  { id: 'comet', name: 'Comet', level: 5, colors: ['team'], rate: 40, life: 0.8, rise: 0.2 },
  { id: 'prism', name: 'Prism', level: 8, colors: [0xff3b5c, 0xffd23f, 0x3ddc97, 0x4cc9f0, 0xb388ff], rate: 34, life: 0.6, rise: 0.6 },
  { id: 'embers', name: 'Embers', level: 12, colors: [0xff8a3d, 0xff3b1f], rate: 22, life: 1.1, rise: 2.2 },
  { id: 'stardust', name: 'Stardust', achievement: 'marathon', colors: [0xffffff, 0x8ec5ff], rate: 30, life: 1.2, rise: 0.8 },
];

export const skinById = (id: string | undefined) => SKINS.find((s) => s.id === id) ?? SKINS[0];
export const effectById = (id: string | undefined) => EFFECTS.find((e) => e.id === id) ?? EFFECTS[0];
export const SKIN_IDS = SKINS.map((s) => s.id);
export const EFFECT_IDS = EFFECTS.map((e) => e.id);
