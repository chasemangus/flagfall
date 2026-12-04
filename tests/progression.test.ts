// Run: npx tsx tests/progression.test.ts
import assert from 'node:assert/strict';
import { EFFECTS, SKINS } from '../src/game/cosmetics';
import { applyMatch, equipped, isUnlocked, levelInfo, matchXp, newProfile, xpForLevel, type MatchSummary } from '../src/game/progression';

let n = 0;
const test = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const stats = (o: Partial<MatchSummary['stats']> = {}) => ({
  tags: 0,
  captures: 0,
  steals: 0,
  returns: 0,
  tagged: 0,
  turretTags: 0,
  abilities: 0,
  ...o,
});
console.log('FLAGFALL progression tests');

test('level curve: 120 XP for level 2, growing 60 per level', () => {
  assert.equal(levelInfo(0).level, 1);
  assert.equal(levelInfo(119).level, 1);
  assert.equal(levelInfo(120).level, 2);
  assert.equal(levelInfo(120 + 180).level, 3);
  assert.equal(xpForLevel(5), 120 + 240);
  const li = levelInfo(150);
  assert.equal(li.into, 30);
  assert.equal(li.need, 180);
});

test('XP: participation, win, and per-action rewards; online bonus', () => {
  const m: MatchSummary = { won: true, stats: stats({ captures: 2, steals: 3, tags: 4, returns: 1 }), teamScore: 3, enemyScore: 1, mode: 'bots' };
  assert.equal(matchXp(m).total, 50 + 100 + 80 + 45 + 40 + 12);
  assert.equal(matchXp({ ...m, mode: 'online' }).total, Math.round((50 + 100 + 80 + 45 + 40 + 12) * 1.25));
  assert.equal(matchXp({ ...m, won: false, stats: stats() }).total, 50);
});

test('applying a match updates record, lifetime stats and badges', () => {
  const p0 = newProfile('Ana');
  const { profile, reward } = applyMatch(p0, {
    won: true,
    stats: stats({ captures: 3, tags: 2, tagged: 0 }),
    teamScore: 3,
    enemyScore: 0,
    mode: 'bots',
  });
  assert.equal(profile.matches, 1);
  assert.equal(profile.wins, 1);
  assert.equal(profile.stats.captures, 3);
  const ids = reward.newAchievements.map((a) => a.id).sort();
  assert.deepEqual(ids, ['first_win', 'hat_trick', 'shutout', 'untouchable'].sort());
  assert.ok(reward.newSkins.some((s) => s.id === 'gold'), 'Hat Trick unlocks the gold skin');
  assert.ok(reward.newSkins.some((s) => s.id === 'phantom'));
  assert.equal(p0.matches, 0, 'original profile untouched');
  // earned badges are not awarded twice
  const again = applyMatch(profile, { won: true, stats: stats({ captures: 3 }), teamScore: 3, enemyScore: 0, mode: 'bots' });
  assert.equal(again.reward.newAchievements.filter((a) => a.id === 'hat_trick').length, 0);
});

test('level unlocks: skins and trails appear as you level, never stat boosts', () => {
  const p = newProfile();
  assert.ok(isUnlocked(SKINS.find((s) => s.id === 'standard')!, p));
  assert.ok(!isUnlocked(SKINS.find((s) => s.id === 'neon')!, p));
  p.xp = 120 + 180; // level 3
  assert.ok(isUnlocked(SKINS.find((s) => s.id === 'neon')!, p));
  assert.ok(isUnlocked(EFFECTS.find((e) => e.id === 'sparks')!, p));
  for (const s of SKINS) assert.deepEqual(Object.keys(s).filter((k) => /speed|power|damage|cooldown/i.test(k)), []);
});

test('equipped(): locked or unknown items fall back to defaults', () => {
  const p = newProfile();
  p.loadout.skin.scout = 'chrome'; // level 6, locked
  p.loadout.effect = 'comet'; // level 5, locked
  assert.deepEqual(equipped(p, 'scout'), { skin: 'standard', effect: 'none', weapon: 'pulse' });
  p.xp = 99999;
  assert.deepEqual(equipped(p, 'scout'), { skin: 'chrome', effect: 'comet', weapon: 'pulse' });
});

test('equipped(): blasters are a free choice; unknown ids fall back to the Pulse Blaster', () => {
  const p = newProfile();
  p.loadout.weapon = 'cryo';
  assert.equal(equipped(p, 'guardian').weapon, 'cryo');
  (p.loadout as { weapon?: string }).weapon = 'banana';
  assert.equal(equipped(p, 'guardian').weapon, 'pulse');
  delete p.loadout.weapon; // profiles saved before blasters existed
  assert.equal(equipped(p, 'guardian').weapon, 'pulse');
});

test('level-up is reported', () => {
  const p = newProfile();
  p.xp = 100;
  const { reward } = applyMatch(p, { won: true, stats: stats(), teamScore: 3, enemyScore: 2, mode: 'bots' });
  assert.equal(reward.levelBefore, 1);
  assert.equal(reward.levelAfter, 2);
});

console.log(`\n${n} tests passed`);
