'use client';

// Game mode cards: Capture the Flag, King of the Hill, Zombie Survival.
import type { GameMode } from '../game/types';
import CardRail from './CardRail';

export const MODES: Record<GameMode, { name: string; short: string; how: string; color: string; icon: string }> = {
  ctf: {
    name: 'Capture the Flag',
    short: 'Team vs team',
    how: 'Steal the enemy flag and run it home. First to the capture limit wins.',
    color: '#ff3b5c',
    icon: '🚩',
  },
  koth: {
    name: 'King of the Hill',
    short: 'Team vs team',
    how: 'Hold the glowing hill alone to score a point a second. It moves every minute. Shoot anyone, anywhere: no bump tags, fastest trigger wins.',
    color: '#ffc83d',
    icon: '👑',
  },
  zombies: {
    name: 'Zombie Survival',
    short: 'Co-op waves',
    how: 'You and your squad against endless zombie waves. Runners from wave 3, brutes from wave 5. Last as long as you can.',
    color: '#5ee06a',
    icon: '🧟',
  },
};
export const MODE_IDS = Object.keys(MODES) as GameMode[];

export default function ModePicker({ value, onChange, disabled }: { value: GameMode; onChange: (m: GameMode) => void; disabled?: boolean }) {
  const m = MODES[value];
  return (
    <>
      <CardRail
        items={MODE_IDS.map((id) => ({ id, label: MODES[id].name, color: MODES[id].color }))}
        value={value}
        onChange={onChange}
        label="Game mode"
        noun="modes"
        colWidth={130}
        disabled={disabled}
        cardClass={(_, on) => `gs-card mode-card ${on ? 'sel' : ''}`}
        renderCard={(id) => (
          <>
            <span className="mode-icon" aria-hidden="true">
              {MODES[id].icon}
            </span>
            <b>{MODES[id].name}</b>
            <span className="gs-sub">{MODES[id].short}</span>
          </>
        )}
      />
      <p className="mode-how small" style={{ '--c': m.color } as React.CSSProperties}>
        <b>{m.name}:</b> {m.how}
      </p>
    </>
  );
}
