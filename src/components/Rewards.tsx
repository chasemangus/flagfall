'use client';

import { levelInfo, type MatchReward, type Profile } from '../game/progression';

export default function Rewards({ reward, profile }: { reward: MatchReward; profile: Profile }) {
  const li = levelInfo(profile.xp);
  const pct = Math.round((li.into / li.need) * 100);
  return (
    <div className="rewards">
      <div className="xp-line">
        <span>+{reward.xp.total} XP</span>
        <span className="muted small">
          Level {li.level} · {li.into}/{li.need}
        </span>
      </div>
      <div className="xp-bar">
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="muted small">
        {reward.xp.parts.map((p) => `${p.label} +${p.xp}`).join(' · ')}
        {reward.xp.mult > 1 ? ` · online ×${reward.xp.mult}` : ''}
      </div>
      {(reward.levelAfter > reward.levelBefore ||
        reward.newAchievements.length > 0 ||
        reward.newSkins.length > 0 ||
        reward.newEffects.length > 0) && (
        <div className="reward-chips">
          {reward.levelAfter > reward.levelBefore && <span className="chip">⬆ Level {reward.levelAfter}!</span>}
          {reward.newAchievements.map((a) => (
            <span key={a.id} className="chip">
              {a.icon} {a.name}
            </span>
          ))}
          {reward.newSkins.map((s) => (
            <span key={s.id} className="chip">
              🎨 Skin unlocked: {s.name}
            </span>
          ))}
          {reward.newEffects.map((e) => (
            <span key={e.id} className="chip">
              ✨ Trail unlocked: {e.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
