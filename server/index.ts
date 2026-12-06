// FLAGFALL authoritative game server.
//
// - Watches Supabase for rooms whose host pressed Start (status = 'starting').
// - Claims a room atomically, loads its roster, and runs the simulation at 30Hz.
// - Receives each player's input on their own private channel (RLS: only that
//   user can publish there) and validates it in setInput().
// - Broadcasts a per-team snapshot (cloaked enemies / enemy traps stripped) on
//   a channel only that team can read and nobody but this server can write.
// - Writes the final result to the database; clients can never write scores.
//
// Run:  npm run server   (needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)

import './env';
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { DT } from '../src/game/constants';
import type { ClassId, GameMode, PlayerSetup, Team } from '../src/game/types';
import { MatchRunner, type MatchResult } from './match';
import { BOT_SKILLS, fillWithBots, type BotSkillName } from './roster';
import { WsHub } from './wsHub';

const URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
// Snapshots per second over the direct link. Phones still on the Supabase fallback get every other one,
// which keeps that path at its old 10/s (it counts against the Supabase plan's message cap).
const SNAPSHOT_HZ = Number(process.env.SNAPSHOT_HZ) || 20;
const FALLBACK_EVERY = Math.max(1, Math.round(SNAPSHOT_HZ / 10));
const PORT = Number(process.env.PORT) || 8080;
const SERVER_ID = process.env.SERVER_ID || `flagfall-${Math.random().toString(36).slice(2, 8)}`;

if (!URL || !KEY) {
  console.error('Missing SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY. See .env.example.');
  process.exit(1);
}

/** The server must use the SECRET (service-role) key: with the public key it silently sees no rooms. */
function keyRole(key: string): string {
  if (key.startsWith('sb_secret_')) return 'service_role';
  if (key.startsWith('sb_publishable_')) return 'publishable';
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')) as { role?: string };
    return payload.role ?? 'unknown';
  } catch {
    return 'unknown';
  }
}
const ROLE = keyRole(KEY);
if (ROLE !== 'service_role' && ROLE !== 'unknown') {
  console.error(
    `SUPABASE_SERVICE_ROLE_KEY holds the ${ROLE} (public) key. The game server needs the SECRET key ` +
      '(sb_secret_… or the legacy service_role key) from Supabase → Project Settings → API Keys.',
  );
  process.exit(1);
}

const sb: SupabaseClient = createClient(URL, KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 200 } },
});

interface LiveMatch {
  roomId: string;
  code: string;
  seq: number;
  runner: MatchRunner;
  channels: RealtimeChannel[];
  teamCh: Partial<Record<Team, RealtimeChannel>>;
  /** people on each team (bots need no link) */
  humans: Record<Team, string[]>;
  /** snapshots sent per team, to pace the Supabase fallback */
  sent: Record<Team, number>;
}

const live = new Map<string, LiveMatch>();
const byCode = (code: string) => [...live.values()].find((m) => m.code === code) ?? null;

// Direct WebSocket link: match traffic goes phone <-> this server, not through Supabase.
const hub = new WsHub({
  port: PORT,
  verify: async (token) => {
    const { data, error } = await sb.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },
  findMatch: (code) => {
    const m = byCode(code);
    if (!m) return null;
    return {
      teamOf: (id) => (m.humans.red.includes(id) ? 'red' : m.humans.blue.includes(id) ? 'blue' : undefined),
      handleInput: (id, payload) => void m.runner.handleInput(id, payload),
    };
  },
  log: (...a) => console.log(new Date().toISOString(), ...a),
});
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function claimRooms() {
  const { data, error } = await sb
    .from('rooms')
    .select('id, code, match_seq')
    .eq('status', 'starting')
    .is('server_id', null)
    .limit(10);
  if (error) return log('poll error', error.message);
  for (const r of data ?? []) {
    if (live.has(r.id)) continue;
    const { data: claimed, error: claimErr } = await sb
      .from('rooms')
      .update({ server_id: SERVER_ID, status: 'playing', server_heartbeat: new Date().toISOString() })
      .eq('id', r.id)
      .eq('status', 'starting')
      .is('server_id', null)
      .select('id, code, match_seq, match_map, team_size, bot_skill')
      .maybeSingle();
    if (claimErr || !claimed) continue; // another server got it
    const c = claimed as { match_map?: string | null; team_size?: number | null; bot_skill?: string | null };
    // game mode (migration 0010); a database without the column just plays Capture the Flag
    const { data: modeRow } = await sb.from('rooms').select('mode').eq('id', claimed.id).maybeSingle();
    const raw = (modeRow as { mode?: string } | null)?.mode;
    const mode: GameMode = raw === 'koth' || raw === 'zombies' ? raw : 'ctf';
    // match rules (migration 0013); without the column the defaults apply
    const { data: rulesRow } = await sb.from('rooms').select('rules').eq('id', claimed.id).maybeSingle();
    const rules = ((rulesRow as { rules?: RoomRules } | null)?.rules ?? {}) as RoomRules;
    await startMatch(claimed.id, claimed.code, claimed.match_seq, c.match_map ?? undefined, c.team_size ?? 0, c.bot_skill ?? 'Normal', mode, rules);
  }
}

