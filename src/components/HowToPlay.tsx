export default function HowToPlay() {
  return (
    <details className="panel how">
      <summary>How to play</summary>
      <ol>
        <li>
          Each team has a <b>flag</b> planted somewhere on its own half — on the base, up on a bridge, out on a flank.
          It moves to a new spot every time it’s captured, so check the minimap and look for its light beam. Touch the enemy
          flag to steal it.
        </li>
        <li>Carry it back to <b>your own base</b> to score. First team to <b>3 captures</b> wins (6 minutes, then overtime).</li>
        <li>
          Everyone carries a <b>blaster</b>. Hit <b>FIRE</b> to shoot a laser bolt where you’re facing (it locks onto an enemy in
          front of you). <b>Run into</b> an enemy you’re allowed to tag and you tag them automatically — no button needed. A hit <b>tags</b> enemies on your half of the map — or a flag
          carrier anywhere. Tagged players drop the flag and respawn in 3s. Hit an enemy on <b>their own</b> half and they’re
          just stunned for a moment — handy for clearing a defender out of your way. Walls and barriers stop bolts. Hold FIRE to keep
          shooting.
        </li>
        <li>
          Pick your gun in the <b>Character Garage</b>: <b>Pulse Blaster</b> (fast all-rounder), <b>Twin Repeater</b> (two lasers
          side by side), <b>Beam Lance</b> (instant long beam, slow recharge), <b>Cryo Ray</b> (freezes anyone for 3 seconds on
          either half, but doesn’t tag), <b>Scatter Cannon</b> (five-pellet blast, short range) or <b>Nova Launcher</b> (slow bomb
          that bursts on impact and hits everyone in a big radius).
        </li>
        <li>Carriers can’t shoot or tag and move a little slower — bring an escort!</li>
        <li>
          <b>No camping:</b> a glowing ring surrounds each flag at home. Defenders get about two seconds inside it before they’re
          pushed out, and raiders inside it can’t be tagged or shot by its defenders. Grab the flag and you get a moment to start
          running; after that, a carrier is fair game.
        </li>
        <li>
          Six <b>maps</b>: Neon Skyline, Frozen Glacier, Desert Ruins, Lava Volcano (step into the lava and you burn up — respawn at
          base, and a carried flag flies home), Jungle Temple and the huge <b>Sky Islands</b>: floating islands linked by sky bridges, causeways and
          jump-pad flight routes. Mind the glowing edges: step off and you fall (respawn at base, and a carried flag flies home).
          Pick one before a match, or choose <b>Random</b>. The tips below are for Neon Skyline;
          the other maps mix the same pieces (ramps, decks, pads, gates, turrets) in their own layouts.
        </li>
        <li>
          Take the <b>ramps</b> up to the tall glass <b>skybridges</b>: they loop round both sides of the map and over the back
          of each base on a <b>rear bridge</b>, with a centre overlook in the middle. Go higher still: ramps from the <b>terraces</b> in front of each base, the <b>balconies</b> inside each
          bridge and the centre connectors (or the <b>sky launcher</b> pads) take you to the gold-edged third story: the
          sky spine, its crown and a wing with sky decks over each half. Every deck is a
          faster boost lane.
          You can only tag (and grab flags or power-ups) on the same floor you’re on.
        </li>
        <li>
          Map features: <b>jump pads</b> fling you onto the bridges, the overlook or far up-field (you can’t be tagged mid-air),{' '}
          <b>laser gates</b> seal side lanes on a timer (they flicker before switching on), and two hidden{' '}
          <b>warp portals</b> in the back corners lead to the far flank (not while carrying a flag).
        </li>
        <li>
          Every class has two abilities with cooldowns: Scout <b>Radar Pulse</b> + <b>Speed Burst</b>, Engineer{' '}
          <b>Barrier</b> + <b>Trap</b>, Guardian <b>Aegis</b> + <b>Force Field</b>, Shadow <b>Cloak</b> + <b>Phantom Step</b>{' '}
          (teleport and leave a hologram decoy).
        </li>
        <li>
          Each skybridge has a <b>pulse turret</b> seat in a nook off the side. Step up to it and press <b>MOUNT</b> (F) to sit down: push the joystick left or right to swing the guns (a small push for fine aim, a full push to swing fast) and{' '}
          <b>FIRE</b> to blast enemies on either floor. It overheats after 4 quick shots, and anyone on a turret can be tagged
          anywhere.
        </li>
        <li>Touch your own dropped flag to send it straight back to its spot (it also goes back by itself after 10s).</li>
        <li>
          Grab power-ups: <span style={{ color: '#ffd23f' }}>◆ speed</span>, <span style={{ color: '#4cc9f0' }}>◯ shield</span>,{' '}
          <span style={{ color: '#ff4fd8' }}>▲ recharge</span>.
        </li>
      </ol>
      <p className="muted">
        Phone: drag on the left half to move, drag on the right side to look around, buttons on the right. Desktop: click
        the game to look with the mouse, WASD to move, ←/→ to turn, Space = tag, E = ability, Q = trap, F = turret. The 🛰️
        button switches to an overhead view.
      </p>
    </details>
  );
}
