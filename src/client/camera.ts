// Camera rig shared by the renderer (where to put the camera) and the
// controls (turning stick/WASD input into world-space movement).
//
// yaw: the direction the camera looks, as an angle in the XZ plane where
// forward = (sin yaw, cos yaw). The simulation still receives world-space
// movement; this just rotates the player's input by the camera.

import type { Team } from '../game/types';

export type CamMode = 'chase' | 'overhead';

/** Sideways stick below this doesn't turn the view. */
export const AUTO_FOLLOW_DEADZONE = 0.35;
/** Fastest auto-follow swing (rad/s), at a full sideways push while running forward. */
export const AUTO_FOLLOW_MAX = 0.9;

const TAU = Math.PI * 2;
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

export class CameraRig {
  mode: CamMode = 'chase';
  yaw: number;
  pitch = 0.4; // radians above horizontal
  /** Overhead view: its own heading (starts north-up) and tilt, both draggable. */
  overYaw = Math.PI;
  overPitch = 0.99; // ~57° down onto the field
  private lastLookMs = -1e9;

  constructor(team: Team) {
    // Start looking toward the enemy base.
    this.yaw = team === 'red' ? Math.PI / 2 : -Math.PI / 2;
  }

  /** Heading of the current view (overhead starts "up the screen" toward -z). */
  effectiveYaw() {
    return this.mode === 'overhead' ? this.overYaw : this.yaw;
  }

  /** Pointer / touch drag in pixels: sideways turns the view, up/down tilts it (in either view). */
  look(dx: number, dy: number, nowMs: number, sensitivity = 0.006) {
    if (this.mode === 'overhead') {
      this.overYaw = wrapAngle(this.overYaw - dx * sensitivity);
      this.overPitch = Math.max(0.75, Math.min(1.45, this.overPitch + dy * sensitivity * 0.7));
    } else {
      this.yaw = wrapAngle(this.yaw - dx * sensitivity);
      // low (below ~0.25) aims the gun up, high (above ~0.7) aims it down
      this.pitch = Math.max(-0.25, Math.min(1.1, this.pitch + dy * sensitivity * 0.7));
    }
    this.lastLookMs = nowMs;
  }

  turn(radians: number, nowMs: number) {
    if (!radians) return;
    if (this.mode === 'overhead') this.overYaw = wrapAngle(this.overYaw + radians);
    else this.yaw = wrapAngle(this.yaw + radians);
    this.lastLookMs = nowMs;
  }

  lookedRecently(nowMs: number, ms = 1200) {
    return nowMs - this.lastLookMs < ms;
  }

  /** Ease the camera toward a heading (e.g. behind the runner, or along a turret barrel). */
  follow(targetYaw: number, ratePerSec: number, dt: number) {
    if (this.mode !== 'chase') return;
    const d = wrapAngle(targetYaw - this.yaw);
    const step = Math.sign(d) * Math.min(Math.abs(d), ratePerSec * dt);
    this.yaw = wrapAngle(this.yaw + step);
  }

  /**
   * Gentle auto-follow while running on a touch screen. The stick steers relative to the camera,
   * so following the runner's facing directly feeds back on itself (a stick held a few degrees
   * off-centre would spin the view). Instead, turn only by how far the stick is pushed sideways:
   * nothing inside the dead zone (so "straight" stays straight), a slow swing for a deliberate
   * diagonal, and never while pulling back or just after the player turned the camera.
   */
  autoFollow(sx: number, sy: number, dt: number, nowMs: number) {
    if (this.mode !== 'chase' || this.lookedRecently(nowMs)) return;
    if (sy > -0.3) return; // only while pushing forward
    const side = Math.abs(sx);
    if (side < AUTO_FOLLOW_DEADZONE) return;
    const k = Math.min(1, (side - AUTO_FOLLOW_DEADZONE) / (1 - AUTO_FOLLOW_DEADZONE));
    // turn the same way the stick points (stick right = view swings right = yaw decreases)
    this.yaw = wrapAngle(this.yaw - Math.sign(sx) * AUTO_FOLLOW_MAX * k * dt);
  }

  /** Stick/WASD input (sx: right +, sy: down/back +) -> world-space movement. */
  toWorld(sx: number, sy: number) {
    const y = this.effectiveYaw();
    const rx = -Math.cos(y);
    const rz = Math.sin(y);
    const fx = Math.sin(y);
    const fz = Math.cos(y);
    return { mx: rx * sx - fx * sy, mz: rz * sx - fz * sy };
  }

  forward() {
    const y = this.effectiveYaw();
    return { x: Math.sin(y), z: Math.cos(y) };
  }
}

export const headingOf = (x: number, z: number) => Math.atan2(x, z);
