'use client';

// Main menu + solo/bot matches + progression. Used by the Next.js home page
// (with online hooks) and by the standalone playground build (without).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LocalDriver } from '../client/localDriver';
import { BOT_NAMES, type BotStyle } from '../game/bots';
import { CLASSES, CLASS_IDS, MAX_PER_TEAM, TEAM_COLORS } from '../game/constants';
import { EFFECTS, SKINS } from '../game/cosmetics';
import {
  ACHIEVEMENTS,
  applyMatch,
  equipped,
  isUnlocked,
  levelInfo,
  loadProfile,
  saveProfile,
  unlockHint,
  type MatchReward,
  type Profile,
} from '../game/progression';
import type { ClassId, GameMode, GameView, PlayerSetup, Team } from '../game/types';
import ClassPicker from './ClassPicker';
import GameScreen from './GameScreen';
import GaragePreview from './GaragePreview';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '../game/weapons';
import GunSelectScreen, { GunRail, GunSummary, renderThumbs } from './GunSelect';
import { gunsReady } from '../client/models';
import ModePicker, { MODES } from './ModePicker';
import { HERO_SRC, MenuBackdrop, MenuIcons } from './MenuArt';
import HowToPlay from './HowToPlay';
import { music } from '../client/music';
import { MusicToggle, SoundSettings } from './MusicControls';
import MapPicker, { resolveMap, type MapChoice } from './MapPicker';
import StepSlider from './StepSlider';
import { MAPS } from '../game/maps';
import Rewards from './Rewards';
import { CLASS_ICON, cleanName } from './ui';

export interface OnlineHooks {
  createRoom: (name: string) => Promise<string>;
  openRoom: (code: string) => void;
}

const DIFFICULTY = { Rookie: 0.1, Easy: 0.25, Normal: 0.55, Hard: 0.9, Expert: 1 } as const;
type Difficulty = keyof typeof DIFFICULTY;

export interface MatchConfig {
  cls: ClassId;
  team: Team;
  perTeam: number;
  difficulty: Difficulty;
  winScore: number;
  matchTime: number;
  botStyle: BotStyle;
  coreSpawn: 'roam' | 'base';
  map: MapChoice;
  mode?: GameMode;
  /** King of the Hill: points to win. */
  hillTarget?: number;
}

type Screen = 'home' | 'bots' | 'custom' | 'friends' | 'garage' | 'guns' | 'profile' | 'achievements';
const SCREENS: Screen[] = ['home', 'bots', 'custom', 'friends', 'garage', 'guns', 'profile', 'achievements'];

const DEFAULT_CFG: MatchConfig = {
  cls: 'scout',
  team: 'red',
  perTeam: 2,
  difficulty: 'Normal',
  winScore: 3,
  matchTime: 360,
  botStyle: 'balanced',
  coreSpawn: 'roam',
  map: 'neon',
};

function loadCfg(): MatchConfig {
  try {
    const c: MatchConfig = { ...DEFAULT_CFG, ...JSON.parse(localStorage.getItem('ff_cfg') || '{}') };
    if (c.map !== 'random' && !(c.map in MAPS)) c.map = DEFAULT_CFG.map;
    if (!(c.difficulty in DIFFICULTY)) c.difficulty = DEFAULT_CFG.difficulty;
    c.winScore = Math.max(1, Math.min(10, Math.round(Number(c.winScore) || 3)));
    c.matchTime = Math.max(120, Math.min(900, Math.round((Number(c.matchTime) || 360) / 60) * 60));
    if (!(['defensive', 'balanced', 'aggressive'] as string[]).includes(c.botStyle)) c.botStyle = DEFAULT_CFG.botStyle;
    return c;
  } catch {
    return DEFAULT_CFG;
  }
}

