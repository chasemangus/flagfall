'use client';

// Class select as character cards, painted in the FLAGFALL art style: each card shows the
// character portrait with its name, a one-line description and both abilities over the art.
// Every card is a real radio button (tap, click or keyboard).

import type { ReactNode } from 'react';
import rexArt from '../assets/classes/rex.webp';
import skyArt from '../assets/classes/sky.webp';
import bootsArt from '../assets/classes/boots.webp';
import annaArt from '../assets/classes/anna.webp';
import momArt from '../assets/classes/mom.webp';
import dadArt from '../assets/classes/dad.webp';
import scoutArt from '../assets/classes/scout.webp';
import engineerArt from '../assets/classes/engineer.webp';
import guardianArt from '../assets/classes/guardian.webp';
import shadowArt from '../assets/classes/shadow.webp';
import vanguardArt from '../assets/classes/vanguard.webp';
import { CLASSES, CLASS_IDS } from '../game/constants';
import CardRail from './CardRail';
import type { ClassId, Team } from '../game/types';

const src = (a: unknown): string => (typeof a === 'string' ? a : (a as { src: string }).src);

/** Card colours, matched to the painted art. */
const THEME: Record<ClassId, { edge: string; glow: string; name: string; art: string }> = {
  rex: { edge: '#4fe36a', glow: 'rgba(79, 227, 106, 0.6)', name: '#9dff7a', art: src(rexArt) },
  sky: { edge: '#3fb6ff', glow: 'rgba(63, 182, 255, 0.6)', name: '#9fe2ff', art: src(skyArt) },
  boots: { edge: '#ffa83a', glow: 'rgba(255, 168, 58, 0.6)', name: '#ffd28a', art: src(bootsArt) },
  mom: { edge: '#2dd4bf', glow: 'rgba(45, 212, 191, 0.6)', name: '#99f6e4', art: src(momArt) },
  dad: { edge: '#818cf8', glow: 'rgba(129, 140, 248, 0.6)', name: '#c7d2fe', art: src(dadArt) },
  anna: { edge: '#ff5fa2', glow: 'rgba(255, 95, 162, 0.6)', name: '#ffb3d6', art: src(annaArt) },
  scout: { edge: '#ff5a1f', glow: 'rgba(255, 90, 31, 0.6)', name: '#ffd23f', art: src(scoutArt) },
  engineer: { edge: '#2f8cff', glow: 'rgba(47, 140, 255, 0.6)', name: '#4cc9f0', art: src(engineerArt) },
  guardian: { edge: '#33e06a', glow: 'rgba(51, 224, 106, 0.6)', name: '#5cff8a', art: src(guardianArt) },
  shadow: { edge: '#a64dff', glow: 'rgba(166, 77, 255, 0.6)', name: '#d38cff', art: src(shadowArt) },
  vanguard: { edge: '#ff8c42', glow: 'rgba(255, 140, 66, 0.6)', name: '#ffb070', art: src(vanguardArt) },
};

const Svg = ({ children, vb = '0 0 32 32' }: { children: ReactNode; vb?: string }) => (
  <svg viewBox={vb} aria-hidden="true" className="cc-svg">
    {children}
  </svg>
);

