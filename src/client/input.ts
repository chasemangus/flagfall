'use client';

// Keyboard controls. Touch controls live in the TouchControls component and
// feed the same callbacks.

import type { Action } from './driver';

export interface ControlSink {
  /** Raw stick: x = right, z = back (screen down). Rotated by the camera elsewhere. */
  move(mx: number, mz: number): void;
  action(a: Action): void;
  /** Camera turn axis from the arrow keys: +1 = turn left, -1 = turn right. */
  turn?(axis: number): void;
  toggleScoreboard?(): void;
  toggleMute?(): void;
}

/** While FIRE is held, press it again this often (the game's cooldown decides the real rate). */
export const AUTO_FIRE_MS = 140;

export function attachKeyboard(sink: ControlSink) {
  const keys = new Set<string>();
  const update = () => {
    let x = 0;
    let z = 0;
    if (keys.has('KeyA')) x -= 1;
    if (keys.has('KeyD')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
    const l = Math.hypot(x, z) || 1;
    sink.move(x / l, z / l);
    sink.turn?.((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0));
  };
  const isTyping = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
  };
  let fireTimer: ReturnType<typeof setInterval> | undefined;
  const down = (e: KeyboardEvent) => {
    if (isTyping(e)) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'KeyJ') {
      sink.action('tag');
      // hold to keep firing
      clearInterval(fireTimer);
      fireTimer = setInterval(() => {
        if (keys.has('Space') || keys.has('KeyJ')) sink.action('tag');
        else clearInterval(fireTimer);
      }, AUTO_FIRE_MS);
    }
    else if (e.code === 'KeyE' || e.code === 'KeyK' || e.code === 'ShiftLeft') sink.action('ability');
    else if (e.code === 'KeyQ' || e.code === 'KeyL') sink.action('ability2');
    else if (e.code === 'KeyF' || e.code === 'Enter') sink.action('use');
    else if (e.code === 'Tab') sink.toggleScoreboard?.();
    else if (e.code === 'KeyM') sink.toggleMute?.();
    keys.add(e.code);
    update();
  };
  const up = (e: KeyboardEvent) => {
    keys.delete(e.code);
    update();
  };
  const blur = () => {
    clearInterval(fireTimer);
    keys.clear();
    update();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    clearInterval(fireTimer);
  };
}