function buildPlayers(cfg: MatchConfig, profile: Profile): PlayerSetup[] {
  // Zombie Survival: you and a squad of bots, all on red (the undead come from the game itself)
  if (cfg.mode === 'zombies') cfg = { ...cfg, team: 'red' };
  const enemy: Team = cfg.team === 'red' ? 'blue' : 'red';
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const mine = equipped(profile, cfg.cls);
  const out: PlayerSetup[] = [
    { id: 'me', name: cleanName(profile.name) || 'You', team: cfg.team, cls: cfg.cls, skin: mine.skin, effect: mine.effect, weapon: mine.weapon },
  ];
  let n = 0;
  const pickCls = () => CLASS_IDS[(Math.random() * CLASS_IDS.length) | 0];
  const pickSkin = () => SKINS[(Math.random() * 5) | 0].id;
  // a third of bots keep the standard Pulse Blaster, the rest carry any gun
  const pickGun = () => (Math.random() < 0.34 ? 'pulse' : WEAPON_IDS[(Math.random() * WEAPON_IDS.length) | 0]);
  for (let i = 1; i < cfg.perTeam; i++) out.push({ id: `bot${n}`, name: names[n++], team: cfg.team, cls: pickCls(), skin: pickSkin(), weapon: pickGun() });
  if (cfg.mode !== 'zombies')
    for (let i = 0; i < cfg.perTeam; i++) out.push({ id: `bot${n}`, name: names[n++], team: enemy, cls: pickCls(), skin: pickSkin(), weapon: pickGun() });
  return out;
}

