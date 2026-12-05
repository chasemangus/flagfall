'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { sound, type Sfx } from '../client/audio';
import { music } from '../client/music';
import { MusicToggle } from './MusicControls';
import type { Action, DriverStatus, GameDriver } from '../client/driver';
import { CameraRig, headingOf } from '../client/camera';
import { gateState } from '../game/levels';
import { AIM_VERT_ASSIST, aimFromCamera } from '../game/aim';
import { attachKeyboard } from '../client/input';
import { Renderer } from '../client/renderer';
import { DANCERS,
  BASE_POS,
  CORE_SPOTS,
  CLASSES,
  HALF_D,
  HALF_W,
  ISLANDS,
  BOUNDS,
  JUMP_PADS,
  LASER_GATES,
  PILLARS,
  TOWERS,
  WARPS,
  PLATFORMS,
  RAMPS,
  TAG_RANGE,
  TAG_COOLDOWN,
  TEAM_COLORS,
  TURRET_HEAT_MAX,
  TURRET_MOUNT_RANGE,
  TURRET_SHOT_GAP,
  TURRET_OVERHEAT,
  UPPER_Y,
  TOP_Y,
  WALLS,
} from '../game/constants';
import type { GameEvent, GameView, PlayerView, Team } from '../game/types';
import Icon from './icons';
import { weaponOf, type WeaponId } from '../game/weapons';
import TouchControls, { buzz, type ButtonState } from './TouchControls';
import { CLASS_ICON, TEAM_NAME, fmtTime } from './ui';

interface Props {
  driver: GameDriver;
  onExit: () => void;
  exitLabel?: string;
  /** Buttons shown on the end screen (rematch, back to lobby…). */
  renderEnd: (view: GameView) => ReactNode;
  /** Extra content on the end screen (XP, level-ups, new badges). */
  endExtra?: (view: GameView) => ReactNode;
  /** Called once when the match ends (e.g. to record progression). */
  onMatchEnd?: (view: GameView) => void;
}

interface Toast {
  id: number;
  text: string;
  color: string;
}
interface Banner {
  id: number;
  text: string;
  sub?: string;
  color: string;
}

interface Hud {
  view: GameView;
  me: PlayerView | undefined;
  status: DriverStatus;
}

let toastId = 0;

const SHOT_SFX = { pulse: 'blaster', twin: 'twin', lance: 'lance', cryo: 'cryo', scatter: 'scatter', nova: 'nova' } as const satisfies Record<WeaponId, Sfx>;

