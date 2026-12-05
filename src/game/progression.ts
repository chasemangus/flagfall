// Player progression: XP, levels, lifetime stats, achievements and cosmetic
// unlocks. Rewards are cosmetic only (skins and trails), never gameplay power.

import { EFFECTS, SKINS, type Skin, type TrailEffect } from './cosmetics';
import type { ClassId, PlayerStats } from './types';
import { DEFAULT_WEAPON, isWeaponId, type WeaponId } from './weapons';

export interface Lifetime {
  tags: number;
  captures: number;
  steals: number;
  returns: number;
  turretTags: number;
  abilities: number;
  tagged: number;
}

export interface Profile {
  v: 1;
  name: string;
  xp: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  stats: Lifetime;
  bestCaptures: number;
  achievements: string[];
  loadout: {
    cls: ClassId;
    skin: Record<ClassId, string>;
    effect: string;
    /** Hand blaster (gameplay choice, every gun is available from the start). */
    weapon?: WeaponId;
  };
}

export function newProfile(name = ''): Profile {
  return {
    v: 1,
    name,
    xp: 0,
    matches: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    stats: { tags: 0, captures: 0, steals: 0, returns: 0, turretTags: 0, abilities: 0, tagged: 0 },
    bestCaptures: 0,
    achievements: [],
    loadout: { cls: 'scout', skin: { rex: 'standard', sky: 'standard', boots: 'standard', anna: 'standard', mom: 'standard', dad: 'standard', scout: 'standard', engineer: 'standard', guardian: 'standard', shadow: 'standard', vanguard: 'standard' }, effect: 'none', weapon: DEFAULT_WEAPON },
  };
}

// ---- levels
/** XP needed to go from `level` to `level + 1`. */
export const xpForLevel = (level: number) => 120 + 60 * (level - 1);

export function levelInfo(xp: number) {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= xpForLevel(level) && level < 99) {
    rest -= xpForLevel(level);
    level++;
  }
  return { level, into: rest, need: xpForLevel(level) };
}

// ---- match summary → XP
export interface MatchSummary {
  /** true = won, false = lost, null = draw */
  won: boolean | null;
  stats: PlayerStats;
  teamScore: number;
  enemyScore: number;
  mode: 'bots' | 'online';
  /** Which game was played (default Capture the Flag). */
  gameMode?: 'ctf' | 'koth' | 'zombies';
  /** Zombie Survival: waves survived and zombies dropped. */
  waves?: number;
  zombieKills?: number;
}

export function matchXp(m: MatchSummary) {
  const s = m.stats;
  const parts: { label: string; xp: number }[] = [{ label: 'Match played', xp: 50 }];
  if (m.gameMode === 'zombies') {
    const w = Math.max(0, m.waves ?? 0);
    if (w) parts.push({ label: `Waves survived ×${w}`, xp: w * 20 });
    if (m.zombieKills) parts.push({ label: `Zombies dropped ×${m.zombieKills}`, xp: Math.min(400, m.zombieKills * 3) });
    const total = parts.reduce((a, p) => a + p.xp, 0);
    const mult = m.mode === 'online' ? 1.25 : 1;
    return { parts, total: Math.round(total * mult), mult };
  }
  if (m.won === true) parts.push({ label: 'Victory', xp: 100 });
  else if (m.won === null) parts.push({ label: 'Draw', xp: 40 });
  if (s.captures) parts.push({ label: `Captures ×${s.captures}`, xp: s.captures * 40 });
  if (s.steals) parts.push({ label: `Steals ×${s.steals}`, xp: s.steals * 15 });
  if (s.tags) parts.push({ label: `Tags ×${s.tags}`, xp: s.tags * 10 });
  if (s.returns) parts.push({ label: `Returns ×${s.returns}`, xp: s.returns * 12 });
  // Online matches against real people earn a bonus.
  const total = parts.reduce((a, p) => a + p.xp, 0);
  const mult = m.mode === 'online' ? 1.25 : 1;
  return { parts, total: Math.round(total * mult), mult };
}

// ---- achievements
export interface Achievement {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** Lifetime progress (for counters); undefined for one-off feats. */
  progress?: (p: Profile) => { have: number; need: number };
  /** Earned by this match? (checked after lifetime stats are updated) */
  earned: (p: Profile, m: MatchSummary) => boolean;
}