/** Class emblem shown next to the name. */
const EMBLEM: Record<ClassId, ReactNode> = {
  mom: (
    <Svg>
      <path d="M16 28S4 20.5 4 12a6 6 0 0 1 12-2 6 6 0 0 1 12 2c0 8.5-12 16-12 16z" fill="#0f5c54" stroke="#99f6e4" strokeWidth="1.5" />
      <path d="M11 13h10" stroke="#99f6e4" strokeWidth="1.4" strokeLinecap="round" />
    </Svg>
  ),
  dad: (
    <Svg>
      <path d="M5 12a11 8 0 0 1 22 0v2H5z" fill="#2e3270" stroke="#c7d2fe" strokeWidth="1.4" />
      <path d="M3 15h26" stroke="#c7d2fe" strokeWidth="2" strokeLinecap="round" />
      <path d="M10 21c2 3 10 3 12 0" fill="none" stroke="#c7d2fe" strokeWidth="1.6" strokeLinecap="round" />
    </Svg>
  ),
  anna: (
    <Svg>
      <rect x="9" y="3" width="14" height="26" rx="3" fill="#2a1424" stroke="#ffb3d6" strokeWidth="1.5" />
      <circle cx="16" cy="9" r="2.4" fill="#ffb3d6" />
      <path d="M16 15l1.4 3 3.3.4-2.4 2.2.7 3.2-3-1.7-3 1.7.7-3.2-2.4-2.2 3.3-.4z" fill="#fff" />
    </Svg>
  ),
  rex: (
    <Svg>
      <circle cx="16" cy="16" r="13" fill="#e8a23a" stroke="#9dff7a" strokeWidth="1.4" />
      <circle cx="16" cy="17" r="8" fill="#ffd27a" />
      <circle cx="13" cy="15" r="1.2" fill="#3a2410" />
      <circle cx="19" cy="15" r="1.2" fill="#3a2410" />
      <path d="M14 19.5h4l-2 2z" fill="#3a2410" />
    </Svg>
  ),
  sky: (
    <Svg>
      <path d="M3 17l11-3 10-8c1.5-.6 3 .6 2.2 2L19 18l-1 8-2.5-1-1.5-7-6 1.5-2.5 2.5-1.5-1z" fill="#cfefff" stroke="#3fb6ff" strokeWidth="1.3" strokeLinejoin="round" />
    </Svg>
  ),
  boots: (
    <Svg>
      <path d="M11 3h8v13l6 4c2 1 2 4 0 5H7v-6l4-3z" fill="#9a5a2a" stroke="#ffd28a" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M11 9h8M13 13l4 0" stroke="#ffd28a" strokeWidth="1.2" />
    </Svg>
  ),
  scout: (
    <Svg>
      <path d="M19 2 6 18h8l-3 12 15-18h-9l4-10z" fill="#ffd23f" stroke="#a35a00" strokeWidth="1.2" strokeLinejoin="round" />
    </Svg>
  ),
  engineer: (
    <Svg>
      <path d="M21.5 3.5a7 7 0 0 0-8.3 9.2L4 21.9 10.1 28l9.2-9.2a7 7 0 0 0 9.2-8.3l-4.4 4.4-4.2-1.2-1.2-4.2z" fill="#cfe6ff" stroke="#2f6bd0" strokeWidth="1.4" strokeLinejoin="round" />
    </Svg>
  ),
  guardian: (
    <Svg>
      <path d="M16 2 4 6.5v8.2C4 22 9.2 27.6 16 30c6.8-2.4 12-8 12-15.3V6.5z" fill="#1d6b3a" stroke="#5cff8a" strokeWidth="1.6" />
      <path d="m16 9 2 4.3 4.6.5-3.4 3.1 1 4.6L16 19.2l-4.2 2.3 1-4.6-3.4-3.1 4.6-.5z" fill="#d8ffe6" />
    </Svg>
  ),
  shadow: (
    <Svg>
      <path d="M2 16s5.4-8.5 14-8.5S30 16 30 16s-5.4 8.5-14 8.5S2 16 2 16z" fill="#2a1240" stroke="#d38cff" strokeWidth="1.6" />
      <circle cx="16" cy="16" r="5" fill="#d38cff" />
      <circle cx="16" cy="16" r="2" fill="#12061f" />
    </Svg>
  ),
  vanguard: (
    <Svg>
      <path d="M16 3 27 9v6c0 7-4.6 11.6-11 14-6.4-2.4-11-7-11-14V9z" fill="#3a2414" stroke="#ff8c42" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 12h12l-6 10z" fill="#ffb070" />
    </Svg>
  ),
};

