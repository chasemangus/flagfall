'use client';

import { useEffect, useRef, useState } from 'react';
import { CLASSES, CLASS_IDS, MAX_PLAYERS } from '../game/constants';
import type { ClassId, GameMode, Team } from '../game/types';
import ModePicker, { MODES } from './ModePicker';
import type { RoomState } from '../lib/rooms';
import GaragePreview from './GaragePreview';
import Swiper from './Swiper';
import MapPicker, { MapSummary, type MapChoice } from './MapPicker';
import StepSlider from './StepSlider';
import { music } from '../client/music';
import { GunSwipePicker } from './GunSelect';
import { weaponOf, type WeaponId } from '../game/weapons';
import { MAPS } from '../game/maps';
import { CLASS_ICON, TEAM_NAME } from './ui';

interface Props {
  room: RoomState;
  myId: string;
  online: Set<string>;
  busy: boolean;
  onLoadout: (team: Team, cls: ClassId, weapon?: WeaponId) => void;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  onLeave: () => void;
  onKick: (userId: string) => void;
  onMap: (map: MapChoice) => void;
  onOptions: (teamSize: number, botSkill: string) => void;
  onMode: (mode: GameMode) => void;
}

const SIZE_STOPS = [1, 2, 3, 4, 5, 6, 7, 8];
const SKILL_STOPS = ['Rookie', 'Easy', 'Normal', 'Hard', 'Expert'];

