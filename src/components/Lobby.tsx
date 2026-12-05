"use client";

import { useEffect, useRef, useState } from "react";
import { CLASSES, CLASS_IDS, MAX_PLAYERS } from "../game/constants";
import type { ClassId, GameMode, Team } from "../game/types";
import ModePicker, { MODES } from "./ModePicker";
import type { RoomState } from "../lib/rooms";
import GaragePreview from "./GaragePreview";
import Swiper from "./Swiper";
import MapPicker, { type MapChoice } from "./MapPicker";
import StepSlider from "./StepSlider";
import type { RoomRules } from "../lib/rooms";
import { music } from "../client/music";
import { GunSwipePicker, renderThumbs } from "./GunSelect";
import { gunsReady } from "../client/models";
import { WEAPONS, weaponOf, type WeaponId } from "../game/weapons";
import { MAPS } from "../game/maps";
import { CLASS_ICON, TEAM_NAME } from "./ui";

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
  /** Host: change the match rules (captures to win, length, bot style, flag spawns, hill points). */
  onRules?: (rules: RoomRules) => void;
}

const SIZE_STOPS = [1, 2, 3, 4, 5, 6, 7, 8];
const SKILL_STOPS = ["Rookie", "Easy", "Normal", "Hard", "Expert"];

export default function Lobby({
  room,
  myId,
  online,
  busy,
  onLoadout,
  onReady,
  onStart,
  onLeave,
  onKick,
  onMap,
  onOptions,
  onRules,
  onMode,
}: Props) {
  const [copied, setCopied] = useState(false);
  useEffect(() => music.play("menu"), []);
  const me = room.players.find((p) => p.user_id === myId);
  const myGun = weaponOf(me?.weapon).id;
  // Swiping changes your runner / gun on screen at once; the choice is sent once you stop swiping.
  const [pickCls, setPickCls] = useState<ClassId>(me?.class ?? "scout");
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
  /** Send a pending runner / gun choice now (the Choose button). */
  const flush = () => {
    if (!pickTimer.current) return;
    clearTimeout(pickTimer.current);
    pickTimer.current = null;
    if (me && (pickCls !== me.class || pickGun !== myGun))
      onLoadout(me.team, pickCls, pickGun);
  };
  // Which big picker is open (one at a time). The runner opens by itself the first time you enter a room.
  // match rules (host sets them; everyone sees the summary)
  const [rules, setRules] = useState<RoomRules>(room.rules ?? {});
  useEffect(() => setRules(room.rules ?? {}), [JSON.stringify(room.rules ?? {})]); // eslint-disable-line
  const changeRules = (patch: RoomRules) => {
    const next = { ...rules, ...patch };
    setRules(next);
    onRules?.(next);
  };
  type PickId = "mode" | "map" | "runner" | "gun";
  // The steps you can change, in order: game mode → map (host only) → runner → gun.
  const isHostEarly = room.host_id === myId;
  const steps: PickId[] = [
    ...(isHostEarly && room.mode ? (["mode"] as const) : []),
    ...(isHostEarly && room.map ? (["map"] as const) : []),
    ...(me ? (["runner", "gun"] as const) : []),
  ];
  const [open, setOpen] = useState<PickId | null>(null);
  /** The mode cards fold away (like Match rules) once a mode is selected. */
  const [modeOpen, setModeOpen] = useState(true);
  // The first step opens by itself when you enter the room (host: game mode, then the map; everyone
  // else: runner). Waits until your player is in the room list, so it never misses.
  const autoOpened = useRef(false);
  const autoScroll = useRef(true);
  useEffect(() => {
    if (autoOpened.current || !steps.length) return;
    autoOpened.current = true;
    try {
      const k = `ff_lobby_seen_${room.code}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, "1");
    } catch {
      /* private mode */
    }
    autoScroll.current = false; // keep the room code and teams in view for this first one
    setOpen(steps[0]);
  }, [steps.length]); // eslint-disable-line
  // Steps you've finished; Start / Ready only shows once every one is done.
  const doneKey = `ff_lobby_done_${room.code}`;
  const [done, setDone] = useState<PickId[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(doneKey) ?? "[]");
    } catch {
      return [];
    }
  });
  const markDone = (id: PickId) =>
    setDone((d) => {
      if (d.includes(id)) return d;
      const n = [...d, id];
      try {
        sessionStorage.setItem(doneKey, JSON.stringify(n));
      } catch {
        /* private mode */
      }
      return n;
    });
  const allDone = steps.length > 0 && steps.every((s) => done.includes(s));
  const toggle = (id: PickId) => setOpen((o) => (o === id ? null : id));
  /** Finish a step: close it and open the next one you haven't done (the last one just closes). */
  const advance = (id: PickId) => {
    markDone(id);
    const rest = steps.slice(steps.indexOf(id) + 1);
    setOpen(rest.find((s) => !done.includes(s)) ?? null);
  };
  // bring a picker you just opened into view (it can open below the fold)
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      return;
    }
    if (!autoScroll.current) {
      autoScroll.current = true;
      return;
    }
    if (open)
      requestAnimationFrame(() =>
        document
          .querySelector(".pick-big")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
  }, [open]);
  const choose = (id: PickId) => {
    flush();
    advance(id);
  };
  const [gunArt, setGunArt] = useState<Partial<Record<WeaponId, string>>>({});
  useEffect(() => {
    const t = setTimeout(() => setGunArt(renderThumbs()), 60);
    void gunsReady().then(() => setGunArt(renderThumbs()));
    return () => clearTimeout(t);
  }, []);
  const isHost = room.host_id === myId;
  // Game mode (absent on databases without migration 0010: Capture the Flag only)
  const mode: GameMode = room.mode ?? "ctf";
  const coop = mode === "zombies";
  // in co-op everyone plays in one squad, whatever team they picked
  const count = (t: Team) =>
    coop
      ? t === "red"
        ? room.players.length
        : 0
      : room.players.filter((p) => p.team === t).length;
  const red = count("red");
  const blue = count("blue");
  const other: Team = me?.team === "red" ? "blue" : "red";
  // Pick either team while it has room: bots fill whatever's left, so people don't need to split evenly.
  const TEAM_CAP = 8;
  const canSwitch = !!me && count(other) < TEAM_CAP;
  const notReady = room.players.filter(
    (p) => p.user_id !== room.host_id && !p.ready,
  );
  // Bots fill empty slots (databases without migration 0007 have no team_size: people only).
  const withBots = typeof room.team_size === "number";
  // The host's sliders move instantly; the change is sent once they stop dragging.
  const [draft, setDraft] = useState({
    size: room.team_size ?? 4,
    skill: room.bot_skill ?? "Normal",
  });
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!sendTimer.current)
      setDraft({
        size: room.team_size ?? 4,
        skill: room.bot_skill ?? "Normal",
      });
  }, [room.team_size, room.bot_skill]);
  useEffect(
    () => () => void (sendTimer.current && clearTimeout(sendTimer.current)),
    [],
  );
  const changeOptions = (size: number, skill: string) => {
    setDraft({ size, skill });
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => {
      sendTimer.current = null;
      if (size !== room.team_size || skill !== room.bot_skill)
        onOptions(size, skill);
    }, 350);
  };
  const teamSize = Math.max(withBots ? draft.size : 0, red, blue);
  const bots = (t: Team) =>
    withBots && !(coop && t === "blue") ? Math.max(0, teamSize - count(t)) : 0;
  const startProblem =
    room.players.length < (withBots ? 1 : 2)
      ? "Need at least 2 players"
      : notReady.length
        ? `Waiting for ${notReady.map((p) => p.name).join(", ")} to ready up`
        : "";

  const link =
    typeof window !== "undefined"
      ? `${window.location.origin}/room/${room.code}`
      : "";
  const share = async () => {
    const nav = navigator as Navigator & {
      share?: (d: ShareData) => Promise<void>;
    };
    if (nav.share) {
      try {
        await nav.share({
          title: "FLAGFALL",
          text: `Join my FLAGFALL room: ${room.code}`,
          url: link,
        });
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
          <button
            type="button"
            className="btn ghost code-share"
            onClick={share}
          >
            {copied ? "✓ Copied" : "🔗 Share"}
          </button>
          <div className="code-count">
            {room.players.length}/{MAX_PLAYERS} players
          </div>
        </div>
      </section>

      {/* both teams side by side, right under the room code */}
      <section className={`teams ${coop ? "coop" : ""}`}>
        {(coop ? (["red"] as Team[]) : (["red", "blue"] as Team[])).map(
          (team) => (
            <div key={team} className={`team-col team-${team}`}>
              <div className="team-head">
                {coop ? "Your squad" : TEAM_NAME[team]}
                <span className="team-head-right">
                  {!coop && me && me.team !== team && (
                    <button
                      type="button"
                      className={`btn tiny team-join team-${team}`}
                      disabled={busy || count(team) >= TEAM_CAP}
                      onClick={() => onLoadout(team, pickCls, pickGun)}
                    >
                      {count(team) >= TEAM_CAP ? "Full" : "Join"}
                    </button>
                  )}
                  <span>
                    {withBots
                      ? `${count(team)}/${Math.max(teamSize, count(team))}`
                      : count(team)}
                  </span>
                </span>
              </div>
              {room.players
                .filter((p) => coop || p.team === team)
                .map((p) => {
                  const isOnline = online.has(p.user_id) || p.user_id === myId;
                  return (
                    <div
                      key={p.user_id}
                      className={`player-card ${p.user_id === myId ? "me" : ""}`}
                    >
                      <span
                        className={`dot ${isOnline ? "on" : "off"}`}
                        title={isOnline ? "Online" : "Offline"}
                      />
                      <span className="pc-icon">{CLASS_ICON[p.class]}</span>
                      <span
                        className="pc-name"
                        title={p.user_id === myId ? `${p.name} (you)` : p.name}
                      >
                        {p.name}
                      </span>
                      <span
                        className="pc-gun"
                        style={
                          {
                            "--c": `#${weaponOf(p.weapon).ui.toString(16).padStart(6, "0")}`,
                          } as React.CSSProperties
                        }
                        title={weaponOf(p.weapon).name}
                      >
                        {weaponOf(p.weapon).name.split(" ")[0]}
                      </span>
                      <span
                        className={`pc-ready ${p.ready || p.user_id === room.host_id ? "yes" : ""}`}
                      >
                        {p.user_id === room.host_id
                          ? "HOST"
                          : p.ready
                            ? "READY"
                            : "…"}
                      </span>
                      {isHost && p.user_id !== myId && !isOnline && (
                        <button
                          type="button"
                          className="kick"
                          onClick={() => onKick(p.user_id)}
                          title="Remove offline player"
                        >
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
          ),
        )}
      </section>

      {/* Your picks: small cards; tap one to open its big picker, choosing closes it again */}
      <section className="picks">
        {room.mode && (
          <PickCard
            label="Game mode"
            open={open === "mode"}
            onClick={isHost ? () => toggle("mode") : undefined}
            accent={MODES[mode].color}
            art={<span className="pk-emoji">{MODES[mode].icon}</span>}
            value={MODES[mode].name}
            note={
              (withBots ? `${coop ? `Squad of ${teamSize}` : `${teamSize}v${teamSize}`} · ${draft.skill} bots · ` : "") +
              rulesLine(mode, rules) +
              (isHost ? "" : " · host picks")
            }
          />
        )}
        {room.map && (
          <PickCard
            label="Map"
            open={open === "map"}
            onClick={isHost ? () => toggle("map") : undefined}
            accent="#43e8ff"
            art={<span className="pk-emoji">🗺️</span>}
            value={
              room.map in MAPS
                ? MAPS[room.map as keyof typeof MAPS].name
                : "Random map"
            }
            note={isHost ? undefined : "Host picks"}
          />
        )}
        {me && (
          <PickCard
            label="Runner"
            open={open === "runner"}
            onClick={() => toggle("runner")}
            accent={CLASSES[pickCls].color}
            art={<span className="pk-emoji">{CLASS_ICON[pickCls]}</span>}
            value={CLASSES[pickCls].name}
          />
        )}
        {me && (
          <PickCard
            label="Laser gun"
            open={open === "gun"}
            onClick={() => toggle("gun")}
            accent={`#${WEAPONS[pickGun].ui.toString(16).padStart(6, "0")}`}
            art={
              gunArt[pickGun] ? (
                <img src={gunArt[pickGun]} alt="" />
              ) : (
                <span className="pk-emoji">🔫</span>
              )
            }
            value={WEAPONS[pickGun].name}
          />
        )}
      </section>

      {open === "runner" && me && (
        <section className="panel pick-big">
          <div className="row between">
            <h3>Your runner</h3>
            {!coop && (
              <button
                type="button"
                className={`btn small team-${other}`}
                disabled={!canSwitch || busy}
                onClick={() => onLoadout(other, pickCls, pickGun)}
                title={canSwitch ? "" : "That team is full"}
              >
                Switch to {TEAM_NAME[other]}
              </button>
            )}
          </div>
          <Swiper
            items={CLASS_IDS}
            value={pickCls}
            onChange={(c) => pick(c, pickGun)}
            accent={(c) => CLASSES[c].color}
            label={(c) => (
              <>
                <span className="cs-icon">{CLASS_ICON[c]}</span>{" "}
                {CLASSES[c].name}
              </>
            )}
            noun="runner"
          >
            <GaragePreview
              cls={pickCls}
              skin={me.skin ?? "standard"}
              effect={me.effect ?? "none"}
              team={me.team}
              weapon={pickGun}
            />
          </Swiper>
          <div className="muted small">{CLASSES[pickCls].tagline}</div>
          <button
            type="button"
            className="btn primary"
            onClick={() => choose("runner")}
          >
            ✓ Choose {CLASSES[pickCls].name}
          </button>
        </section>
      )}

      {open === "gun" && me && (
        <section className="panel pick-big">
          <h3>Your laser gun</h3>
          <GunSwipePicker value={pickGun} onChange={(w) => pick(pickCls, w)} />
          <button
            type="button"
            className="btn primary"
            onClick={() => choose("gun")}
          >
            ✓ Choose {WEAPONS[pickGun].name}
          </button>
        </section>
      )}

      {open === "map" && isHost && room.map && (
        <section className="panel pick-big">
          <h3>Map</h3>
          <MapPicker
            value={room.map as MapChoice}
            onChoose={(m) => {
              if (m !== room.map) onMap(m);
              advance("map");
            }}
            disabled={busy}
          />
        </section>
      )}

      {open === "mode" && isHost && room.mode && (
        <section className="panel pick-big">
          <h3>Game mode</h3>
          <details
            className="rules-panel lobby-rules mode-fold"
            open={modeOpen}
            onToggle={(e) => setModeOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary>
              <span>Mode</span>
              <small>{MODES[mode].name}</small>
            </summary>
            <ModePicker
              value={mode}
              onChange={(m) => {
                if (m !== mode) onMode(m);
              }}
              disabled={busy}
            />
          </details>
          {withBots && (
            <div className="mode-options">
              <StepSlider
                label={coop ? "Squad size" : "Match size"}
                stops={SIZE_STOPS}
                value={draft.size}
                onChange={(v) => changeOptions(v, draft.skill)}
                show={(v) => (
                  <>
                    <b className="v">
                      {coop
                        ? Math.max(v, red)
                        : `${Math.max(v, red, blue)}v${Math.max(v, red, blue)}`}
                    </b>
                    <small>
                      {bots("red") + bots("blue")
                        ? `${bots("red") + bots("blue")} bots fill in`
                        : "no bots"}
                    </small>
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
              <div className="muted small">
                Bots fill empty slots. Friends can join until the start.
              </div>
            </div>
          )}
          {onRules && mode !== "zombies" && (
            <RulesPanel mode={mode} rules={rules} withBots={withBots} onChange={changeRules} />
          )}
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => {
              setModeOpen(false);
              advance("mode");
            }}
          >
            ✓ Select {MODES[mode].name}
          </button>
        </section>
      )}

      {withBots && !room.mode && (
        <section className="panel">
          {isHost ? (
            <>
              <StepSlider
                label={coop ? "Squad size" : "Match size"}
                stops={SIZE_STOPS}
                value={draft.size}
                onChange={(v) => changeOptions(v, draft.skill)}
                show={(v) => (
                  <>
                    <b className="v">
                      {coop
                        ? Math.max(v, red)
                        : `${Math.max(v, red, blue)}v${Math.max(v, red, blue)}`}
                    </b>
                    <small>
                      {bots("red") + bots("blue")
                        ? `${bots("red") + bots("blue")} bots fill in`
                        : "no bots"}
                    </small>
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
                {coop
                  ? `Squad size: ${teamSize}`
                  : `Match size: ${teamSize}v${teamSize}`}
              </h3>
              <span className="muted small">
                {bots("red") + bots("blue")
                  ? `${bots("red") + bots("blue")} ${room.bot_skill} bots fill in`
                  : "no bots"}
              </span>
            </div>
          )}
          <div className="muted small">
            Empty slots are played by bots. More friends can still join until
            the match starts.
          </div>
        </section>
      )}

      {room.last_result && (
        <section className="panel last-result">
          Last match:{" "}
          {room.last_result.aborted
            ? "cancelled"
            : room.last_result.winner
              ? `${TEAM_NAME[room.last_result.winner]} won`
              : "draw"}{" "}
          ({room.last_result.scores.red}–{room.last_result.scores.blue})
        </section>
      )}

      {allDone && (
        <div className="sticky-cta lobby-cta">
          {isHost ? (
            <>
              <button
                type="button"
                className="btn primary big"
                disabled={!!startProblem || busy}
                onClick={onStart}
              >
                ▶ Start Match
              </button>
              {startProblem && (
                <div className="muted small center">{startProblem}</div>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className={`btn big ${me?.ready ? "ghost" : "primary"}`}
                disabled={busy}
                onClick={() => onReady(!me?.ready)}
              >
                {me?.ready ? "✓ Ready — tap to cancel" : "I’m Ready"}
              </button>
              <div className="muted small center">
                The host starts the match when everyone is ready.
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}

/** A small summary card for one lobby choice; tap to open its picker (host-only choices are info for others). */
function PickCard({
  label,
  value,
  art,
  accent,
  open,
  onClick,
  note,
}: {
  label: string;
  value: string;
  art: React.ReactNode;
  accent: string;
  open: boolean;
  onClick?: () => void;
  note?: string;
}) {
  return (
    <button
      type="button"
      className={`pick-card ${open ? "open" : ""} ${onClick ? "" : "info"}`}
      style={{ "--accent": accent } as React.CSSProperties}
      onClick={onClick}
      disabled={!onClick}
      aria-expanded={onClick ? open : undefined}
    >
      <span className="pk-art">{art}</span>
      <span className="pk-text">
        <span className="pk-label">{label}</span>
        <b className="pk-value">{value}</b>
        {note && <span className="pk-note">{note}</span>}
      </span>
      {onClick && (
        <span className="pk-chev" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      )}
    </button>
  );
}

const CAPTURE_STOPS = Array.from({ length: 10 }, (_, i) => i + 1);
const HILL_STOPS = [50, 75, 100, 150, 200, 300];
const LENGTH_STOPS = Array.from({ length: 14 }, (_, i) => (i + 2) * 60); // 2–15 minutes
const STYLE_STOPS = ["defensive", "balanced", "aggressive"];
const STYLE_NAME: Record<string, string> = { defensive: "Defensive", balanced: "Balanced", aggressive: "Aggressive" };
/** Defaults (the same as the game's own): first to 3, 6 minutes, balanced bots, roaming flags, 100 hill points. */
const RULE_DEFAULTS = { winScore: 3, matchTime: 360, botStyle: "balanced", coreSpawn: "roam", hillTarget: 100 } as const;

/** One line for the match rules (lobby cards). */
function rulesLine(mode: GameMode, r: RoomRules): string {
  const len = `${(r.matchTime ?? RULE_DEFAULTS.matchTime) / 60} min`;
  if (mode === "koth") return `${r.hillTarget ?? RULE_DEFAULTS.hillTarget} pts · ${len}`;
  if (mode === "zombies") return "survive the waves";
  return `first to ${r.winScore ?? RULE_DEFAULTS.winScore} · ${len}`;
}

/** The host's match rules, the same as Play vs Bots, in a fold-out panel. */
function RulesPanel({ mode, rules, withBots, onChange }: { mode: GameMode; rules: RoomRules; withBots: boolean; onChange: (r: RoomRules) => void }) {
  const win = rules.winScore ?? RULE_DEFAULTS.winScore;
  const len = rules.matchTime ?? RULE_DEFAULTS.matchTime;
  const style = rules.botStyle ?? RULE_DEFAULTS.botStyle;
  const spawn = rules.coreSpawn ?? RULE_DEFAULTS.coreSpawn;
  const hill = rules.hillTarget ?? RULE_DEFAULTS.hillTarget;
  const summary = mode === "koth" ? `${hill} pts · ${len / 60} min` : `First to ${win} · ${len / 60} min${withBots ? ` · ${STYLE_NAME[style]}` : ""}`;
  const lengthSlider = (
    <StepSlider
      label="Match length"
      stops={LENGTH_STOPS}
      value={len}
      onChange={(v) => onChange({ matchTime: v })}
      show={(v) => (
        <>
          <b className="v">{v / 60}</b>
          <small>min</small>
        </>
      )}
      tick={(v) => ((v / 60) % 3 === 0 || v === 120 ? String(v / 60) : "·")}
      speak={(v) => `${v / 60} minutes`}
    />
  );
  return (
    <details className="rules-panel lobby-rules">
      <summary>
        <span>Match rules</span>
        <small>{summary}</small>
      </summary>
      <div className="grid-2">
        {mode === "koth" ? (
          <>
            <StepSlider
              label="Points to win"
              stops={HILL_STOPS}
              value={hill}
              onChange={(v) => onChange({ hillTarget: v })}
              show={(v) => (
                <>
                  <b className="v">{v}</b>
                  <small>points · 1 a second on the hill</small>
                </>
              )}
              tick={(v) => String(v)}
              speak={(v) => `${v} points`}
            />
            {lengthSlider}
          </>
        ) : (
          <>
            <StepSlider
              label="Captures to win"
              stops={CAPTURE_STOPS}
              value={win}
              onChange={(v) => onChange({ winScore: v })}
              show={(v) => (
                <>
                  <b className="v">{v}</b>
                  <small>{v === 1 ? "first capture wins" : "captures"}</small>
                </>
              )}
              tick={(v) => String(v)}
              speak={(v) => `${v} ${v === 1 ? "capture" : "captures"}`}
            />
            {lengthSlider}
            {withBots && (
              <StepSlider
                label="Bot style"
                stops={STYLE_STOPS}
                value={style}
                onChange={(v) => onChange({ botStyle: v as RoomRules["botStyle"] })}
                show={(v) => <b className="v">{STYLE_NAME[v]}</b>}
                tick={(v) => STYLE_NAME[v]}
                grad="linear-gradient(90deg, #4cc9f0, #a04ad8 50%, #ff7a3d)"
              />
            )}
            <div>
              <h3>Flag spawns</h3>
              <div className="seg">
                {(
                  [
                    ["roam", "Roaming"],
                    ["base", "At base"],
                  ] as const
                ).map(([v, text]) => (
                  <button key={v} type="button" className={`seg-btn ${spawn === v ? "on" : ""}`} onClick={() => onChange({ coreSpawn: v })}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