export default function GameApp({ online }: { online?: OnlineHooks }) {
  const [profile, setProfileState] = useState<Profile | null>(null);
  const [cfg, setCfg] = useState<MatchConfig>(DEFAULT_CFG);
  const [screen, setScreen] = useState<Screen>('home');
  const [match, setMatch] = useState<{ id: number; cfg: MatchConfig; mapId: string } | null>(null);
  const [reward, setReward] = useState<MatchReward | null>(null);
  // menu theme everywhere outside a match (GameScreen switches to the match theme)
  useEffect(() => {
    if (!match) music.play('menu');
  }, [match]);

  useEffect(() => {
    setProfileState(loadProfile());
    setCfg(loadCfg());
    const fromHash = () => {
      const h = location.hash.replace('#', '') as Screen;
      setScreen(SCREENS.includes(h) ? h : 'home');
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);

  const go = useCallback((s: Screen) => {
    setScreen(s);
    try {
      if (s === 'home') history.replaceState(null, '', location.pathname + location.search);
      else location.hash = s;
    } catch {
      /* sandboxed */
    }
    window.scrollTo?.(0, 0);
  }, []);

  const setProfile = useCallback((p: Profile) => {
    setProfileState(p);
    saveProfile(p);
  }, []);

  const updateCfg = (patch: Partial<MatchConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    try {
      localStorage.setItem('ff_cfg', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const start = (c: MatchConfig) => {
    setReward(null);
    if (profile && profile.loadout.cls !== c.cls) setProfile({ ...profile, loadout: { ...profile.loadout, cls: c.cls } });
    // 'random' is rolled once per match (a rematch rolls again)
    setMatch((m) => ({ id: (m?.id ?? 0) + 1, cfg: c, mapId: resolveMap(c.map) }));
  };

  const driver = useMemo(
    () =>
      match && profile
        ? new LocalDriver(buildPlayers(match.cfg, profile), 'me', DIFFICULTY[match.cfg.difficulty], {
            winScore: match.cfg.winScore,
            matchTime: match.cfg.matchTime,
            botStyle: match.cfg.botStyle,
            coreSpawn: match.cfg.coreSpawn,
            map: match.mapId,
            mode: match.cfg.mode ?? 'ctf',
            hillTarget: match.cfg.hillTarget,
          })
        : null,
    [match?.id], // eslint-disable-line
  );

  if (typeof window !== 'undefined' && driver) (window as unknown as { __ffDriver?: unknown }).__ffDriver = driver; // test hook

  const onMatchEnd = useCallback(
    (view: GameView) => {
      if (!profile) return;
      const me = view.players.find((p) => p.id === 'me');
      if (!me) return;
      const enemy: Team = me.team === 'red' ? 'blue' : 'red';
      const zombies = view.mode === 'zombies';
      const { profile: next, reward: r } = applyMatch(profile, {
        won: zombies ? null : view.winner === null || view.winner === undefined ? null : view.winner === me.team,
        // zombie kills earn their own XP and don't count toward lifetime tags
        stats: zombies ? { ...me.stats, tags: 0, turretTags: 0 } : me.stats,
        teamScore: view.scores[me.team],
        enemyScore: view.scores[enemy],
        mode: 'bots',
        gameMode: view.mode ?? 'ctf',
        waves: zombies ? Math.max(0, (view.zombies?.wave ?? 1) - 1) : undefined,
        zombieKills: zombies ? me.stats.tags : undefined,
      });
      setProfile(next);
      setReward(r);
    },
    [profile, setProfile],
  );

  if (!profile) return <main className="page center-page"><div className="spinner" /></main>;

  if (driver && match) {
    return (
      <GameScreen
        key={match.id}
        driver={driver}
        exitLabel="Quit to menu"
        onExit={() => {
          setMatch(null);
          go('home');
        }}
        onMatchEnd={onMatchEnd}
        endExtra={() => (reward ? <Rewards reward={reward} profile={profile} /> : null)}
        renderEnd={() => (
          <>
            <button type="button" className="btn primary" onClick={() => start(match.cfg)}>
              ↻ Rematch
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setMatch(null);
                go('home');
              }}
            >
              Menu
            </button>
          </>
        )}
      />
    );
  }

  const li = levelInfo(profile.xp);
  const back = (
    <button type="button" className="back" onClick={() => go('home')}>
      ← Menu
    </button>
  );

  // ------------------------------------------------------------------ screens
  if (screen === 'home') {
    // one tap: a standard 2v2 vs bots in your last-picked mode and map
    const quickMode = cfg.mode ?? 'ctf';
    const quick = () =>
      start({ ...DEFAULT_CFG, cls: profile.loadout.cls, team: Math.random() < 0.5 ? 'red' : 'blue', map: cfg.map, mode: quickMode, hillTarget: 100 });
    const quickMap = cfg.map === 'random' ? 'a random map' : (MAPS[cfg.map as keyof typeof MAPS]?.name ?? 'Neon Skyline');
    const tiles: { id: Screen; icon: keyof typeof MenuIcons; title: string; sub: string }[] = [
      { id: 'friends', icon: 'friends', title: 'Play With Friends', sub: online ? 'Private room code' : 'Needs the online app' },
      { id: 'bots', icon: 'robot', title: 'Play vs Bots', sub: 'Mode, map, bots & rules' },
      { id: 'garage', icon: 'helmet', title: 'Character Garage', sub: 'Laser guns, skins & trails' },
      { id: 'profile', icon: 'stats', title: 'Player Profile', sub: `${profile.wins}W · ${profile.losses}L` },
      { id: 'achievements', icon: 'trophy', title: 'Achievements', sub: `${profile.achievements.length}/${ACHIEVEMENTS.length} earned` },
    ];
    return (
      <div className="menu-root">
        <MenuBackdrop />
        <MusicToggle className="icon-btn menu-music" />
        <main className="page menu">
          {/* hero artwork: flag, logo, tagline, fortress and both teams charging */}
          <div className="menu-hero">
            <img src={HERO_SRC} alt="" draggable={false} />
            <h1 className="sr-only">FLAGFALL</h1>
            <p className="sr-only">Steal the flag. Run it home. Don’t get tagged.</p>
          </div>
          <button type="button" className="glow-btn pcard" onClick={() => go('profile')}>
            <span className="cham">
              <span className="lvl-badge hero-badge">{li.level}</span>
              <span className="pc-main">
                <b>{profile.name || 'Set your name'}</b>
                <span className="xp-bar slim gold">
                  <div style={{ width: `${Math.round((li.into / li.need) * 100)}%` }} />
                </span>
                <span className="pc-sub">
                  {li.into}/{li.need} XP to level {li.level + 1}
                </span>
              </span>
              <span className="pc-cls">{CLASS_ICON[profile.loadout.cls]}</span>
            </span>
          </button>
          <button type="button" className="glow-btn quick-hero" onClick={quick}>
            <span className="qh-wing l" aria-hidden="true" />
            <span className="qh-wing r" aria-hidden="true" />
            <span className="qh-frame" aria-hidden="true" />
            <span className="qh-face">
              <span className="qh-chev l" aria-hidden="true" />
              <span className="qh-chev r" aria-hidden="true" />
              <span className="qh-play" aria-hidden="true" />
              <span className="qh-text">
                <span className="qh-title">Quick Play</span>
                <small>
                  {quickMode === 'zombies' ? 'Zombie Survival, squad of 2' : `${MODES[quickMode].name} · 2v2 vs bots`} · {quickMap}
                </small>
              </span>
            </span>
          </button>
          <div className="tiles hero-tiles">
            {tiles.map((t, i) => (
              <button key={t.id} type="button" className={`glow-btn tile-hero ${i % 2 ? 'blue' : 'red'}`} onClick={() => go(t.id)}>
                <span className="cham">
                  <span className="tile-icon">{MenuIcons[t.icon]}</span>
                  <span className="tile-text">
                    <span className="tile-title">{t.title}</span>
                    <span className="tile-sub">{t.sub}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
          <HowToPlay />
        </main>
      </div>
    );
  }

  if (screen === 'friends') {
    return <FriendsScreen back={back} online={online} profile={profile} setProfile={setProfile} />;
  }

  // (the old Custom Match screen is folded in here; its link still works)
  if (screen === 'bots' || screen === 'custom') {
    const mode = cfg.mode ?? 'ctf';
    const rulesSummary =
      mode === 'zombies'
        ? 'Endless waves'
        : mode === 'koth'
          ? `First to ${cfg.hillTarget ?? 100} · ${cfg.matchTime / 60} min`
          : `First to ${cfg.winScore} · ${cfg.matchTime / 60} min · ${STYLE_NAME[cfg.botStyle]}`;
    return (
      <main className="page">
        <header className="page-head">
          {back}
          <h2>Play vs Bots</h2>
        </header>
        <section className="panel">
          <h3>Game mode</h3>
          <ModePicker value={cfg.mode ?? 'ctf'} onChange={(m) => updateCfg({ mode: m })} />
        </section>
        <section className="panel">
          <h3>Your class</h3>
          <ClassPicker value={cfg.cls} onChange={(c) => updateCfg({ cls: c })} team={cfg.team} skins={profile.loadout.skin} />
        </section>
        <section className="panel">
          <h3>Your laser gun</h3>
          <GunRail
            value={equipped(profile, cfg.cls).weapon}
            equipped={equipped(profile, cfg.cls).weapon}
            onChange={(w) => setProfile({ ...profile, loadout: { ...profile.loadout, weapon: w } })}
          />
          <GunSummary id={equipped(profile, cfg.cls).weapon} />
        </section>
        <section className="panel">
          <h3>Map</h3>
          <MapPicker value={cfg.map} onChange={(m) => updateCfg({ map: m })} />
        </section>
        <section className="panel grid-2">
          {mode !== 'zombies' && (
            <Seg label="Team" value={cfg.team} options={[['red', 'RED'], ['blue', 'BLUE']]} onChange={(v) => updateCfg({ team: v as Team })} teamStyle />
          )}
          <SizeSlider value={cfg.perTeam} onChange={(n) => updateCfg({ perTeam: n })} squad={mode === 'zombies'} />
          <StepSlider
            label="Bot skill"
            stops={DIFF_STOPS}
            value={cfg.difficulty}
            onChange={(v) => updateCfg({ difficulty: v })}
            show={(v) => <b className="v">{v}</b>}
            tick={(v) => v}
            grad="linear-gradient(90deg, #3ddc97, #ffd23f 50%, #ff3b5c)"
          />
        </section>
        {mode !== 'zombies' && (
        <details className="panel rules-panel">
          <summary>
            <span>Match rules</span>
            <small>{rulesSummary}</small>
          </summary>
          <div className="grid-2">
          {mode === 'koth' && (
            <>
              <StepSlider
                label="Points to win"
                stops={HILL_STOPS}
                value={cfg.hillTarget ?? 100}
                onChange={(v) => updateCfg({ hillTarget: v })}
                show={(v) => (
                  <>
                    <b className="v">{v}</b>
                    <small>points · 1 a second on the hill</small>
                  </>
                )}
                tick={(v) => String(v)}
                speak={(v) => `${v} points`}
              />
              <StepSlider
                label="Match length"
                stops={LENGTH_STOPS}
                value={cfg.matchTime}
                onChange={(v) => updateCfg({ matchTime: v })}
                show={(v) => (
                  <>
                    <b className="v">{v / 60}</b>
                    <small>min</small>
                  </>
                )}
                tick={(v) => ((v / 60) % 3 === 0 || v === 120 ? String(v / 60) : '·')}
                speak={(v) => `${v / 60} minutes`}
              />
            </>
          )}
          {mode === 'ctf' && (
            <>
              <StepSlider
                label="Captures to win"
                stops={CAPTURE_STOPS}
                value={cfg.winScore}
                onChange={(v) => updateCfg({ winScore: v })}
                show={(v) => (
                  <>
                    <b className="v">{v}</b>
                    <small>{v === 1 ? 'first capture wins' : 'captures'}</small>
                  </>
                )}
                tick={(v) => String(v)}
                speak={(v) => `${v} ${v === 1 ? 'capture' : 'captures'}`}
              />
              <StepSlider
                label="Match length"
                stops={LENGTH_STOPS}
                value={cfg.matchTime}
                onChange={(v) => updateCfg({ matchTime: v })}
                show={(v) => (
                  <>
                    <b className="v">{v / 60}</b>
                    <small>min</small>
                  </>
                )}
                tick={(v) => ((v / 60) % 3 === 0 || v === 120 ? String(v / 60) : '·')}
                speak={(v) => `${v / 60} minutes`}
              />
              <StepSlider
                label="Bot style"
                stops={STYLE_STOPS}
                value={cfg.botStyle}
                onChange={(v) => updateCfg({ botStyle: v })}
                show={(v) => <b className="v">{STYLE_NAME[v]}</b>}
                tick={(v) => STYLE_NAME[v]}
                grad="linear-gradient(90deg, #4cc9f0, #a04ad8 50%, #ff7a3d)"
              />
              <Seg
                label="Flag spawns"
                value={cfg.coreSpawn}
                options={[
                  ['roam', 'Roaming'],
                  ['base', 'At base'],
                ]}
                onChange={(v) => updateCfg({ coreSpawn: v as 'roam' | 'base' })}
              />
            </>
          )}
          </div>
        </details>
        )}
        <button type="button" className="btn primary big sticky-cta" onClick={() => start(cfg)}>
          ▶ Start Match
        </button>
      </main>
    );
  }

  if (screen === 'garage') return <GarageScreen back={back} profile={profile} setProfile={setProfile} onGuns={() => go('guns')} />;
  if (screen === 'guns')
    return (
      <GunSelectScreen
        back={
          <button type="button" className="back" onClick={() => go('garage')}>
            ← Garage
          </button>
        }
        profile={profile}
        setProfile={setProfile}
      />
    );

  if (screen === 'profile') {
    const total = profile.matches || 1;
    const stats: [string, string | number][] = [
      ['Matches', profile.matches],
      ['Wins', profile.wins],
      ['Losses', profile.losses],
      ['Draws', profile.draws],
      ['Win rate', `${Math.round((profile.wins / total) * 100)}%`],
      ['Captures', profile.stats.captures],
      ['Steals', profile.stats.steals],
      ['Tags', profile.stats.tags],
      ['Returns', profile.stats.returns],
      ['Turret hits', profile.stats.turretTags],
      ['Abilities used', profile.stats.abilities],
      ['Best captures', profile.bestCaptures],
    ];
    return (
      <main className="page">
        <header className="page-head">
          {back}
          <h2>Player Profile</h2>
        </header>
        <section className="panel profile-head">
          <span className="lvl-badge big">{li.level}</span>
          <div className="grow">
            <label className="field">
              <span>Player name</span>
              <input
                value={profile.name}
                maxLength={16}
                placeholder="e.g. NovaRunner"
                onChange={(e) => setProfile({ ...profile, name: e.target.value.slice(0, 16) })}
              />
            </label>
            <div className="xp-bar">
              <div style={{ width: `${Math.round((li.into / li.need) * 100)}%` }} />
            </div>
            <div className="muted small">
              {profile.xp} XP total · {li.need - li.into} XP to level {li.level + 1}
            </div>
          </div>
        </section>
        <SoundSettings />
        <section className="stat-grid">
          {stats.map(([k, v]) => (
            <div key={k} className="stat">
              <b>{v}</b>
              <span>{k}</span>
            </div>
          ))}
        </section>
        <p className="muted small center">Progress is saved on this device. Rewards are cosmetic only.</p>
      </main>
    );
  }

  // achievements
  return (
    <main className="page">
      <header className="page-head">
        {back}
        <h2>Achievements</h2>
      </header>
      <section className="badge-grid">
        {ACHIEVEMENTS.map((a) => {
          const got = profile.achievements.includes(a.id);
          const pr = a.progress?.(profile);
          return (
            <div key={a.id} className={`badge ${got ? 'got' : ''}`}>
              <span className="badge-icon">{a.icon}</span>
              <b>{a.name}</b>
              <span className="muted small">{a.desc}</span>
              {!got && pr && (
                <span className="badge-progress">
                  <span className="xp-bar slim">
                    <div style={{ width: `${Math.round((pr.have / pr.need) * 100)}%` }} />
                  </span>
                  <span className="small">
                    {pr.have}/{pr.need}
                  </span>
                </span>
              )}
              {got && <span className="badge-done">Earned</span>}
            </div>
          );
        })}
      </section>
    </main>
  );
}

/** Team size picker: drag from 1v1 to 8v8. */
const DIFF_STOPS = Object.keys(DIFFICULTY) as Difficulty[];
const CAPTURE_STOPS = Array.from({ length: 10 }, (_, i) => i + 1);
const HILL_STOPS = [50, 75, 100, 150, 200, 300];
const LENGTH_STOPS = Array.from({ length: 14 }, (_, i) => (i + 2) * 60); // 2–15 minutes
const STYLE_STOPS: BotStyle[] = ['defensive', 'balanced', 'aggressive'];
const STYLE_NAME: Record<BotStyle, string> = { defensive: 'Defensive', balanced: 'Balanced', aggressive: 'Aggressive' };

function SizeSlider({ value, onChange, squad }: { value: number; onChange: (n: number) => void; squad?: boolean }) {
  const min = 1;
  const max = MAX_PER_TEAM;
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="size-slider">
      <div className="size-head">
        <h3>{squad ? 'Squad size' : 'Match size'}</h3>
        {squad ? (
          <span className="size-value">
            <b className="r">{value}</b>
            <small>{value === 1 ? 'just you' : `you + ${value - 1} bot${value > 2 ? 's' : ''}`}</small>
          </span>
        ) : (
          <span className="size-value">
            <b className="r">{value}</b>
            <span>v</span>
            <b className="b">{value}</b>
            <small>{value * 2} players</small>
          </span>
        )}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={squad ? 'Squad size' : 'Players per team'}
        aria-valuetext={`${value} versus ${value}`}
        style={{ ['--p' as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
      <div className="size-ticks" aria-hidden="true">
        {Array.from({ length: max - min + 1 }, (_, i) => i + min).map((n) => (
          <span key={n} className={n === value ? 'on' : ''}>
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

function Seg({
  label,
  value,
  options,
  onChange,
  teamStyle,
}: {
  label: string;
  value: string;
  options: string[][];
  onChange: (v: string) => void;
  teamStyle?: boolean;
}) {
  return (
    <div>
      <h3>{label}</h3>
      <div className="seg">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            className={`seg-btn ${teamStyle ? `team-${v}` : ''} ${value === v ? 'on' : ''}`}
            onClick={() => onChange(v)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function FriendsScreen({
  back,
  online,
  profile,
  setProfile,
}: {
  back: React.ReactNode;
  online?: OnlineHooks;
  profile: Profile;
  setProfile: (p: Profile) => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const name = cleanName(profile.name);
  return (
    <main className="page">
      <header className="page-head">
        {back}
        <h2>Play With Friends</h2>
      </header>
      {online ? (
        <section className="panel">
          <label className="field">
            <span>Player name</span>
            <input value={profile.name} maxLength={16} onChange={(e) => setProfile({ ...profile, name: e.target.value.slice(0, 16) })} />
          </label>
          <button
            type="button"
            className="btn red big"
            disabled={!name || busy}
            onClick={async () => {
              setBusy(true);
              setErr('');
              try {
                online.openRoom(await online.createRoom(name));
              } catch (e) {
                setErr((e as Error).message);
                setBusy(false);
              }
            }}
          >
            {busy ? 'Creating room…' : '＋ Create Private Room'}
          </button>
          <form
            className="join-row"
            onSubmit={(e) => {
              e.preventDefault();
              const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
              if (c.length === 5 && name) online.openRoom(c);
            }}
          >
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))}
              placeholder="ROOM CODE"
              aria-label="Room code"
            />
            <button type="submit" className="btn blue" disabled={code.length !== 5 || !name}>
              Join
            </button>
          </form>
          {!name && <div className="muted small">Enter a name to play online.</div>}
          {err && <div className="error">{err}</div>}
        </section>
      ) : (
        <section className="panel">
          <h3>Online rooms</h3>
          <p>
            This practice build runs entirely in your browser. Private rooms for up to 8 friends on separate phones need the full
            FLAGFALL app with its Supabase backend and game server (see the README in the project).
          </p>
          <p className="muted small">Everything else — bots, custom matches, the garage and progression — works right here.</p>
        </section>
      )}
    </main>
  );
}

function GarageScreen({
  back,
  profile,
  setProfile,
  onGuns,
}: {
  back: React.ReactNode;
  profile: Profile;
  setProfile: (p: Profile) => void;
  onGuns: () => void;
}) {
  const [gunArt, setGunArt] = useState<Partial<Record<WeaponId, string>>>({});
  useEffect(() => {
    const t = setTimeout(() => setGunArt(renderThumbs()), 60);
    void gunsReady().then(() => setGunArt(renderThumbs()));
    return () => clearTimeout(t);
  }, []);
  const [cls, setCls] = useState<ClassId>(profile.loadout.cls);
  const [team, setTeam] = useState<Team>('red');
  const eq = equipped(profile, cls);
  const [previewSkin, setPreviewSkin] = useState(eq.skin);
  const [previewFx, setPreviewFx] = useState(eq.effect);
  useEffect(() => {
    const e = equipped(profile, cls);
    setPreviewSkin(e.skin);
    setPreviewFx(e.effect);
  }, [cls]); // eslint-disable-line

  const equipSkin = (id: string) => {
    setPreviewSkin(id);
    const s = SKINS.find((x) => x.id === id)!;
    if (isUnlocked(s, profile)) setProfile({ ...profile, loadout: { ...profile.loadout, skin: { ...profile.loadout.skin, [cls]: id } } });
  };
  const equipFx = (id: string) => {
    setPreviewFx(id);
    const f = EFFECTS.find((x) => x.id === id)!;
    if (isUnlocked(f, profile)) setProfile({ ...profile, loadout: { ...profile.loadout, effect: id } });
  };

  return (
    <main className="page">
      <header className="page-head">
        {back}
        <h2>Character Garage</h2>
      </header>
      <section className="panel garage-stage">
        <ClassSwiper cls={cls} onChange={setCls}>
          <GaragePreview cls={cls} skin={previewSkin} effect={previewFx} team={team} weapon={eq.weapon} />
        </ClassSwiper>
        <div className="garage-side">
          <div className="seg">
            {(['red', 'blue'] as Team[]).map((t) => (
              <button key={t} type="button" className={`seg-btn team-${t} ${team === t ? 'on' : ''}`} onClick={() => setTeam(t)}>
                {t.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="muted small">{CLASSES[cls].tagline}</div>
          <div className="small">
            <b style={{ color: CLASSES[cls].color }}>{CLASSES[cls].ability.name}</b> — {CLASSES[cls].ability.desc}
          </div>
          {CLASSES[cls].ability2 && (
            <div className="small">
              <b style={{ color: CLASSES[cls].color }}>{CLASSES[cls].ability2!.name}</b> — {CLASSES[cls].ability2!.desc}
            </div>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={profile.loadout.cls === cls}
            onClick={() => setProfile({ ...profile, loadout: { ...profile.loadout, cls } })}
          >
            {profile.loadout.cls === cls ? '✓ Main class' : 'Set as main class'}
          </button>
        </div>
      </section>
      <section className="panel gun-row" style={{ '--gun': `#${WEAPONS[eq.weapon].ui.toString(16).padStart(6, '0')}` } as React.CSSProperties}>
        <span className="gun-row-art">{gunArt[eq.weapon] ? <img src={gunArt[eq.weapon]} alt="" /> : null}</span>
        <span className="gun-row-text">
          <span className="small muted">Laser gun</span>
          <b>{WEAPONS[eq.weapon].name}</b>
          <span className="small">{WEAPONS[eq.weapon].short}</span>
        </span>
        <button type="button" className="btn primary" onClick={onGuns}>
          Change gun ›
        </button>
      </section>
      <section className="panel">
        <h3>Skins</h3>
        <div className="item-grid">
          {SKINS.map((s) => {
            const ok = isUnlocked(s, profile);
            const on = eq.skin === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`item ${on ? 'on' : ''} ${ok ? '' : 'locked'} ${previewSkin === s.id ? 'previewing' : ''}`}
                onClick={() => equipSkin(s.id)}
              >
                <span
                  className="swatch"
                  style={{
                    background: `linear-gradient(135deg, ${TEAM_COLORS[team].main} 0 45%, #${s.metal.toString(16).padStart(6, '0')} 45% 80%, #${s.visor
                      .toString(16)
                      .padStart(6, '0')} 80%)`,
                  }}
                />
                <b>{s.name}</b>
                <span className="small muted">{ok ? (on ? 'Equipped' : 'Tap to equip') : `🔒 ${unlockHint(s)}`}</span>
              </button>
            );
          })}
        </div>
      </section>
      <section className="panel">
        <h3>Trail effects</h3>
        <div className="item-grid">
          {EFFECTS.map((f) => {
            const ok = isUnlocked(f, profile);
            const on = eq.effect === f.id;
            return (
              <button
                key={f.id}
                type="button"
                className={`item ${on ? 'on' : ''} ${ok ? '' : 'locked'} ${previewFx === f.id ? 'previewing' : ''}`}
                onClick={() => equipFx(f.id)}
              >
                <span
                  className="swatch"
                  style={{
                    background: f.colors.length
                      ? `linear-gradient(90deg, ${f.colors.map((c) => (c === 'team' ? TEAM_COLORS[team].glow : `#${c.toString(16).padStart(6, '0')}`)).join(', ')})`
                      : 'rgba(255,255,255,0.08)',
                  }}
                />
                <b>{f.name}</b>
                <span className="small muted">{ok ? (on ? 'Equipped' : 'Tap to equip') : `🔒 ${unlockHint(f)}`}</span>
              </button>
            );
          })}
        </div>
        <p className="muted small">Locked items can be previewed. Everything here is cosmetic.</p>
      </section>
    </main>
  );
}


/** Garage: swipe the runner left / right to switch class (arrows and dots for taps and desktops). */
function ClassSwiper({ cls, onChange, children }: { cls: ClassId; onChange: (c: ClassId) => void; children: React.ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number; horiz: boolean | null } | null>(null);
  const [hint, setHint] = useState(() => {
    try {
      return localStorage.getItem('ff_swiped') !== '1';
    } catch {
      return true;
    }
  });
  const i = CLASS_IDS.indexOf(cls);
  const step = (dir: 1 | -1) => {
    const next = CLASS_IDS[(i + dir + CLASS_IDS.length) % CLASS_IDS.length];
    onChange(next);
    // the new runner slides in from the side you swiped toward
    stage.current?.animate(
      [
        { transform: `translateX(${dir * 60}px)`, opacity: 0.2 },
        { transform: 'translateX(0)', opacity: 1 },
      ],
      { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
    if (hint) {
      setHint(false);
      try {
        localStorage.setItem('ff_swiped', '1');
      } catch {
        /* private mode */
      }
    }
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (stage.current) stage.current.style.transform = '';
    if (d.horiz && Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
  };
  return (
    <div
      className="class-swiper"
      style={{ '--accent': CLASSES[cls].color } as React.CSSProperties}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horiz: null };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (d.horiz === null && Math.hypot(dx, dy) > 8) d.horiz = Math.abs(dx) > Math.abs(dy);
        if (d.horiz && stage.current) stage.current.style.transform = `translateX(${dx * 0.35}px)`; // follows your finger a little
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className="cs-name">
        <span className="cs-icon">{CLASS_ICON[cls]}</span> {CLASSES[cls].name}
      </div>
      <div ref={stage} className="cs-stage">
        {children}
      </div>
      <button type="button" className="cs-arrow l" aria-label="Previous runner" onClick={() => step(-1)}>
        ‹
      </button>
      <button type="button" className="cs-arrow r" aria-label="Next runner" onClick={() => step(1)}>
        ›
      </button>
      <div className="cs-dots" aria-hidden="true">
        {CLASS_IDS.map((c) => (
          <span key={c} className={c === cls ? 'on' : ''} style={{ '--c': CLASSES[c].color } as React.CSSProperties} />
        ))}
      </div>
      {hint && <div className="cs-hint">← Swipe to switch runner →</div>}
    </div>
  );
}
