'use client';

import type { ReactNode } from 'react';

/** A slider over a fixed list of choices (snaps to each stop), styled like the match-size slider. */
export default function StepSlider<T extends string | number>({
  label,
  stops,
  value,
  onChange,
  show,
  tick,
  speak,
  grad,
}: {
  label: string;
  stops: T[];
  value: T;
  onChange: (v: T) => void;
  show: (v: T) => ReactNode;
  tick: (v: T) => string;
  /** What a screen reader announces (defaults to the tick label). */
  speak?: (v: T) => string;
  grad?: string;
}) {
  const idx = Math.max(0, stops.indexOf(value));
  const last = stops.length - 1;
  const pct = last ? (idx / last) * 100 : 0;
  return (
    <div className="size-slider">
      <div className="size-head">
        <h3>{label}</h3>
        <span className="size-value">{show(stops[idx])}</span>
      </div>
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={idx}
        aria-label={label}
        aria-valuetext={(speak ?? tick)(stops[idx])}
        style={{ ['--p' as string]: `${pct}%`, ...(grad ? { ['--grad' as string]: grad } : {}) }}
        onChange={(e) => onChange(stops[Number(e.currentTarget.value)])}
      />
      <div className={`slide-ticks ${stops.some((v) => tick(v).length > 2) ? 'words' : ''}`} aria-hidden="true">
        {stops.map((v, i) => (
          <span key={String(v)} className={i === idx ? 'on' : ''} style={{ left: `calc(15px + (100% - 30px) * ${last ? i / last : 0})` }}>
            {tick(v)}
          </span>
        ))}
      </div>
    </div>
  );
}