export default function Lobby({ room, myId, online, busy, onLoadout, onReady, onStart, onLeave, onKick, onMap, onOptions, onMode }: Props) {
  const [copied, setCopied] = useState(false);
  useEffect(() => music.play('menu'), []);
  const me = room.players.find((p) => p.user_id === myId);
  const myGun = weaponOf(me?.weapon).id;
  // Swiping changes your runner / gun on screen at once; the choice is sent once you stop swiping.
  const [pickCls, setPickCls] = useState<ClassId>(me?.class ?? 'scout');
  const [pickGun, setPickGun] = useState<WeaponId>(myGun);
  const pickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (pickTimer.current) return; // our own change is on its way
    if (me) setPickCls(me.class);
    setPickGun(myGun);
  }, [me?.class, myGun]); // eslint-disable-line
  const pick = (c: ClassId, w: WeaponId) => {
    setPickCls(c);
    setPickGun(w);
    if (pickTimer.current) clearTimeout(pickTimer.current);
    pickTimer.current = setTimeout(() => {
      pickTimer.current = null;
      if (me && (c !== me.class || w !== myGun)) onLoadout(me.team, c, w);
    }, 450);
  };
  const isHost = room.host_id === myId;
  // Game mode (absent on databases without migration 0010: Capture the Flag only)
  const mode: GameMode = room.mode ?? 'ctf';
  const coop = mode === 'zombies';
  // in co-op everyone plays in one squad, whatever team they picked
  const count = (t: Team) => (coop ? (t === 'red' ? room.players.length : 0) : room.players.filter((p) => p.team === t).length);
  const red = count('red');
  const blue = count('blue');
  const other: Team = me?.team === 'red' ? 'blue' : 'red';
  // Pick either team while it has room: bots fill whatever's left, so people don't need to split evenly.
  const TEAM_CAP = 8;
  const canSwitch = !!me && count(other) < TEAM_CAP;
  const notReady = room.players.filter((p) => p.user_id !== room.host_id && !p.ready);
  // Bots fill empty slots (databases without migration 0007 have no team_size: people only).
  const withBots = typeof room.team_size === 'number';
  // The host's sliders move instantly; the change is sent once they stop dragging.
  const [draft, setDraft] = useState({ size: room.team_size ?? 4, skill: room.bot_skill ?? 'Normal' });
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!sendTimer.current) setDraft({ size: room.team_size ?? 4, skill: room.bot_skill ?? 'Normal' });
  }, [room.team_size, room.bot_skill]);
  useEffect(() => () => void (sendTimer.current && clearTimeout(sendTimer.current)), []);
  const changeOptions = (size: number, skill: string) => {
    setDraft({ size, skill });
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => {
      sendTimer.current = null;
      if (size !== room.team_size || skill !== room.bot_skill) onOptions(size, skill);
    }, 350);
  };
  const teamSize = Math.max(withBots ? draft.size : 0, red, blue);
  const bots = (t: Team) => (withBots && !(coop && t === 'blue') ? Math.max(0, teamSize - count(t)) : 0);
  const startProblem =
    room.players.length < (withBots ? 1 : 2)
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
        <div className="code-left">
          <div className="code-label">Room code</div>
          <div className="room-code">{room.code}</div>
        </div>
        <div className="code-right">
          <button type="button" className="btn ghost code-share" onClick={share}>
            {copied ? '✓ Copied' : '🔗 Share'}
          </button>
          <div className="code-count">
            {room.players.length}/{MAX_PLAYERS} players
          </div>
        </div>
      </section>

      {/* both teams side by side, right under the room code */}
      <section className="teams">
        {(coop ? (['red'] as Team[]) : (['red', 'blue'] as Team[])).map((team) => (
          <div key={team} className={`team-col team-${team}`}>
            <div className="team-head">
              {coop ? 'Your squad' : TEAM_NAME[team]}
              <span className="team-head-right">
                {!coop && me && me.team !== team && (
                  <button
                    type="button"
                    className={`btn tiny team-join team-${team}`}
                    disabled={busy || count(team) >= TEAM_CAP}
                    onClick={() => onLoadout(team, pickCls, pickGun)}
                  >
                    {count(team) >= TEAM_CAP ? 'Full' : 'Join'}
                  </button>
                )}
                <span>{withBots ? `${count(team)}/${Math.max(teamSize, count(team))}` : count(team)}</span>
              </span>
            </div>
            {room.players
              .filter((p) => coop || p.team === team)
              .map((p) => {
                const isOnline = online.has(p.user_id) || p.user_id === myId;
                return (
                  <div key={p.user_id} className={`player-card ${p.user_id === myId ? 'me' : ''}`}>
                    <span className={`dot ${isOnline ? 'on' : 'off'}`} title={isOnline ? 'Online' : 'Offline'} />
                    <span className="pc-icon">{CLASS_ICON[p.class]}</span>
                    <span className="pc-name" title={p.user_id === myId ? `${p.name} (you)` : p.name}>
                      {p.name}
                    </span>
                    <span
                      className="pc-gun"
                      style={{ '--c': `#${weaponOf(p.weapon).ui.toString(16).padStart(6, '0')}` } as React.CSSProperties}
                      title={weaponOf(p.weapon).name}
                    >
                      {weaponOf(p.weapon).name.split(' ')[0]}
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
            {Array.from({ length: bots(team) }, (_, i) => (
              <div key={`bot${i}`} className="player-card bot-slot">
                <span className="pc-icon">🤖</span>
                <span className="pc-name">Bot</span>
                <span className="pc-ready">{draft.skill.toUpperCase()}</span>
              </div>
            ))}
          </div>
        ))}
      </section>

      {/* Map: the host chooses; hidden on databases that predate map support */}
      {room.map && (
        <section className="panel">
          <h3>Map</h3>
          {isHost ? (
            <MapPicker value={room.map as MapChoice} onChange={(m) => m !== room.map && onMap(m)} disabled={busy} />
          ) : (
            <>
              <MapSummary choice={(room.map in MAPS ? room.map : 'random') as MapChoice} />
              <div className="muted small">The host picks the map.</div>
            </>
          )}
        </section>
      )}

      {room.mode && (
        <section className="panel">
          <h3>Game mode</h3>
          {isHost ? (
            <ModePicker value={mode} onChange={(m) => m !== mode && onMode(m)} disabled={busy} />
          ) : (
            <>
              <p className="mode-how small" style={{ '--c': MODES[mode].color } as React.CSSProperties}>
                <b>
                  {MODES[mode].icon} {MODES[mode].name}:
                </b>{' '}
                {MODES[mode].how}
              </p>
              <div className="muted small">The host picks the mode.</div>
            </>
          )}
        </section>
      )}

      {withBots && (
        <section className="panel">
          {isHost ? (
            <>
              <StepSlider
                label={coop ? 'Squad size' : 'Match size'}
                stops={SIZE_STOPS}
                value={draft.size}
                onChange={(v) => changeOptions(v, draft.skill)}
                show={(v) => (
                  <>
                    <b className="v">{coop ? Math.max(v, red) : `${Math.max(v, red, blue)}v${Math.max(v, red, blue)}`}</b>
                    <small>{bots('red') + bots('blue') ? `${bots('red') + bots('blue')} bots fill in` : 'no bots'}</small>
                  </>
                )}
                tick={(v) => String(v)}
                speak={(v) => (coop ? `squad of ${v}` : `${v} versus ${v}`)}
              />
              <StepSlider
                label="Bot skill"
                stops={SKILL_STOPS}
                value={draft.skill}
                onChange={(v) => changeOptions(draft.size, v)}
                show={(v) => <b className="v">{v}</b>}
                tick={(v) => v}
                grad="linear-gradient(90deg, #3ddc97, #ffd23f 50%, #ff3b5c)"
              />
            </>
          ) : (
            <div className="row between">
              <h3>
                {coop ? `Squad size: ${teamSize}` : `Match size: ${teamSize}v${teamSize}`}
              </h3>
              <span className="muted small">
                {bots('red') + bots('blue') ? `${bots('red') + bots('blue')} ${room.bot_skill} bots fill in` : 'no bots'}
              </span>
            </div>
          )}
          <div className="muted small">Empty slots are played by bots. More friends can still join until the match starts.</div>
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


      {me && (
        <section className="panel">
          <div className="row between">
            <h3>Your runner</h3>
            {!coop && <button
              type="button"
              className={`btn small team-${other}`}
              disabled={!canSwitch || busy}
              onClick={() => onLoadout(other, pickCls, pickGun)}
              title={canSwitch ? '' : 'That team is full'}
            >
              Switch to {TEAM_NAME[other]}
            </button>}
          </div>
          <Swiper
            items={CLASS_IDS}
            value={pickCls}
            onChange={(c) => pick(c, pickGun)}
            accent={(c) => CLASSES[c].color}
            label={(c) => (
              <>
                <span className="cs-icon">{CLASS_ICON[c]}</span> {CLASSES[c].name}
              </>
            )}
            noun="runner"
          >
            <GaragePreview cls={pickCls} skin={me.skin ?? 'standard'} effect={me.effect ?? 'none'} team={me.team} weapon={pickGun} />
          </Swiper>
          <div className="muted small">{CLASSES[pickCls].tagline}</div>
          <h3 className="lobby-gun-title">Your laser gun</h3>
          <GunSwipePicker value={pickGun} onChange={(w) => pick(pickCls, w)} />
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