/** Ability icons, in the order of CLASSES[cls].ability / ability2. */
const ABILITY_ICONS: Record<ClassId, [ReactNode, ReactNode]> = {
  mom: [
    <Svg key="grounded">
      <path d="M4 18h9l3-6 2 6h10" fill="none" stroke="#9fe8ff" strokeWidth="1.6" />
      <path d="M16 4v24M6 9l20 14M26 9 6 23" stroke="#d8f6ff" strokeWidth="1.4" strokeLinecap="round" />
    </Svg>,
    <Svg key="callhome">
      <path d="M4 15 16 5l12 10v13H19v-8h-6v8H4z" fill="#0f5c54" stroke="#99f6e4" strokeWidth="1.5" strokeLinejoin="round" />
    </Svg>,
  ],
  dad: [
    <Svg key="dadjoke">
      <path d="M4 6h24v15H14l-6 5v-5H4z" fill="#2e3270" stroke="#c7d2fe" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="11" cy="13.5" r="1.6" fill="#c7d2fe" />
      <circle cx="16" cy="13.5" r="1.6" fill="#c7d2fe" />
      <circle cx="21" cy="13.5" r="1.6" fill="#c7d2fe" />
    </Svg>,
    <Svg key="bearhug">
      <circle cx="16" cy="8" r="4" fill="#c7d2fe" />
      <path d="M4 16c4-3 8-3 12 0 4-3 8-3 12 0-2 7-6 11-12 12-6-1-10-5-12-12z" fill="#818cf8" stroke="#c7d2fe" strokeWidth="1.2" />
    </Svg>,
  ],
  anna: [
    <Svg key="flash">
      <rect x="4" y="9" width="24" height="17" rx="3" fill="#ffb3d6" stroke="#7a1f4c" strokeWidth="1.2" />
      <circle cx="16" cy="17.5" r="5" fill="#fff" stroke="#7a1f4c" strokeWidth="1.2" />
      <path d="M11 9l2-3h6l2 3" fill="#ffb3d6" stroke="#7a1f4c" strokeWidth="1.2" />
      <path d="M25 4l1 2.5L28.5 7 26 8l-1 2.5L24 8l-2.5-1L24 6z" fill="#fff" />
    </Svg>,
    <Svg key="shimmer">
      <path d="M16 3l2.2 6.8L25 12l-6.8 2.2L16 21l-2.2-6.8L7 12l6.8-2.2z" fill="#ffb3d6" opacity="0.9" />
      <path d="M24 19l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM7 21l.8 2.2L10 24l-2.2.8L7 27l-.8-2.2L4 24l2.2-.8z" fill="#fff" opacity="0.8" />
    </Svg>,
  ],
  rex: [
    <Svg key="roar">
      <path d="M4 16c0-5 3-9 8-9 2 0 4 1 5 2l3-1-1 4c1 3-1 7-5 7H9l-2 2v-3c-2-1-3-1-3-2z" fill="#9dff7a" stroke="#1d6b2a" strokeWidth="1.2" />
      <path d="M21 10a8 8 0 0 1 0 12M25 7a12 12 0 0 1 0 18" fill="none" stroke="#9dff7a" strokeWidth="1.6" strokeLinecap="round" />
    </Svg>,
    <Svg key="buddy">
      <circle cx="11" cy="9" r="4" fill="#9dff7a" />
      <path d="M4 28c0-6 3-10 7-10s7 4 7 10z" fill="#9dff7a" />
      <circle cx="22" cy="9" r="4" fill="none" stroke="#9dff7a" strokeWidth="1.4" strokeDasharray="2 2" />
      <path d="M17 19c1-1 3-1 5-1 4 0 7 4 7 10h-9" fill="none" stroke="#9dff7a" strokeWidth="1.4" strokeDasharray="2 2" />
    </Svg>,
  ],
  sky: [
    <Svg key="glide">
      <path d="M3 17l11-3 10-8c1.5-.6 3 .6 2.2 2L19 18l-1 8-2.5-1-1.5-7-6 1.5-2.5 2.5-1.5-1z" fill="#cfefff" stroke="#1d6fa8" strokeWidth="1.2" strokeLinejoin="round" />
    </Svg>,
    <Svg key="tailwind">
      <path d="M3 10h15a4 4 0 1 0-4-4M3 16h21a4 4 0 1 1-4 4M3 22h10" fill="none" stroke="#9fe2ff" strokeWidth="2" strokeLinecap="round" />
    </Svg>,
  ],
  boots: [
    <Svg key="lasso">
      <ellipse cx="18" cy="10" rx="10" ry="5" fill="none" stroke="#ffcf5a" strokeWidth="2" />
      <path d="M11 14c-3 3-4 8-2 13" fill="none" stroke="#ffcf5a" strokeWidth="2" strokeLinecap="round" />
    </Svg>,
    <Svg key="stampede">
      <path d="M9 4h7v12l6 4c2 1 2 4 0 5H5v-6l4-3z" fill="#c07a3a" stroke="#ffd28a" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M24 8h5M25 13h4M2 29h28" stroke="#ffd28a" strokeWidth="1.5" strokeLinecap="round" />
    </Svg>,
  ],
  scout: [
    <Svg key="radar">
      <circle cx="16" cy="16" r="13" fill="none" stroke="#4cc9f0" strokeWidth="1.6" />
      <circle cx="16" cy="16" r="8" fill="none" stroke="#4cc9f0" strokeWidth="1.3" opacity="0.8" />
      <circle cx="16" cy="16" r="3" fill="#4cc9f0" />
      <path d="M16 16 26 7" stroke="#bff3ff" strokeWidth="1.8" strokeLinecap="round" />
    </Svg>,
    <Svg key="burst">
      <path d="M19 2 6 18h8l-3 12 15-18h-9l4-10z" fill="#ffd23f" stroke="#a35a00" strokeWidth="1.2" strokeLinejoin="round" />
    </Svg>,
  ],
  engineer: [
    <Svg key="barrier">
      <rect x="3" y="9" width="7" height="19" rx="1" fill="#2f8cff" stroke="#bfe0ff" strokeWidth="1.2" />
      <rect x="12.5" y="5" width="7" height="23" rx="1" fill="#4ea6ff" stroke="#bfe0ff" strokeWidth="1.2" />
      <rect x="22" y="9" width="7" height="19" rx="1" fill="#2f8cff" stroke="#bfe0ff" strokeWidth="1.2" />
    </Svg>,
    <Svg key="trap">
      <ellipse cx="16" cy="19" rx="13" ry="6" fill="#3a3f55" stroke="#9aa6c8" strokeWidth="1.2" />
      <ellipse cx="16" cy="16" rx="13" ry="6" fill="#5a6280" stroke="#c9d2ec" strokeWidth="1.2" />
      <ellipse cx="16" cy="16" rx="5" ry="2.4" fill="#6ef3ff" />
    </Svg>,
  ],
  guardian: [
    <Svg key="aegis">
      <path d="M16 3 5 7v7.5C5 21.3 9.8 26.5 16 29c6.2-2.5 11-7.7 11-14.5V7z" fill="#1e4f9a" stroke="#9fd0ff" strokeWidth="1.6" />
      <path d="m16 10 1.8 3.8 4.2.5-3.1 2.8.9 4.1-3.8-2.1-3.8 2.1.9-4.1-3.1-2.8 4.2-.5z" fill="#e6f3ff" />
    </Svg>,
    <Svg key="field">
      <path d="M16 3 28 9.5v13L16 29 4 22.5v-13z" fill="rgba(76,201,240,0.25)" stroke="#6ef3ff" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M4 9.5 16 16l12-6.5M16 16v13" fill="none" stroke="#6ef3ff" strokeWidth="1.2" opacity="0.8" />
    </Svg>,
  ],
  shadow: [
    <Svg key="cloak">
      <path d="M16 3c-4 0-6.5 3.2-6.5 7 0 2-1 3-3 5 3 .6 4.2 2.5 3.5 6l-3 7h18l-3-7c-.7-3.5.5-5.4 3.5-6-2-2-3-3-3-5 0-3.8-2.5-7-6.5-7z" fill="#c78cff" opacity="0.9" />
      <path d="M12.5 11.5h7" stroke="#2a1240" strokeWidth="2" strokeLinecap="round" />
    </Svg>,
    <Svg key="phantom">
      <circle cx="16" cy="7" r="4" fill="#e3c4ff" />
      <path d="M10 13h12l-2 7 3 9h-4l-3-6-3 6H9l3-9z" fill="#e3c4ff" />
      <path d="M7 13h4l-2 7 2 9H7l-1.5-9z" fill="#c78cff" opacity="0.5" />
    </Svg>,
  ],
  vanguard: [
    <Svg key="slam">
      <ellipse cx="16" cy="25" rx="14" ry="4" fill="none" stroke="#ff8c42" strokeWidth="1.5" />
      <ellipse cx="16" cy="25" rx="8" ry="2.2" fill="none" stroke="#ffb070" strokeWidth="1.3" />
      <path d="M12 4h8v8l3 3v5h-14v-5l3-3z" fill="#ffcf9a" stroke="#a34a10" strokeWidth="1.2" strokeLinejoin="round" />
    </Svg>,
    <Svg key="leap">
      <path d="M4 26C8 12 18 6 28 6" fill="none" stroke="#ffb070" strokeWidth="1.8" strokeDasharray="3 2.5" strokeLinecap="round" />
      <path d="m23 3 6 3-4 5" fill="none" stroke="#ff8c42" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 22l2 6 2-6" fill="#ff8c42" />
    </Svg>,
  ],
};

