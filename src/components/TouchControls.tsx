'use client';

import { AUTO_FIRE_MS } from '../client/input';
import { useEffect, useRef, useState } from 'react';
import type { Action } from '../client/driver';
import Icon from './icons';

export interface ButtonState {
  label: string;
  icon?: string;
  sub?: string;
  ready: number; // 0..1 cooldown progress (1 = ready)
  secs?: number; // seconds left on the cooldown
  disabled?: boolean;
  /** A target is in reach: pulse to say "tap now". */
  hot?: boolean;
}

interface Props {
  onMove: (mx: number, mz: number) => void;
  onAction: (a: Action) => void;
  tag: ButtonState;
  ability?: ButtonState;
  ability2?: ButtonState;
  /** Contextual: mount / leave a turret. */
  use?: ButtonState;
  showStick: boolean;
  /** Drag on the right side to turn the camera (pixels). */
  onLook?: (dx: number, dy: number) => void;
}

const RADIUS = 58;
const DEAD = 0.12;

export function buzz(ms = 12) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

export default function TouchControls({ onMove, onAction, tag, ability, ability2, use, showStick, onLook }: Props) {
  const pointer = useRef<number | null>(null);
  const base = useRef({ x: 0, y: 0 });
  const zoneRect = useRef<DOMRect | null>(null);
  const lookPointer = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });
  /** While a look-drag is held near the left/right screen edge, keep turning (you can't drag past the edge). */
  const edgeRaf = useRef(0);
  const stopEdge = () => {
    cancelAnimationFrame(edgeRaf.current);
    edgeRaf.current = 0;
  };
  useEffect(() => stopEdge, []);
  const [stick, setStick] = useState<{ bx: number; by: number; dx: number; dy: number } | null>(null);

  useEffect(() => () => onMove(0, 0), [onMove]);

  const end = (e: React.PointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    setStick(null);
    onMove(0, 0);
  };

  const press = (a: Action) => {
    buzz(10);
    onAction(a);
  };

  return (
    <>
      {showStick && (
        <div
          className="stick-zone"
          onPointerDown={(e) => {
            if (pointer.current !== null) return;
            e.preventDefault();
            pointer.current = e.pointerId;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            zoneRect.current = (e.currentTarget as HTMLElement).getBoundingClientRect();
            base.current = { x: e.clientX, y: e.clientY };
            const r = zoneRect.current;
            setStick({ bx: e.clientX - r.left, by: e.clientY - r.top, dx: 0, dy: 0 });
          }}
          onPointerMove={(e) => {
            if (pointer.current !== e.pointerId || !zoneRect.current) return;
            let dx = e.clientX - base.current.x;
            let dy = e.clientY - base.current.y;
            let d = Math.hypot(dx, dy);
            // Drag far and the base follows your thumb, so you never run out of stick.
            if (d > RADIUS * 1.35) {
              const k = (d - RADIUS) / d;
              base.current.x += dx * k;
              base.current.y += dy * k;
              dx = e.clientX - base.current.x;
              dy = e.clientY - base.current.y;
              d = Math.hypot(dx, dy);
            }
            if (d > RADIUS) {
              dx = (dx / d) * RADIUS;
              dy = (dy / d) * RADIUS;
              d = RADIUS;
            }
            const m = d / RADIUS;
            const out = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD);
            onMove(d > 0 ? (dx / d) * out : 0, d > 0 ? (dy / d) * out : 0);
            const r = zoneRect.current;
            setStick({ bx: base.current.x - r.left, by: base.current.y - r.top, dx, dy });
          }}
          onPointerUp={end}
          onPointerCancel={end}
        >
          {stick ? (
            <div className="stick-base" style={{ left: stick.bx, top: stick.by }}>
              <div className="stick-knob" style={{ transform: `translate(${stick.dx}px, ${stick.dy}px)` }} />
            </div>
          ) : (
            <div className="stick-rest">
              <div className="stick-rest-knob" />
            </div>
          )}
        </div>
      )}
      {showStick && onLook && (
        <div
          className="look-zone"
          onPointerDown={(e) => {
            if (lookPointer.current !== null) return;
            e.preventDefault();
            lookPointer.current = e.pointerId;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            lookLast.current = { x: e.clientX, y: e.clientY };
            stopEdge();
            let prevT = performance.now();
            const tick = (t: number) => {
              edgeRaf.current = requestAnimationFrame(tick);
              const dt = Math.min(0.05, (t - prevT) / 1000);
              prevT = t;
              if (lookPointer.current === null || !onLook) return;
              const w = window.innerWidth;
              const edge = Math.max(40, w * 0.1);
              const x = lookLast.current.x;
              // deeper into the edge band = faster turn (up to ~2.2 rad/s, about 125°/s)
              const push = x > w - edge ? (x - (w - edge)) / edge : x < edge ? -(edge - x) / edge : 0;
              if (push) onLook(Math.max(-1, Math.min(1, push)) * 260 * dt, 0);
            };
            edgeRaf.current = requestAnimationFrame(tick);
          }}
          onPointerMove={(e) => {
            if (lookPointer.current !== e.pointerId) return;
            onLook(e.clientX - lookLast.current.x, e.clientY - lookLast.current.y);
            lookLast.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            if (lookPointer.current === e.pointerId) {
              lookPointer.current = null;
              stopEdge();
            }
          }}
          onPointerCancel={(e) => {
            if (lookPointer.current === e.pointerId) {
              lookPointer.current = null;
              stopEdge();
            }
          }}
        />
      )}
      <div className="action-pad">
        {ability2 && <ActionButton cls="btn-ab2" state={ability2} onPress={() => press('ability2')} />}
        {ability && <ActionButton cls="btn-ab" state={ability} onPress={() => press('ability')} />}
        {use && <ActionButton cls="btn-use" state={use} onPress={() => press('use')} />}
        <ActionButton cls="btn-tag" state={tag} onPress={() => press('tag')} big autoRepeat />
      </div>
    </>
  );
}