interface RoomRules {
  winScore?: number;
  matchTime?: number;
  hillTarget?: number;
  botStyle?: string;
  coreSpawn?: string;
}

async function startMatch(roomId: string, code: string, seq: number, map?: string, teamSize = 0, botSkill = 'Normal', mode: GameMode = 'ctf', rules: RoomRules = {}) {
  const { data: roster, error } = await sb
    .from('room_players')
    .select('user_id, name, team, class, skin, effect, weapon')
    .eq('room_id', roomId);
  if (error || !roster || roster.length < (teamSize > 0 ? 1 : 2)) {
    log(`room ${code}: cannot start`, error?.message ?? 'not enough players');
    await sb.from('rooms').update({ status: 'lobby', server_id: null }).eq('id', roomId);
    return;
  }
  const humans: PlayerSetup[] = roster.map((p) => ({
    id: p.user_id as string,
    name: p.name as string,
    team: p.team as Team,
    cls: p.class as ClassId,
    skin: (p.skin as string | null) ?? 'standard',
    effect: (p.effect as string | null) ?? 'none',
    weapon: (p.weapon as string | null) ?? 'pulse',
  }));
  // Fill the empty slots with bots (team_size 0 = people only, e.g. a database without migration 0007).
  const { setups, botIds } = teamSize > 0 ? fillWithBots(humans, teamSize, mode) : { setups: humans, botIds: [] as string[] };
  const skill = BOT_SKILLS[botSkill as BotSkillName] ?? BOT_SKILLS.Normal;

  const humansOf = (t: Team) => humans.filter((p) => setups.some((s) => s.id === p.id && s.team === t)).map((p) => p.id);
  const m: LiveMatch = {
    roomId,
    code,
    seq,
    channels: [],
    teamCh: {},
    runner: null as unknown as MatchRunner,
    humans: { red: humansOf('red'), blue: humansOf('blue') },
    sent: { red: 0, blue: 0 },
  };
  log(`room ${code}: starting ${mode} on map ${map ?? 'neon'}`);
  m.runner = new MatchRunner(
    setups,
    {
      sendTeam: (team, view) => {
        const people = m.humans[team];
        if (!people.length) return;
        const n = m.sent[team]++;
        const reached = hub.sendTeam(code, team, JSON.stringify(view));
        // Supabase fallback only for people not on the direct link (and at 10/s), and always for the final result
        const final = view.phase === 'ended';
        if (people.every((id) => reached.has(id)) || (n % FALLBACK_EVERY !== 0 && !final)) return;
        const ch = m.teamCh[team];
        // only over the live socket (never the slow REST fallback)
        if (ch && ch.state === 'joined') void ch.send({ type: 'broadcast', event: 's', payload: view });
      },
    },
    (result) => void finishMatch(m, result),
    {
      snapshotHz: SNAPSHOT_HZ,
      map,
      mode,
      ...(typeof rules.winScore === 'number' ? { winScore: rules.winScore } : {}),
      ...(typeof rules.matchTime === 'number' ? { matchTime: rules.matchTime } : {}),
      ...(typeof rules.hillTarget === 'number' ? { hillTarget: rules.hillTarget } : {}),
      ...(rules.coreSpawn === 'base' || rules.coreSpawn === 'roam' ? { coreSpawn: rules.coreSpawn } : {}),
      bots: botIds.length
        ? { ids: botIds, skill, ...(rules.botStyle === 'defensive' || rules.botStyle === 'balanced' || rules.botStyle === 'aggressive' ? { style: rules.botStyle } : {}) }
        : undefined,
    },
  );

  // Join every channel first, so the match clock (countdown) only starts once snapshots can flow.
  const joins: Promise<string>[] = [];
  const subscribe = (ch: RealtimeChannel) =>
    joins.push(
      new Promise((done) => {
        const timer = setTimeout(() => done('TIMED_OUT'), 8000);
        ch.subscribe((status, err) => {
          if (status === 'SUBSCRIBED') {
            clearTimeout(timer);
            done(status);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            log(`room ${code}: channel ${ch.topic} ${status}`, err?.message ?? '');
          }
        });
      }),
    );
  for (const team of ['red', 'blue'] as Team[]) {
    const ch = sb.channel(`ff:${code}:${team}`, { config: { private: true, broadcast: { self: false, ack: false } } });
    subscribe(ch);
    m.teamCh[team] = ch;
    m.channels.push(ch);
  }
  for (const p of humans) {
    const ch = sb.channel(`ffin:${code}:${p.id}`, { config: { private: true } });
    // The topic itself identifies the sender: RLS only lets user <id> publish here.
    ch.on('broadcast', { event: 'i' }, ({ payload }) => m.runner.handleInput(p.id, payload));
    subscribe(ch);
    m.channels.push(ch);
  }
  const t0 = Date.now();
  const statuses = await Promise.all(joins);
  const ok = statuses.filter((x) => x === 'SUBSCRIBED').length;
  live.set(roomId, m);
  log(`room ${code}: match #${seq} started with ${humans.length} players + ${botIds.length} bots (${ok}/${statuses.length} channels joined in ${Date.now() - t0} ms)`);
}