export default function ClassPicker({
  value,
  onChange,
  disabled,
}: {
  value: ClassId;
  onChange: (c: ClassId) => void;
  disabled?: boolean;
  /** Kept for callers; the painted cards don't change with team or skin. */
  team?: Team;
  skins?: Partial<Record<ClassId, string>>;
}) {
  return (
    <>
      <CardRail
        items={CLASS_IDS.map((id) => ({
          id,
          label: `${CLASSES[id].name}: ${CLASSES[id].tagline}`,
          color: THEME[id].edge,
          vars: { '--edge': THEME[id].edge, '--glow': THEME[id].glow, '--name': THEME[id].name },
        }))}
        value={value}
        onChange={onChange}
        label="Choose your class"
        noun="characters"
        colWidth={150}
        disabled={disabled}
        cardClass={(_, on) => `ccard ${on ? 'on' : ''}`}
        renderCard={(id, on) => {
          const c = CLASSES[id];
          const abs = [c.ability, c.ability2].filter(Boolean) as { name: string; cooldown: number }[];
          return (
            <span className="cc-frame">
              <img className="cc-art" src={THEME[id].art} alt="" draggable={false} />
              <span className="cc-head">
                <span className="cc-emblem">{EMBLEM[id]}</span>
                <span className="cc-name">{c.name}</span>
              </span>
              <span className="cc-desc">{c.tagline}</span>
              <span className="cc-abs">
                {abs.map((a, i) => (
                  <span key={a.name} className="cc-ab">
                    <span className="cc-ab-icon">{ABILITY_ICONS[id][i]}</span>
                    <span className="cc-ab-text">
                      <b>{a.name}</b>
                      <i>{a.cooldown}s</i>
                    </span>
                  </span>
                ))}
              </span>
              {on && (
                <span className="cc-check" aria-hidden="true">
                  ✓
                </span>
              )}
            </span>
          );
        }}
      />
      <ClassSummary id={value} />
    </>
  );
}

/** The chosen character spelled out: what they're good at and exactly what each ability does. */
export function ClassSummary({ id }: { id: ClassId }) {
  const c = CLASSES[id];
  const abs = [c.ability, c.ability2].filter(Boolean) as { name: string; cooldown: number; desc: string }[];
  return (
    <div className="gs-mini cs-mini" style={{ '--gun': THEME[id].edge } as React.CSSProperties}>
      <div className="gs-mini-head">
        <b>
          <span className="cs-emblem">{EMBLEM[id]}</span>
          {c.name}
        </b>
        <span className="small">{c.tagline}</span>
      </div>
      <div className="cs-abs">
        {abs.map((a, i) => (
          <div key={a.name} className="cs-ab">
            <span className="cc-ab-icon">{ABILITY_ICONS[id][i]}</span>
            <span>
              <b>{a.name}</b> <span className="muted small">· {a.cooldown}s cooldown</span>
              <span className="small cs-ab-desc">{a.desc}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
