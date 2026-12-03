'use client';

import { useState } from 'react';
import { MAX_PLAYERS } from '../game/constants';
import type { ClassId, Team } from '../game/types';
import type { RoomState } from '../lib/rooms';
import ClassPicker from './ClassPicker';
import MapPicker, { MapPreview, type MapChoice } from './MapPicker';
import { MAPS } from '../game/maps';
import { CLASS_ICON, TEAM_NAME } from './ui';

interface Props {
  room: RoomState;
  myId: string;
  online: Set<string>;
  busy: boolean;
  onLoadout: (team: Team, cls: ClassId) => void;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  onLeave: () => void;
  onKick: (userId: string) => void;
  onMap: (map: MapChoice) => void;
}

export default function Lobby({ room, myId, online, busy, onLoadout, onReady, onStart, onLeave, onKick, onMap }: Props) {
  const [copied, setCopied] = useState(false);
  const me = room.players.find((p) => p.user_id === myId);
  const isHost = room.host_id === myId;
  const count = (t: Team) => room.players.filter((p) => p.team === t).length;
  const red = count('red');
  const blue = count('blue');
  const other: Team = me?.team === 'red' ? 'blue' : 'red';
  const canSwitch = !!me && Math.abs(count(other) + 1 - (count(me.team) - 1)) <= 1;
  const notReady = room.players.filter((p) => p.user_id !== room.host_id && !p.ready);
  const startProblem =
    room.players.length < 2
      ? 'Need at least 2 players'
      : notReady.length
        ? `Waiting for ${notReady.map((p) => p.name).join(', ')} to ready up`
        : '';

  const link = typeof window !== 'undefined' ? `${window.location.origin}/room/${room.code}` : '';
  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: 'FLAGFALL', text: `Join my FLAGFALL room: ${room.code}`, url: link });
        return;
      } catch {
        /* cancelled: fall through to copy */
      }
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <main className="page lobby">
      <header className="page-head">
        <button type="button" className="back" onClick={onLeave}>
          ← Leave
        </button>
        <h2>Lobby</h2>
      </header>

      <section className="panel code-panel">
        <div className="muted small">ROOM CODE</div>
        <div className="room-code">{room.code}</div>
        <button type="button" className="btn ghost" onClick={share}>
          {copied ? '✓ Link copied' : '🔗 Share invite link'}
        </button>
        <div className="muted small">
          {room.players.length}/{MAX_PLAYERS} players
        </div>
      </section>

      {/* Map: the host chooses; hidden on databases that predate map support */}
      {room.map && (
        <section className="panel">
          <h3>Map</h3>
          {isHost ? (
            <MapPicker value={room.map as MapChoice} onChange={(m) => !busy && m !== room.map && onMap(m)} />
          ) : (
            <div className="map-current">
              {room.map in MAPS ? (
                <>
                  <MapPreview map={MAPS[room.map as keyof typeof MAPS]} className="map-prev" />
                  <div>
                    <b>{MAPS[room.map as keyof typeof MAPS].name}</b>
                    <div className="muted small">{MAPS[room.map as keyof typeof MAPS].blurb}</div>
                  </div>
                </>
              ) : (
                <div>
                  <b>Random map</b>
                  <div className="muted small">Rolled when the host starts the match.</div>
                </div>
              )}
              <div className="muted small">The host picks the map.</div>
            </div>
          )}
        </section>
      )}

      {room.last_result && (
        <section className="panel last-result">
          Last match:{' '}
          {room.last_result.aborted
            ? 'cancelled'
            : room.last_result.winner
              ? `${TEAM_NAME[room.last_result.winner]} won`
              : 'draw'}{' '}
          ({room.last_result.scores.red}–{room.last_result.scores.blue})
        </section>
      )}

      <section className="teams">
        {(['red', 'blue'] as Team[]).map((team) => (
          <div key={team} className={`team-col team-${team}`}>
            <div className="team-head">
              {TEAM_NAME[team]} <span>{team === 'red' ? red : blue}</span>
            </div>
            {room.players
              .filter((p) => p.team === team)
              .map((p) => {
                const isOnline = online.has(p.user_id) || p.user_id === myId;
                return (
                  <div key={p.user_id} className={`player-card ${p.user_id === myId ? 'me' : ''}`}>
                    <span className={`dot ${isOnline ? 'on' : 'off'}`} title={isOnline ? 'Online' : 'Offline'} />
                    <span className="pc-icon">{CLASS_ICON[p.class]}</span>
                    <span className="pc-name">
                      {p.name}
                      {p.user_id === room.host_id && ' 👑'}
                      {p.user_id === myId && <em> (you)</em>}
                    </span>
                    <span className={`pc-ready ${p.ready || p.user_id === room.host_id ? 'yes' : ''}`}>
                      {p.user_id === room.host_id ? 'HOST' : p.ready ? 'READY' : '…'}
                    </span>
                    {isHost && p.user_id !== myId && !isOnline && (
                      <button type="button" className="kick" onClick={() => onKick(p.user_id)} title="Remove offline player">
                        ✕
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        ))}
      </section>

      {me && (
        <section className="panel">
          <div className="row between">
            <h3>Your runner</h3>
            <button
              type="button"
              className={`btn small team-${other}`}
              disabled={!canSwitch || busy}
              onClick={() => onLoadout(other, me.class)}
              title={canSwitch ? '' : 'Teams must stay balanced'}
            >
              Switch to {TEAM_NAME[other]}
            </button>
          </div>
          <ClassPicker value={me.class} onChange={(c) => onLoadout(me.team, c)} disabled={busy} team={me.team} />
        </section>
      )}

      <div className="sticky-cta lobby-cta">
        {isHost ? (
          <>
            <button type="button" className="btn primary big" disabled={!!startProblem || busy} onClick={onStart}>
              ▶ Start Match
            </button>
            {startProblem && <div className="muted small center">{startProblem}</div>}
          </>
        ) : (
          <>
            <button
              type="button"
              className={`btn big ${me?.ready ? 'ghost' : 'primary'}`}
              disabled={busy}
              onClick={() => onReady(!me?.ready)}
            >
              {me?.ready ? '✓ Ready — tap to cancel' : 'I’m Ready'}
            </button>
            <div className="muted small center">The host starts the match when everyone is ready.</div>
          </>
        )}
      </div>
    </main>
  );
}
