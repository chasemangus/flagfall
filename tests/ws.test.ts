// Direct WebSocket link: a real hub on a real port, a real match, real sockets.
// Run: npm run test:ws

import assert from 'node:assert/strict';
import { MatchRunner } from '../server/match';
import { WsHub } from '../server/wsHub';
import { DT } from '../src/game/constants';
import type { GameView, PlayerSetup, Team } from '../src/game/types';

const setups: PlayerSetup[] = [
  { id: 'u-red', name: 'Red', team: 'red', cls: 'scout', skin: 'standard', effect: 'none', weapon: 'pulse' },
  { id: 'u-blue', name: 'Blue', team: 'blue', cls: 'guardian', skin: 'standard', effect: 'none', weapon: 'pulse' },
];
const CODE = 'ABCDE';
let passed = 0;
const ok = (name: string) => {
  passed++;
  console.log(`  ✓ ${name}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
let runner: MatchRunner;
const hub = new WsHub({
  port: 0,
  verify: async (t) => (t.startsWith('tok-') ? t.slice(4) : null),
  findMatch: (code) =>
    code === CODE && runner
      ? {
          teamOf: (id) => setups.find((s) => s.id === id)?.team,
          handleInput: (id, p) => void runner.handleInput(id, p),
        }
      : null,
});
runner = new MatchRunner(setups, { sendTeam: (team, view) => void hub.sendTeam(CODE, team, JSON.stringify(view)) }, () => undefined, {
  snapshotHz: 20,
  seed: 7,
});
const port = await hub.listen();
const url = `ws://127.0.0.1:${port}/play`;
const loop = setInterval(() => runner.tick(), DT * 1000);

interface Client {
  ws: WebSocket;
  msgs: { t: string; v?: GameView; reason?: string; team?: Team }[];
  closed: Promise<number>;
}
function dial(token: string, code = CODE): Promise<Client> {
  return new Promise((done, fail) => {
    const ws = new WebSocket(url);
    const c: Client = { ws, msgs: [], closed: new Promise((r) => ws.addEventListener('close', (e) => r(e.code))) };
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ t: 'hello', code, token }));
      done(c);
    });
    ws.addEventListener('message', (e) => c.msgs.push(JSON.parse(String(e.data))));
    ws.addEventListener('error', () => fail(new Error('socket error')));
  });
}

try {
  // 1. a person joins and gets a stream of their team's snapshots
  const red = await dial('tok-u-red');
  const blue = await dial('tok-u-blue');
  await sleep(1200);
  assert.equal(red.msgs[0]?.t, 'ok');
  assert.equal(red.msgs[0]?.team, 'red');
  const redSnaps = red.msgs.filter((m) => m.t === 's');
  assert.ok(redSnaps.length >= 15, `about 20 snapshots a second (got ${redSnaps.length} in ~1s)`);
  ok('a player joins with their token and receives ~20 snapshots/s');

  // 2. team isolation: each socket only ever gets its own team's view
  assert.ok(redSnaps.every((m) => m.v!.viewer === 'red'));
  assert.ok(blue.msgs.filter((m) => m.t === 's').every((m) => m.v!.viewer === 'blue'));
  ok("each team only receives its own team's view");

  // 3. inputs over the link move the player on the server (wait out the countdown first)
  while (runner.state.phase !== 'playing') await sleep(100);
  const start = { ...runner.state.players['u-red'] };
  for (let i = 1; i <= 20; i++) {
    red.ws.send(JSON.stringify({ t: 'i', p: { mx: 0, mz: 1, tagN: 0, abN: 0, ab2N: 0, seq: i } }));
    await sleep(50);
  }
  const moved = Math.hypot(runner.state.players['u-red'].x - start.x, runner.state.players['u-red'].z - start.z);
  assert.ok(moved > 2, `player moved ${moved.toFixed(2)} m`);
  ok('inputs sent over the link drive the player on the server');

  // 4. impersonation: a socket can't drive someone else by putting their id in the payload
  const blueBefore = { ...runner.state.players['u-blue'] };
  for (let i = 1; i <= 10; i++) {
    red.ws.send(JSON.stringify({ t: 'i', id: 'u-blue', p: { mx: 1, mz: 0, tagN: 0, abN: 0, ab2N: 0, seq: 100 + i } }));
    await sleep(30);
  }
  assert.ok(Math.hypot(runner.state.players['u-blue'].x - blueBefore.x, runner.state.players['u-blue'].z - blueBefore.z) < 0.5);
  ok("a socket can only drive its own player");

  // 5. a bad token is refused; so is someone who isn't in this match
  const forged = await dial('not-a-token');
  assert.equal(await forged.closed, 4003);
  assert.equal(forged.msgs[0]?.reason, 'auth');
  const stranger = await dial('tok-u-stranger');
  assert.equal(await stranger.closed, 4004);
  const wrongRoom = await dial('tok-u-red', 'ZZZZZ');
  assert.equal(await wrongRoom.closed, 4004);
  ok('forged tokens, strangers and wrong rooms are refused');

  // 6. a reload replaces the old socket instead of doubling up
  const red2 = await dial('tok-u-red');
  assert.equal(await red.closed, 4005);
  await sleep(300);
  assert.ok(red2.msgs.some((m) => m.t === 's'));
  assert.deepEqual([...hub.connected(CODE)].sort(), ['u-blue', 'u-red']);
  ok('a reload replaces the old socket');

  // 7. snapshots are compressed on the wire (permessage-deflate negotiated)
  assert.match(red2.ws.extensions, /permessage-deflate/);
  ok('snapshots are compressed on the wire');

  // 8. match over: the hub hangs up cleanly
  hub.closeRoom(CODE);
  assert.equal(await red2.closed, 1000);
  ok('when the match ends the link closes cleanly');
} finally {
  clearInterval(loop);
  hub.close();
}
console.log(`\nws: ${passed} passed`);
}
main().then(() => process.exit(0), (e) => {
  console.error(e);
  process.exit(1);
});
