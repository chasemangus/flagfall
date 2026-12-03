// Run: npx tsx tests/camera.test.ts  (camera-relative controls)
import assert from 'node:assert/strict';
import { AUTO_FOLLOW_MAX, CameraRig, headingOf } from '../src/client/camera';

const close = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
let n = 0;
const test = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
console.log('FLAGFALL camera tests');

test('red starts looking toward the blue base (+x); forward input runs that way', () => {
  const r = new CameraRig('red');
  const m = r.toWorld(0, -1);
  close(m.mx, 1, 'mx');
  close(m.mz, 0, 'mz');
});

test('blue starts looking toward the red base (-x)', () => {
  const m = new CameraRig('blue').toWorld(0, -1);
  close(m.mx, -1, 'mx');
});

test('strafe right is to the camera’s right (red: +x forward means right is +z)', () => {
  const m = new CameraRig('red').toWorld(1, 0);
  close(m.mx, 0, 'mx');
  close(m.mz, 1, 'mz');
});

test('overhead mode matches the original screen mapping (up = -z, right = +x)', () => {
  const r = new CameraRig('red');
  r.mode = 'overhead';
  const up = r.toWorld(0, -1);
  close(up.mx, 0, 'up.mx');
  close(up.mz, -1, 'up.mz');
  const right = r.toWorld(1, 0);
  close(right.mx, 1, 'right.mx');
  close(right.mz, 0, 'right.mz');
});

test('overhead view can be turned and tilted, and the stick follows the turned view', () => {
  const r = new CameraRig('red');
  r.mode = 'overhead';
  const chaseYaw = r.yaw;
  // drag sideways a quarter turn (pixels / sensitivity)
  r.look(-(Math.PI / 2) / 0.006, 0, 0);
  close(r.effectiveYaw(), -Math.PI / 2, 'turned 90°');
  assert.equal(r.yaw, chaseYaw, 'the behind-the-player view keeps its own heading');
  const up = r.toWorld(0, -1);
  const f = r.forward();
  close(up.mx, f.x, 'stick up = screen up (x)');
  close(up.mz, f.z, 'stick up = screen up (z)');
  // arrow-key turning works here too
  r.turn(0.5, 0);
  close(r.effectiveYaw(), -Math.PI / 2 + 0.5, 'turn keys');
  // tilt stays within a sensible range
  r.look(0, 10000, 0);
  assert.ok(r.overPitch <= 1.45 + 1e-9);
  r.look(0, -10000, 0);
  assert.ok(r.overPitch >= 0.75 - 1e-9);
  // switching back restores the chase view's heading
  r.mode = 'chase';
  close(r.effectiveYaw(), chaseYaw, 'chase heading kept');
});

test('dragging right turns the view right: new forward = old right', () => {
  const r = new CameraRig('red');
  const oldRight = r.toWorld(1, 0);
  r.look(Math.PI / 2 / 0.006, 0, 0);
  const f = r.toWorld(0, -1);
  close(f.mx, oldRight.mx, 'mx');
  close(f.mz, oldRight.mz, 'mz');
});

test('follow eases toward a heading by the shortest way round', () => {
  const r = new CameraRig('red');
  r.yaw = Math.PI - 0.1;
  r.follow(-Math.PI + 0.1, 10, 1);
  close(r.yaw, -Math.PI + 0.1, 'wrapped');
  r.follow(headingOf(0, 1), 0.5, 1); // toward +z, limited step
  assert.ok(Math.abs(r.yaw) > 2, 'rate limited');
});

test('input stays unit length after rotation', () => {
  const r = new CameraRig('blue');
  r.yaw = 0.7;
  const m = r.toWorld(Math.SQRT1_2, -Math.SQRT1_2);
  close(Math.hypot(m.mx, m.mz), 1, 'length');
});

/** Hold a stick for `secs` with the touch auto-follow running every frame (60 fps), like GameScreen does. */
function hold(sx: number, sy: number, secs: number, startMs = 10000) {
  const r = new CameraRig('red');
  const y0 = r.yaw;
  let path = 0; // how far the runner's heading turned
  let lastHeading = headingOf(r.toWorld(sx, sy).mx, r.toWorld(sx, sy).mz);
  for (let f = 0; f < secs * 60; f++) {
    r.autoFollow(sx, sy, 1 / 60, startMs + (f * 1000) / 60);
    const m = r.toWorld(sx, sy);
    const h = headingOf(m.mx, m.mz);
    let d = h - lastHeading;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    path += d;
    lastHeading = h;
  }
  return { r, turned: Math.abs(r.yaw - y0), heading: Math.abs(path) };
}

test('running "straight" with the thumb a little off-centre keeps going straight (no drift)', () => {
  for (const sx of [0.05, 0.12, 0.2, 0.3, -0.12, -0.3]) {
    const { heading } = hold(sx, -1, 4);
    assert.ok(heading < 1e-9, `stick x=${sx}: runner turned ${heading.toFixed(3)} rad over 4 s`);
  }
});

test('a deliberate diagonal swings the view slowly the same way, never a fast spin', () => {
  const right = hold(0.75, -0.66, 2);
  const rate = right.turned / 2;
  assert.ok(rate > 0.2 && rate <= AUTO_FOLLOW_MAX + 1e-9, `diagonal swing ${rate.toFixed(2)} rad/s`);
  // stick right -> runner's path bends right: for red (+x forward) that means toward +z
  const m = right.r.toWorld(0, -1);
  assert.ok(m.mz > 0, 'view swung to the right');
});

test('no auto-follow while pulling back, strafing, or right after turning the camera by hand', () => {
  assert.equal(hold(0.8, 0.6, 2).turned, 0, 'pulling back');
  assert.equal(hold(1, 0, 2).turned, 0, 'pure strafe');
  const r = new CameraRig('red');
  r.look(40, 0, 1000);
  const y = r.yaw;
  for (let f = 0; f < 60; f++) r.autoFollow(0.9, -0.5, 1 / 60, 1000 + (f * 1000) / 60); // within 1.2 s of the drag
  assert.equal(r.yaw, y, 'manual look wins');
});

console.log(`\n${n} tests passed`);