function ActionButton({
  cls,
  state,
  onPress,
  big,
  autoRepeat,
}: {
  cls: string;
  state: ButtonState;
  onPress: () => void;
  big?: boolean;
  /** Hold to keep pressing (the blaster). */
  autoRepeat?: boolean;
}) {
  const [fired, setFired] = useState(false);
  const repeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const pressFn = useRef(onPress);
  pressFn.current = onPress;
  const stopRepeat = () => {
    clearInterval(repeat.current);
    repeat.current = undefined;
  };
  useEffect(() => stopRepeat, []);
  const prev = useRef(state.ready);
  useEffect(() => {
    // Flash when an ability goes from ready to cooling down (= it just activated).
    if (prev.current >= 1 && state.ready < 0.5) {
      setFired(true);
      const t = setTimeout(() => setFired(false), 450);
      prev.current = state.ready;
      return () => clearTimeout(t);
    }
    prev.current = state.ready;
  }, [state.ready]);
  const cooling = state.ready < 1;
  const R = 46;
  const C = 2 * Math.PI * R;
  return (
    <button
      type="button"
      className={`action-btn ${cls} ${!cooling && !state.disabled ? 'is-ready' : ''} ${cooling ? 'is-cooling' : ''} ${
        state.disabled ? 'is-disabled' : ''
      } ${fired ? 'fired' : ''} ${state.hot && !state.disabled ? 'is-hot' : ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        onPress();
        if (autoRepeat) {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          stopRepeat();
          repeat.current = setInterval(() => pressFn.current(), AUTO_FIRE_MS);
        }
      }}
      onPointerUp={stopRepeat}
      onPointerCancel={stopRepeat}
      onLostPointerCapture={stopRepeat}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={state.label}
    >
      <svg className="cd-ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={R} className="cd-track" />
        <circle
          cx="50"
          cy="50"
          r={R}
          className="cd-fill"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - Math.max(0, Math.min(1, state.ready)))}
        />
      </svg>
      <span className="action-icon">
        {cooling && state.secs !== undefined && state.secs > 0.05 ? (
          <span className="cd-secs">{state.secs >= 1 ? Math.ceil(state.secs) : state.secs.toFixed(1)}</span>
        ) : (
          <Icon name={state.icon ?? 'tag'} size={big ? 34 : 24} />
        )}
      </span>
      <span className="action-label">{state.label}</span>
      {state.sub && <span className="action-sub">{state.sub}</span>}
    </button>
  );
}
