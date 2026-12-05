// Fills empty slots in an online match with server-run bots.
import { WEAPON_IDS } from '../src/game/weapons';
import { BOT_NAMES } from '../src/game/bots';
import { MAX_PER_TEAM } from '../src/game/constants';
import type { ClassId, GameMode, PlayerSetup, Team } from '../src/game/types';

/** Bot skill names the lobby offers, and the skill value the bot brain uses for each. */
export const BOT_SKILLS = { Rookie: 0.1, Easy: 0.25, Normal: 0.55, Hard: 0.9, Expert: 1 } as const;
export type BotSkillName = keyof typeof BOT_SKILLS;

// bots spread over every runner, the kids mixed in with the others
const CLASSES: ClassId[] = ['scout', 'rex', 'engineer', 'sky', 'guardian', 'boots', 'shadow', 'vanguard'];

/**
 * Tops each team up to `teamSize` with bots. A team that already has more people than that keeps
 * them all (nobody is ever removed), and the other team is filled to match so sides stay even.
 */
export function fillWithBots(humans: PlayerSetup[], teamSize: number, mode: GameMode = 'ctf'): { setups: PlayerSetup[]; botIds: string[] } {
  // Zombie Survival is co-op: every person joins one squad (red), bots only top that squad up
  if (mode === 'zombies') humans = humans.map((p) => ({ ...p, team: 'red' as Team }));
  const count = (t: Team) => humans.filter((p) => p.team === t).length;
  const size = Math.min(MAX_PER_TEAM, Math.max(1, Math.round(teamSize), count('red'), count('blue')));
  const taken = new Set(humans.map((p) => p.name.toLowerCase()));
  const names = BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
  const setups = [...humans];
  const botIds: string[] = [];
  let n = 0;
  for (const team of (mode === 'zombies' ? ['red'] : ['red', 'blue']) as Team[]) {
    // give each team's bots a spread of classes, starting after the ones its people picked
    const used = humans.filter((p) => p.team === team).map((p) => p.cls);
    for (let i = count(team); i < size; i++) {
      const cls = CLASSES.find((c) => !used.includes(c)) ?? CLASSES[(i + n) % CLASSES.length];
      used.push(cls);
      const id = `bot-${team}-${i}`;
      // bots carry a spread of blasters (one in three keeps the standard Pulse)
      const weapon = n % 3 === 0 ? 'pulse' : WEAPON_IDS[(n * 7 + i) % WEAPON_IDS.length];
      setups.push({ id, name: names[n % names.length] ?? `Bot ${n + 1}`, team, cls, weapon });
      botIds.push(id);
      n++;
    }
  }
  return { setups, botIds };
}
