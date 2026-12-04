'use client';

// Swipe a 3D preview left / right to pick the next or previous item (Garage runners, laser guns).
// The preview follows your finger a little, the new item slides in from that side, and side arrows +
// page dots cover taps and desktops. A one-time hint shows until the first swipe.
import { useRef, useState } from 'react';

export default function Swiper<T extends string>({
  items,
  value,
  onChange,
  accent,
  label,
  noun,
  children,
}: {
  items: readonly T[];
  value: T;
  onChange: (v: T) => void;
  accent: (v: T) => string;
  label?: (v: T) => React.ReactNode;
  /** What's being picked, for the hint and arrow labels ("runner", "gun"). */
  noun: string;
  children: React.ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number; horiz: boolean | null } | null>(null);
  const key = `ff_swiped_${noun}`;
  const [hint, setHint] = useState(() => {
    try {
      return localStorage.getItem(key) !== '1';
    } catch {
      return true;
    }
  });
  const i = Math.max(0, items.indexOf(value));
  const step = (dir: 1 | -1) => {
    onChange(items[(i + dir + items.length) % items.length]);
    stage.current?.animate(
      [
        { transform: `translateX(${dir * 60}px)`, opacity: 0.2 },
        { transform: 'translateX(0)', opacity: 1 },
      ],
      { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
    if (hint) {
      setHint(false);
      try {
        localStorage.setItem(key, '1');
      } catch {
        /* private mode */
      }
    }
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    if (stage.current) stage.current.style.transform = '';
    const dx = e.clientX - d.x;
    if (d.horiz && Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
  };
  return (
    <div
      className="class-swiper"
      style={{ '--accent': accent(value) } as React.CSSProperties}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horiz: null };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (d.horiz === null && Math.hypot(dx, dy) > 8) d.horiz = Math.abs(dx) > Math.abs(dy);
        if (d.horiz && stage.current) stage.current.style.transform = `translateX(${dx * 0.35}px)`;
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {label && <div className="cs-name">{label(value)}</div>}
      <div ref={stage} className="cs-stage">
        {children}
      </div>
      <button type="button" className="cs-arrow l" aria-label={`Previous ${noun}`} onClick={() => step(-1)}>
        ‹
      </button>
      <button type="button" className="cs-arrow r" aria-label={`Next ${noun}`} onClick={() => step(1)}>
        ›
      </button>
      <div className="cs-dots" aria-hidden="true">
        {items.map((c) => (
          <span key={c} className={c === value ? 'on' : ''} style={{ '--c': accent(c) } as React.CSSProperties} />
        ))}
      </div>
      {hint && <div className="cs-hint">← Swipe to switch {noun} →</div>}
    </div>
  );
}
