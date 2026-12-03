'use client';
// Main-menu artwork: the painted hero image (flag, logo, fortress, both teams), the vector
// backdrop that extends it to any screen size (fiery sky left, starry sky right, rocky ground),
// and the metallic menu icons.

import type { ReactNode } from 'react';
import heroArt from '../assets/menu-hero.webp';

/** The menu's hero artwork (Next gives an image object, the single-file build a data URL). */
export const HERO_SRC: string = typeof heroArt === 'string' ? heroArt : (heroArt as { src: string }).src;

/** Small deterministic random so the art is identical on server render and in the browser. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

const STARS = (() => {
  const r = rng(7);
  return Array.from({ length: 70 }, () => ({ x: 640 + r() * 560, y: r() * 520, s: 0.6 + r() * 1.8, o: 0.35 + r() * 0.65 }));
})();
const EMBERS = (() => {
  const r = rng(11);
  return Array.from({ length: 22 }, (_, i) => ({ x: 20 + r() * 480, y: 600 + r() * 600, s: 1.5 + r() * 2.5, d: 6 + r() * 7, delay: -(i * 0.7) }));
})();

export function MenuBackdrop() {
  return (
    <div className="menu-bg" aria-hidden="true">
      <img className="menu-bg-blur" src={HERO_SRC} alt="" />
      <svg viewBox="0 0 1200 1300" preserveAspectRatio="xMidYMin slice">
        <defs>
          {/* shared by the menu icons */}
          <linearGradient id="ff-metal" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.45" stopColor="#c9cfe6" />
            <stop offset="0.55" stopColor="#8d96b8" />
            <stop offset="1" stopColor="#dfe4f5" />
          </linearGradient>
        </defs>

        {STARS.map((s, i) => (
          <circle key={i} className={i % 5 === 0 ? 'twinkle' : undefined} cx={s.x} cy={s.y} r={s.s} fill="#fff" opacity={s.o} />
        ))}

        {EMBERS.map((e, i) => (
          <circle
            key={i}
            className="ember"
            cx={e.x}
            cy={e.y}
            r={e.s}
            fill="#ffb347"
            style={{ animationDuration: `${e.d}s`, animationDelay: `${e.delay}s` }}
          />
        ))}
      </svg>
    </div>
  );
}

const Metal = ({ children, vb = '0 0 48 48' }: { children: ReactNode; vb?: string }) => (
  <svg viewBox={vb} className="menu-icon" aria-hidden="true">
    <g fill="url(#ff-metal)" stroke="#2a2f4a" strokeWidth="1">
      {children}
    </g>
  </svg>
);

function gearPath() {
  const teeth = 9;
  let d = '';
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? 21 : 16.5;
    const a0 = (i / (teeth * 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    for (const a of [a0 + 0.06, a1 - 0.06]) d += `${d ? 'L' : 'M'}${(24 + Math.cos(a) * r).toFixed(2)},${(24 + Math.sin(a) * r).toFixed(2)} `;
  }
  return `${d}Z M31,24 A7,7 0 1 0 17,24 A7,7 0 1 0 31,24 Z`;
}
const GEAR = gearPath();

export const MenuIcons = {
  friends: (
    <Metal>
      <circle cx="17" cy="15" r="7" />
      <path d="M4,40 C4,29 10,24 17,24 C24,24 30,29 30,40 Z" />
      <circle cx="32" cy="15" r="7" />
      <path d="M22,40 C22,29 26,24 32,24 C40,24 45,29 45,40 Z" />
    </Metal>
  ),
  robot: (
    <Metal>
      <rect x="22.5" y="2" width="3" height="8" />
      <circle cx="24" cy="3" r="3" />
      <rect x="9" y="10" width="30" height="26" rx="6" />
      <rect x="3" y="17" width="6" height="12" rx="2" />
      <rect x="39" y="17" width="6" height="12" rx="2" />
      <rect x="14" y="38" width="20" height="8" rx="2" />
      <rect x="14" y="16" width="20" height="12" rx="3" fill="#0d1226" stroke="none" />
      <circle cx="19.5" cy="22" r="2.8" fill="#6ef3ff" stroke="none" />
      <circle cx="28.5" cy="22" r="2.8" fill="#6ef3ff" stroke="none" />
      <rect x="18" y="31" width="12" height="2.5" rx="1" fill="#0d1226" stroke="none" />
    </Metal>
  ),
  gear: (
    <Metal>
      <path d={GEAR} fillRule="evenodd" />
    </Metal>
  ),
  helmet: (
    <Metal>
      <path d="M6,30 C6,14 14,5 26,5 C37,5 44,13 44,26 L44,34 L34,34 L30,44 L14,44 C9,44 6,40 6,34 Z" />
      <path d="M24,15 L43,15 L43,29 L28,29 C25,29 23,26 23,23 L23,17 C23,16 23.5,15 24,15 Z" fill="#0d1226" stroke="none" />
      <path d="M27,18 L40,18" stroke="#6ef3ff" strokeWidth="1.5" opacity="0.7" />
    </Metal>
  ),
  stats: (
    <Metal>
      <rect x="7" y="26" width="8" height="14" />
      <rect x="20" y="16" width="8" height="24" />
      <rect x="33" y="6" width="8" height="34" />
      <rect x="4" y="42" width="40" height="3" />
    </Metal>
  ),
  trophy: (
    <Metal>
      <path d="M12,4 L36,4 L36,16 C36,25 31,30 24,30 C17,30 12,25 12,16 Z" />
      <path d="M12,8 L5,8 C5,17 8,21 13,22 L13,18 C10,17 9,14 9,12 L12,12 Z M36,8 L43,8 C43,17 40,21 35,22 L35,18 C38,17 39,14 39,12 L36,12 Z" />
      <rect x="21" y="30" width="6" height="7" />
      <rect x="14" y="37" width="20" height="4" rx="1" />
      <rect x="11" y="41" width="26" height="4" rx="1" />
    </Metal>
  ),
};
