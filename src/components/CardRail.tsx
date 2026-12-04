'use client';

// A slidable row of picker cards with everything that tells people there's more to see:
// arrow buttons, fading edges, one colour dot per card, a "N more — swipe" hint and a small
// nudge when it first appears. Used for guns, characters and maps.
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface RailItem<T extends string> {
  id: T;
  /** Name, used for the dot's label. */
  label: string;
  /** Card / dot colour (CSS colour). */
  color: string;
  /** Extra CSS custom properties for the card button. */
  vars?: Record<string, string>;
}

export default function CardRail<T extends string>({
  items,
  value,
  onChange,
  renderCard,
  cardClass,
  label,
  noun,
  colWidth = 118,
  disabled,
}: {
  items: RailItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Inside of the card button. */
  renderCard: (id: T, selected: boolean) => ReactNode;
  /** Class names for the card button (selected state included). */
  cardClass: (id: T, selected: boolean) => string;
  /** Accessible name of the whole row, e.g. "Laser guns". */
  label: string;
  /** Plural shown in the arrow labels ("guns", "maps"…). */
  noun: string;
  /** Narrowest a card may get (px) before the row scrolls. */
  colWidth?: number;
  disabled?: boolean;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [swiped, setSwiped] = useState(false);
  /** True while the opening nudge plays (its scrolling isn't the user swiping). */
  const nudging = useRef(false);

  const measure = () => {
    const el = rail.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    if (el.scrollLeft > 40 && !nudging.current) setSwiped(true);
    // which cards are (mostly) on screen
    const box = el.getBoundingClientRect();
    const vis: string[] = [];
    let laidOut = true;
    el.querySelectorAll<HTMLElement>('[data-card]').forEach((c) => {
      const r = c.getBoundingClientRect();
      if (r.width < 20) laidOut = false;
      const mid = (r.left + r.right) / 2;
      if (mid >= box.left && mid <= box.right) vis.push(c.dataset.card!);
    });
    if (!laidOut || box.width < 20) return; // not laid out yet: count nothing as seen
    setSeen((prev) => {
      const next = new Set(prev);
      vis.forEach((v) => next.add(v));
      return next.size === prev.size ? prev : next;
    });
  };
  const page = (dir: 1 | -1) => {
    const el = rail.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  const pick = (id: T) => {
    onChange(id);
    rail.current?.querySelector<HTMLElement>(`[data-card="${id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    measure();
    window.addEventListener('resize', measure);
    // cards change size as their art loads: keep the arrows and the "more" count honest
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
    ro?.observe(el);
    el.querySelectorAll('[data-card]').forEach((c) => ro?.observe(c));
    // start with the chosen card in view, then nudge the row so it reads as slidable
    const card = el.querySelector<HTMLElement>(`[data-card="${value}"]`);
    if (card && card.offsetLeft + card.offsetWidth > el.clientWidth) el.scrollLeft = card.offsetLeft - el.clientWidth / 2 + card.offsetWidth / 2;
    let t2: ReturnType<typeof setTimeout> | undefined;
    let t3: ReturnType<typeof setTimeout> | undefined;
    const t1 = setTimeout(() => {
      if (el.scrollWidth <= el.clientWidth + 4) return;
      const back = el.scrollLeft;
      const atEnd = back + el.clientWidth >= el.scrollWidth - 4;
      nudging.current = true;
      el.scrollTo({ left: back + (atEnd ? -70 : 70), behavior: 'smooth' });
      t2 = setTimeout(() => {
        el.scrollTo({ left: back, behavior: 'smooth' });
        t3 = setTimeout(() => (nudging.current = false), 700);
      }, 550);
    }, 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const hidden = items.filter((it) => !seen.has(it.id)).length;
  return (
    <div className="gs-railwrap" style={{ '--colw': `${colWidth}px` } as React.CSSProperties}>
      <div className={`gs-rail ${more.left ? 'more-l' : ''} ${more.right ? 'more-r' : ''}`}>
        {more.left && (
          <button type="button" className="gs-arrow left" aria-label={`Show previous ${noun}`} onClick={() => page(-1)}>
            ‹
          </button>
        )}
        <div className="gs-cards" role="radiogroup" aria-label={label} ref={rail} onScroll={measure}>
          {items.map((it) => {
            const on = it.id === value;
            return (
              <button
                key={it.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={it.label}
                data-card={it.id}
                className={cardClass(it.id, on)}
                style={{ '--c': it.color, ...it.vars } as React.CSSProperties}
                disabled={disabled}
                onClick={() => pick(it.id)}
              >
                {renderCard(it.id, on)}
              </button>
            );
          })}
        </div>
        {more.right && (
          <button type="button" className="gs-arrow right" aria-label={`Show more ${noun}`} onClick={() => page(1)}>
            ›
          </button>
        )}
      </div>
      <div className="gs-dots">
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            className={`gs-dot ${it.id === value ? 'on' : ''} ${seen.has(it.id) ? 'seen' : ''}`}
            style={{ '--c': it.color } as React.CSSProperties}
            aria-label={it.label}
            disabled={disabled}
            onClick={() => pick(it.id)}
          />
        ))}
        {more.right && !swiped && hidden > 0 && (
          <span className="gs-hint" aria-hidden="true">
            {hidden} more — swipe <span className="gs-hint-arrow">›</span>
          </span>
        )}
      </div>
    </div>
  );
}