const counter = (pick: (p: Profile) => number, need: number) => ({
  progress: (p: Profile) => ({ have: Math.min(need, pick(p)), need }),
  earned: (p: Profile) => pick(p) >= need,
});

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_win', name: 'First Victory', desc: 'Win a match.', icon: '🏆', earned: (_p, m) => m.won === true },
  { id: 'hat_trick', name: 'Hat Trick', desc: 'Capture 3 flags in one match. Unlocks the Golden Core skin.', icon: '🎩', earned: (_p, m) => m.stats.captures >= 3 },
  {
    id: 'untouchable',
    name: 'Untouchable',
    desc: 'Win without being tagged once. Unlocks the Phantom skin.',
    icon: '👻',
    earned: (_p, m) => m.won === true && m.stats.tagged === 0,
  },
  { id: 'shutout', name: 'Shutout', desc: 'Win without the other team scoring.', icon: '🧱', earned: (_p, m) => m.won === true && m.enemyScore === 0 },
  { id: 'thief', name: 'Master Thief', desc: 'Steal 25 cores.', icon: '🦊', ...counter((p) => p.stats.steals, 25) },
  { id: 'defender', name: 'Last Line', desc: 'Return 15 dropped cores.', icon: '🛡️', ...counter((p) => p.stats.returns, 15) },
  { id: 'tagger', name: 'Tag Machine', desc: 'Tag 50 opponents.', icon: '⚡', ...counter((p) => p.stats.tags, 50) },
  { id: 'sharpshooter', name: 'Sharpshooter', desc: 'Land 10 turret hits.', icon: '🎯', ...counter((p) => p.stats.turretTags, 10) },
  { id: 'power_user', name: 'Power User', desc: 'Use 100 abilities.', icon: '✨', ...counter((p) => p.stats.abilities, 100) },
  { id: 'veteran', name: 'Veteran', desc: 'Play 25 matches.', icon: '🎖️', ...counter((p) => p.matches, 25) },
  { id: 'marathon', name: 'Marathon', desc: 'Play 50 matches. Unlocks the Stardust trail.', icon: '🌌', ...counter((p) => p.matches, 50) },
  { id: 'rising_star', name: 'Rising Star', desc: 'Reach level 10.', icon: '⭐', ...counter((p) => levelInfo(p.xp).level, 10) },
];

// ---- unlocks
export function isUnlocked(item: Skin | TrailEffect, p: Profile) {
  if (item.achievement) return p.achievements.includes(item.achievement);
  return levelInfo(p.xp).level >= (item.level ?? 1);
}

export function unlockHint(item: Skin | TrailEffect) {
  if (item.achievement) return `Badge: ${ACHIEVEMENTS.find((a) => a.id === item.achievement)?.name ?? item.achievement}`;
  return `Level ${item.level ?? 1}`;
}

export interface MatchReward {
  xp: ReturnType<typeof matchXp>;
  levelBefore: number;
  levelAfter: number;
  newAchievements: Achievement[];
  newSkins: Skin[];
  newEffects: TrailEffect[];
}

/** Record a finished match. Returns the updated profile and what was earned. */
export function applyMatch(before: Profile, m: MatchSummary): { profile: Profile; reward: MatchReward } {
  const p: Profile = JSON.parse(JSON.stringify(before));
  const xp = matchXp(m);
  const levelBefore = levelInfo(p.xp).level;
  const skinsBefore = SKINS.filter((s) => isUnlocked(s, before)).map((s) => s.id);
  const effectsBefore = EFFECTS.filter((e) => isUnlocked(e, before)).map((e) => e.id);

  p.xp += xp.total;
  p.matches++;
  if (m.won === true) p.wins++;
  else if (m.won === false) p.losses++;
  else p.draws++;
  for (const k of Object.keys(p.stats) as (keyof Lifetime)[]) p.stats[k] += m.stats[k] ?? 0;
  p.bestCaptures = Math.max(p.bestCaptures, m.stats.captures);

  const newAchievements = ACHIEVEMENTS.filter((a) => !p.achievements.includes(a.id) && a.earned(p, m));
  p.achievements.push(...newAchievements.map((a) => a.id));
  return {
    profile: p,
    reward: {
      xp,
      levelBefore,
      levelAfter: levelInfo(p.xp).level,
      newAchievements,
      newSkins: SKINS.filter((s) => isUnlocked(s, p) && !skinsBefore.includes(s.id)),
      newEffects: EFFECTS.filter((e) => isUnlocked(e, p) && !effectsBefore.includes(e.id)),
    },
  };
}

// ---- persistence (one device; cosmetic only)
const KEY = 'ff_profile_v1';

export function loadProfile(): Profile {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) {
      const p = JSON.parse(raw) as Profile;
      const base = newProfile(p.name);
      return { ...base, ...p, stats: { ...base.stats, ...p.stats }, loadout: { ...base.loadout, ...p.loadout, skin: { ...base.loadout.skin, ...p.loadout?.skin } } };
    }
  } catch {
    /* storage unavailable or corrupt */
  }
  const fresh = newProfile();
  try {
    const legacyName = localStorage.getItem('ff_name');
    if (legacyName) fresh.name = legacyName;
  } catch {
    /* ignore */
  }
  return fresh;
}

export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    if (p.name) localStorage.setItem('ff_name', p.name);
  } catch {
    /* storage unavailable */
  }
}

/** Equipped cosmetics, falling back to defaults if something got locked/removed. */
export function equipped(p: Profile, cls: ClassId) {
  const skin = SKINS.find((s) => s.id === p.loadout.skin[cls]);
  const effect = EFFECTS.find((e) => e.id === p.loadout.effect);
  return {
    skin: skin && isUnlocked(skin, p) ? skin.id : 'standard',
    effect: effect && isUnlocked(effect, p) ? effect.id : 'none',
    weapon: isWeaponId(p.loadout.weapon) ? p.loadout.weapon : DEFAULT_WEAPON,
  };
}