export default function GameScreen({ driver, onExit, exitLabel = 'Leave', renderEnd, endExtra, onMatchEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [board, setBoard] = useState(false);
  const [muted, setMuted] = useState(sound.muted);
  const [touch, setTouch] = useState(false);
  const [showEnd, setShowEnd] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [rig] = useState(() => new CameraRig(driver.myTeam));
  if (typeof window !== 'undefined') (window as unknown as { __ffRig?: CameraRig }).__ffRig = rig; // test hook
  const onMatchEndRef = useRef(onMatchEnd);
  onMatchEndRef.current = onMatchEnd;
  const [camMode, setCamMode] = useState(rig.mode);
  const raw = useRef({ x: 0, z: 0 });
  /** Gun pitch from the camera tilt (radians, + = up). */
  const aimRef = useRef(0);
  const turnAxis = useRef(0);
  /** When the base was last hit (for the HUD flash) and last announced (so the alarm isn't spammy). */
  const baseHitAt = useRef(0);
  const baseAlertAt = useRef(0);

  const pushToast = useCallback((text: string, color = '#fff') => {
    const id = ++toastId;
    setToasts((t) => [...t.slice(-2), { id, text, color }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);
  const pushBanner = useCallback((text: string, color: string, sub?: string, ms = 1600) => {
    const id = ++toastId;
    setBanner({ id, text, color, sub });
    setTimeout(() => setBanner((b) => (b && b.id === id ? null : b)), ms);
  }, []);

  // Stick input is stored raw and rotated by the camera every frame.
  const onMove = useCallback((mx: number, mz: number) => {
    raw.current = { x: mx, z: mz };
  }, []);
  const onLook = useCallback((dx: number, dy: number) => rig.look(dx, dy, performance.now(), 0.0085), [rig]); // touch: a short swipe turns a good amount
  // Online, the server's 'blast' event arrives a beat after the tap: play the shot sound
  // right away when the blaster is ready, and skip the echo when the event lands.
  const viewRef = useRef<GameView | null>(null);
  const localShotAt = useRef(0);
  const pendingShots = useRef(0);
  const fireFeedback = useCallback(() => {
    const v = viewRef.current;
    const me = v?.players.find((p) => p.id === driver.myId);
    if (!v || !me || !me.alive || me.carrying || me.turret !== null || me.stunned || me.airborne || me.tagReadyAt > v.time + 0.05) return;
    const now = performance.now();
    if (now - localShotAt.current < weaponOf(me.weapon).cooldown * 1000 - 20) return;
    localShotAt.current = now;
    pendingShots.current = Math.min(pendingShots.current + 1, 3);
    sound.play(SHOT_SFX[weaponOf(me.weapon).id]);
  }, [driver]);
  const onFireHold = useCallback((held: boolean) => driver.setFire?.(held), [driver]);
  const onAction = useCallback(
    (a: Action) => {
      sound.unlock();
      if (a === 'tag') fireFeedback();
      driver.press(a);
    },
    [driver, fireFeedback],
  );

  useEffect(() => {
    setTouch(window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new Renderer(canvas, driver.myId, driver.myTeam, rig);
    (window as unknown as { __ffRenderer?: unknown }).__ffRenderer = renderer; // test hook
    const detachKeys = attachKeyboard({
      move: (x, z) => {
        raw.current = { x, z };
      },
      turn: (axis) => {
        turnAxis.current = axis;
      },
      action: (a) => {
        sound.unlock();
        if (a === 'tag') fireFeedback();
        driver.press(a);
      },
      fire: (held) => driver.setFire?.(held),
      toggleScoreboard: () => setBoard((b) => !b),
      toggleMute: () => {
        sound.setMuted(!sound.muted);
        setMuted(sound.muted);
      },
    });
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock);
    // Mouse look: click the game to capture the mouse (Esc releases); drag works as a fallback.
    let dragging = false;
    const onCanvasDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      dragging = true;
      try {
        const req = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (req && typeof req.catch === 'function') req.catch(() => undefined);
      } catch {
        /* pointer lock not allowed here: drag to look instead */
      }
    };
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === canvas) rig.look(e.movementX, e.movementY, performance.now(), 0.0035);
      else if (dragging && e.buttons & 1) rig.look(e.movementX, e.movementY, performance.now(), 0.005);
    };
    const onMouseUp = () => {
      dragging = false;
    };
    canvas.addEventListener('pointerdown', onCanvasDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    let lastView: GameView | null = null;
    driver.start();

    let raf = 0;
    let last = performance.now();
    let lastHud = 0;
    let lastBeep = -1;
    let endShown = false;
    let endTimer: ReturnType<typeof setTimeout> | null = null;
    const myId = driver.myId;
    const myTeam = driver.myTeam;

    const name = (v: GameView, id: string) => (id === myId ? 'You' : (v.players.find((p) => p.id === id)?.name ?? '???'));

    const react = (events: GameEvent[], v: GameView) => {
      const play = (s: Sfx) => sound.play(s);
      for (const e of events) {
        switch (e.t) {
          case 'tag':
            if (v.mode === 'zombies') {
              const biter = v.players.find((p) => p.id === e.by);
              if (e.victim === myId) {
                play('tagged');
                buzz(60);
                pushBanner('BITTEN!', '#7dff6a', `by a ${biter?.name ?? 'zombie'} — back in 6 seconds`, 1800);
              } else if (biter?.zombie) {
                play('tagged');
                pushToast(`${name(v, e.victim)} was bitten!`, '#7dff6a');
              } else if (e.by === myId) play('tag'); // a zombie dropped (the kill counter shows it)
              break;
            }
            if (e.victim === myId) {
              play('tagged');
              buzz(45);
              pushBanner(
                e.turret ? 'BLASTED!' : 'TAGGED!',
                '#ff5577',
                `by ${name(v, e.by)}${e.turret ? '’s turret' : ''} — respawning…`,
                1600,
              );
            } else {
              play('tag');
              pushToast(
                `${name(v, e.by)} ${e.turret ? 'blasted' : 'tagged'} ${name(v, e.victim)}${e.turret ? ' with a turret' : ''}`,
                TEAM_COLORS[teamOf(v, e.by)].glow,
              );
            }
            break;
          case 'fell':
            if (e.lava) {
              if (e.id === myId) {
                play('burn');
                buzz(70);
                pushBanner('BURNED!', '#ff7a2a', 'You walked into the lava — respawning…', 1700);
              } else {
                play('burn');
                pushToast(`${name(v, e.id)} fell in the lava!`, TEAM_COLORS[teamOf(v, e.id)].glow);
              }
            } else if (e.id === myId) {
              play('tagged');
              buzz(60);
              pushBanner('YOU FELL!', '#ffb347', 'Mind the edges — respawning…', 1600);
            } else pushToast(`${name(v, e.id)} fell off the edge!`, TEAM_COLORS[teamOf(v, e.id)].glow);
            break;
          case 'mount':
            if (e.by === myId) {
              play('mount');
              pushToast('Turret online — push left/right to swing the guns, then FIRE', '#bff8ff');
            } else if (teamOf(v, e.by) !== myTeam) {
              pushToast(`Enemy on the ${e.turret === 1 ? 'north' : 'south'} turret!`, '#ffaaaa');
            }
            break;
          case 'fire':
            play('zap');
            break;
          case 'launch':
            if (e.by === myId) play('launch');
            break;
          case 'warp':
            if (e.by === myId) {
              play('warp');
              pushToast('Secret passage! Warped across the map', '#d4b8ff');
            }
            break;
          case 'overheat': {
            const t = v.turrets.find((x) => x.id === e.turret);
            if (t?.operator === myId) {
              play('overheat');
              pushToast('Turret overheated!', '#ff8a5c');
            }
            break;
          }
          case 'whiff':
            if (e.by === myId) play('whiff');
            break;
          case 'blast':
            if (e.by === myId) {
              // already played on the tap; only play shots the tap didn't predict
              if (pendingShots.current > 0 && performance.now() - localShotAt.current < 1000) pendingShots.current--;
              else {
                pendingShots.current = 0;
                play(SHOT_SFX[weaponOf(v.players.find((x) => x.id === myId)?.weapon).id]);
              }
            }
            else {
              const o = v.players.find((x) => x.id === e.by);
              const me2 = v.players.find((x) => x.id === myId);
              if (o && me2 && Math.hypot(o.x - me2.x, o.z - me2.z) < 22) play('blasterFar');
            }
            break;
          case 'explosion': {
            const me2 = v.players.find((x) => x.id === myId);
            if (e.by === myId || (me2 && Math.hypot(e.x - me2.x, e.z - me2.z) < 30)) play('boom');
            if (e.by === myId) buzz(30);
            break;
          }
          case 'wave':
            play('alarm');
            pushBanner(`WAVE ${e.wave}`, '#7dff6a', `${e.count} zombies incoming${e.wave === 3 ? ' — runners join in' : e.wave === 5 ? ' — watch out for brutes' : ''}`, 2200);
            break;
          case 'waveClear':
            play('capture');
            pushBanner('WAVE CLEARED', '#ffd23f', e.heal ? `Base repaired +${Math.round(e.heal)} · next wave in 8 seconds` : 'Next wave in 8 seconds — regroup!', 2000);
            break;
          case 'baseHit': {
            baseHitAt.current = performance.now();
            if (performance.now() - baseAlertAt.current > 7000) {
              baseAlertAt.current = performance.now();
              play('alarm');
              buzz(40);
              pushToast(e.hp <= 30 ? 'The base is about to fall!' : 'Zombies are attacking the base!', '#ff7a4d');
            }
            break;
          }
          case 'zombieHit':
            if (e.by === myId) play('zap');
            break;
          case 'hillMoved':
            play('alarm');
            pushBanner('THE HILL MOVED', '#ffc83d', 'Follow the beam and take it!', 1700);
            break;
          case 'hillOwner':
            if (e.contested) pushToast('The hill is contested!', '#ffc83d');
            else if (e.team === myTeam) {
              play('steal');
              pushToast('Your team holds the hill! +1 a second', TEAM_COLORS[myTeam].glow);
            } else if (e.team) {
              play('alarm');
              pushToast(`${TEAM_NAME[e.team]} holds the hill — push them off!`, TEAM_COLORS[e.team].glow);
            }
            break;
          case 'guardPush':
            if (e.id === myId) {
              buzz(20);
              pushToast('No camping on your flag — guard it from outside the ring', '#ffd166');
            }
            break;
          case 'frozen':
            if (e.victim === myId) {
              play('freeze');
              buzz(40);
              pushBanner('FROZEN!', '#9fe8ff', `by ${name(v, e.by)}'s Cryo Ray — 3 seconds`, 1500);
            } else if (e.by === myId) {
              play('freeze');
              pushToast(`Froze ${name(v, e.victim)} — tag them!`, '#9fe8ff');
            } else if (teamOf(v, e.victim) !== myTeam) pushToast(`${name(v, e.by)} froze ${name(v, e.victim)}`, '#9fe8ff');
            break;
          case 'zapped':
            if (e.victim === myId) {
              play('zap');
              buzz(25);
              pushToast(`Zapped by ${name(v, e.by)} — stunned!`, '#ffd166');
            } else if (e.by === myId) {
              play('zap');
              pushToast(`Zapped ${name(v, e.victim)} (can't tag them on their half)`, '#ffd166');
            }
            break;
          case 'shieldBlock':
            play('shield');
            pushToast(`${name(v, e.victim)}'s shield blocked a tag`, '#7fe7ff');
            break;
          case 'steal':
            if (e.by === myId) {
              play('steal');
              pushBanner('YOU HAVE THE FLAG!', TEAM_COLORS[myTeam].glow, 'Run back to your base!', 2200);
            } else if (e.core === myTeam) {
              play('alarm');
              pushBanner('FLAG STOLEN!', '#ff5577', `${name(v, e.by)} has your flag — tag them!`, 2200);
            } else {
              play('steal');
              pushToast(`${name(v, e.by)} stole the ${TEAM_NAME[e.core]} flag!`, TEAM_COLORS[myTeam].glow);
            }
            break;
          case 'pickup':
            play(e.core === myTeam ? 'alarm' : 'steal');
            pushToast(`${name(v, e.by)} grabbed the ${TEAM_NAME[e.core]} flag`, TEAM_COLORS[e.core].glow);
            if (e.by === myId) pushBanner('YOU HAVE THE FLAG!', TEAM_COLORS[myTeam].glow, 'Run back to your base!');
            break;
          case 'capture':
            if (e.team === myTeam) {
              play('capture');
              buzz(30);
              pushBanner(`${TEAM_NAME[e.team]} SCORES!`, TEAM_COLORS[e.team].glow, `${name(v, e.by)} captured the flag`, 2400);
            } else {
              play('enemyCapture');
              pushBanner(`${TEAM_NAME[e.team]} SCORES`, TEAM_COLORS[e.team].glow, `${name(v, e.by)} captured your flag`, 2400);
            }
            {
              // the captured core reappears at a new spot
              const lost = e.team === 'red' ? 'blue' : 'red';
              const c = v.cores.find((x) => x.team === lost);
              const spot = c ? CORE_SPOTS[lost][c.spot] : undefined;
              if (spot && v.coreSpawn !== 'base')
                pushToast(`${lost === myTeam ? 'Your' : 'Enemy'} flag moved to the ${spot.name}`, TEAM_COLORS[lost].glow);
            }
            break;
          case 'drop':
            play('drop');
            pushToast(`${TEAM_NAME[e.core]} flag dropped!`, TEAM_COLORS[e.core].glow);
            break;
          case 'return':
            play('return');
            pushToast(`${name(v, e.by)} returned the ${TEAM_NAME[e.core]} flag`, TEAM_COLORS[e.core].glow);
            break;
          case 'autoReturn':
            play('return');
            pushToast(`${TEAM_NAME[e.core]} flag returned home`, TEAM_COLORS[e.core].glow);
            break;
          case 'ability':
            if (e.by === myId) play('ability');
            else if (e.kind === 'pulse' && e.team !== myTeam) pushToast('Enemy radar pulse — you are revealed!', '#ffd23f');
            else if (e.kind === 'pulse') pushToast(`${name(v, e.by)} pulsed radar — enemies revealed`, '#ffd23f');
            break;
          case 'denied':
            if (e.by === myId) {
              play('denied');
              pushToast("Can't do that here", '#ffaaaa');
            }
            break;
          case 'trapped':
            play('trapped');
            pushToast(e.victim === myId ? 'You hit a trap!' : `${name(v, e.victim)} hit a trap!`, '#ffee55');
            break;
          case 'powerup':
            if (e.by === myId) {
              play('powerup');
              pushToast(
                e.kind === 'speed' ? 'Speed boost: double speed!' : e.kind === 'shield' ? 'Shield up!' : 'Abilities recharged!',
                '#fff3a0',
              );
            }
            break;
          case 'respawn':
            if (e.id === myId) play('respawn');
            break;
          case 'phase':
            if (e.phase === 'playing') {
              play('go');
              pushBanner('GO!', '#ffffff', 'First team to 3 captures wins', 1200);
            } else if (e.phase === 'overtime') {
              play('alarm');
              pushBanner('OVERTIME', '#ffd23f', 'Next capture wins!', 2500);
            }
            break;
          case 'win':
            play(e.team === myTeam ? 'win' : e.team === null ? 'enemyCapture' : 'lose');
            break;
        }
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // Camera: arrow-key turning, turret follow, gentle auto-follow on phones.
      if (turnAxis.current) rig.turn(turnAxis.current * 2.4 * dt, now);
      const meNow = lastView?.players.find((p) => p.id === myId);
      const tNow = meNow?.turret != null ? lastView?.turrets.find((x) => x.id === meNow.turret) : undefined;
      if (tNow) rig.follow(headingOf(tNow.aimX, tNow.aimZ), 5, dt);
      else if (isTouch && meNow?.moving) rig.autoFollow(raw.current.x, raw.current.z, dt, now);
      const w = rig.toWorld(raw.current.x, raw.current.z);
      driver.setMove(w.mx, w.mz);
      // the camera's tilt aims the gun up / down (overhead view: level)
      const aim = rig.mode === 'chase' ? aimFromCamera(rig.pitch) : 0;
      aimRef.current = aim;
      driver.setAim?.(aim);
      renderer.setAim(aim);
      const res = driver.frame(now);
      if (!res) return;
      const { view, events } = res;
      lastView = view;
      viewRef.current = view;
      if (events.length) {
        react(events, view);
        renderer.handleEvents(events, view);
      }
      renderer.update(view, dt);
      if (view.phase === 'countdown') {
        const n = Math.ceil(view.phaseEndsAt - view.time);
        if (n !== lastBeep && n > 0 && n <= 3) {
          lastBeep = n;
          sound.play('beep');
        }
      }
      if (view.phase === 'ended' && !endShown) {
        endShown = true;
        onMatchEndRef.current?.(view);
        endTimer = setTimeout(() => setShowEnd(true), 1800);
      }
      if (now - lastHud > 100) {
        lastHud = now;
        drawMinimap(miniRef.current, view, myId, rig);
        setHud({ view, me: view.players.find((p) => p.id === myId), status: driver.status() });
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      if (endTimer) clearTimeout(endTimer);
      detachKeys();
      window.removeEventListener('pointerdown', unlock);
      canvas.removeEventListener('pointerdown', onCanvasDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (document.pointerLockElement === canvas) document.exitPointerLock?.();
      driver.stop();
      renderer.dispose();
    };
  }, [driver, pushBanner, pushToast, rig, fireFeedback]);

  const v = hud?.view;
  const me = hud?.me;

  // Soundtrack: the match theme, turned up when a flag is on the move, in overtime or the final
  // 30 seconds; it fades out at the final whistle so the win / lose jingle rings out.
  useEffect(() => {
    music.play('match');
    return () => music.play('menu');
  }, []);
  const phase = v?.phase;
  const flagMoving =
    v?.mode === 'zombies'
      ? v.zombies?.state === 'wave'
      : v?.mode === 'koth'
        ? !!v.hill?.contested || !!v.hill?.owner
        : !!v?.cores.some((c) => c.state === 'carried');
  const finalSeconds = !!v && v.phase === 'playing' && v.phaseEndsAt - v.time < 30;
  useEffect(() => {
    if (!phase) return;
    if (phase === 'ended') music.play(null);
    else {
      music.play('match');
      music.setIntensity(phase === 'overtime' || flagMoving || finalSeconds ? 2 : 1);
    }
  }, [phase, flagMoving, finalSeconds]);
  const netStatus = hud?.status ?? driver.status();
  const cls = me ? CLASSES[me.cls] : null;
  const t = v?.time ?? 0;
  const ready = (readyAt: number, cd: number) => (readyAt <= t ? 1 : Math.max(0, 1 - (readyAt - t) / cd));
  const secs = (readyAt: number) => Math.max(0, readyAt - t);
  const myGun = weaponOf(me?.weapon);
  // Someone you could tag right now (in reach, or in the blaster's sights): FIRE lights up.
  const inReach =
    !!me &&
    me.alive &&
    !me.carrying &&
    !me.airborne &&
    !!v?.players.some((o) => {
      if (o.team === me.team || !o.alive || o.hidden || o.invuln || o.field || o.airborne) return false;
      const legal = o.carrying !== null || o.turret !== null || (me.team === 'red' ? o.x < 0 : o.x > 0);
      const dx = o.x - me.x;
      const dz = o.z - me.z;
      const d = Math.hypot(dx, dz);
      if (d <= TAG_RANGE && o.level === me.level) return legal;
      // the Cryo Ray is worth firing at anyone not already frozen; other guns want a taggable target
      const worth = myGun.freeze > 0 ? !o.frozen : legal;
      // in the sights: in front, in range, and near where the gun is tilted
      const tilt = Math.abs(Math.atan2(o.y - me.y, d) - aimRef.current) <= AIM_VERT_ASSIST + (d < 4 ? 0.35 : 0);
      return worth && tilt && d <= myGun.range * 0.85 && (dx * me.fx + dz * me.fz) / d >= Math.cos((myGun.assistDeg * Math.PI) / 180);
    });
  const tagBtn: ButtonState = {
    hot: inReach,
    label: me?.carrying ? 'CARRYING' : 'FIRE',
    icon: me?.carrying ? 'flag' : 'blaster',
    ready: me ? ready(me.tagReadyAt, Math.max(me.tagReadyAt - t > myGun.cooldown + 0.05 ? TAG_COOLDOWN : 0, myGun.cooldown)) : 1,
    disabled: !!me?.carrying,
  };
  const abBtn: ButtonState = cls
    ? {
        label: cls.ability.name,
        icon: cls.ability.key,
        ready: me ? ready(me.abReadyAt, cls.ability.cooldown) : 1,
        secs: me ? secs(me.abReadyAt) : 0,
      }
    : { label: '…', ready: 1 };
  const ab2Btn: ButtonState | undefined =
    cls?.ability2 && me
      ? {
          label: cls.ability2.name,
          icon: cls.ability2.key,
          ready: ready(me.ab2ReadyAt, cls.ability2.cooldown),
          secs: secs(me.ab2ReadyAt),
        }
      : undefined;

  // Turret context
  const myTurret = me?.turret != null ? v?.turrets.find((x) => x.id === me.turret) : undefined;
  const nearTurret =
    me && !myTurret && v && me.alive && me.level === 1 && me.y > UPPER_Y - 0.1 && !me.carrying
      ? v.turrets.find((x) => !x.operator && Math.hypot(x.x - me.x, x.z - me.z) <= TURRET_MOUNT_RANGE)
      : undefined;
  const overheated = !!myTurret && t < myTurret.overheatedUntil;
  const fireBtn: ButtonState | undefined = myTurret
    ? {
        label: overheated ? 'HOT' : 'FIRE',
        icon: 'fire',
        secs: overheated ? myTurret.overheatedUntil - t : undefined,
        ready: overheated ? Math.max(0, 1 - (myTurret.overheatedUntil - t) / TURRET_OVERHEAT) : ready(myTurret.readyAt, TURRET_SHOT_GAP),
      }
    : undefined;
  const useBtn: ButtonState | undefined = myTurret
    ? { label: 'EXIT', icon: 'exit', ready: 1 }
    : nearTurret
      ? { label: 'MOUNT', icon: 'use', ready: 1 }
      : undefined;
  // the kids can dance (stops when you move or act)
  const danceBtn: ButtonState | undefined =
    me && DANCERS.includes(me.cls) && me.alive && !myTurret && !me.airborne && v?.phase !== 'ended'
      ? { label: me.dancing ? 'STOP' : 'DANCE', icon: 'dance', ready: 1 }
      : undefined;
  const heatPct = myTurret ? (overheated ? 100 : Math.round((myTurret.heat / TURRET_HEAT_MAX) * 100)) : 0;

  const myStatus = me ? (myTurret ? (overheated ? 'Overheated — cooling down…' : 'Turret: left/right to swing, up/down to tilt the guns (shoot either floor), hold FIRE for automatic fire') : statusLine(me, v!)) : '';
  const winnerText =
    v?.phase !== 'ended'
      ? ''
      : v.mode === 'zombies'
        ? v.zombies?.lost === 'base'
          ? `BASE DESTROYED AT WAVE ${v.zombies?.wave ?? 1}`
          : `OVERRUN AT WAVE ${v.zombies?.wave ?? 1}`
        : v.winner
          ? `${TEAM_NAME[v.winner]} TEAM WINS!`
          : 'DRAW!';

  return (
    <div className="game-root">
      <canvas ref={canvasRef} className="game-canvas" />

      {v && v.mode === 'zombies' && v.zombies && (
        <div className="hud-top hud-zombies">
          <div className="zw-wave">
            <span>WAVE</span>
            <b>{Math.max(1, v.zombies.wave)}</b>
          </div>
          <div className="timer">
            <div className="timer-phase">
              {v.phase === 'countdown' ? 'GET READY' : v.phase === 'ended' ? 'OVERRUN' : v.zombies.state === 'break' ? 'NEXT WAVE IN' : 'ZOMBIES LEFT'}
            </div>
            <div className="timer-clock">
              {v.phase === 'ended'
                ? '—'
                : v.zombies.state === 'break'
                  ? Math.max(0, Math.ceil((Number.isFinite(v.zombies.nextAt) ? v.zombies.nextAt : v.time + 3) - v.time))
                  : v.zombies.alive + v.zombies.toSpawn}
            </div>
            {v.zombies.baseMax > 0 && (
              <div
                className={`zw-hp ${v.zombies.baseHp / v.zombies.baseMax <= 0.3 ? 'low' : ''} ${baseHitAt.current > performance.now() - 600 ? 'hit' : ''}`}
                aria-label={`Base health ${Math.ceil((v.zombies.baseHp / v.zombies.baseMax) * 100)} percent`}
              >
                <span>BASE</span>
                <i>
                  <em style={{ width: `${(v.zombies.baseHp / v.zombies.baseMax) * 100}%` }} />
                </i>
              </div>
            )}
          </div>
          <div className="zw-wave kills">
            <span>KILLS</span>
            <b>{v.zombies.kills}</b>
          </div>
        </div>
      )}
      {v && v.mode === 'koth' && v.hill && (
        <div className="hud-top hud-koth">
          <div className={`score score-red ${driver.myTeam === 'red' ? 'mine' : ''}`}>
            <div className="score-col">
              <span className="score-num">{v.scores.red}</span>
              <span className="hill-bar red">
                <i style={{ width: `${Math.min(100, (v.scores.red / v.hill.target) * 100)}%` }} />
              </span>
            </div>
          </div>
          <div className="timer">
            <div className={`timer-phase ${v.phase === 'overtime' ? 'ot' : ''}`}>
              {v.phase === 'countdown' ? 'GET READY' : v.phase === 'overtime' ? 'OVERTIME' : v.phase === 'ended' ? 'FINAL' : `FIRST TO ${v.hill.target}`}
            </div>
            <div className={`timer-clock ${v.phase === 'playing' && v.phaseEndsAt - v.time < 30 ? 'low' : ''}`}>
              {v.phase === 'ended' ? '0:00' : fmtTime(v.phaseEndsAt - v.time)}
            </div>
            <div
              className={`hill-pill ${v.hill.contested ? 'contested' : v.hill.owner ?? 'free'}`}
              style={v.hill.owner ? ({ '--c': TEAM_COLORS[v.hill.owner].main } as React.CSSProperties) : undefined}
            >
              👑 {v.hill.contested ? 'CONTESTED' : v.hill.owner ? `${TEAM_NAME[v.hill.owner]} HOLDS` : 'HILL OPEN'}
              {Number.isFinite(v.hill.moveAt) && v.phase !== 'ended' && <small> · moves in {Math.max(0, Math.ceil(v.hill.moveAt - v.time))}s</small>}
            </div>
          </div>
          <div className={`score score-blue ${driver.myTeam === 'blue' ? 'mine' : ''}`}>
            <div className="score-col">
              <span className="score-num">{v.scores.blue}</span>
              <span className="hill-bar blue">
                <i style={{ width: `${Math.min(100, (v.scores.blue / v.hill.target) * 100)}%` }} />
              </span>
            </div>
          </div>
        </div>
      )}
      {v && (v.mode ?? 'ctf') === 'ctf' && (
        <div className="hud-top">
          <div className={`score score-red ${driver.myTeam === 'red' ? 'mine' : ''}`}>
            <CoreIcon team="red" view={v} />
            <div className="score-col">
              <span className="score-num">{v.scores.red}</span>
              <Pips n={v.winScore} filled={v.scores.red} />
            </div>
          </div>
          <div className="timer">
            <div className={`timer-phase ${v.phase === 'overtime' ? 'ot' : ''}`}>
              {v.phase === 'countdown'
                ? 'GET READY'
                : v.phase === 'overtime'
                  ? 'OVERTIME'
                  : v.phase === 'ended'
                    ? 'FINAL'
                    : `FIRST TO ${v.winScore}`}
            </div>
            <div className={`timer-clock ${v.phase === 'playing' && v.phaseEndsAt - v.time < 30 ? 'low' : ''}`}>
              {v.phase === 'ended' ? '0:00' : fmtTime(v.phaseEndsAt - v.time)}
            </div>
          </div>
          <div className={`score score-blue ${driver.myTeam === 'blue' ? 'mine' : ''}`}>
            <div className="score-col">
              <span className="score-num">{v.scores.blue}</span>
              <Pips n={v.winScore} filled={v.scores.blue} />
            </div>
            <CoreIcon team="blue" view={v} />
          </div>
        </div>
      )}

      <div className="hud-left">
        {v && (
          <div className="roster">
            {v.players
              .filter((p) => p.team === driver.myTeam)
              .map((p) => (
                <div key={p.id} className={`roster-item ${p.id === driver.myId ? 'me' : ''}`}>
                  <span className="roster-icon">{CLASS_ICON[p.cls]}</span>
                  <span className="roster-name">{p.id === driver.myId ? 'You' : p.name}</span>
                  <span className="roster-flags">
                    {!p.connected && <span title="Disconnected">⚡</span>}
                    {!p.alive && <span title="Tagged">💀</span>}
                    {p.carrying && <span title="Carrying the flag">⚑</span>}
                    {p.shielded && <span title="Shielded">🛡</span>}
                    {p.stunned && <span title="Stunned">💫</span>}
                  </span>
                </div>
              ))}
          </div>
        )}
        <div className="toasts">
          {toasts.map((x) => (
            <div key={x.id} className="toast" style={{ color: x.color }}>
              {x.text}
            </div>
          ))}
        </div>
      </div>

      <div className="hud-right">
        <div className="minimap-wrap">
          <canvas ref={miniRef} className="minimap" width={368} height={224} />
        </div>
        <div className="hud-buttons">
          <button
            type="button"
            className="icon-btn"
            aria-label="Switch camera"
            title={camMode === 'chase' ? 'Overhead view' : 'Behind-the-player view'}
            onClick={() => {
              rig.mode = rig.mode === 'chase' ? 'overhead' : 'chase';
              setCamMode(rig.mode);
            }}
          >
            {camMode === 'chase' ? '🛰️' : '🎥'}
          </button>
          <button type="button" className="icon-btn" onClick={() => setBoard((b) => !b)} aria-label="Scoreboard">
            📋
          </button>
          <MusicToggle />
          <button
            type="button"
            className="icon-btn"
            aria-label="Mute"
            onClick={() => {
              sound.unlock();
              sound.setMuted(!sound.muted);
              setMuted(sound.muted);
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button type="button" className="icon-btn" onClick={() => setConfirmExit(true)} aria-label={exitLabel}>
            ✕
          </button>
        </div>
        {v?.revealActive && <div className="reveal-pill">RADAR ACTIVE</div>}
      </div>

      {myStatus && v?.phase !== 'ended' && <div className="status-line">{myStatus}</div>}

      {v?.phase === 'countdown' && (
        <div className="countdown" key={`cd-${Math.ceil(v.phaseEndsAt - v.time)}`}>
          {Math.max(1, Math.ceil(v.phaseEndsAt - v.time))}
        </div>
      )}

      {banner && (
        <div className="banner" key={`banner-${banner.id}`} style={{ color: banner.color }}>
          <div className="banner-text">{banner.text}</div>
          {banner.sub && <div className="banner-sub">{banner.sub}</div>}
        </div>
      )}

      {(netStatus === 'connecting' || netStatus === 'reconnecting') && (
        <div className="net-overlay">
          <div className="spinner" />
          {netStatus === 'connecting' ? 'Connecting to match…' : 'Connection lost — reconnecting…'}
        </div>
      )}

      {myTurret && (
        <div className={`heat ${overheated ? 'hot' : ''}`}>
          <span>HEAT</span>
          <div className="heat-bar">
            <div style={{ width: `${heatPct}%` }} />
          </div>
        </div>
      )}

      {v?.phase !== 'ended' && (
        <TouchControls
          onMove={onMove}
          onAction={onAction}
          onFireHold={onFireHold}
          tag={fireBtn ?? tagBtn}
          ability={myTurret ? undefined : abBtn}
          ability2={myTurret ? undefined : ab2Btn}
          use={useBtn}
          dance={danceBtn}
          showStick={touch}
          onLook={onLook}
        />
      )}
      {!touch && v?.phase !== 'ended' && (
        <div className="key-hints">
          <b>Click</b> + mouse to look · <b>←/→</b> turn ·{' '}
          <b>WASD</b> move · <b>Space</b> fire · <b>E</b> {cls?.ability.name ?? 'ability'}
          {cls?.ability2 ? (
            <>
              {' '}
              · <b>Q</b> {cls.ability2.name}
            </>
          ) : null}{' '}
          {danceBtn ? (
            <>
              {' '}
              · <b>G</b> dance
            </>
          ) : null}
          {useBtn ? (
            <>
              {' '}
              · <b>F</b> {myTurret ? 'leave turret' : 'mount turret'}
            </>
          ) : null}{' '}
          · <b>Tab</b> scores · <b>M</b> mute
        </div>
      )}

      {(board || showEnd) && v && (
        <div className={`overlay ${showEnd ? 'end' : ''}`} onClick={() => !showEnd && setBoard(false)}>
          <div className="panel scoreboard" onClick={(e) => e.stopPropagation()}>
            {showEnd && (
              <div className="victory">
                <div className="victory-title" style={{ color: v.mode === 'zombies' ? '#7dff6a' : v.winner ? TEAM_COLORS[v.winner].glow : '#fff' }}>
                  {winnerText}
                </div>
                <div className="victory-sub">
                  {v.mode === 'zombies'
                    ? `Survived ${Math.max(0, (v.zombies?.wave ?? 1) - 1)} full wave${(v.zombies?.wave ?? 1) - 1 === 1 ? '' : 's'} · ${v.zombies?.kills ?? 0} zombies dropped`
                    : v.winner === driver.myTeam
                      ? 'Victory! Great run.'
                      : v.winner
                        ? 'Defeat — get them next time.'
                        : 'Nobody broke through.'}
                </div>
                {v.mode !== 'zombies' && (
                  <div className="victory-score">
                    <span style={{ color: TEAM_COLORS.red.main }}>{v.scores.red}</span>
                    <span className="dash">—</span>
                    <span style={{ color: TEAM_COLORS.blue.main }}>{v.scores.blue}</span>
                  </div>
                )}
                <Mvp view={v} />
              </div>
            )}
            {!showEnd && (
              <div className="board-head">
                {v.mode === 'zombies' ? (
                  <>
                    <span style={{ color: '#7dff6a' }}>WAVE {Math.max(1, v.zombies?.wave ?? 1)}</span>
                    <span className="muted">{v.zombies?.kills ?? 0} zombies dropped</span>
                  </>
                ) : (
                  <>
                    <span style={{ color: TEAM_COLORS.red.glow }}>RED {v.scores.red}</span>
                    <span className="muted">{v.phase === 'ended' ? 'FINAL' : fmtTime(v.phaseEndsAt - v.time)}</span>
                    <span style={{ color: TEAM_COLORS.blue.glow }}>{v.scores.blue} BLUE</span>
                  </>
                )}
              </div>
            )}
            <div className={`board-teams ${v.players.length > 8 ? 'dense' : ''}`}>
              {(v.mode === 'zombies' ? (['red'] as Team[]) : (['red', 'blue'] as Team[])).map((team) => (
                <div key={team} className={`board-team board-${team}`}>
                  <div className="board-team-head">
                    <span>{v.mode === 'zombies' ? 'SQUAD' : TEAM_NAME[team]}</span>
                    {v.mode === 'ctf' || !v.mode ? (
                      <span className="board-cols">
                        <span title="Captures">CAP</span>
                        <span title="Steals">STL</span>
                        <span title="Tags">TAG</span>
                      </span>
                    ) : (
                      <span className="board-cols">
                        <span />
                        <span title="Times tagged">{v.mode === 'zombies' ? 'BIT' : 'OUT'}</span>
                        <span title={v.mode === 'zombies' ? 'Zombies dropped' : 'Tags'}>{v.mode === 'zombies' ? 'KILL' : 'TAG'}</span>
                      </span>
                    )}
                  </div>
                  {v.players
                    .filter((p) => p.team === team)
                    .sort((a, b) => score(b) - score(a))
                    .map((p) => (
                      <div key={p.id} className={`board-row ${p.id === driver.myId ? 'me' : ''}`}>
                        <span className="board-name">
                          <span className="board-cls">{CLASS_ICON[p.cls]}</span>
                          {p.id === driver.myId ? `${p.name} (you)` : p.name}
                          {!p.connected && <span className="offline"> offline</span>}
                        </span>
                        {v.mode === 'ctf' || !v.mode ? (
                          <span className="board-cols">
                            <b>{p.stats.captures}</b>
                            <span>{p.stats.steals}</span>
                            <span>{p.stats.tags}</span>
                          </span>
                        ) : (
                          <span className="board-cols">
                            <span />
                            <span>{p.stats.tagged}</span>
                            <b>{p.stats.tags}</b>
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              ))}
            </div>
            {showEnd && endExtra?.(v)}
            {showEnd ? (
              <div className="end-actions">{renderEnd(v)}</div>
            ) : (
              <button type="button" className="btn ghost" onClick={() => setBoard(false)}>
                Close
              </button>
            )}
          </div>
        </div>
      )}

      {confirmExit && (
        <div className="overlay" onClick={() => setConfirmExit(false)}>
          <div className="panel small" onClick={(e) => e.stopPropagation()}>
            <h3>Leave the match?</h3>
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setConfirmExit(false)}>
                Keep playing
              </button>
              <button type="button" className="btn danger" onClick={onExit}>
                {exitLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const score = (p: PlayerView) => p.stats.captures * 5 + p.stats.steals * 2 + p.stats.tags + p.stats.returns;

function Pips({ n, filled }: { n: number; filled: number }) {
  return (
    <span className="pips">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < filled ? 'on' : ''} />
      ))}
    </span>
  );
}

function teamOf(v: GameView, id: string): Team {
  return v.players.find((p) => p.id === id)?.team ?? 'red';
}

function statusLine(me: PlayerView, v: GameView) {
  if (v.phase === 'countdown')
    return v.mode === 'zombies'
      ? `You are ${CLASSES[me.cls].name} — stick together and survive the waves!`
      : v.mode === 'koth'
        ? `You are ${CLASSES[me.cls].name} on ${TEAM_NAME[me.team]} — take the hill and hold it!`
        : `You are ${CLASSES[me.cls].name} on ${TEAM_NAME[me.team]} — steal the enemy flag!`;
  if (!me.connected) return 'Reconnecting…';
  if (!me.alive) return `${v.mode === 'zombies' ? 'Back on your feet' : 'Respawning'} in ${Math.max(0, Math.ceil(me.respawnAt - v.time))}…`;
  if (v.mode === 'koth' && v.hill) {
    const onHill = me.level === v.hill.level && Math.hypot(me.x - v.hill.x, me.z - v.hill.z) <= v.hill.r;
    if (onHill) return v.hill.contested ? 'On the hill — contested! Clear them off' : 'On the hill — holding it scores +1 a second';
  }
  if (me.stunned) return 'Stunned!';
  if (me.carrying) return 'Carrying the flag — get home! (you can’t tag)';
  const myCore = v.cores.find((c) => c.team === me.team);
  if (myCore?.state === 'carried') return 'Your flag is stolen — tag the carrier!';
  if (myCore?.state === 'dropped') return 'Your flag is on the ground — touch it to return it!';
  if (me.cloaked) return 'Cloaked — enemies can’t see you';
  if (me.shielded) return 'Shielded';
  if (me.level === 2 && me.y > TOP_Y - 0.1) return 'Sky spine — top floor, boost lane +15% speed';
  if (me.level === 1 && me.y > UPPER_Y - 0.1) return 'Skybridge — boost lane +15% speed';
  return '';
}

function CoreIcon({ team, view }: { team: Team; view: GameView }) {
  const c = view.cores.find((x) => x.team === team)!;
  const label = c.state === 'home' ? 'safe' : c.state === 'carried' ? 'stolen' : `${Math.max(0, Math.ceil(c.returnAt - view.time))}s`;
  return (
    <span className={`core-icon core-${c.state}`} style={{ color: TEAM_COLORS[team].main }}>
      <Icon name="flag" size={16} />
      <small>{label}</small>
    </span>
  );
}

function Mvp({ view }: { view: GameView }) {
  const scored = view.players
    .map((p) => ({ p, s: p.stats.captures * 5 + p.stats.steals * 2 + p.stats.tags + p.stats.returns }))
    .sort((a, b) => b.s - a.s)[0];
  if (!scored || scored.s === 0) return null;
  return (
    <div className="mvp">
      ★ MVP: <b style={{ color: TEAM_COLORS[scored.p.team].glow }}>{scored.p.name}</b> — {scored.p.stats.captures} cap ·{' '}
      {scored.p.stats.steals} steal · {scored.p.stats.tags} tag
    </div>
  );
}

function drawMinimap(c: HTMLCanvasElement | null, v: GameView, myId: string, rig: CameraRig) {
  if (!c) return;
  const g = c.getContext('2d');
  if (!g) return;
  const W = c.width;
  const H = c.height;
  const k = W / 192; // drawing scale (canvas is 2x for crisp lines)
  const sx = W / (HALF_W * 2);
  const sz = H / (HALF_D * 2);
  const X = (x: number) => (x + HALF_W) * sx;
  const Z = (z: number) => (z + HALF_D) * sz;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(4,7,20,0.92)';
  g.fillRect(0, 0, W, H);
  if (BOUNDS.length) {
    // shaped arena: cliffs dark, the playable ground lighter
    g.fillStyle = 'rgba(1,2,8,0.95)';
    g.fillRect(0, 0, W, H);
    // one path for every shape, filled once: the union reads as a single area (no stacked overlaps)
    g.fillStyle = 'rgba(110,130,160,0.5)';
    g.beginPath();
    for (const i of BOUNDS) {
      if ('r' in i) {
        g.moveTo(X(i.x) + i.r * sx, Z(i.z));
        g.ellipse(X(i.x), Z(i.z), i.r * sx, i.r * sz, 0, 0, Math.PI * 2);
      } else g.rect(X(i.x - i.hw), Z(i.z - i.hd), i.hw * 2 * sx, i.hd * 2 * sz);
    }
    g.fill('nonzero');
  }
  if (ISLANDS.length) {
    // floating islands: the void is dark, solid ground is lighter
    g.fillStyle = 'rgba(1,2,8,0.95)';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(96,120,150,0.55)';
    for (const i of ISLANDS) {
      g.beginPath();
      if ('r' in i) g.ellipse(X(i.x), Z(i.z), i.r * sx, i.r * sz, 0, 0, Math.PI * 2);
      else g.rect(X(i.x - i.hw), Z(i.z - i.hd), i.hw * 2 * sx, i.hd * 2 * sz);
      g.fill();
    }
  }
  g.fillStyle = 'rgba(255,59,92,0.16)';
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = 'rgba(47,128,255,0.16)';
  g.fillRect(W / 2, 0, W / 2, H);
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.setLineDash([3 * k, 3 * k]);
  g.lineWidth = k;
  g.beginPath();
  g.moveTo(W / 2, 0);
  g.lineTo(W / 2, H);
  g.stroke();
  g.setLineDash([]);
  // upper floors: cyan second story, gold third story drawn on top
  g.lineWidth = k;
  for (const lvl of [1, 2] as const) {
    g.fillStyle = lvl === 1 ? 'rgba(110,243,255,0.2)' : 'rgba(255,211,110,0.28)';
    g.strokeStyle = lvl === 1 ? 'rgba(110,243,255,0.75)' : 'rgba(255,211,110,0.9)';
    const pieces = [...PLATFORMS.filter((p) => (p.level ?? 1) === lvl), ...RAMPS.filter((r) => (r.level ?? 0) + 1 === lvl)];
    for (const r of pieces) {
      g.fillRect(X(r.x - r.hw), Z(r.z - r.hd), r.hw * 2 * sx, r.hd * 2 * sz);
      g.strokeRect(X(r.x - r.hw), Z(r.z - r.hd), r.hw * 2 * sx, r.hd * 2 * sz);
    }
  }
  g.fillStyle = '#5a6cb0';
  for (const w of [...WALLS, ...PILLARS]) g.fillRect(X(w.x - w.hw), Z(w.z - w.hd), w.hw * 2 * sx, w.hd * 2 * sz);
  for (const t of TOWERS) {
    g.beginPath();
    g.arc(X(t.x), Z(t.z), t.r * sx, 0, Math.PI * 2);
    g.fill();
  }
  // jump pads with a hint of where they send you
  g.strokeStyle = 'rgba(198,255,79,0.55)';
  g.lineWidth = k;
  for (const j of JUMP_PADS) {
    g.setLineDash([2 * k, 2 * k]);
    g.beginPath();
    g.moveTo(X(j.x), Z(j.z));
    g.lineTo(X(j.to.x), Z(j.to.z));
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(X(j.x), Z(j.z), 3 * k, 0, Math.PI * 2);
    g.stroke();
  }
  for (const gt of LASER_GATES) {
    const st = gateState(gt, v.time);
    g.strokeStyle = st === 'on' ? '#ff3355' : st === 'warn' ? 'rgba(255,51,85,0.6)' : 'rgba(255,51,85,0.2)';
    g.lineWidth = (st === 'on' ? 2.5 : 1.2) * k;
    g.beginPath();
    g.moveTo(X(gt.x - gt.hw), Z(gt.z - gt.hd));
    g.lineTo(X(gt.x + gt.hw), Z(gt.z + gt.hd));
    g.stroke();
  }
  g.strokeStyle = 'rgba(179,136,255,0.5)';
  g.lineWidth = k;
  for (const w of WARPS) {
    for (const e of [w.a, w.b]) {
      g.beginPath();
      g.arc(X(e.x), Z(e.z), 2.4 * k, 0, Math.PI * 2);
      g.stroke();
    }
  }
  for (const b of v.barriers) {
    g.fillStyle = TEAM_COLORS[b.team].glow;
    g.fillRect(X(b.x - b.hw), Z(b.z - b.hd), b.hw * 2 * sx, b.hd * 2 * sz);
  }
  if (v.mode === 'zombies') {
    // the squad base to hold: a bright gold marker
    const bx = X(BASE_POS.red.x);
    const bz = Z(BASE_POS.red.z);
    g.fillStyle = 'rgba(255,200,61,0.3)';
    g.strokeStyle = '#ffc83d';
    g.lineWidth = 2.5 * k;
    g.beginPath();
    g.arc(bx, bz, Math.max(6.5 * sx, 7 * k), 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#ffc83d';
    g.font = `900 ${Math.round(9 * k)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText('BASE', bx, bz - Math.max(6.5 * sx, 7 * k) - 3 * k);
  } else
    for (const team of ['red', 'blue'] as Team[]) {
      g.strokeStyle = TEAM_COLORS[team].main;
      g.lineWidth = 2 * k;
      g.beginPath();
      g.arc(X(BASE_POS[team].x), Z(BASE_POS[team].z), 4 * sx, 0, Math.PI * 2);
      g.stroke();
    }
  for (const t of v.turrets) {
    const op = t.operator ? v.players.find((p) => p.id === t.operator) : undefined;
    g.fillStyle = op ? TEAM_COLORS[op.team].glow : '#ffffff';
    g.fillRect(X(t.x) - 3 * k, Z(t.z) - 3 * k, 6 * k, 6 * k);
  }
  // King of the Hill: the hill, tinted by whoever holds it
  if (v.hill) {
    const h = v.hill;
    g.beginPath();
    g.ellipse(X(h.x), Z(h.z), h.r * sx, h.r * sz, 0, 0, Math.PI * 2);
    g.fillStyle = h.contested ? 'rgba(255,200,61,0.35)' : h.owner ? (h.owner === 'red' ? 'rgba(255,59,92,0.4)' : 'rgba(47,128,255,0.4)') : 'rgba(255,200,61,0.18)';
    g.fill();
    g.lineWidth = 1.6 * k;
    g.strokeStyle = '#ffc83d';
    g.stroke();
  }
  for (const core of (v.mode ?? 'ctf') === 'ctf' ? v.cores : []) {
    const carrier = core.carrier ? v.players.find((p) => p.id === core.carrier) : undefined;
    if (carrier?.hidden) continue;
    // a little flag: white pole with a team-coloured pennant
    g.save();
    g.translate(X(core.x), Z(core.z));
    g.strokeStyle = '#fff';
    g.lineWidth = 1.6 * k;
    g.beginPath();
    g.moveTo(-3 * k, 6 * k);
    g.lineTo(-3 * k, -7 * k);
    g.stroke();
    g.shadowColor = TEAM_COLORS[core.team].main;
    g.shadowBlur = 8 * k;
    g.fillStyle = TEAM_COLORS[core.team].main;
    g.beginPath();
    g.moveTo(-3 * k, -7 * k);
    g.lineTo(7 * k, -4 * k);
    g.lineTo(-3 * k, 0);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
    g.lineWidth = 1.2 * k;
    g.stroke();
    g.restore();
  }
  const friendly = v.viewer;
  for (const p of [...v.players, ...v.decoys]) {
    if (p.hidden || !p.revealed || !p.alive) continue;
    const isMe = p.id === myId;
    const px = X(p.x);
    const pz = Z(p.z);
    g.fillStyle = p.zombie ? '#6ee05a' : TEAM_COLORS[p.team].main;
    g.strokeStyle = p.level === 2 ? '#ffd36e' : p.level === 1 ? '#bff8ff' : '#ffffff';
    g.lineWidth = 1.5 * k;
    if (isMe) {
      // arrow pointing where you face
      const a = Math.atan2(p.fz * sz, p.fx * sx);
      g.save();
      g.translate(px, pz);
      g.rotate(a);
      g.beginPath();
      g.moveTo(7 * k, 0);
      g.lineTo(-5 * k, 5 * k);
      g.lineTo(-2.5 * k, 0);
      g.lineTo(-5 * k, -5 * k);
      g.closePath();
      g.fillStyle = '#ffffff';
      g.fill();
      g.restore();
      {
        // view cone (both camera views can turn)
        const f = rig.forward();
        const va = Math.atan2(f.z * sz, f.x * sx);
        g.fillStyle = 'rgba(255,255,255,0.14)';
        g.beginPath();
        g.moveTo(px, pz);
        g.arc(px, pz, 26 * k, va - 0.6, va + 0.6);
        g.closePath();
        g.fill();
      }
    } else if (p.team === friendly) {
      g.beginPath();
      g.arc(px, pz, 3.6 * k, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    } else {
      // enemies: triangles
      g.beginPath();
      g.moveTo(px, pz - 4.8 * k);
      g.lineTo(px + 4.4 * k, pz + 3.6 * k);
      g.lineTo(px - 4.4 * k, pz + 3.6 * k);
      g.closePath();
      g.fill();
      g.stroke();
    }
    if (p.carrying) {
      g.strokeStyle = TEAM_COLORS[p.carrying].glow;
      g.lineWidth = 2 * k;
      g.beginPath();
      g.arc(px, pz, 7 * k, 0, Math.PI * 2);
      g.stroke();
    }
  }
}
