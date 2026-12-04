'use client';

// How to play: five lines to get going, and a full guide one tap away.
import { useState } from 'react';

const QUICK: [string, React.ReactNode][] = [
  ['🚩', <>Grab the <b>enemy flag</b> and run it back to <b>your base</b>. First to 3 wins.</>],
  ['🎯', <>Hold <b>FIRE</b> to shoot. Hits <b>tag</b> enemies on your half (or flag carriers anywhere).</>],
  ['💥', <>Run into an enemy on your half to tag them, no button needed.</>],
  ['⚡', <>Use your two <b>abilities</b>, grab power-ups, take ramps, pads and turrets.</>],
  ['👑', <>Other modes: <b>King of the Hill</b> (hold the zone) and co-op <b>Zombie Survival</b> (last the waves).</>],
  ['📱', <>Left thumb moves, right side looks around. Pick your gun in the <b>Garage</b>.</>],
];

export default function HowToPlay() {
  const [full, setFull] = useState(false);
  return (
    <details className="panel how">
      <summary>How to play</summary>
      <ul className="how-quick">
        {QUICK.map(([icon, text], i) => (
          <li key={i}>
            <span className="how-ic" aria-hidden="true">
              {icon}
            </span>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn small how-more" aria-expanded={full} onClick={() => setFull((f) => !f)}>
        {full ? 'Hide the full guide' : 'Read the full guide ›'}
      </button>
      {full && (
        <div className="how-full">
          <h4>Scoring</h4>
          <ul>
            <li>
              Each team’s <b>flag</b> sits somewhere on its own half and moves to a new spot after every capture. Follow its light
              beam or the minimap.
            </li>
            <li>Touch the enemy flag to take it, carry it to your own base to score. First to 3 captures wins (6 min, then overtime).</li>
            <li>Carriers can’t shoot or tag and run a little slower, so bring an escort.</li>
            <li>Touch your own dropped flag to send it home (it also goes back by itself after 10 s).</li>
          </ul>

          <h4>Game modes</h4>
          <ul>
            <li>
              <b>🚩 Capture the Flag</b>: the classic, described above.
            </li>
            <li>
              <b>👑 King of the Hill</b>: stand in the glowing ring with no enemies inside to score <b>1 point a second</b>. Both
              teams inside means it’s contested and nobody scores. The hill moves every minute. Shoot anyone, anywhere (no half rule). Running into someone doesn’t tag them here, so hit FIRE first.
              First to the target (100 by default) wins.
            </li>
            <li>
              <b>🧟 Zombie Survival</b>: your whole squad against waves that keep getting bigger. Runners show up from wave 3 and
              tough brutes from wave 5. A bite knocks you out for 6 s. If the whole squad is down at once, it’s over. You earn XP
              for each wave survived and each zombie taken out.
            </li>
            <li>Choose the mode in Play vs Bots (Quick Play uses the last one you picked). Online, the host picks it in the lobby.</li>
          </ul>

          <h4>Tagging</h4>
          <ul>
            <li>You can tag enemies on <b>your half</b>, and a flag carrier <b>anywhere</b>. Tagged players drop the flag and respawn in 3 s.</li>
            <li>Run into a taggable enemy and you tag them automatically. FIRE tags at point-blank too, and shoots further out.</li>
            <li>A hit on an enemy on <b>their own</b> half just stuns them for a moment, handy for clearing a defender away.</li>
            <li>Walls and barriers stop shots. You can’t be tagged mid-air on a jump pad, or right after respawning.</li>
            <li>
              <b>No camping:</b> defenders get about 2 s inside the ring around their flag before being pushed out, and raiders
              inside it can’t be tagged by its defenders. Just grabbed the flag? You get a moment to start running.
            </li>
          </ul>

          <h4>Laser guns</h4>
          <ul>
            <li><b>Pulse Blaster</b>: fast all-rounder.</li>
            <li><b>Twin Repeater</b>: two lasers side by side.</li>
            <li><b>Beam Lance</b>: instant long beam, slow recharge.</li>
            <li><b>Cryo Ray</b>: freezes anyone for 3 s on either half, but doesn’t tag.</li>
            <li><b>Scatter Cannon</b>: five-pellet blast, short range.</li>
            <li><b>Nova Launcher</b>: slow bomb that bursts and hits everyone nearby.</li>
          </ul>

          <h4>Classes</h4>
          <ul>
            <li><b>Scout</b>: Radar Pulse (reveal everyone) + Speed Burst.</li>
            <li><b>Engineer</b>: Barrier (a wall) + Trap (a hidden stun).</li>
            <li><b>Guardian</b>: Aegis (shields the team) + Force Field (can’t be tagged).</li>
            <li><b>Shadow</b>: Cloak (invisible) + Phantom Step (teleport, leaving a decoy).</li>
          </ul>

          <h4>Maps</h4>
          <ul>
            <li>Six maps, or <b>Random</b>. Ramps lead up to bridges and decks; upper decks are faster boost lanes.</li>
            <li>You only tag, grab flags and power-ups on the floor you’re on.</li>
            <li><b>Jump pads</b> fling you across the map, <b>laser gates</b> close lanes on a timer, <b>warp portals</b> jump to the far flank (not with a flag).</li>
            <li><b>Sky Islands</b>: step off an edge and you fall. <b>Lava Volcano</b>: step in the lava and you burn. Either way you respawn at base and a carried flag flies home.</li>
          </ul>

          <h4>Turrets &amp; power-ups</h4>
          <ul>
            <li>
              Step up to a <b>turret</b> on a bridge and press <b>MOUNT</b>. Push left/right to swing, up/down to tilt the guns at the floor below or the deck above, and hold FIRE for automatic fire.
              It overheats after a few seconds of non-stop fire. Gunners can be tagged anywhere.
            </li>
            <li>
              Power-ups: <span style={{ color: '#ffd23f' }}>◆ speed</span>, <span style={{ color: '#4cc9f0' }}>◯ shield</span>,{' '}
              <span style={{ color: '#ff4fd8' }}>▲ recharge</span>.
            </li>
          </ul>

          <h4>Controls</h4>
          <ul>
            <li><b>Phone</b>: drag on the left to move, drag on the right to look. Buttons on the right; hold FIRE to keep shooting.</li>
            <li>
              <b>Keyboard</b>: WASD move · mouse or ←/→ look · Space fire · E / Q abilities · F mount turret · Tab scores · M mute.
            </li>
            <li>The 🛰️ button switches to an overhead view.</li>
          </ul>
        </div>
      )}
    </details>
  );
}
