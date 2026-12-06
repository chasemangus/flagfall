'use client';

import type { RealtimeChannel } from '@supabase/supabase-js';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NetDriver } from '../../../client/netDriver';
import { useMap as selectMap } from '../../../game/constants';
import GameScreen from '../../../components/GameScreen';
import Rewards from '../../../components/Rewards';
import { applyMatch, equipped, loadProfile, saveProfile, type MatchReward } from '../../../game/progression';
import type { GameView } from '../../../game/types';
import Lobby from '../../../components/Lobby';
import { cleanName, loadName, saveName } from '../../../components/ui';
import type { ClassId, Team } from '../../../game/types';
import type { WeaponId } from '../../../game/weapons';
import {
  cancelStart,
  getRoom,
  joinRoom,
  leaveRoom,
  normalizeCode,
  returnToLobby,
  setLoadout,
  setMap,
  setRoomOptions,
  setRoomRules,
  setReady,
  startMatch,
  type RoomState,
} from '../../../lib/rooms';
import { authorizeRealtime, ensureSession, getSupabase, supabaseConfigured } from '../../../lib/supabase';

const FRIENDLY: Record<string, string> = {
  room_not_found: 'That room doesn’t exist (check the code).',
  room_full: 'That room is full (16 players max).',
  match_in_progress: 'A match is already running in that room. Wait for it to finish, then try again.',
  not_member: 'You are no longer in this room.',
  not_host: 'Only the host can do that.',
  unbalanced: 'Teams must stay balanced.',
  team_full: 'That team is full (8 players).',
  not_enough_players: 'Need at least one more player (or bots).',
  players_not_ready: 'Everyone needs to be ready.',
  bad_state: 'The room changed — try again.',
};
const friendly = (m: string) => FRIENDLY[Object.keys(FRIENDLY).find((k) => m.includes(k)) ?? ''] ?? m;

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = normalizeCode(String(params.code ?? ''));
  const [stage, setStage] = useState<'name' | 'joining' | 'ready' | 'error'>('joining');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [name, setName] = useState('');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [myId, setMyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [activeSeq, setActiveSeq] = useState<number | null>(null);
  const [startingSince, setStartingSince] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const refreshing = useRef(false);
  const lastRoomKey = useRef('');
  const inMatchRef = useRef(false);
  const [reward, setReward] = useState<MatchReward | null>(null);
  const [profileXp, setProfileXp] = useState(() => (typeof window === 'undefined' ? null : loadProfile()));

  // Online matches count toward your profile (cosmetic progression only).
  const onMatchEnd = useCallback(
    (view: GameView) => {
      const me = view.players.find((p) => p.id === myId);
      if (!me) return;
      const enemy: Team = me.team === 'red' ? 'blue' : 'red';
      const zombies = view.mode === 'zombies';
      const { profile, reward: r } = applyMatch(loadProfile(), {
        won: zombies ? null : view.winner === null || view.winner === undefined ? null : view.winner === me.team,
        // zombie kills earn their own XP and don't count toward lifetime tags
        stats: zombies ? { ...me.stats, tags: 0, turretTags: 0 } : me.stats,
        teamScore: view.scores[me.team],
        enemyScore: view.scores[enemy],
        mode: 'online',
        gameMode: view.mode ?? 'ctf',
        waves: zombies ? Math.max(0, (view.zombies?.wave ?? 1) - 1) : undefined,
        zombieKills: zombies ? me.stats.tags : undefined,
      });
      saveProfile(profile);
      setProfileXp(profile);
      setReward(r);
    },
    [myId],
  );

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3500);
  };

  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const r = await getRoom(code);
      // The server's heartbeat touches the room every few seconds; only re-render when something changed
      // (a re-render mid-match makes the game hitch).
      const key = JSON.stringify(r);
      if (key !== lastRoomKey.current) {
        lastRoomKey.current = key;
        setRoom(r);
      }
    } catch (e) {
      const m = (e as Error).message;
      if (m.includes('not_member') || m.includes('room_not_found')) {
        setError(friendly(m));
        setStage('error');
      }
    } finally {
      refreshing.current = false;
    }
  }, [code]);

  const join = useCallback(
    async (playerName: string) => {
      setStage('joining');
      try {
        const session = await ensureSession();
        setMyId(session.user.id);
        const r = await joinRoom(code, playerName);
        setRoom(r);
        setStage('ready');
        // Bring your equipped cosmetics from the Garage into the room.
        const me = r.players.find((p) => p.user_id === session.user.id);
        if (me && r.status === 'lobby') {
          const eq = equipped(loadProfile(), me.class);
          if (eq.skin !== me.skin || eq.effect !== me.effect || eq.weapon !== (me.weapon ?? 'pulse')) {
            void setLoadout(code, me.team, me.class, eq.skin, eq.effect, eq.weapon).catch(() => undefined);
          }
        }
      } catch (e) {
        setError(friendly((e as Error).message));
        setStage('error');
      }
    },
    [code],
  );

  // Initial: need a name, then join (re-joining after a reload resumes your slot).
  useEffect(() => {
    if (!supabaseConfigured) {
      setError('Online play is not configured. Add Supabase keys (see README).');
      setStage('error');
      return;
    }
    if (code.length !== 5) {
      setError('Invalid room code.');
      setStage('error');
      return;
    }
    const n = cleanName(loadProfile().name || loadName());
    setName(n);
    if (!n) setStage('name');
    else void join(n);
  }, [code, join]);

  // Live updates: DB changes + presence + a slow poll as a safety net.
  const roomId = room?.id;
  useEffect(() => {
    if (stage !== 'ready' || !roomId || !myId) return;
    const sb = getSupabase();
    let dbCh: RealtimeChannel | null = null;
    let presenceCh: RealtimeChannel | null = null;
    let cancelled = false;
    (async () => {
      await authorizeRealtime();
      if (cancelled) return;
      dbCh = sb
        .channel(`db-room-${roomId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, () => void refresh())
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${roomId}` },
          () => void refresh(),
        )
        .subscribe();
      presenceCh = sb.channel(`lobby:${code}`, { config: { private: true, presence: { key: myId } } });
      presenceCh
        .on('presence', { event: 'sync' }, () => {
          setOnline(new Set(Object.keys(presenceCh!.presenceState())));
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') void presenceCh!.track({ at: Date.now() });
        });
    })();
    // safety-net poll: every 4 s in the lobby, every 15 s during a match (the game has its own link)
    let ticks = 0;
    const poll = setInterval(() => {
      ticks++;
      if (inMatchRef.current && ticks % 4 !== 0) return;
      void refresh();
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(poll);
      if (dbCh) void sb.removeChannel(dbCh);
      if (presenceCh) void sb.removeChannel(presenceCh);
    };
  }, [stage, roomId, myId, code, refresh]);

  // Enter / leave match view based on room status.
  useEffect(() => {
    if (!room) return;
    const inMatch = room.players.some((p) => p.user_id === myId);
    if ((room.status === 'starting' || room.status === 'playing') && inMatch) {
      if (activeSeq !== room.match_seq) setActiveSeq(room.match_seq);
    }
    if (room.status === 'lobby' && activeSeq !== null && room.last_result?.aborted) {
      setActiveSeq(null);
      flash('The match was cancelled.');
    }
    if (room.status === 'starting') setStartingSince((s) => s ?? Date.now());
    else setStartingSince(null);
  }, [room, myId, activeSeq]);

  // Landing in the lobby while the room still shows a finished match: reset it.
  const roomStatus = room?.status;
  useEffect(() => {
    if (roomStatus === 'finished' && activeSeq === null) void returnToLobby(code).then(refresh, () => undefined);
  }, [roomStatus, activeSeq, code, refresh]);

  useEffect(() => setReward(null), [activeSeq]);
  useEffect(() => {
    inMatchRef.current = activeSeq !== null;
  }, [activeSeq]);

  useEffect(() => {
    if (!startingSince) return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [startingSince]);

  const me = room?.players.find((p) => p.user_id === myId);
  const myTeam: Team | undefined = me?.team;
  const matchMap = room?.match_map ?? 'neon';
  const driver = useMemo(() => {
    if (activeSeq === null || !myTeam || !myId) return null;
    // Switch the shared map data before the game screen (and its renderer) mounts.
    selectMap(matchMap, room?.mode ?? 'ctf');
    return new NetDriver(code, myId, myTeam);
  }, [activeSeq, myTeam, myId, code, matchMap, room?.mode]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
    } catch (e) {
      flash(friendly((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    try {
      await leaveRoom(code);
    } catch {
      /* already gone */
    }
    router.push('/');
  };

  // ---------------------------------------------------------------- render

  if (stage === 'error') {
    return (
      <main className="page center-page">
        <div className="panel small">
          <h3>Can’t join room {code}</h3>
          <p>{error}</p>
          <Link href="/" className="btn primary">
            Back home
          </Link>
        </div>
      </main>
    );
  }

  if (stage === 'name') {
    return (
      <main className="page center-page">
        <form
          className="panel small"
          onSubmit={(e) => {
            e.preventDefault();
            const n = cleanName(name);
            if (!n) return;
            saveName(n);
            void join(n);
          }}
        >
          <h3>Joining room {code}</h3>
          <label className="field">
            <span>Your player name</span>
            <input value={name} maxLength={16} autoFocus onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="btn primary big" disabled={!cleanName(name)}>
            Join
          </button>
        </form>
      </main>
    );
  }

  if (stage === 'joining' || !room) {
    return (
      <main className="page center-page">
        <div className="spinner" />
        <p className="muted">Joining {code}…</p>
      </main>
    );
  }

  if (driver && activeSeq !== null) {
    const stuck = room.status === 'starting' && startingSince !== null && now - startingSince > 10000;
    return (
      <>
        <GameScreen
          key={activeSeq}
          driver={driver}
          exitLabel="Leave room"
          onExit={leave}
          onMatchEnd={onMatchEnd}
          endExtra={() => (reward && profileXp ? <Rewards reward={reward} profile={profileXp} /> : null)}
          renderEnd={() => (
            <>
              <button
                type="button"
                className="btn primary"
                onClick={() =>
                  void act(async () => {
                    await returnToLobby(code).catch(() => undefined);
                    setActiveSeq(null);
                  })
                }
              >
                Back to lobby
              </button>
              <button type="button" className="btn ghost" onClick={leave}>
                Leave room
              </button>
            </>
          )}
        />
        {stuck && (
          <div className="overlay">
            <div className="panel small">
              <h3>No game server responded</h3>
              <p className="muted">
                The match is waiting for the FLAGFALL game server. Make sure <code>npm run server</code> is running with your
                Supabase service key (see README).
              </p>
              <button
                type="button"
                className="btn primary"
                onClick={() =>
                  void act(async () => {
                    await cancelStart(code);
                    setActiveSeq(null);
                  })
                }
              >
                Cancel and return to lobby
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <Lobby
        room={room}
        myId={myId}
        online={online}
        busy={busy}
        onLoadout={(team: Team, cls: ClassId, weapon?: WeaponId) =>
          void act(() => {
            const prof = loadProfile();
            // a gun picked in the lobby becomes your gun everywhere (garage, bot matches)
            if (weapon) saveProfile({ ...prof, loadout: { ...prof.loadout, weapon } });
            const eq = equipped(prof, cls);
            return setLoadout(code, team, cls, eq.skin, eq.effect, weapon ?? eq.weapon);
          })
        }
        onReady={(r) => void act(() => setReady(code, r))}
        onStart={() => void act(() => startMatch(code))}
        onMap={(m) => void act(() => setMap(code, m))}
        onOptions={(size, skill) => void act(() => setRoomOptions(code, size, skill))}
        onMode={(m) => void act(() => setRoomOptions(code, room.team_size ?? 4, room.bot_skill ?? 'Normal', m))}
        onRules={(r) => void act(() => setRoomRules(code, r))}
        onLeave={leave}
        onKick={(uid) =>
          void act(async () => {
            const { error: err } = await getSupabase().rpc('ff_kick_player', { p_code: code, p_user: uid });
            if (err) throw new Error(err.message);
          })
        }
      />
      {toast && <div className="toast-bottom">{toast}</div>}
    </>
  );
}