async function finishMatch(m: LiveMatch, r: MatchResult) {
  live.delete(m.roomId);
  hub.closeRoom(m.code);
  for (const ch of m.channels) void sb.removeChannel(ch);
  const lastResult = { winner: r.winner, scores: r.scores, aborted: r.aborted };
  await sb
    .from('rooms')
    .update({ status: r.aborted ? 'lobby' : 'finished', server_id: null, last_result: lastResult })
    .eq('id', m.roomId)
    .eq('server_id', SERVER_ID);
  if (r.aborted) await sb.from('room_players').update({ ready: false }).eq('room_id', m.roomId);
  await sb.from('match_results').insert({
    room_id: m.roomId,
    match_seq: m.seq,
    winner: r.winner,
    red_score: r.scores.red,
    blue_score: r.scores.blue,
    duration_s: r.durationS,
    aborted: r.aborted,
    players: r.players,
  });
  log(`room ${m.code}: match #${m.seq} ${r.aborted ? 'abandoned' : `won by ${r.winner ?? 'nobody (draw)'}`} ${r.scores.red}-${r.scores.blue}`);
}

async function heartbeat() {
  if (!live.size) return;
  await sb.from('rooms').update({ server_heartbeat: new Date().toISOString() }).in('id', [...live.keys()]);
}

/** Rooms left 'playing' by a crashed server go back to the lobby. */
async function recoverStale() {
  const cutoff = new Date(Date.now() - 20_000).toISOString();
  const { data } = await sb.from('rooms').select('id, code').eq('status', 'playing').lt('server_heartbeat', cutoff);
  for (const r of data ?? []) {
    if (live.has(r.id)) continue;
    await sb
      .from('rooms')
      .update({
        status: 'lobby',
        server_id: null,
        last_result: { winner: null, scores: { red: 0, blue: 0 }, aborted: true },
      })
      .eq('id', r.id)
      .lt('server_heartbeat', cutoff);
    log(`room ${r.code}: recovered from a stale server`);
  }
}

// Fixed-step simulation loop shared by all matches.
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += Math.min(0.25, (now - last) / 1000);
  last = now;
  while (acc >= DT) {
    acc -= DT;
    for (const m of live.values()) m.runner.tick();
  }
}, 1000 / 60);

setInterval(() => void claimRooms(), 1000);
setInterval(() => void heartbeat(), 5000);
setInterval(() => void recoverStale(), 15000);
void recoverStale();

void hub.listen().then((port) => log(`FLAGFALL game server ${SERVER_ID} online (snapshots ${SNAPSHOT_HZ}Hz, direct link on :${port}/play)`));

const shutdown = async () => {
  log('shutting down; aborting live matches');
  for (const m of [...live.values()]) m.runner.finish(true);
  hub.close();
  setTimeout(() => process.exit(0), 1500);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
