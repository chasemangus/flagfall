"use client";

// Game mode cards: Capture the Flag, King of the Hill, Zombie Survival.
import type { GameMode } from "../game/types";
import CardRail from "./CardRail";
import ctfArt from "../assets/modes/ctf.webp";
import kothArt from "../assets/modes/koth.webp";
import zombiesArt from "../assets/modes/zombies.webp";

const src = (a: unknown): string =>
  typeof a === "string" ? a : (a as { src: string }).src;
/** Painted key art for each mode's card. */
const MODE_ART: Record<GameMode, string> = {
  ctf: src(ctfArt),
  koth: src(kothArt),
  zombies: src(zombiesArt),
};

export const MODES: Record<
  GameMode,
  { name: string; short: string; how: string; color: string; icon: string }
> = {
  ctf: {
    name: "Capture the Flag",
    short: "Team vs team",
    how: "Steal the enemy flag and run it home. First to the capture limit wins.",
    color: "#ff3b5c",
    icon: "🚩",
  },
  koth: {
    name: "King of the Hill",
    short: "Team vs team",
    how: "Hold the glowing hill alone to score a point a second. It moves every minute. Shoot anyone, anywhere: no bump tags, fastest trigger wins.",
    color: "#ffc83d",
    icon: "👑",
  },
  zombies: {
    name: "Zombie Survival",
    short: "Co-op waves",
    how: "You and your squad against endless zombie waves. Runners from wave 3, brutes from wave 5. Last as long as you can.",
    color: "#5ee06a",
    icon: "🧟",
  },
};
export const MODE_IDS = Object.keys(MODES) as GameMode[];

export default function ModePicker({
  value,
  onChange,
  disabled,
}: {
  value: GameMode;
  onChange: (m: GameMode) => void;
  disabled?: boolean;
}) {
  const m = MODES[value];
  return (
    <>
      <CardRail
        items={MODE_IDS.map((id) => ({
          id,
          label: MODES[id].name,
          color: MODES[id].color,
        }))}
        value={value}
        onChange={onChange}
        label="Game mode"
        noun="modes"
        colWidth={148}
        disabled={disabled}
        cardClass={(_, on) => `mode-poster ${on ? "sel" : ""}`}
        renderCard={(id, on) => (
          <>
            <img
              src={MODE_ART[id]}
              alt=""
              className="mp-art"
              draggable={false}
            />
            <span className="mp-shade" aria-hidden="true" />
            {on && (
              <span className="mp-check" aria-hidden="true">
                ✓
              </span>
            )}
            <span className="mp-text">
              <b>{MODES[id].name}</b>
              <span className="mp-sub">{MODES[id].short}</span>
            </span>
          </>
        )}
      />
      <p
        className="mode-how small"
        style={{ "--c": m.color } as React.CSSProperties}
      >
        <b>{m.name}:</b> {m.how}
      </p>
    </>
  );
}
