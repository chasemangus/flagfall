'use client';

import { weaponOf } from '../game/weapons';
import * as THREE from 'three';
import {
  BASE_POS,
  FLAG_ZONE_R,
  BASE_RADIUS,
  HALF_D,
  HALF_W,
  JUMP_PADS,
  LASER_GATES,
  PILLARS,
  TOWERS,
  WARPS,
  PLATFORMS,
  POWERUP_SPAWNS,
  RAMPS,
  TEAM_COLORS,
  TURRET_HEAT_MAX,
  TURRETS,
  UPPER_Y,
  FLOOR_Y,
  TOP_Y,
  WALLS,
  LAVA,
  ISLANDS,
  BOUNDS,
  CLIFF_H,
  jumpApex,
  MAP_DEF,
  padLaunches,
  MAP_MODE,
} from '../game/constants';
import { THEMES, type Theme } from './themes';
import { muzzleOf } from '../game/sim';
import { effectById } from '../game/cosmetics';
import { columnHeight, gateState, heightAt, inBounds, lowEdge, onGround, onPlatform, onUpper, platLevel, rampHigh } from '../game/levels';
import { Avatar } from './avatar';
import { Metro } from './metro';
import { aimEnd, aimPick, MUZZLE_H } from '../game/aim';
import type { CameraRig } from './camera';
import { rampPose } from './rampPose';
import { loadProp } from './models';
import type { Barrier, Bolt, GameEvent, GameView, Level, PlayerView, PowerKind, Ramp, Rect, Team, Trap, Turret } from '../game/types';


const PARTICLES = 1800;

function std(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2, ...opts });
}

/** The laser line from the gun to the aim point (off: just the landing ring and lock brackets). */
const SHOW_SIGHT_LINE = false;

export class Renderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
  private sun!: THREE.DirectionalLight;
  private shadows = false;
  private lastFov = 0;
  private avatars = new Map<string, { av: Avatar; seen: boolean }>();
  /** The no-camping ring around each flag while it sits at home. */
  private hill?: {
    group: THREE.Group;
    edge: THREE.MeshBasicMaterial;
    fill: THREE.MeshBasicMaterial;
    beam: THREE.MeshBasicMaterial;
    dashes: THREE.Group;
    r: number;
  };
  private zoneRings = new Map<Team, { group: THREE.Group; edge: THREE.MeshBasicMaterial; fill: THREE.MeshBasicMaterial }>();
  private cores = new Map<
    Team,
    {
      group: THREE.Group;
      light: THREE.PointLight;
      /** The waving cloth, its resting vertex positions (for the wave) and the pole (tilts when dropped). */
      cloth: THREE.Mesh;
      clothRest: Float32Array | null;
      mast: THREE.Group;
      beacon: THREE.Mesh;
      timer: THREE.Mesh;
      /** Spawn pad that marks where the core sits (moves when the core relocates). */
      dock: THREE.Group;
    }
  >();
  /** Last known home spot per core (from the latest view), for event effects. */
  private coreHome: Record<Team, { x: number; z: number; y: number }> = {
    red: { x: BASE_POS.red.x, z: BASE_POS.red.z, y: 0 },
    blue: { x: BASE_POS.blue.x, z: BASE_POS.blue.z, y: 0 },
  };
  private life: { update: (t: number, dt: number) => void }[] = [];
  private timed: { at: number; run: () => void }[] = [];
  private gateObjs: { beams: THREE.Mesh[]; mats: THREE.MeshBasicMaterial[]; posts: THREE.MeshStandardMaterial[] }[] = [];
  private glowTex: THREE.CanvasTexture | null = null;
  private powerups = new Map<number, THREE.Group>();
  private barriers = new Map<number, { mesh: THREE.Group; born: number }>();
  private traps = new Map<number, THREE.Group>();
  private rings: { mesh: THREE.Mesh; t: number; dur: number; max: number }[] = [];
  /** Ashlynn's thrown lassos: a rope that whips out, holds, then fades */
  private ropes: { mesh: THREE.Group; mats: THREE.Material[]; t: number; dur: number }[] = [];
  private throwRope(from: THREE.Vector3, to: THREE.Vector3, caught: boolean) {
    const mid = from.clone().lerp(to, 0.5);
    mid.y += caught ? 0.5 : 1.4;
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    const mat = new THREE.MeshStandardMaterial({ color: 0xd9a55a, roughness: 0.8, emissive: 0x6a3a10, emissiveIntensity: 0.4, transparent: true });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.022, 5, false), mat));
    const loop = new THREE.Mesh(new THREE.TorusGeometry(caught ? 0.5 : 0.42, 0.025, 6, 36), mat);
    loop.position.copy(to);
    loop.rotation.x = Math.PI / 2;
    g.add(loop);
    this.scene.add(g);
    this.ropes.push({ mesh: g, mats: [mat], t: 0, dur: caught ? 0.9 : 0.6 });
  }
  private pPos = new Float32Array(PARTICLES * 3);
  private pCol = new Float32Array(PARTICLES * 3);
  private pVel = new Float32Array(PARTICLES * 3);
  private pLife = new Float32Array(PARTICLES);
  private pGrav = new Float32Array(PARTICLES);
  private pNext = 0;
  private points: THREE.Points;
  private camTarget = new THREE.Vector3();
  private shake = 0;
  /** Anna's Flash Selfie caught you: a white screen that fades out */
  private flashT = 0;
  private flashEl: HTMLDivElement | null = null;
  private updateFlash(dt: number) {
    if (this.flashT <= 0 && !this.flashEl) return;
    if (!this.flashEl) {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 45%,#fff 0%,#fff8fc 40%,rgba(255,220,240,0.9) 100%);opacity:0;z-index:2';
      this.renderer.domElement.parentElement?.appendChild(el);
      this.flashEl = el;
    }
    this.flashT = Math.max(0, this.flashT - dt * 0.9);
    this.flashEl.style.opacity = String(Math.min(1, this.flashT * 1.3));
  }
  private celebrating: Team | null | undefined = undefined;
  private celebrateT = 0;
  private time = 0;
  private resizeObs: ResizeObserver;
  private boosts: THREE.Mesh[] = [];
  private turretObjs = new Map<
    number,
    { head: THREE.Group; guns: THREE.Group; glow: THREE.MeshStandardMaterial; tips: THREE.MeshStandardMaterial; ring: THREE.Mesh; yaw: number; pitch: number }
  >();
  private boltObjs = new Map<
    number,
    {
      group: THREE.Group;
      streak: THREE.Object3D[];
      len: number;
      speed: number;
      color: number;
      life: number;
      bx: number;
      by: number;
      bz: number;
      age: number;
      /** Drawn this much higher than the simulated shot, so it flies level with the gun barrel. */
      lift: number;
      /** Sideways gap from the shot's line to the muzzle at launch; it closes over the first few metres. */
      sx: number;
      sz: number;
    }
  >();
  /** Unit tube lying along +Z from z = -1 (tail) to 0 (head): laser streaks are scaled copies of it. */
  private streakGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5);
  private orbGeo = new THREE.SphereGeometry(1, 14, 10);
  private fxMats = new Map<string, THREE.Material>();
  /** Photo textures by URL, and the repeated copies made from each (refreshed when the image arrives). */
  private photos = new Map<string, { base: THREE.Texture; copies: THREE.Texture[]; ready: boolean }>();
  /** Short-lived glow sprites: muzzle flashes and impact flashes. */
  private flashes: { sprite: THREE.Sprite; age: number; dur: number; size: number; grow: number }[] = [];
  /** Beam Lance shots: short-lived glowing lines. */
  private beams: { core: THREE.Mesh; glow: THREE.Mesh; age: number }[] = [];
  private beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  private disposed = false;
  private T: Theme;
  /** My gun's pitch (radians, + = up), straight from the camera tilt (no network lag). */
  private myAim = 0;
  /** 0..1: how far the camera has eased into its indoor (under-a-roof) position. */
  private indoorK = 0;
  /** Metro City's streets, buildings and traffic (that map only). */
  private metro?: Metro;
  /** Where you're aiming: a faint laser sight, a dot where it lands, and brackets on a locked target. */
  private aimFx?: { beam: THREE.Mesh; dot: THREE.Mesh; lock: THREE.Group; beamMat: THREE.MeshBasicMaterial; dotMat: THREE.MeshBasicMaterial; lockMat: THREE.MeshBasicMaterial };

  constructor(
    private canvas: HTMLCanvasElement,
    private myId: string,
    myTeam: Team,
    private rig: CameraRig,
  ) {
    this.T = THEMES[MAP_DEF.theme] ?? THEMES.neon;
    const T = this.T;
    const lowEnd = window.devicePixelRatio > 2.5 || /Android [4-8]/.test(navigator.userAgent);
    const touch = 'ontouchstart' in window;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowEnd ? 1.5 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = T.exposure;
    this.scene.background = new THREE.Color(T.background);
    this.scene.fog = new THREE.Fog(T.fog.color, T.fog.near, T.fog.far);

    this.scene.add(new THREE.HemisphereLight(T.hemi.sky, T.hemi.ground, T.hemi.intensity));
    const sun = new THREE.DirectionalLight(T.sun.color, T.sun.intensity);
    sun.position.set(...T.sun.pos);
    this.shadows = !lowEnd;
    if (this.shadows) {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      sun.castShadow = true;
      const size = touch ? 1024 : 2048;
      sun.shadow.mapSize.set(size, size);
      const cam = sun.shadow.camera;
      cam.left = -28;
      cam.right = 28;
      cam.top = 28;
      cam.bottom = -28;
      cam.near = 1;
      cam.far = 90;
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.03;
    }
    this.scene.add(sun, sun.target);
    // Cool rim light from behind so characters separate from the background
    const rim = new THREE.DirectionalLight(T.rim.color, T.rim.intensity);
    rim.position.set(-20, 12, -25);
    this.scene.add(rim);
    this.sun = sun;

    this.buildSky();
    this.buildArena();
    this.buildUpper();
    this.buildTurrets();
    this.buildCores();
    this.buildPowerups();
    this.buildLife();
    this.buildFeatures();
    if (T.id === 'metro') this.metro = new Metro(this.scene, (u, rx, ry) => this.photo(u, rx, ry), this.shadows);
    this.buildLava();
    this.buildWeather();
    // Everything solid built so far casts and receives shadows.
    if (this.shadows) {
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.Material;
        if (mat && !mat.transparent && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
    }

    const pg = new THREE.BufferGeometry();
    for (let i = 0; i < PARTICLES; i++) this.pPos[i * 3 + 1] = -999;
    pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.points = new THREE.Points(
      pg,
      new THREE.PointsMaterial({
        size: 0.3,
        map: this.radialGlow(), // soft round embers rather than hard squares
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    const base = BASE_POS[myTeam];
    this.camTarget.set(base.x, 1.4, base.z);
    const f0 = rig.forward();
    this.camera.position.set(base.x - f0.x * 7, 4.5, base.z - f0.z * 7);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  // ------------------------------------------------------------- building

  private buildSky() {
    const T = this.T;
    // Gradient skydome
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 512;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 512);
    for (const [at, col] of T.sky) grad.addColorStop(at, col);
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(500, 32, 24),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    sky.renderOrder = -10;
    this.scene.add(sky);

    // Stars on the upper hemisphere
    if (T.stars > 0) {
      const starPos: number[] = [];
      for (let i = 0; i < T.stars; i++) {
        const u = Math.random() * Math.PI * 2;
        const v = Math.acos(1 - Math.random() * 0.92); // keep above the horizon
        starPos.push(Math.sin(v) * Math.cos(u) * 450, Math.cos(v) * 450, Math.sin(v) * Math.sin(u) * 450);
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
      this.scene.add(
        new THREE.Points(
          sg,
          new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }),
        ),
      );
    }

    if (T.skyline === 'city') this.buildCity();
    else this.buildHorizon();

    // Energy fence around the arena (island maps have open sky instead; Metro City's edge is its buildings)
    if (ISLANDS.length || T.id === 'metro') return;
    const fc = document.createElement('canvas');
    fc.width = 4;
    fc.height = 128;
    const fg = fc.getContext('2d')!;
    const fgr = fg.createLinearGradient(0, 128, 0, 0);
    fgr.addColorStop(0, T.fence + (T.id === 'neon' ? '0.75)' : '0.45)'));
    fgr.addColorStop(0.25, T.fence + (T.id === 'neon' ? '0.25)' : '0.14)'));
    fgr.addColorStop(1, T.fence + '0)');
    fg.fillStyle = fgr;
    fg.fillRect(0, 0, 4, 128);
    const ftex = new THREE.CanvasTexture(fc);
    const fenceMat = new THREE.MeshBasicMaterial({
      map: ftex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const H = 3;
    const sides: [number, number, number, number][] = [
      [0, -HALF_D - 0.8, HALF_W * 2 + 1.6, 0],
      [0, HALF_D + 0.8, HALF_W * 2 + 1.6, 0],
      [-HALF_W - 0.8, 0, HALF_D * 2 + 1.6, Math.PI / 2],
      [HALF_W + 0.8, 0, HALF_D * 2 + 1.6, Math.PI / 2],
    ];
    for (const [x, z, len, rot] of sides) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(len, H), fenceMat);
      f.position.set(x, 1 + H / 2, z);
      f.rotation.y = rot;
      this.scene.add(f);
    }
  }

  /** Neon: distant city skyline with lit windows. */
  private buildCity() {
    const count = 150;
    const city = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: this.T.horizon[0], fog: false }),
      count,
    );
    const m4 = new THREE.Matrix4();
    const winPos: number[] = [];
    const winCol: number[] = [];
    const palette = [new THREE.Color(0x6ef3ff), new THREE.Color(0xff8fa3), new THREE.Color(0xffd27a), new THREE.Color(0x8ec5ff)];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.03;
      const r = 150 + Math.random() * 70;
      const w = 6 + Math.random() * 12;
      const h = 14 + Math.random() * Math.random() * 80;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      m4.makeRotationY(-a);
      m4.setPosition(x, h / 2 - 2, z);
      m4.scale(new THREE.Vector3(w, h, w));
      city.setMatrixAt(i, m4);
      const n = Math.floor(h / 4);
      for (let k = 0; k < n; k++) {
        if (Math.random() < 0.45) continue;
        const off = (Math.random() - 0.5) * w * 0.8;
        // windows on the face pointing at the arena
        winPos.push(x - Math.cos(a) * (w / 2 + 0.1) - Math.sin(a) * off, 2 + Math.random() * (h - 4), z - Math.sin(a) * (w / 2 + 0.1) + Math.cos(a) * off);
        const col = palette[(Math.random() * palette.length) | 0];
        winCol.push(col.r, col.g, col.b);
      }
    }
    this.scene.add(city);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(winPos, 3));
    wg.setAttribute('color', new THREE.Float32BufferAttribute(winCol, 3));
    this.scene.add(
      new THREE.Points(wg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, fog: false })),
    );
  }

  /** Natural horizons: rings of mountains, dunes, volcanoes or jungle canopy. */
  private buildHorizon() {
    const T = this.T;
    const rings = T.horizon.length;
    for (let ri = 0; ri < rings; ri++) {
      // Far rings first; each ring is one wavy silhouette band (cheap: a single mesh).
      const col = T.horizon[rings - 1 - ri];
      const radius = 300 - ri * 55;
      const seg = 160;
      const pos: number[] = [];
      const idx: number[] = [];
      const seed = ri * 13.7 + 1;
      const heightAt = (a: number) => {
        const k = a * seg;
        switch (T.skyline) {
          case 'peaks': {
            // jagged peaks: sharp triangle waves of varying size
            const p1 = Math.abs(((k * 0.09 + seed) % 2) - 1);
            const p2 = Math.abs(((k * 0.23 + seed * 2) % 2) - 1);
            return 18 + (1 - p1) * 55 * (0.6 + 0.4 * Math.sin(k * 0.031 + seed)) + (1 - p2) * 14 - ri * 8;
          }
          case 'dunes':
            return 8 + (Math.sin(k * 0.06 + seed) * 0.5 + 0.5) ** 1.6 * 26 + Math.sin(k * 0.17 + seed * 3) * 3 - ri * 3;
          case 'volcanoes': {
            const cone = (c: number, w: number, h: number) => {
              const d0 = Math.abs(k - c);
              const d = Math.min(d0, seg - d0);
              return Math.max(0, h * (1 - d / w));
            };
            let h = 10 + Math.sin(k * 0.11 + seed) * 4;
            h = Math.max(h, cone(20 + ri * 50, 18, 70 - ri * 15), cone(95 + ri * 20, 14, 55 - ri * 10));
            return h;
          }
          case 'clouds':
            // towering sunset cumulus
            return 6 + Math.abs(Math.sin(k * 0.13 + seed)) * 28 + Math.abs(Math.sin(k * 0.41 + seed * 2)) * 10 - ri * 4;
          case 'canopy':
          default:
            return 22 + Math.abs(Math.sin(k * 0.21 + seed)) * 14 + Math.abs(Math.sin(k * 0.53 + seed * 2)) * 8 - ri * 5;
        }
      };
      for (let i = 0; i <= seg; i++) {
        const a = i / seg;
        const ang = a * Math.PI * 2;
        const x = Math.cos(ang) * radius;
        const z = Math.sin(ang) * radius;
        pos.push(x, T.skyline === 'clouds' ? -70 : -6, z, x, heightAt(a % 1), z);
        if (i < seg) {
          const o = i * 2;
          idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      const band = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, fog: false, side: THREE.DoubleSide }));
      band.renderOrder = -9 + ri;
      this.scene.add(band);
    }
    if (T.skyline === 'peaks') {
      // snow caps: pale haze band over the far range
      const haze = new THREE.Mesh(
        new THREE.CylinderGeometry(240, 240, 24, 64, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, side: THREE.BackSide, fog: false, depthWrite: false }),
      );
      haze.position.y = 6;
      this.scene.add(haze);
    }
    if (T.skyline === 'volcanoes') {
      // glowing craters and a red underglow on the horizon
      const glow = new THREE.Mesh(
        new THREE.CylinderGeometry(260, 260, 30, 64, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xff4a1a, transparent: true, opacity: 0.12, side: THREE.BackSide, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      glow.position.y = 4;
      this.scene.add(glow);
    }
    if (T.skyline === 'dunes' || T.skyline === 'peaks' || T.skyline === 'clouds') {
      // a big low sun disc
      const sunDisc = new THREE.Mesh(
        new THREE.CircleGeometry(T.skyline === 'peaks' ? 16 : 26, 40),
        new THREE.MeshBasicMaterial({ color: T.skyline === 'peaks' ? 0xffffff : 0xfff0c0, fog: false, transparent: true, opacity: 0.9 }),
      );
      const [sx, , sz] = T.sun.pos;
      const len = Math.hypot(sx, sz) || 1;
      sunDisc.position.set((sx / len) * 420, T.skyline === 'peaks' ? 120 : 60, (sz / len) * 420);
      sunDisc.lookAt(0, 0, 0);
      sunDisc.renderOrder = -9.5;
      this.scene.add(sunDisc);
    }
  }

  /** One big painted floor across the whole arena (maps without islands). */
  /** A repeating copy of a photo texture (loads once per URL; copies update when it arrives). */
  private photo(url: string, rx: number, ry: number) {
    let e = this.photos.get(url);
    if (!e) {
      const entry: { base: THREE.Texture; copies: THREE.Texture[]; ready: boolean } = { base: null as unknown as THREE.Texture, copies: [], ready: false };
      entry.base = new THREE.TextureLoader().load(url, () => {
        entry.ready = true;
        for (const c of entry.copies) c.needsUpdate = true;
      });
      this.photos.set(url, entry);
      e = entry;
    }
    const t = e.base.clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.repeat.set(rx, ry);
    if (e.ready) t.needsUpdate = true;
    e.copies.push(t);
    return t;
  }

  /** A lit material showing a photo texture; themes with `glow` also light it from its own bright parts (lava, neon strips). */
  private photoMat(url: string, rx: number, ry: number, color = 0xffffff, extra: THREE.MeshStandardMaterialParameters = {}) {
    const map = this.photo(url, rx, ry);
    const glow = this.T.photo?.glow ?? 0;
    return new THREE.MeshStandardMaterial({
      map,
      color,
      roughness: this.T.id === 'neon' ? 0.45 : this.T.id === 'glacier' ? 0.35 : 0.95,
      metalness: this.T.id === 'neon' ? 0.5 : 0,
      ...(glow ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow } : {}),
      ...extra,
    });
  }

  private buildFloor() {
    // ---- Floor: hex tiles, panel seams, team zones, lanes, base hazard rings
    const c = document.createElement('canvas');
    const PX = 12; // texture pixels per metre (keeps the big floor within mobile GPU limits)
    const TW = HALF_W * 2 * PX;
    const TH = HALF_D * 2 * PX;
    c.width = TW;
    c.height = TH;
    const g = c.getContext('2d')!;
    const T = this.T;
    const grad = g.createLinearGradient(0, 0, TW, 0);
    T.floor.stops.forEach((col, i) => grad.addColorStop(i / (T.floor.stops.length - 1), col));
    g.fillStyle = grad;
    // with a photo floor this canvas only carries the markings, laid over the photo
    if (!T.photo) g.fillRect(0, 0, TW, TH);
    if (T.photo) {
      /* the photo is the ground */
    } else if (T.floor.style === 'hex') {
      // hex tiles
      const hr = 1.15 * PX; // hex radius
      const hw = Math.sqrt(3) * hr;
      for (let row = 0, y = 0; y < TH + hr; row++, y += hr * 1.5) {
        for (let x = row % 2 ? hw / 2 : 0; x < TW + hw; x += hw) {
          g.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = Math.PI / 6 + (k * Math.PI) / 3;
            const px = x + Math.cos(a) * (hr - 1.5);
            const py = y + Math.sin(a) * (hr - 1.5);
            if (k) g.lineTo(px, py);
            else g.moveTo(px, py);
          }
          g.closePath();
          const shade = (Math.sin(x * 0.013) * Math.cos(y * 0.017) + 1) * 0.5;
          g.fillStyle = `rgba(255,255,255,${0.012 + shade * 0.025})`;
          g.fill();
          g.strokeStyle = T.floor.tint;
          g.lineWidth = 1.5;
          g.stroke();
        }
      }
      // large panel seams every 8 m
      g.strokeStyle = T.floor.seam;
      g.lineWidth = 3;
      for (let x = 0; x <= TW; x += 8 * PX) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, TH);
        g.stroke();
      }
      for (let y = 0; y <= TH; y += 8 * PX) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(TW, y);
        g.stroke();
      }
    } else {
      this.paintNaturalFloor(g, TW, TH, PX);
    }
    const W2P = (x: number) => (x + HALF_W) * PX;
    const Z2P = (z: number) => (z + HALF_D) * PX;
    // lane markings: centre lane + flank lanes, with arrows toward each base
    g.setLineDash([22, 16]);
    g.lineWidth = 3;
    const LANES = MAP_DEF.lanes;
    const laneX = Math.abs(BASE_POS.blue.x) + 2;
    for (const lz of LANES) {
      g.strokeStyle = T.floor.lane;
      g.beginPath();
      g.moveTo(W2P(-laneX), Z2P(lz));
      g.lineTo(W2P(laneX), Z2P(lz));
      g.stroke();
    }
    g.setLineDash([]);
    const arrowX = Math.floor((laneX - 4) / 8) * 8;
    for (let x = -arrowX; x <= arrowX; x += 8) {
      if (Math.abs(x) < 6) continue;
      const dir = x < 0 ? -1 : 1;
      g.fillStyle = x < 0 ? 'rgba(255,90,120,0.16)' : 'rgba(80,150,255,0.16)';
      for (const lz of LANES.filter((l) => l !== 0)) {
        g.beginPath();
        g.moveTo(W2P(x + dir * 1.2), Z2P(lz));
        g.lineTo(W2P(x - dir * 0.6), Z2P(lz - 0.9));
        g.lineTo(W2P(x - dir * 0.6), Z2P(lz + 0.9));
        g.fill();
      }
    }
    // centre line
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.setLineDash([16, 12]);
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(TW / 2, 0);
    g.lineTo(TW / 2, TH);
    g.stroke();
    g.setLineDash([]);
    // hazard rings around each base (Zombie Survival's outpost paints its own)
    for (const team of (MAP_MODE === 'zombies' ? [] : ['red', 'blue']) as Team[]) {
      const bx = W2P(BASE_POS[team].x);
      const bz = Z2P(BASE_POS[team].z);
      g.save();
      g.beginPath();
      g.arc(bx, bz, (BASE_RADIUS + 1.6) * PX, 0, Math.PI * 2);
      g.arc(bx, bz, (BASE_RADIUS + 0.9) * PX, 0, Math.PI * 2, true);
      g.clip();
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 18) {
        g.fillStyle = team === 'red' ? 'rgba(255,59,92,0.35)' : 'rgba(47,128,255,0.35)';
        g.beginPath();
        g.moveTo(bx, bz);
        g.arc(bx, bz, (BASE_RADIUS + 2) * PX, a, a + Math.PI / 36);
        g.fill();
      }
      g.restore();
    }
    // second-story shadows
    g.fillStyle = 'rgba(0,0,0,0.3)';
    for (const pl of PLATFORMS) g.fillRect(W2P(pl.x - pl.hw), Z2P(pl.z - pl.hd), pl.hw * 2 * PX, pl.hd * 2 * PX);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_W * 2, HALF_D * 2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: T.floor.style === 'hex' ? 0.6 : T.floor.style === 'snow' ? 0.55 : 0.92, metalness: T.floor.style === 'hex' ? 0.35 : 0.02 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.scene.add(floor);
    if (T.photo) {
      // realistic ground: the photo tile repeated across the arena, with the markings canvas on top
      const ph = T.photo;
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(HALF_W * 2, HALF_D * 2),
        this.photoMat(ph.ground, (HALF_W * 2) / ph.groundTile, (HALF_D * 2) / ph.groundTile),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      this.scene.add(ground);
      const fm = floor.material as THREE.MeshStandardMaterial;
      fm.transparent = true;
      fm.depthWrite = false;
      floor.position.y = 0.006;
      floor.receiveShadow = false;
      floor.renderOrder = 1;
    }

    // Flowing energy veins toward each base (scrolling, additive)
    const vc = document.createElement('canvas');
    vc.width = 256;
    vc.height = 64;
    const vg = vc.getContext('2d')!;
    for (let i = 0; i < 14; i++) {
      const y = 4 + Math.random() * 56;
      const x = Math.random() * 256;
      const len = 30 + Math.random() * 70;
      const lg = vg.createLinearGradient(x, 0, x + len, 0);
      lg.addColorStop(0, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(255,255,255,0.9)');
      vg.strokeStyle = lg;
      vg.lineWidth = 1.5;
      vg.beginPath();
      vg.moveTo(x, y);
      vg.lineTo(x + len, y);
      vg.stroke();
    }
    for (const team of ['red', 'blue'] as Team[]) {
      const vt = new THREE.CanvasTexture(vc);
      vt.wrapS = vt.wrapT = THREE.RepeatWrapping;
      vt.repeat.set(3, 3);
      const veins = new THREE.Mesh(
        new THREE.PlaneGeometry(HALF_W - 6, HALF_D * 2 - 4),
        new THREE.MeshBasicMaterial({
          map: vt,
          color: TEAM_COLORS[team].hex,
          transparent: true,
          opacity: T.veins,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      veins.rotation.x = -Math.PI / 2;
      if (team === 'red') veins.rotation.z = Math.PI; // flow toward -x
      veins.position.set(team === 'red' ? -(HALF_W - 6) / 2 - 3 : (HALF_W - 6) / 2 + 3, 0.012, 0);
      this.scene.add(veins);
      this.life.push({ update: (_t, dt) => (vt.offset.x -= dt * 0.12) });
    }
  }

  /** What lies beyond the arena edge: grid sea / open ground, the rim slab and distant scenery. */
  private buildSurroundings() {
    const T = this.T;
    // ---- Surroundings
    if (T.id === 'neon') {
      // the arena floats over a glowing grid sea
      const gc = document.createElement('canvas');
      gc.width = gc.height = 128;
      const gg = gc.getContext('2d')!;
      gg.fillStyle = '#02040c';
      gg.fillRect(0, 0, 128, 128);
      gg.strokeStyle = 'rgba(110,243,255,0.35)';
      gg.lineWidth = 2;
      gg.strokeRect(0, 0, 128, 128);
      const gt = new THREE.CanvasTexture(gc);
      gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
      gt.repeat.set(90, 90);
      gt.colorSpace = THREE.SRGBColorSpace;
      const outer = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshBasicMaterial({ map: gt }));
      outer.rotation.x = -Math.PI / 2;
      outer.position.y = -6;
      this.scene.add(outer);
      this.life.push({ update: (_t, dt) => (gt.offset.y += dt * 0.05) });
    } else {
      this.buildGround();
    }
    // the arena slab's edges
    const neonLook = T.id === 'neon';
    const slabMat = std(T.rimSlab.color, neonLook ? { metalness: 0.7, roughness: 0.4, emissive: 0x050a20 } : { metalness: 0.05, roughness: 0.9, flatShading: true });
    const stripMat = new THREE.MeshBasicMaterial({ color: T.rimSlab.strip });
    for (const [x, z, w, d] of [
      [0, -HALF_D - 1, HALF_W * 2 + 4, 2],
      [0, HALF_D + 1, HALF_W * 2 + 4, 2],
      [-HALF_W - 1, 0, 2, HALF_D * 2],
      [HALF_W + 1, 0, 2, HALF_D * 2],
    ]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 6, d), slabMat);
      slab.position.set(x, -3, z);
      this.scene.add(slab);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, 0.12, d + 0.05), stripMat);
      strip.position.set(x, -1.2, z);
      this.scene.add(strip);
    }
    if (T.id === 'neon') {
      // floating islands with glowing crystals
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.3;
        const r = 78 + (i % 3) * 18;
        const isl = new THREE.Group();
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(5 + (i % 4), 0), std(0x1a1630, { roughness: 0.9, flatShading: true }));
        rock.scale.set(1.4, 0.55, 1.2);
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.4, 0),
          std(i % 2 ? 0xff4fd8 : 0x6ef3ff, { emissive: i % 2 ? 0xff4fd8 : 0x6ef3ff, emissiveIntensity: 2 }),
        );
        crystal.scale.set(0.8, 1.8, 0.8);
        crystal.position.y = 3.6;
        isl.add(rock, crystal);
        isl.position.set(Math.cos(a) * r * 1.3, -2 + (i % 3) * 3, Math.sin(a) * r);
        this.scene.add(isl);
        if (T.props) {
          // a realistic crystal-topped rock replaces the simple one once it loads
          const size = 13 + (i % 4) * 2.5;
          void loadProp('neon-crystal').then((pm) => {
            if (!pm || this.disposed) return;
            const m = new THREE.Mesh(pm.geometry, pm.material);
            m.scale.setScalar(size);
            m.position.y = -size * 0.45;
            m.rotation.y = i * 1.3;
            isl.add(m);
            rock.visible = false;
            crystal.visible = false;
          });
        }
        const phase = i * 1.7;
        this.life.push({
          update: (t) => {
            isl.position.y = -2 + (i % 3) * 3 + Math.sin(t * 0.4 + phase) * 0.8;
            crystal.rotation.y = t * 0.5 + phase;
          },
        });
      }
    } else if (T.id !== 'metro') {
      this.buildScenery(); // (Metro City's surroundings are its own city blocks)
    }
  }

  private buildArena() {
    const T = this.T;
    if (ISLANDS.length) this.buildIslands();
    else {
      this.buildFloor();
      this.buildSurroundings();
      if (BOUNDS.length) this.buildCliffs();
    }

    // ---- Walls: panelled metal with glowing seams
    const pc = document.createElement('canvas');
    pc.width = pc.height = 128;
    const pg = pc.getContext('2d')!;
    pg.fillStyle = '#1d2552';
    pg.fillRect(0, 0, 128, 128);
    pg.fillStyle = '#242e66';
    pg.fillRect(6, 6, 116, 54);
    pg.fillRect(6, 68, 116, 54);
    pg.strokeStyle = '#0c1030';
    pg.lineWidth = 4;
    pg.strokeRect(6, 6, 116, 54);
    pg.strokeRect(6, 68, 116, 54);
    pg.fillStyle = '#6ef3ff';
    pg.fillRect(14, 62, 100, 4);
    for (const [x, y] of [
      [14, 14],
      [108, 14],
      [14, 112],
      [108, 112],
    ]) {
      pg.beginPath();
      pg.arc(x, y, 3, 0, Math.PI * 2);
      pg.fill();
    }
    if (T.wall.style !== 'panel') this.paintStoneBlocks(pc, false);
    const panelTex = new THREE.CanvasTexture(pc);
    panelTex.colorSpace = THREE.SRGBColorSpace;
    panelTex.wrapS = panelTex.wrapT = THREE.RepeatWrapping;
    const ec = document.createElement('canvas');
    ec.width = ec.height = 128;
    const eg = ec.getContext('2d')!;
    eg.fillStyle = '#000';
    eg.fillRect(0, 0, 128, 128);
    eg.fillStyle = '#6ef3ff';
    eg.fillRect(14, 62, 100, 4);
    if (T.wall.style !== 'panel') this.paintStoneBlocks(ec, true);
    const emissiveTex = new THREE.CanvasTexture(ec);
    emissiveTex.wrapS = emissiveTex.wrapT = THREE.RepeatWrapping;
    const natural = T.wall.style !== 'panel';
    const wallMat = natural
      ? std(T.wall.color, { roughness: T.wall.style === 'ice' ? 0.15 : 0.9, metalness: T.wall.style === 'ice' ? 0.1 : 0.02, emissive: T.ramp.emissive, emissiveIntensity: 0.3 })
      : std(0x1c2450, { emissive: 0x0b1240, emissiveIntensity: 0.8, metalness: 0.5, roughness: 0.35 });
    const edgeMat = new THREE.LineBasicMaterial({ color: T.wall.edge, transparent: true, opacity: T.wall.edgeOpacity });
    const addBox = (x: number, z: number, w: number, d: number, h: number, panelled = false) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      let mat: THREE.Material = wallMat;
      if (T.photo) {
        // realistic stone: the photo tiled along the wall's length and up its height
        const ph = T.photo;
        const m = new THREE.Mesh(
          geo,
          this.photoMat(ph.wall, Math.max(1, Math.round(Math.max(w, d) / ph.wallTile)), Math.max(1, Math.round(h / (ph.wallTile * 0.6)))),
        );
        m.position.set(x, h / 2, z);
        m.castShadow = true;
        m.receiveShadow = true;
        this.scene.add(m);
        return;
      }
      if (panelled) {
        const map = panelTex.clone();
        const em = emissiveTex.clone();
        const rep = Math.max(1, Math.round(Math.max(w, d) / 1.5));
        map.repeat.set(rep, 1);
        em.repeat.set(rep, 1);
        map.needsUpdate = true;
        em.needsUpdate = true;
        mat = natural
          ? std(0xffffff, {
              map,
              emissive: 0xffffff,
              emissiveMap: em,
              emissiveIntensity: T.wall.style === 'basalt' ? 1.4 : 0.25,
              metalness: T.wall.style === 'ice' ? 0.15 : 0.02,
              roughness: T.wall.style === 'ice' ? 0.12 : 0.88,
            })
          : std(0xffffff, { map, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 1.2, metalness: 0.55, roughness: 0.4 });
      }
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, h / 2, z);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      m.add(e);
      this.scene.add(m);
    };
    // (Metro City draws its own cover: parked cars and pond rims)
    if (T.id !== 'metro') for (const w of WALLS) addBox(w.x, w.z, w.hw * 2, w.hd * 2, 1.5, true);
    if (T.id !== 'metro') {
      // (Metro City has no barrier wall: the arena ends at the wall of buildings round it)
      addBox(0, -HALF_D - 0.4, HALF_W * 2 + 1.6, 0.8, 1);
      addBox(0, HALF_D + 0.4, HALF_W * 2 + 1.6, 0.8, 1);
      addBox(-HALF_W - 0.4, 0, 0.8, HALF_D * 2, 1);
      addBox(HALF_W + 0.4, 0, 0.8, HALF_D * 2, 1);
    }

    // Bases (Zombie Survival: one big squad base to hold, no enemy base)
    const coop = MAP_MODE === 'zombies';
    if (coop) this.buildDefendPoint(BASE_POS.red.x, BASE_POS.red.z);
    for (const team of (coop ? [] : ['red', 'blue']) as Team[]) {
      const { x, z } = BASE_POS[team];
      const col = TEAM_COLORS[team].hex;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(BASE_RADIUS - 0.35, BASE_RADIUS, 64),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.02, z);
      this.scene.add(ring);
      const pad = new THREE.Mesh(
        new THREE.CircleGeometry(BASE_RADIUS, 64),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.14 }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, 0.015, z);
      this.scene.add(pad);
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 1.05, 0.5, 24),
        std(0x222a44, { emissive: col, emissiveIntensity: 0.35 }),
      );
      ped.position.set(x, 0.25, z);
      this.scene.add(ped);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.7, 14, 20, 1, true),
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      beam.position.set(x, 7, z);
      this.scene.add(beam);
      const light = new THREE.PointLight(col, 40, 16, 2);
      light.position.set(x, 3, z);
      this.scene.add(light);
    }
  }

  /** Zombie Survival's squad base: a sandbagged survivor outpost round a radio command post,
   *  lit by tripod floodlights, with a hazard-striped ring on the ground. A tall light beam and a
   *  DEFEND sign show the way from across the map and fade out once you're there. */
  private defend: {
    ring: THREE.Mesh;
    sign: THREE.Sprite;
    beam: THREE.Mesh;
    x: number;
    z: number;
    beacon: THREE.Mesh | null;
    beaconLight: THREE.PointLight | null;
    post: THREE.Material | null;
  } | null = null;
  private buildDefendPoint(x: number, z: number) {
    const R = 6.9;
    const amber = 0xffb02e;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.scene.add(g);
    const d: NonNullable<Renderer['defend']> = { ring: null!, sign: null!, beam: null!, x, z, beacon: null, beaconLight: null, post: null };
    // ground: a worn painted hazard ring (yellow and black chevrons) round a darker pad
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const k = c.getContext('2d')!;
    const C = 512;
    k.fillStyle = 'rgba(30,26,22,0.32)';
    k.beginPath();
    k.arc(C, C, 500, 0, Math.PI * 2);
    k.fill();
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      k.fillStyle = i % 2 ? 'rgba(20,20,20,0.9)' : 'rgba(240,190,40,0.92)';
      k.beginPath();
      k.arc(C, C, 500, (i / segs) * Math.PI * 2, ((i + 1) / segs) * Math.PI * 2);
      k.arc(C, C, 452, ((i + 1) / segs) * Math.PI * 2 - 0.05, (i / segs) * Math.PI * 2 - 0.05, true);
      k.closePath();
      k.fill();
    }
    k.strokeStyle = 'rgba(240,190,40,0.55)';
    k.lineWidth = 8;
    k.beginPath();
    k.arc(C, C, 120, 0, Math.PI * 2);
    k.stroke();
    // scuffs so the paint reads as old
    for (let i = 0; i < 900; i++) {
      k.fillStyle = `rgba(150,140,120,${Math.random() * 0.25})`;
      const a = Math.random() * Math.PI * 2;
      const r = 440 + Math.random() * 70;
      k.fillRect(C + Math.cos(a) * r, C + Math.sin(a) * r, 3 + Math.random() * 10, 2 + Math.random() * 4);
    }
    const gtex = new THREE.CanvasTexture(c);
    gtex.colorSpace = THREE.SRGBColorSpace;
    gtex.anisotropy = 4;
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(R * 2, R * 2),
      new THREE.MeshStandardMaterial({ map: gtex, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    decal.rotation.x = -Math.PI / 2;
    decal.position.y = 0.025;
    decal.receiveShadow = this.shadows;
    g.add(decal);
    // a soft amber pulse running out from the ring (just enough to catch the eye)
    d.ring = new THREE.Mesh(
      new THREE.RingGeometry(R - 0.25, R, 96),
      new THREE.MeshBasicMaterial({ color: amber, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    d.ring.rotation.x = -Math.PI / 2;
    d.ring.position.y = 0.035;
    g.add(d.ring);
    // far-off guide: a slim light beam and the DEFEND sign
    d.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 46, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: amber, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    d.beam.position.y = 23;
    g.add(d.beam);
    const sc = document.createElement('canvas');
    sc.width = 512;
    sc.height = 150;
    const sk = sc.getContext('2d')!;
    sk.fillStyle = 'rgba(16,14,12,0.82)';
    sk.beginPath();
    sk.roundRect(6, 6, 500, 138, 22);
    sk.fill();
    for (let i = -2; i < 14; i++) {
      sk.fillStyle = i % 2 ? '#1b1b1b' : '#f0be28';
      sk.beginPath();
      sk.moveTo(20 + i * 40, 6);
      sk.lineTo(40 + i * 40, 6);
      sk.lineTo(20 + i * 40, 26);
      sk.lineTo(0 + i * 40, 26);
      sk.fill();
      sk.beginPath();
      sk.moveTo(20 + i * 40, 124);
      sk.lineTo(40 + i * 40, 124);
      sk.lineTo(20 + i * 40, 144);
      sk.lineTo(0 + i * 40, 144);
      sk.fill();
    }
    sk.font = '900 74px system-ui, sans-serif';
    sk.textAlign = 'center';
    sk.textBaseline = 'middle';
    sk.fillStyle = '#ffd25a';
    sk.fillText('DEFEND', 256, 78);
    const stex = new THREE.CanvasTexture(sc);
    stex.colorSpace = THREE.SRGBColorSpace;
    d.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: stex, transparent: true, depthWrite: false }));
    d.sign.scale.set(4, 1.17, 1);
    d.sign.position.y = 7;
    g.add(d.sign);
    this.defend = d;

    // sandbag walls along the fort's cover (the middle square is the command post)
    const cover = (MAP_DEF.zombieCover ?? []).map((w) => ({ ...w, x: w.x - x, z: w.z - z }));
    const walls = cover.filter((w) => !(Math.abs(w.x) < 0.01 && Math.abs(w.z) < 0.01));
    const postRect = cover.find((w) => Math.abs(w.x) < 0.01 && Math.abs(w.z) < 0.01);
    void loadProp('zbase-sandbags').then((pm) => {
      if (!pm || this.disposed) return;
      for (const w of walls) {
        const along = w.hw >= w.hd ? 'x' : 'z';
        const L = 2 * Math.max(w.hw, w.hd);
        const n = Math.max(1, Math.round(L / 2.3));
        const seg = L / n;
        for (let i = 0; i < n; i++) {
          const off = -L / 2 + seg * (i + 0.5);
          const m = new THREE.Mesh(pm.geometry, pm.material);
          const b = pm.geometry.boundingBox!;
          const sx = b.max.x - b.min.x;
          const sz = b.max.z - b.min.z;
          // the model runs along x; a little overlap hides the seams
          m.scale.set((seg + 0.25) / sx, 1.15, (2 * Math.min(w.hw, w.hd) + 0.1) / sz);
          m.rotation.y = along === 'x' ? 0 : Math.PI / 2;
          m.position.set(along === 'x' ? w.x + off : w.x, 0, along === 'x' ? w.z : w.z + off);
          m.castShadow = m.receiveShadow = this.shadows;
          g.add(m);
        }
      }
    });
    if (postRect) {
      void loadProp('zbase-command').then((pm) => {
        if (!pm || this.disposed) return;
        const mat = (pm.material as THREE.Material).clone();
        mat.transparent = true;
        const m = new THREE.Mesh(pm.geometry, mat);
        const size = 2 * Math.max(postRect.hw, postRect.hd) + 0.15;
        const h = size / pm.width;
        m.scale.setScalar(h);
        m.rotation.y = Math.PI; // the radio faces south, toward the fountain
        m.castShadow = m.receiveShadow = this.shadows;
        g.add(m);
        d.post = mat;
        // the red emergency beacon sits on the antenna: find the model's highest point
        const pos = pm.geometry.attributes.position;
        let tx = 0;
        let tz = 0;
        let cnt = 0;
        for (let i = 0; i < pos.count; i++)
          if (pos.getY(i) > 0.96) {
            tx += pos.getX(i);
            tz += pos.getZ(i);
            cnt++;
          }
        if (cnt) {
          tx /= cnt;
          tz /= cnt;
        }
        const top = new THREE.Vector3(tx * h, h * 0.95, tz * h).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
        d.beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 14, 10),
          new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        d.beacon.position.copy(top);
        d.beacon.scale.setScalar(1.6);
        g.add(d.beacon);
        d.beaconLight = new THREE.PointLight(0xff3020, 0, 9, 2);
        d.beaconLight.position.copy(top);
        g.add(d.beaconLight);
      });
    }
    // tripod floodlights in the open corners, lighting the inside of the fort
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({ x: sx * (R - 0.6), z: sz * (R - 0.6) }));
    void loadProp('zbase-floodlight').then((pm) => {
      if (!pm || this.disposed) return;
      for (const p of corners) {
        const m = new THREE.Mesh(pm.geometry, pm.material);
        m.scale.setScalar(2.7);
        // lamps face the middle (the model's lamps face +z)
        m.rotation.y = Math.atan2(-p.x, -p.z);
        m.position.set(p.x, 0, p.z);
        m.castShadow = this.shadows;
        g.add(m);
      }
    });
    for (const [i, p] of corners.entries()) {
      if (i % 2) continue; // two real lights are plenty; the lamps all glow
      const spot = new THREE.SpotLight(0xfff1d6, 70, 22, 0.75, 0.6, 1.6);
      spot.position.set(p.x, 2.7, p.z);
      spot.target.position.set(-p.x * 0.3, 0, -p.z * 0.3);
      g.add(spot, spot.target);
    }
    const fill = new THREE.PointLight(amber, 25, 14, 2);
    fill.position.y = 3;
    g.add(fill);
  }

  // ------------------------------------------------------------- themed terrain

  // ------------------------------------------------------------- shaped arenas

  /** Shaped arenas: a rim of tall rock / ice slabs along the outline and a raised plateau
   *  filling everything outside it, with a few spikes or smoking vents for life. Instanced so it
   *  costs a handful of draw calls however long the outline is. */
  private buildCliffs() {
    const T = this.T;
    const ice = T.id === 'glacier';
    const H = CLIFF_H;
    const mx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const inside = (x: number, z: number) => inBounds(x, z, 0);
    // rand that's the same every time the map is built
    let seed = 1234;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    // ---- rim: walk every shape's edge; keep the pieces that are on the outline of the union
    const rim: { x: number; z: number; yaw: number; len: number }[] = [];
    const edge = (x: number, z: number, nx: number, nz: number, len: number) => {
      if (inside(x + nx * 0.35, z + nz * 0.35) || !inside(x - nx * 0.35, z - nz * 0.35)) return;
      if (Math.abs(x) > HALF_W + 0.5 || Math.abs(z) > HALF_D + 0.5) return;
      rim.push({ x: x + nx * 1.1, z: z + nz * 1.1, yaw: Math.atan2(nx, nz), len });
    };
    for (const b of BOUNDS) {
      if ('r' in b) {
        const n = Math.ceil((Math.PI * 2 * b.r) / 1.7);
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.5) / n) * Math.PI * 2;
          edge(b.x + Math.cos(a) * b.r, b.z + Math.sin(a) * b.r, Math.cos(a), Math.sin(a), ((Math.PI * 2 * b.r) / n) * 1.15);
        }
      } else {
        for (const [ox, oz, nx, nz, L] of [
          [0, -b.hd, 0, -1, b.hw],
          [0, b.hd, 0, 1, b.hw],
          [-b.hw, 0, -1, 0, b.hd],
          [b.hw, 0, 1, 0, b.hd],
        ] as const) {
          const n = Math.max(1, Math.ceil((L * 2) / 1.7));
          for (let i = 0; i < n; i++) {
            const t = ((i + 0.5) / n) * 2 - 1;
            edge(b.x + ox + (nz !== 0 ? t * L : 0), b.z + oz + (nx !== 0 ? t * L : 0), nx, nz, ((L * 2) / n) * 1.12);
          }
        }
      }
    }
    const rockMat = ice
      ? std(0xbfe4ff, { roughness: 0.25, metalness: 0.05, flatShading: true, emissive: 0x2a5a8a, emissiveIntensity: 0.25 })
      : std(T.wall.color, { roughness: 0.95, flatShading: true });
    const rimGeo = new THREE.DodecahedronGeometry(1, 0);
    const rimMesh = new THREE.InstancedMesh(rimGeo, rockMat, rim.length * 2);
    let k = 0;
    for (const r of rim) {
      // two overlapping craggy blocks per piece: a tall face and a lower shoulder behind it
      for (const [back, hk] of [
        [0, 1],
        [1.6, 0.8],
      ] as const) {
        const h = H * (0.95 + rnd() * 0.45) * hk;
        q.setFromAxisAngle(up, r.yaw + (rnd() - 0.5) * 0.25);
        mx.compose(
          v.set(r.x + Math.sin(r.yaw) * back, h * 0.45, r.z + Math.cos(r.yaw) * back),
          q,
          sc.set(r.len * 0.62, h * 0.62, 1.5 + rnd() * 0.5),
        );
        rimMesh.setMatrixAt(k++, mx);
      }
    }
    rimMesh.count = k;
    rimMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(rimMesh);

    // ---- plateau: fill everything beyond the rim with raised ground
    const CELL = 2;
    const cells: { x: number; z: number }[] = [];
    for (let x = -HALF_W + CELL / 2; x < HALF_W; x += CELL)
      for (let z = -HALF_D + CELL / 2; z < HALF_D; z += CELL) if (!inBounds(x, z, -2.2)) cells.push({ x, z });
    const topMat = ice
      ? std(0xeaf6ff, { roughness: 0.6, flatShading: true })
      : std(0x1c100d, { roughness: 1, flatShading: true });
    const plateau = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), topMat, Math.max(1, cells.length));
    cells.forEach((c, i) => {
      const h = H + 0.3 + rnd() * 0.5;
      q.identity();
      mx.compose(v.set(c.x, h / 2, c.z), q, sc.set(CELL + 0.02, h, CELL + 0.02));
      plateau.setMatrixAt(i, mx);
    });
    plateau.count = cells.length;
    plateau.instanceMatrix.needsUpdate = true;
    this.scene.add(plateau);

    // ---- life on the plateau: ice spikes on the glacier, glowing smoking vents on the volcano
    const spots = cells.filter(() => rnd() < (ice ? 0.06 : 0.035));
    if (ice) {
      const spikes = new THREE.InstancedMesh(
        new THREE.ConeGeometry(0.8, 1, 5),
        std(0xa8dcff, { roughness: 0.2, flatShading: true, emissive: 0x3a7ab0, emissiveIntensity: 0.4 }),
        Math.max(1, spots.length),
      );
      spots.forEach((c, i) => {
        const h = 2 + rnd() * 4;
        q.setFromAxisAngle(up, rnd() * 6);
        mx.compose(v.set(c.x + (rnd() - 0.5), H + 0.6 + h / 2, c.z + (rnd() - 0.5)), q, sc.set(0.8 + rnd(), h, 0.8 + rnd()));
        spikes.setMatrixAt(i, mx);
      });
      spikes.count = spots.length;
      spikes.instanceMatrix.needsUpdate = true;
      this.scene.add(spikes);
    } else {
      const glow = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.7, 1.1, 0.25, 8),
        new THREE.MeshBasicMaterial({ color: 0xff6a1a }),
        Math.max(1, spots.length),
      );
      spots.forEach((c, i) => {
        q.identity();
        mx.compose(v.set(c.x, H + 0.85, c.z), q, sc.set(1, 1, 1));
        glow.setMatrixAt(i, mx);
      });
      glow.count = spots.length;
      glow.instanceMatrix.needsUpdate = true;
      this.scene.add(glow);
      // a lazy wisp of smoke from a few vents
      const puffs = spots.slice(0, 10);
      if (puffs.length) {
        this.life.push({
          update: (t) => {
            if (Math.random() < 0.25) {
              const c = puffs[(Math.random() * puffs.length) | 0];
              this.burst(c.x, H + 1.2, c.z, 0x3a2e2c, 1, 0.6, 3);
            }
            void t;
          },
        });
      }
    }
  }

  // ------------------------------------------------------------- floating islands

  /** Island maps: a solid top for every island, rocky undersides, glowing edges where you can
   *  fall, a few waterfalls spilling into the clouds, and the cloud sea far below. */
  private buildIslands() {
    const T = this.T;
    const rnd = Math.random;
    // Top texture, tiled in world space so overlapping islands line up seamlessly.
    const TILE = 8;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 256, 256);
    T.floor.stops.forEach((col, i) => grad.addColorStop(i / (T.floor.stops.length - 1), col));
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const blob = (x: number, y: number, r: number, col: string) => {
      for (const ox of [-256, 0, 256])
        for (const oy of [-256, 0, 256]) {
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          gr.addColorStop(0, col);
          gr.addColorStop(1, col.replace(/,\s*[\d.]+\)$/, ',0)'));
          g.fillStyle = gr;
          g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
    };
    for (let i = 0; i < 40; i++) blob(rnd() * 256, rnd() * 256, 14 + rnd() * 30, i % 3 ? 'rgba(120,160,70,0.35)' : 'rgba(40,70,30,0.3)');
    // worn stone flagstones peeking through
    for (let i = 0; i < 14; i++) {
      // kept inside the tile so they never get cut at a seam
      const x = 6 + rnd() * 200;
      const y = 6 + rnd() * 210;
      const w = 18 + rnd() * 20;
      const v = 120 + rnd() * 30;
      g.fillStyle = `rgba(${v},${v + 4},${v + 10},0.55)`;
      g.fillRect(x, y, w, w * (0.6 + rnd() * 0.4));
      g.strokeStyle = 'rgba(40,45,55,0.35)';
      g.lineWidth = 2;
      g.strokeRect(x, y, w, w * (0.6 + rnd() * 0.4));
    }
    g.strokeStyle = 'rgba(160,200,90,0.55)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 500; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 4, y - 3 - rnd() * 4);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    const topMat = (xc: number, zc: number, w: number, d: number) => {
      if (T.photo) {
        // realistic meadow, tiled in world space so neighbouring islands line up
        const tl = T.photo.groundTile;
        const m = this.photoMat(T.photo.ground, w / tl, d / tl, 0xffffff, { roughness: 0.95, metalness: 0 });
        m.map!.offset.set((xc - w / 2) / tl, -(zc + d / 2) / tl);
        return m;
      }
      const t = tex.clone();
      t.needsUpdate = true;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(w / TILE, d / TILE);
      t.offset.set((xc - w / 2) / TILE, -(zc + d / 2) / TILE);
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.92, metalness: 0 });
    };
    const soil = std(0x6a5040, { roughness: 1, metalness: 0, flatShading: true });
    const rock = std(0x4a4656, { roughness: 0.95, metalness: 0.02, flatShading: true });
    const rockDark = std(0x34303e, { roughness: 1, metalness: 0, flatShading: true });
    /** Rough up a cone's surface (real three.js only; the test stub has no vertex data). */
    const roughen = (geo: THREE.BufferGeometry, amt: number) => {
      const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
      const count = Number(pos?.count) || 0;
      for (let i = 0; i < count; i++) {
        const k = 1 + (rnd() - 0.5) * amt;
        pos!.setX(i, pos!.getX(i) * k);
        pos!.setZ(i, pos!.getZ(i) * k);
      }
      if (count) geo.computeVertexNormals();
    };

    ISLANDS.forEach((isl, idx) => {
      const y = idx * 0.0004; // tiny offsets: overlapping tops never fight (stays under markings at 0.02+)
      if ('r' in isl) {
        const r = isl.r;
        const top = new THREE.Mesh(new THREE.CircleGeometry(r, 56), topMat(isl.x, isl.z, r * 2, r * 2));
        top.rotation.x = -Math.PI / 2;
        top.position.set(isl.x, y, isl.z);
        top.receiveShadow = true;
        this.scene.add(top);
        const side = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.97, 1.6, 48, 1, true), soil);
        side.position.set(isl.x, -0.8, isl.z);
        this.scene.add(side);
        const depth = r * (1.2 + (idx % 3) * 0.15);
        const coneGeo = new THREE.ConeGeometry(r * 0.97, depth, 11, 4);
        roughen(coneGeo, 0.35);
        const under = new THREE.Mesh(coneGeo, idx % 2 ? rock : rockDark);
        under.rotation.x = Math.PI; // point down
        under.rotation.y = idx * 0.7;
        under.position.set(isl.x, -1.6 - depth / 2, isl.z);
        this.scene.add(under);
      } else {
        const top = new THREE.Mesh(new THREE.PlaneGeometry(isl.hw * 2, isl.hd * 2), topMat(isl.x, isl.z, isl.hw * 2, isl.hd * 2));
        top.rotation.x = -Math.PI / 2;
        top.position.set(isl.x, y, isl.z);
        top.receiveShadow = true;
        this.scene.add(top);
        const narrow = Math.min(isl.hw, isl.hd) < 4;
        const side = new THREE.Mesh(new THREE.BoxGeometry(isl.hw * 2, 1.4, isl.hd * 2), narrow ? rock : soil);
        side.position.set(isl.x, -0.72, isl.z);
        this.scene.add(side);
        if (narrow) {
          // a stone causeway: arches hanging under it
          const long = Math.max(isl.hw, isl.hd) * 2;
          const n = Math.max(1, Math.round(long / 9));
          for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n - 0.5;
            const arch = new THREE.Mesh(new THREE.ConeGeometry(Math.min(isl.hw, isl.hd) * 1.1, 4, 4), rockDark);
            arch.rotation.x = Math.PI;
            arch.rotation.y = Math.PI / 4;
            arch.position.set(isl.x + (isl.hw > isl.hd ? t * long : 0), -3.4, isl.z + (isl.hw > isl.hd ? 0 : t * long));
            this.scene.add(arch);
          }
        } else {
          const depth = Math.max(isl.hw, isl.hd) * 1.1;
          const under = new THREE.Mesh(new THREE.ConeGeometry(Math.max(isl.hw, isl.hd) * 1.38, depth, 4, 3), rock);
          under.rotation.x = Math.PI;
          under.rotation.y = Math.PI / 4;
          under.position.set(isl.x, -1.4 - depth / 2, isl.z);
          this.scene.add(under);
        }
      }
    });

    // Glowing edges wherever there's a drop (not where two islands join).
    const edgePos: number[] = [];
    const falls: { x: number; z: number; nx: number; nz: number }[] = [];
    const addEdge = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) return;
      let nx = (bz - az) / len;
      let nz = -(bx - ax) / len;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      // pick the normal that points out into the void
      if (onGround(mx + nx * 0.4, mz + nz * 0.4)) {
        nx = -nx;
        nz = -nz;
      }
      if (onGround(mx + nx * 0.4, mz + nz * 0.4) || !onGround(mx - nx * 0.4, mz - nz * 0.4)) return;
      const w = 0.32;
      const y = 0.035;
      const [ix, iz] = [-nx * w, -nz * w];
      edgePos.push(ax, y, az, bx, y, bz, bx + ix, y, bz + iz, ax, y, az, bx + ix, y, bz + iz, ax + ix, y, az + iz);
      falls.push({ x: mx, z: mz, nx, nz });
    };
    for (const isl of ISLANDS) {
      if ('r' in isl) {
        const n = Math.max(24, Math.round(isl.r * 5));
        for (let k = 0; k < n; k++) {
          const a0 = (k / n) * Math.PI * 2;
          const a1 = ((k + 1) / n) * Math.PI * 2;
          addEdge(isl.x + Math.cos(a0) * isl.r, isl.z + Math.sin(a0) * isl.r, isl.x + Math.cos(a1) * isl.r, isl.z + Math.sin(a1) * isl.r);
        }
      } else {
        const corners = [
          [isl.x - isl.hw, isl.z - isl.hd],
          [isl.x + isl.hw, isl.z - isl.hd],
          [isl.x + isl.hw, isl.z + isl.hd],
          [isl.x - isl.hw, isl.z + isl.hd],
        ];
        for (let k = 0; k < 4; k++) {
          const [ax, az] = corners[k];
          const [bx, bz] = corners[(k + 1) % 4];
          const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az)));
          for (let i = 0; i < n; i++) addEdge(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, ax + ((bx - ax) * (i + 1)) / n, az + ((bz - az) * (i + 1)) / n);
        }
      }
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
    const edgeMat = new THREE.MeshBasicMaterial({
      color: T.rimSlab.strip,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.scene.add(new THREE.Mesh(eg, edgeMat));
    this.life.push({ update: (t) => (edgeMat.opacity = 0.6 + Math.sin(t * 2.4) * 0.2) });

    // Waterfalls spilling off the bigger islands into the clouds
    const wc = document.createElement('canvas');
    wc.width = 64;
    wc.height = 256;
    const wg = wc.getContext('2d')!;
    wg.clearRect(0, 0, 64, 256);
    for (let i = 0; i < 60; i++) {
      const x = rnd() * 64;
      const len = 30 + rnd() * 120;
      const y = rnd() * 256;
      const lg = wg.createLinearGradient(0, y, 0, y + len);
      lg.addColorStop(0, 'rgba(255,255,255,0)');
      lg.addColorStop(0.5, `rgba(235,245,255,${0.4 + rnd() * 0.5})`);
      lg.addColorStop(1, 'rgba(255,255,255,0)');
      wg.fillStyle = lg;
      wg.fillRect(x, y, 2 + rnd() * 4, len);
      wg.fillRect(x, y - 256, 2 + rnd() * 4, len);
    }
    const wtex = new THREE.CanvasTexture(wc);
    wtex.wrapS = wtex.wrapT = THREE.RepeatWrapping;
    const fallMat = new THREE.MeshBasicMaterial({ map: wtex, color: 0xe8f4ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
    // one fall roughly every 45 m of open edge, spread round the map
    let since = 18;
    let made = 0;
    for (const f of falls) {
      since += 1.3;
      if (since < 45 || made >= 14 || Math.abs(f.z) < 4) continue;
      since = 0;
      made++;
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 46), fallMat);
      fall.position.set(f.x + f.nx * 0.25, -23, f.z + f.nz * 0.25);
      fall.rotation.y = Math.atan2(f.nx, f.nz);
      this.scene.add(fall);
      const mist = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.radialGlow(), color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      mist.position.set(f.x + f.nx * 1.5, -44, f.z + f.nz * 1.5);
      mist.scale.set(14, 7, 1);
      this.scene.add(mist);
    }
    this.life.push({ update: (_t, dt) => (wtex.offset.y += dt * 0.9) });

    this.buildCloudSea();
    this.buildScenery();
  }

  /** A sea of clouds far below the islands, with loose puffs drifting between them. */
  private buildCloudSea() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d')!;
    const base = this.T.surround.color;
    g.fillStyle = `#${base.toString(16).padStart(6, '0')}`;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 160; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 20 + Math.random() * 70;
      for (const ox of [-512, 0, 512])
        for (const oy of [-512, 0, 512]) {
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          const warm = Math.random() < 0.3;
          gr.addColorStop(0, warm ? 'rgba(255,214,200,0.55)' : 'rgba(255,255,255,0.6)');
          gr.addColorStop(1, warm ? 'rgba(255,214,200,0)' : 'rgba(255,255,255,0)');
          g.fillStyle = gr;
          g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
    }
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 30 + Math.random() * 60;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(120,120,170,0.18)');
      gr.addColorStop(1, 'rgba(120,120,170,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshBasicMaterial({ map: tex }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -48;
    this.scene.add(sea);
    this.life.push({ update: (_t, dt) => (tex.offset.x += dt * 0.004) });
    // puffs drifting below and around the islands
    const puffMat = new THREE.SpriteMaterial({ map: this.radialGlow(), color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
    const puffs: THREE.Sprite[] = [];
    for (let i = 0; i < 46; i++) {
      const p = new THREE.Sprite(puffMat);
      const a = Math.random() * Math.PI * 2;
      const r = 40 + Math.random() * 240;
      p.position.set(Math.cos(a) * r * 1.3, -12 - Math.random() * 30, Math.sin(a) * r);
      const sc = 30 + Math.random() * 50;
      p.scale.set(sc, sc * 0.45, 1);
      this.scene.add(p);
      puffs.push(p);
    }
    this.life.push({
      update: (_t, dt) => {
        for (const p of puffs) {
          p.position.x += dt * 1.2;
          if (p.position.x > 380) p.position.x -= 760;
        }
      },
    });
  }

  /** Paints snow / sand / basalt / moss detail over the floor gradient. */
  private paintNaturalFloor(g: CanvasRenderingContext2D, TW: number, TH: number, PX: number) {
    const T = this.T;
    const rnd = Math.random;
    const blot = (n: number, rMin: number, rMax: number, colour: (i: number) => string) => {
      for (let i = 0; i < n; i++) {
        const x = rnd() * TW;
        const y = rnd() * TH;
        const r = (rMin + rnd() * (rMax - rMin)) * PX;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const col = colour(i);
        gr.addColorStop(0, col);
        // fade to the same colour at zero alpha (fading to transparent black leaves grey rings)
        gr.addColorStop(1, col.replace(/,\s*[\d.]+\)$/, ',0)'));
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    };
    const area = (TW * TH) / (PX * PX); // m²
    switch (T.floor.style) {
      case 'snow': {
        blot(area / 40, 2, 7, (i) => (i % 3 ? 'rgba(255,255,255,0.35)' : 'rgba(150,185,225,0.22)'));
        // wind-carved sastrugi streaks
        g.strokeStyle = 'rgba(140,175,215,0.22)';
        g.lineWidth = 2;
        for (let i = 0; i < area / 9; i++) {
          const x = rnd() * TW;
          const y = rnd() * TH;
          const len = (1 + rnd() * 3) * PX;
          g.beginPath();
          g.moveTo(x, y);
          g.quadraticCurveTo(x + len / 2, y - 3, x + len, y + rnd() * 4 - 2);
          g.stroke();
        }
        // glassy ice patches with cracks
        for (let i = 0; i < area / 260; i++) {
          const x = rnd() * TW;
          const y = rnd() * TH;
          const rx = (2 + rnd() * 4) * PX;
          const ry = rx * (0.4 + rnd() * 0.4);
          g.fillStyle = 'rgba(140,200,245,0.35)';
          g.beginPath();
          g.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = 'rgba(255,255,255,0.5)';
          g.lineWidth = 1;
          for (let k = 0; k < 4; k++) {
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + (rnd() - 0.5) * rx * 1.6, y + (rnd() - 0.5) * ry * 1.6);
            g.stroke();
          }
        }
        break;
      }
      case 'sand': {
        blot(area / 50, 3, 9, (i) => (i % 2 ? 'rgba(255,225,170,0.25)' : 'rgba(150,95,45,0.16)'));
        // wind ripples
        g.lineWidth = 1.5;
        for (let y = 0; y < TH; y += 0.55 * PX) {
          g.strokeStyle = `rgba(120,75,35,${0.08 + rnd() * 0.08})`;
          g.beginPath();
          const ph = rnd() * 6;
          for (let x = 0; x <= TW; x += 8) {
            const yy = y + Math.sin(x * 0.02 + ph) * 3 + Math.sin(x * 0.005 + y * 0.01) * 6;
            if (x) g.lineTo(x, yy);
            else g.moveTo(x, yy);
          }
          g.stroke();
        }
        // old flagstone roads along the lanes, half-buried in sand
        const stone = 1.6;
        for (const lz of MAP_DEF.lanes) {
          for (let x = -HALF_W + 6; x < HALF_W - 6; x += stone) {
            for (let row = -1; row <= 1; row++) {
              if (rnd() < 0.18 + Math.abs(row) * 0.25) continue; // buried stones, ragged edges
              const px = (x + HALF_W) * PX;
              const py = (lz + HALF_D + row * stone - stone / 2) * PX;
              const v = rnd() * 25;
              g.fillStyle = `rgba(${205 + v},${160 + v},${108 + v},0.7)`;
              g.fillRect(px + 1, py + 1, stone * PX - 2, stone * PX - 2);
              g.strokeStyle = 'rgba(110,70,30,0.4)';
              g.lineWidth = 1.5;
              g.strokeRect(px + 1, py + 1, stone * PX - 2, stone * PX - 2);
            }
          }
        }
        break;
      }
      case 'basalt': {
        // polygonal basalt slabs with glowing cracks
        const cell = 3.2 * PX;
        const pts: [number, number][] = [];
        for (let y = 0; y < TH + cell; y += cell)
          for (let x = 0; x < TW + cell; x += cell) pts.push([x + (rnd() - 0.5) * cell * 0.8, y + (rnd() - 0.5) * cell * 0.8]);
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i];
          const shade = 22 + rnd() * 16;
          g.fillStyle = `rgba(${shade + 14},${shade},${shade - 4},0.55)`;
          g.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + rnd() * 0.3;
            const r = cell * (0.45 + rnd() * 0.12);
            const px = x + Math.cos(a) * r;
            const py = y + Math.sin(a) * r;
            if (k) g.lineTo(px, py);
            else g.moveTo(px, py);
          }
          g.closePath();
          g.fill();
          g.strokeStyle = rnd() < 0.18 ? 'rgba(255,110,30,0.55)' : 'rgba(0,0,0,0.6)';
          g.lineWidth = 2;
          g.stroke();
        }
        blot(area / 120, 3, 8, () => 'rgba(255,80,20,0.06)');
        break;
      }
      case 'moss':
      default: {
        // old temple flagstones, overgrown
        const tile = 2 * PX;
        for (let y = 0; y < TH; y += tile) {
          for (let x = (y / tile) % 2 ? tile / 2 : 0; x < TW; x += tile) {
            const v = 70 + rnd() * 30;
            g.fillStyle = `rgba(${v + 10},${v + 14},${v - 6},0.45)`;
            g.fillRect(x + 2, y + 2, tile - 4, tile - 4);
          }
        }
        g.strokeStyle = 'rgba(20,35,10,0.28)';
        g.lineWidth = 2;
        for (let y = 0; y <= TH; y += tile) {
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(TW, y);
          g.stroke();
        }
        blot(area / 22, 1.5, 5, (i) => (i % 3 ? 'rgba(70,120,35,0.5)' : 'rgba(40,80,25,0.45)'));
        // grass tufts
        g.strokeStyle = 'rgba(120,170,60,0.6)';
        g.lineWidth = 1.5;
        for (let i = 0; i < area / 3; i++) {
          const x = rnd() * TW;
          const y = rnd() * TH;
          for (let k = 0; k < 3; k++) {
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + (rnd() - 0.5) * 6, y - 3 - rnd() * 5);
            g.stroke();
          }
        }
        break;
      }
    }
  }

  /** Stone block / ice brick texture for natural walls (or its emissive mask). */
  private paintStoneBlocks(c: HTMLCanvasElement, emissive: boolean) {
    const T = this.T;
    const g = c.getContext('2d')!;
    const S = c.width;
    g.fillStyle = emissive ? '#000' : T.wall.lo;
    g.fillRect(0, 0, S, S);
    const rows = 2;
    const rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? S / 4 : 0;
      for (let x = -S / 2 + off; x < S; x += S / 2) {
        const bx = x + 3;
        const by = r * rh + 3;
        const bw = S / 2 - 6;
        const bh = rh - 6;
        if (!emissive) {
          g.fillStyle = T.wall.hi;
          g.fillRect(bx, by, bw, bh);
          // weathering speckle
          for (let i = 0; i < 40; i++) {
            g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.07)';
            g.fillRect(bx + Math.random() * bw, by + Math.random() * bh, 2 + Math.random() * 4, 2 + Math.random() * 3);
          }
          if (T.wall.style === 'ice') {
            g.strokeStyle = 'rgba(255,255,255,0.55)';
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(bx + 6, by + bh - 6);
            g.lineTo(bx + bw * 0.6, by + 6);
            g.stroke();
          }
          if (T.wall.style === 'mossy') {
            g.fillStyle = 'rgba(70,120,35,0.7)';
            for (let i = 0; i < 6; i++) {
              g.beginPath();
              g.arc(bx + Math.random() * bw, by + Math.random() * 10, 3 + Math.random() * 7, 0, Math.PI * 2);
              g.fill();
            }
          }
        }
      }
    }
    if (emissive) {
      if (T.wall.style === 'basalt') {
        // lava glowing through the mortar
        g.strokeStyle = '#ff5a1a';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(0, rh);
        g.lineTo(S, rh);
        g.stroke();
        for (let i = 0; i < 3; i++) {
          const x = Math.random() * S;
          g.beginPath();
          g.moveTo(x, rh);
          g.lineTo(x + (Math.random() - 0.5) * 30, rh + (Math.random() - 0.5) * 40);
          g.stroke();
        }
      } else if (T.wall.style === 'sandstone') {
        // carved glyph band catching the sun
        g.fillStyle = '#ffcf7a';
        for (let x = 10; x < S - 10; x += 18) g.fillRect(x, rh - 3, 8, 6);
      } else if (T.wall.style === 'ice') {
        g.fillStyle = '#6ac8ff';
        g.fillRect(0, rh - 2, S, 4);
      }
    } else {
      g.strokeStyle = T.wall.seam;
      g.globalAlpha = 0.6;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, rh);
      g.lineTo(S, rh);
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  /** Natural themes: the arena sits on open ground instead of floating. */
  private buildGround() {
    const T = this.T;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = `#${T.surround.color.toString(16).padStart(6, '0')}`;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 220; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 6 + Math.random() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const light = Math.random() < 0.5;
      gr.addColorStop(0, light ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.12)');
      gr.addColorStop(1, light ? 'rgba(255,255,255,0)' : 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    if (T.id === 'volcano') {
      g.strokeStyle = 'rgba(255,90,20,0.5)';
      g.lineWidth = 2;
      for (let i = 0; i < 18; i++) {
        let x = Math.random() * 256;
        let y = Math.random() * 256;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += (Math.random() - 0.5) * 30;
          y += (Math.random() - 0.5) * 30;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    let tex: THREE.Texture = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 24);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (T.photo) tex = this.photo(T.photo.ground, 700 / (T.photo.groundTile * 1.6), 700 / (T.photo.groundTile * 1.6));
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(700, 700),
      new THREE.MeshStandardMaterial({
        map: tex,
        color: T.id === 'metro' ? 0x8a8a88 : T.photo ? 0x8a9a80 : 0xffffff, // a touch darker than the arena floor
        roughness: T.id === 'glacier' ? 0.6 : 0.95,
        metalness: 0,
        emissive: T.id === 'volcano' ? 0xffffff : 0x000000,
        emissiveMap: T.id === 'volcano' ? tex : null,
        emissiveIntensity: T.id === 'volcano' ? 0.25 : 0,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.45;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  /** Instanced props scattered outside the arena (trees, ice shards, ruins, rock spires). */
  private buildScenery() {
    const T = this.T;
    const mx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const spots = (n: number, inner: number, outer: number) => {
      const out: { x: number; z: number; r: number }[] = [];
      let guard = 0;
      while (out.length < n && guard++ < n * 30) {
        const x = (Math.random() * 2 - 1) * (HALF_W + outer);
        const z = (Math.random() * 2 - 1) * (HALF_D + outer);
        const dx = Math.abs(x) - HALF_W;
        const dz = Math.abs(z) - HALF_D;
        const d = Math.max(dx, dz);
        if (d < inner || d > outer) continue;
        out.push({ x, z, r: Math.random() });
      }
      return out;
    };
    const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      this.scene.add(im);
      return im;
    };
    /** A stand-in's placement re-used for a prop: same spot and yaw, scale = the stand-in's height (`axis`) × `k`,
     *  feet at `y` (or the stand-in's centre + `dy`). */
    const resized = (m: THREE.Matrix4, axis: 'y', y: number, k = 1, dy?: number) => {
      const pos = new THREE.Vector3();
      const rot = new THREE.Quaternion();
      const s3 = new THREE.Vector3();
      m.decompose(pos, rot, s3);
      const H = s3[axis] * k;
      mx.compose(v.set(pos.x, dy === undefined ? y : pos.y + dy, pos.z), rot, sc.set(H, H, H));
      return mx.clone();
    };
    /** Realistic prop copies at `list` (scale = height); the simple shapes in `stand_ins` go once it loads. */
    const prop = (name: string, list: THREE.Matrix4[], standIns: (THREE.Object3D | null)[], shadows = false) => {
      if (!T.props || !list.length) return;
      void loadProp(name).then((pm) => {
        if (!pm || this.disposed) return;
        const im = instanced(pm.geometry, pm.material, list);
        if (!im) return;
        im.castShadow = shadows;
        im.receiveShadow = true;
        for (const o of standIns) if (o) this.scene.remove(o);
      });
    };
    const place = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = Math.random() * Math.PI * 2, tilt = 0) => {
      q.setFromAxisAngle(up, yaw);
      if (tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
      mx.compose(v.set(x, y, z), q, sc.set(sx, sy, sz));
      return mx.clone();
    };

    switch (T.id) {
      case 'glacier': {
        const shards: THREE.Matrix4[] = [];
        const mounds: THREE.Matrix4[] = [];
        const pines: THREE.Matrix4[] = [];
        const trunks: THREE.Matrix4[] = [];
        for (const p of spots(46, 6, 70)) {
          const s = 2 + p.r * 5;
          shards.push(place(p.x, s * 0.6 - 0.5, p.z, s * 0.5, s * 1.6, s * 0.5, undefined, (Math.random() - 0.5) * 0.5));
        }
        for (const p of spots(40, 3, 60)) {
          const s = 3 + p.r * 6;
          mounds.push(place(p.x, -0.4, p.z, s * 1.4, s * 0.35, s));
        }
        for (const p of spots(70, 14, 90)) {
          const s = 3 + p.r * 4;
          pines.push(place(p.x, s * 1.1, p.z, s * 0.55, s * 1.6, s * 0.55, 0));
          trunks.push(place(p.x, 0.5, p.z, 0.35, 1.8, 0.35, 0));
        }
        const sh = instanced(
          new THREE.OctahedronGeometry(1, 0),
          std(0xb8e4ff, { roughness: 0.08, metalness: 0.1, emissive: 0x2a6aa0, emissiveIntensity: 0.35, flatShading: true }),
          shards,
        );
        instanced(new THREE.SphereGeometry(1, 12, 8), std(0xf2f7fc, { roughness: 0.7, metalness: 0 }), mounds);
        const pi = instanced(new THREE.ConeGeometry(1, 1.4, 7), std(0x2e5a4a, { roughness: 0.9, metalness: 0, flatShading: true }), pines);
        const tk = instanced(new THREE.CylinderGeometry(1, 1, 1, 6), std(0x4a3628, { roughness: 1, metalness: 0 }), trunks);
        // realistic versions: ice crystal clusters, snowy pines, snow-capped boulders
        const iceAt = shards.map((m) => resized(m, 'y', -0.5, 1.3));
        const pineAt = pines.map((m) => resized(m, 'y', -0.45, 1.6));
        const rockAt = spots(34, 3, 55).map((p) => place(p.x, -0.45, p.z, 1 + p.r * 2.4, 1 + p.r * 2.4, 1 + p.r * 2.4));
        prop('glacier-ice', iceAt, [sh]);
        prop('glacier-pine', pineAt, [pi, tk]);
        prop('glacier-rock', rockAt, []);
        break;
      }
      case 'desert': {
        const dunes: THREE.Matrix4[] = [];
        const stumps: THREE.Matrix4[] = [];
        const blocks: THREE.Matrix4[] = [];
        for (const p of spots(30, 10, 90)) {
          const s = 8 + p.r * 14;
          dunes.push(place(p.x, -0.6, p.z, s * 1.8, s * 0.32, s));
        }
        for (const p of spots(26, 4, 40)) {
          const h = 1.5 + p.r * 6;
          stumps.push(place(p.x, h / 2 - 0.4, p.z, 1, h, 1, 0, Math.random() < 0.2 ? 1.4 : 0));
        }
        for (const p of spots(40, 3, 45)) {
          const s = 0.8 + p.r * 1.6;
          blocks.push(place(p.x, s * 0.4 - 0.4, p.z, s * 1.6, s * 0.8, s, undefined, (Math.random() - 0.5) * 0.3));
        }
        instanced(new THREE.SphereGeometry(1, 16, 8), std(0xdcaa6c, { roughness: 1, metalness: 0 }), dunes);
        const st = instanced(new THREE.CylinderGeometry(0.8, 0.9, 1, 12), std(0xd2a66c, { roughness: 0.9, metalness: 0 }), stumps);
        instanced(new THREE.BoxGeometry(1, 1, 1), std(0xc89a62, { roughness: 0.95, metalness: 0 }), blocks);
        // realistic versions: sandstone hoodoos, saguaro cacti, temple columns and an oasis palm or two
        prop(
          'desert-rock',
          stumps.map((m) => {
            const pos = new THREE.Vector3();
            const s3 = new THREE.Vector3();
            m.decompose(pos, new THREE.Quaternion(), s3);
            const H = Math.max(s3.y, 2) * 1.5; // always upright
            return place(pos.x, -0.5, pos.z, H, H, H);
          }),
          [st],
        );
        prop('desert-cactus', spots(40, 3, 60).map((p) => place(p.x, -0.45, p.z, 2.6 + p.r * 3.4, 2.6 + p.r * 3.4, 2.6 + p.r * 3.4)), []);
        prop('desert-column', spots(14, 4, 34).map((p) => place(p.x, -0.5, p.z, 4 + p.r * 2.5, 4 + p.r * 2.5, 4 + p.r * 2.5, undefined, (Math.random() - 0.5) * 0.12)), []);
        prop('jungle-palm', spots(12, 8, 55).map((p) => place(p.x, -0.5, p.z, 7 + p.r * 4, 7 + p.r * 4, 7 + p.r * 4)), []);
        // a pair of distant pyramids
        for (const [x, z, s] of [
          [-HALF_W - 70, -60, 46],
          [HALF_W + 90, 70, 60],
        ]) {
          const pyr = new THREE.Mesh(new THREE.ConeGeometry(s, s * 0.75, 4), std(0xd6a466, { roughness: 1, metalness: 0, flatShading: true }));
          pyr.position.set(x, s * 0.375 - 0.5, z);
          pyr.rotation.y = Math.PI / 4;
          this.scene.add(pyr);
        }
        break;
      }
      case 'volcano': {
        const spires: THREE.Matrix4[] = [];
        const rocks: THREE.Matrix4[] = [];
        for (const p of spots(44, 6, 80)) {
          const s = 2 + p.r * 6;
          spires.push(place(p.x, s * 1.2 - 0.5, p.z, s * 0.6, s * 2.4, s * 0.6, undefined, (Math.random() - 0.5) * 0.3));
        }
        for (const p of spots(50, 3, 60)) {
          const s = 1 + p.r * 2.5;
          rocks.push(place(p.x, s * 0.3 - 0.4, p.z, s, s * 0.6, s * 0.9));
        }
        const sp = instanced(new THREE.ConeGeometry(1, 1, 6), std(0x241614, { roughness: 0.95, metalness: 0.05, flatShading: true }), spires);
        const rk = instanced(new THREE.DodecahedronGeometry(1, 0), std(0x2e1c18, { roughness: 0.95, metalness: 0, flatShading: true }), rocks);
        // realistic versions: basalt spires, lava-cracked boulders, charred dead trees
        prop('volcano-spire', spires.map((m) => resized(m, 'y', -0.5, 1)), [sp]);
        prop('volcano-rock', rocks.map((m) => resized(m, 'y', -0.45, 1.4)), [rk]);
        prop('volcano-tree', spots(22, 4, 50).map((p) => place(p.x, -0.45, p.z, 4 + p.r * 3, 4 + p.r * 3, 4 + p.r * 3)), []);
        // glowing lava pools beyond the walls
        const poolMat = new THREE.MeshBasicMaterial({ color: 0xff5a1a });
        for (const p of spots(10, 8, 45)) {
          const pool = new THREE.Mesh(new THREE.CircleGeometry(3 + p.r * 6, 20), poolMat);
          pool.rotation.x = -Math.PI / 2;
          pool.scale.set(1.4, 1, 1);
          pool.position.set(p.x, -0.4, p.z);
          this.scene.add(pool);
        }
        break;
      }
      case 'sky': {
        // distant floating islands at all heights around the battlefield
        const tops: THREE.Matrix4[] = [];
        const roots: THREE.Matrix4[] = [];
        const pines: THREE.Matrix4[] = [];
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
          const r = 200 + Math.random() * 150;
          const x = Math.cos(a) * r * 1.2;
          const z = Math.sin(a) * r;
          const y = -25 + Math.random() * 70;
          const s = 8 + Math.random() * 18;
          tops.push(place(x, y, z, s, 1, s));
          roots.push(place(x, y - s * 0.7, z, s * 0.95, s * 1.4, s * 0.95, undefined, Math.PI));
          for (let k = 0; k < 3; k++) {
            const pa = Math.random() * Math.PI * 2;
            const pr = Math.random() * s * 0.6;
            pines.push(place(x + Math.cos(pa) * pr, y + 2.5, z + Math.sin(pa) * pr, 1.4, 4, 1.4, 0));
          }
        }
        const tp = instanced(new THREE.CylinderGeometry(1, 0.97, 1.2, 14), std(0x5e7e48, { roughness: 0.95, metalness: 0 }), tops);
        const rt = instanced(new THREE.ConeGeometry(1, 1, 9), std(0x4a4656, { roughness: 0.95, metalness: 0, flatShading: true }), roots);
        const pn = instanced(new THREE.ConeGeometry(1, 1, 7), std(0x2e5a3a, { roughness: 0.9, metalness: 0, flatShading: true }), pines);
        // realistic floating islands (grass top, hanging rock and roots) with pines on top
        const isleAt: THREE.Matrix4[] = [];
        for (const m of tops) {
          const pos = new THREE.Vector3();
          const sc2 = new THREE.Vector3();
          m.decompose(pos, new THREE.Quaternion(), sc2);
          const H = sc2.x * 1.9; // the model is a bit narrower than tall
          isleAt.push(place(pos.x, pos.y + 0.6 - H * 0.95, pos.z, H, H, H)); // grass top level with the old island top
        }
        prop('sky-island', isleAt, [tp, rt]);
        prop('sky-pine', pines.map((m) => resized(m, 'y', 0, 1.6, -2)), [pn]);
        // small boulders scattered round the rims of the battlefield islands (decoration only)
        const rocks: THREE.Matrix4[] = [];
        for (const i of ISLANDS) {
          if (!('r' in i) || i.r < 10) continue;
          for (let k = 0; k < Math.round(i.r / 2.5); k++) {
            const a = Math.random() * Math.PI * 2;
            const rr = i.r - 1.2 - Math.random() * 1.2;
            const x = i.x + Math.cos(a) * rr;
            const z = i.z + Math.sin(a) * rr;
            // only on the rim, clear of walkways (bridges, ramps, pads, causeways)
            if (!onGround(x, z) || onUpper(x, z, 1) || JUMP_PADS.some((j) => Math.hypot(j.x - x, j.z - z) < 4)) continue;
            if (RAMPS.some((rp) => Math.abs(rp.x - x) < rp.hw + 2 && Math.abs(rp.z - z) < rp.hd + 2)) continue;
            if (ISLANDS.some((o) => !('r' in o) && Math.abs(o.x - x) < o.hw + 3 && Math.abs(o.z - z) < o.hd + 3 && Math.min(o.hw, o.hd) < 4)) continue;
            rocks.push(place(x, 0.15, z, 0.35 + Math.random() * 0.3, 0.25 + Math.random() * 0.2, 0.35 + Math.random() * 0.3));
          }
        }
        instanced(new THREE.DodecahedronGeometry(1, 0), std(0x6a6e7e, { roughness: 0.95, metalness: 0, flatShading: true }), rocks);
        break;
      }
      case 'jungle':
      default: {
        const trunks: THREE.Matrix4[] = [];
        const crowns: THREE.Matrix4[] = [];
        const crowns2: THREE.Matrix4[] = [];
        const ferns: THREE.Matrix4[] = [];
        const ruins: THREE.Matrix4[] = [];
        // where the realistic props go (scale = height in metres)
        const treeAt: THREE.Matrix4[] = [];
        const palmAt: THREE.Matrix4[] = [];
        const fernAt: THREE.Matrix4[] = [];
        const ruinAt: THREE.Matrix4[] = [];
        const rockAt: THREE.Matrix4[] = [];
        for (const p of spots(90, 4, 80)) {
          const h = 8 + p.r * 10;
          trunks.push(place(p.x, h / 2 - 0.4, p.z, 0.5 + p.r * 0.4, h, 0.5 + p.r * 0.4, 0));
          const s = 3.5 + p.r * 3;
          crowns.push(place(p.x, h, p.z, s * 1.2, s * 0.7, s * 1.2));
          crowns2.push(place(p.x + (Math.random() - 0.5) * 2, h + s * 0.45, p.z + (Math.random() - 0.5) * 2, s * 0.8, s * 0.55, s * 0.8));
          const H = h + s * 0.9;
          if (Math.random() < 0.3) palmAt.push(place(p.x, -0.4, p.z, H * 0.85, H * 0.85, H * 0.85));
          else treeAt.push(place(p.x, -0.4, p.z, H, H, H));
        }
        for (const p of spots(80, 1.5, 30)) {
          const s = 0.8 + p.r * 1.4;
          ferns.push(place(p.x, s * 0.3 - 0.3, p.z, s * 1.3, s * 0.6, s * 1.3));
          fernAt.push(place(p.x, -0.45, p.z, s * 1.1, s * 1.1, s * 1.1));
        }
        for (const p of spots(24, 3, 30)) {
          const s = 1 + p.r * 2;
          ruins.push(place(p.x, s * 0.5 - 0.4, p.z, s * 1.4, s, s, undefined, (Math.random() - 0.5) * 0.4));
          if (Math.random() < 0.55) ruinAt.push(place(p.x, -0.5, p.z, s * 1.8, s * 1.8, s * 1.8, undefined, (Math.random() - 0.5) * 0.15));
          else rockAt.push(place(p.x, -0.45, p.z, s * 0.9, s * 0.9, s * 0.9));
        }
        for (const p of spots(30, 2, 45)) rockAt.push(place(p.x, -0.45, p.z, 0.6 + p.r * 1.6, 0.6 + p.r * 1.6, 0.6 + p.r * 1.6));
        const tr = instanced(new THREE.CylinderGeometry(0.7, 1, 1, 7), std(0x5a3a22, { roughness: 1, metalness: 0 }), trunks);
        const c1 = instanced(new THREE.IcosahedronGeometry(1, 0), std(0x2f6a2a, { roughness: 0.9, metalness: 0, flatShading: true }), crowns);
        const c2 = instanced(new THREE.IcosahedronGeometry(1, 0), std(0x4a8a34, { roughness: 0.9, metalness: 0, flatShading: true }), crowns2);
        const fe = instanced(new THREE.IcosahedronGeometry(1, 0), std(0x3a7a2a, { roughness: 0.9, metalness: 0, flatShading: true }), ferns);
        const ru = instanced(new THREE.BoxGeometry(1, 1, 1), std(0x7a7a62, { roughness: 0.95, metalness: 0 }), ruins);
        prop('jungle-tree', treeAt, [tr, c1, c2]);
        prop('jungle-palm', palmAt, []);
        prop('jungle-fern', fernAt, [fe]);
        prop('jungle-ruin', ruinAt, [ru]);
        prop('jungle-rock', rockAt, []);
        if (T.props) this.buildSunShafts();
        break;
      }
    }
  }

  /** Jungle: soft beams of sunlight slanting down through the canopy around the arena. */
  private buildSunShafts() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const g = c.getContext('2d')!;
    const lin = g.createLinearGradient(0, 0, 0, 256);
    lin.addColorStop(0, 'rgba(255,250,210,0)');
    lin.addColorStop(0.25, 'rgba(255,250,210,0.55)');
    lin.addColorStop(1, 'rgba(255,250,210,0)');
    g.fillStyle = lin;
    g.fillRect(0, 0, 64, 256);
    const side = g.createLinearGradient(0, 0, 64, 0);
    side.addColorStop(0, 'rgba(0,0,0,1)');
    side.addColorStop(0.5, 'rgba(0,0,0,0)');
    side.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = side;
    g.fillRect(0, 0, 64, 256);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 1 + Math.random() * 0.25;
      const x = Math.cos(a) * (HALF_W + 4) * d;
      const z = Math.sin(a) * (HALF_D + 4) * d;
      const w = 2.5 + Math.random() * 4;
      const h = 20 + Math.random() * 10;
      for (const turn of [0, Math.PI / 2]) {
        const m = new THREE.Mesh(geo, mat);
        m.scale.set(w, h, 1);
        m.position.set(x, h / 2 - 1, z);
        m.rotation.set(0, turn + a, 0.28); // slanting like late-morning sun
        this.scene.add(m);
      }
    }
    const phase = Math.random() * 6;
    this.life.push({ update: (t) => (mat.opacity = 0.26 + Math.sin(t * 0.35 + phase) * 0.06) });
  }

  /** Volcano: molten lava over the LAVA hazard rects, with a dark crust rim. */
  private buildLava() {
    if (!LAVA.length) return;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ff4a10';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 128;
      const r = 4 + Math.random() * 14;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const hot = Math.random() < 0.5;
      gr.addColorStop(0, hot ? 'rgba(255,230,120,0.9)' : 'rgba(150,25,0,0.7)');
      gr.addColorStop(1, hot ? 'rgba(255,230,120,0)' : 'rgba(150,25,0,0)');
      g.fillStyle = gr;
      for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) g.fillRect(x - r + ox, y - r + oy, r * 2, r * 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const crust = std(0x1a0c0a, { roughness: 0.95, metalness: 0, emissive: 0x3a0a00, emissiveIntensity: 0.6, flatShading: true });
    // real lights only over the three biggest pools (lights are expensive on phones)
    const lit = new Set([...LAVA].sort((a, b) => b.hw * b.hd - a.hw * a.hd).slice(0, 3));
    for (const r of LAVA) {
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(Math.max(1, r.hw / 3), Math.max(1, r.hd / 3));
      const mat = new THREE.MeshBasicMaterial({ map: t, color: 0xffffff });
      const lava = new THREE.Mesh(new THREE.PlaneGeometry(r.hw * 2, r.hd * 2), mat);
      lava.rotation.x = -Math.PI / 2;
      lava.position.set(r.x, 0.06, r.z);
      this.scene.add(lava);
      // crust lip so the edge reads as "do not step"
      for (const [x, z, w, d] of [
        [r.x, r.z - r.hd, r.hw * 2 + 0.4, 0.4],
        [r.x, r.z + r.hd, r.hw * 2 + 0.4, 0.4],
        [r.x - r.hw, r.z, 0.4, r.hd * 2],
        [r.x + r.hw, r.z, 0.4, r.hd * 2],
      ]) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), crust);
        lip.position.set(x, 0.15, z);
        this.scene.add(lip);
      }
      const light = lit.has(r) ? new THREE.PointLight(0xff5a1a, 18, Math.max(r.hw, r.hd) * 2 + 6, 2) : null;
      if (light) {
        light.position.set(r.x, 1.5, r.z);
        this.scene.add(light);
      }
      const phase = Math.random() * 6;
      this.life.push({
        update: (time, dt) => {
          t.offset.x += dt * 0.03;
          t.offset.y += dt * 0.017;
          if (light) light.intensity = 16 + Math.sin(time * 2.1 + phase) * 3 + Math.sin(time * 5.3 + phase) * 1.5;
          // occasional bubbling sparks
          if (Math.random() < dt * Math.min(6, r.hw * r.hd * 0.06)) {
            this.burst(r.x + (Math.random() * 2 - 1) * r.hw, 0.2, r.z + (Math.random() * 2 - 1) * r.hd, 0xffa040, 3, 1.4, 0);
          }
        },
      });
    }
  }

  /** Ambient weather particles that follow the camera: snow, dust, ash/embers, fireflies. */
  private buildWeather() {
    const kind = this.T.weather;
    if (kind === 'none') return;
    const N = kind === 'fireflies' ? 140 : kind === 'dust' ? 260 : kind === 'wisps' ? 220 : 520;
    const BOX = 46;
    const H = kind === 'fireflies' ? 6 : 26;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * BOX;
      pos[i * 3 + 1] = Math.random() * H;
      pos[i * 3 + 2] = (Math.random() * 2 - 1) * BOX;
      seed[i] = Math.random() * 100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const colour = kind === 'snow' || kind === 'wisps' ? 0xffffff : kind === 'dust' ? 0xf0c890 : kind === 'ash' ? 0xff8a3a : 0xd8ff6a;
    const mat = new THREE.PointsMaterial({
      color: colour,
      size: kind === 'snow' ? 0.32 : kind === 'dust' ? 0.22 : kind === 'ash' ? 0.2 : kind === 'wisps' ? 0.5 : 0.42,
      map: this.radialGlow(),
      transparent: true,
      opacity: kind === 'dust' ? 0.5 : kind === 'wisps' ? 0.45 : 0.9,
      depthWrite: false,
      blending: kind === 'snow' || kind === 'dust' || kind === 'wisps' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    this.life.push({
      update: (time, dt) => {
        const cx = this.camTarget.x;
        const cz = this.camTarget.z;
        for (let i = 0; i < N; i++) {
          const o = i * 3;
          const sd = seed[i];
          switch (kind) {
            case 'snow':
              pos[o] += (Math.sin(time * 0.7 + sd) * 0.6 + 0.5) * dt;
              pos[o + 1] -= (1.4 + (sd % 1)) * dt;
              pos[o + 2] += Math.cos(time * 0.5 + sd) * 0.5 * dt;
              break;
            case 'dust':
              pos[o] += (5 + (sd % 3)) * dt;
              pos[o + 1] += Math.sin(time * 2 + sd) * 0.4 * dt;
              if (pos[o + 1] > 4) pos[o + 1] = 0.2;
              break;
            case 'ash':
              // embers rise, ash drifts down
              pos[o + 1] += (i % 3 === 0 ? 1.6 : -0.7) * dt;
              pos[o] += Math.sin(time + sd) * 0.6 * dt;
              pos[o + 2] += Math.cos(time * 0.8 + sd) * 0.6 * dt;
              if (pos[o + 1] > H) pos[o + 1] = 0;
              break;
            case 'wisps':
              // cloud wisps drifting slowly on the high wind
              pos[o] += (1.6 + (sd % 1)) * dt;
              pos[o + 1] += Math.sin(time * 0.6 + sd) * 0.25 * dt;
              pos[o + 2] += Math.cos(time * 0.4 + sd) * 0.3 * dt;
              break;
            case 'fireflies':
              pos[o] += Math.sin(time * 0.9 + sd) * 0.8 * dt;
              pos[o + 1] = 0.6 + ((sd * 7) % 1) * H * 0.7 + Math.sin(time * 1.3 + sd) * 0.5;
              pos[o + 2] += Math.cos(time * 0.7 + sd * 1.3) * 0.8 * dt;
              break;
          }
          if (pos[o + 1] < 0) pos[o + 1] += H;
          // wrap around the camera so the effect is everywhere you look
          const dx = pos[o] - cx;
          const dz = pos[o + 2] - cz;
          if (dx > BOX) pos[o] -= BOX * 2;
          else if (dx < -BOX) pos[o] += BOX * 2;
          if (dz > BOX) pos[o + 2] -= BOX * 2;
          else if (dz < -BOX) pos[o + 2] += BOX * 2;
        }
        if (kind === 'fireflies') mat.opacity = 0.6 + Math.sin(time * 3) * 0.3;
        attr.needsUpdate = true;
      },
    });
  }

  private buildUpper() {
    const T = this.T;
    const glass = new THREE.MeshStandardMaterial({
      color: T.deck.color,
      emissive: T.deck.emissive,
      emissiveIntensity: T.deck.emissiveIntensity,
      metalness: T.id === 'neon' ? 0.2 : 0.05,
      roughness: T.deck.roughness,
      transparent: true,
      opacity: T.deck.opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const edge = new THREE.LineBasicMaterial({ color: T.deck.edge });
    const rail = new THREE.LineBasicMaterial({ color: T.deck.rail, transparent: true, opacity: 0.9 });

    // Decks (the third story gets gold edges so you can tell the floors apart)
    const edgeTop = new THREE.LineBasicMaterial({ color: T.deck.topEdge });
    for (const pl of PLATFORMS) {
      const geo = new THREE.BoxGeometry(pl.hw * 2, 0.22, pl.hd * 2);
      // (Metro City's one deck is City Hall's solid concrete roof)
      const deck = new THREE.Mesh(geo, T.id === 'metro' && T.photo ? this.photoMat(T.photo.wall, pl.hw / 2, pl.hd / 2, 0xbab6ae) : glass);
      deck.position.set(pl.x, FLOOR_Y[platLevel(pl)] - 0.11, pl.z);
      deck.renderOrder = 2;
      this.scene.add(deck);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), platLevel(pl) === 2 ? edgeTop : edge);
      e.position.copy(deck.position);
      this.scene.add(e);
    }

    // Boost strips on the long bridges (scrolling chevrons)
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 32;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0)';
    g.fillRect(0, 0, 128, 32);
    g.strokeStyle = T.boost;
    g.lineWidth = 6;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(i * 32 + 6, 4);
      g.lineTo(i * 32 + 18, 16);
      g.lineTo(i * 32 + 6, 28);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    for (const pl of PLATFORMS) {
      if (pl.hw < 10) continue;
      for (const flip of [1, -1]) {
        const t = tex.clone();
        t.wrapS = THREE.RepeatWrapping;
        t.repeat.set(pl.hw / 2, 1);
        t.needsUpdate = true;
        const strip = new THREE.Mesh(
          new THREE.PlaneGeometry(pl.hw * 2, 0.7),
          new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
        );
        strip.rotation.x = -Math.PI / 2;
        if (flip < 0) strip.rotation.z = Math.PI;
        strip.position.set(pl.x, FLOOR_Y[platLevel(pl)] + 0.02, pl.z + flip * 0.7);
        strip.renderOrder = 3;
        this.scene.add(strip);
        this.boosts.push(strip);
      }
    }

    // Railings: perimeter of each walkable piece, except where it joins another piece
    const pts: number[] = [];
    const walk: (Rect & { lvl: Level; ramp?: Ramp })[] = [
      ...PLATFORMS.map((p) => ({ ...p, lvl: platLevel(p) })),
      ...RAMPS.map((r) => ({ ...r, lvl: rampHigh(r), ramp: r })),
    ];
    for (const r of walk) {
      const corners = [
        [r.x - r.hw, r.z - r.hd],
        [r.x + r.hw, r.z - r.hd],
        [r.x + r.hw, r.z + r.hd],
        [r.x - r.hw, r.z + r.hd],
      ];
      for (let k = 0; k < 4; k++) {
        const [ax, az] = corners[k];
        const [bx, bz] = corners[(k + 1) % 4];
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.round(len / 0.5));
        // outward normal
        const ox = (bz - az) / len;
        const oz = -(bx - ax) / len;
        for (let i = 0; i < n; i++) {
          const t0 = i / n;
          const t1 = (i + 1) / n;
          const mx = ax + (bx - ax) * (t0 + t1) * 0.5;
          const mz = az + (bz - az) * (t0 + t1) * 0.5;
          if (onUpper(mx + ox * 0.3, mz + oz * 0.3, r.lvl)) continue; // opening into another piece
          const rp = r.ramp;
          if (rp && Math.abs((rp.axis === 'x' ? mx : mz) - lowEdge(rp)) < 0.01) continue; // ramp's low end
          const y0 = heightAt(ax + (bx - ax) * t0 - ox * 0.05, az + (bz - az) * t0 - oz * 0.05, r.lvl) + 0.55;
          const y1 = heightAt(ax + (bx - ax) * t1 - ox * 0.05, az + (bz - az) * t1 - oz * 0.05, r.lvl) + 0.55;
          pts.push(ax + (bx - ax) * t0, y0, az + (bz - az) * t0, ax + (bx - ax) * t1, y1, az + (bz - az) * t1);
        }
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.scene.add(new THREE.LineSegments(rg, rail));

    // Ramps: sloped glass deck + a solid wedge underneath
    const stoneOr = (fallback: THREE.Material, rx = 1 / 2.4, ry = 1 / 2.4) =>
      T.photo ? this.photoMat(T.photo.wall, rx, ry, 0xd8d8d0, { side: THREE.DoubleSide }) : fallback;
    const wedgeMat = stoneOr(std(T.ramp.color, T.id === 'neon' ? { emissive: 0x0b1240, emissiveIntensity: 0.8, metalness: 0.5, side: THREE.DoubleSide } : { emissive: T.ramp.emissive, emissiveIntensity: 0.4, metalness: 0.05, roughness: 0.9, side: THREE.DoubleSide }));
    for (const r of RAMPS) {
      const ax = r.axis === 'x';
      const low = lowEdge(r);
      const pose = rampPose(r);
      const { run, rise, y0 } = pose;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(pose.deck.length, 0.18, pose.width), glass);
      deck.position.set(...pose.deck.pos);
      deck.rotation.set(0, pose.deck.rotY, pose.deck.rotZ);
      deck.renderOrder = 2;
      this.scene.add(deck);
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(run, 0);
      shape.lineTo(run, rise - 0.2);
      shape.closePath();
      const wedge = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: pose.wedge.depth, bevelEnabled: false }), wedgeMat);
      wedge.rotation.set(0, pose.wedge.rotY, 0);
      wedge.scale.x = pose.wedge.scaleX;
      wedge.position.set(...pose.wedge.pos);
      this.scene.add(wedge);
      // glowing arrow at the bottom of each ramp
      const arrow = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.75, 3),
        new THREE.MeshBasicMaterial({ color: T.deck.edge === 0x6ef3ff ? 0x6ef3ff : T.pad, transparent: true, opacity: 0.7, depthWrite: false }),
      );
      arrow.rotation.x = -Math.PI / 2;
      arrow.rotation.z = ax ? (r.dir > 0 ? Math.PI : 0) : r.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      arrow.position.set(ax ? low + r.dir * 1.1 : r.x, y0 + 0.03, ax ? r.z : low + r.dir * 1.1);
      this.scene.add(arrow);
    }

    // Pillars
    const pillarMat =
      T.id === 'neon'
        ? std(0x26305e, { emissive: 0x2a3a90, emissiveIntensity: 0.6, metalness: 0.6 })
        : std(T.pillar.color, { emissive: T.pillar.emissive, emissiveIntensity: 0.5, metalness: 0.05, roughness: T.id === 'glacier' ? 0.15 : 0.85 });
    const ringMat = new THREE.MeshBasicMaterial({ color: T.pillar.ring });
    for (const p of T.id === 'metro' ? [] : PILLARS) {
      const h = columnHeight(p) - 0.1; // stop just under the deck or ramp it holds up
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(p.hw, p.hw, h, 12),
        T.photo ? this.photoMat(T.photo.wall, 1, Math.max(1, Math.round(h / 2)), 0xe0e0d8) : pillarMat,
      );
      col.position.set(p.x, h / 2, p.z);
      this.scene.add(col);
      for (const k of h > UPPER_Y ? [0.3, 0.55, 0.8] : [0.6]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(p.hw + 0.02, 0.04, 6, 16), ringMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(p.x, h * k, p.z);
        this.scene.add(band);
      }
    }
  }

  private buildTurrets() {
    for (const t of TURRETS) {
      const deck = UPPER_Y;
      // nook underside: a housing slung beneath the deck with a brace back to the bridge (all above head height)
      const out = Math.sign(t.z); // nooks hang off the outer edge of their bridge
      const under = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, 2.8), std(0x232a52, { metalness: 0.7, roughness: 0.35 }));
      under.position.set(t.x, deck - 0.47, t.z);
      this.scene.add(under);
      for (const sx of [-1, 1]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.6), std(0x39407a, { metalness: 0.7, roughness: 0.3 }));
        brace.position.set(t.x + sx * 1.4, deck - 0.95, t.z - out * 1.6);
        brace.rotation.x = out * 0.45;
        this.scene.add(brace);
      }
      // hazard chevron decal on the nook floor
      const decal = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.12, 32), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.75, depthWrite: false }));
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(t.x, deck + 0.015, t.z);
      decal.renderOrder = 3;
      this.scene.add(decal);
      // fixed pedestal + glow ring (lights up in the gunner's team colour)
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.65, 0.36, 20), std(0x2a3160, { metalness: 0.75, roughness: 0.3 }));
      pedestal.position.set(t.x, deck + 0.18, t.z);
      this.scene.add(pedestal);
      const glow = std(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.6 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.05, 8, 28), glow);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(t.x, deck + 0.34, t.z);
      this.scene.add(ring);
      // swivel: seat, backrest, armrests, twin side cannons, front plate
      const head = new THREE.Group();
      head.position.set(t.x, deck + 0.36, t.z);
      const frame = std(0x39407a, { metalness: 0.65, roughness: 0.35 });
      const cushion = std(0x1a1f3a, { roughness: 0.8 });
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.14, 0.78), cushion);
      seat.position.set(0, 0.24, -0.02);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.95, 0.14), cushion);
      back.position.set(0, 0.74, -0.48);
      back.rotation.x = -0.12;
      const backFrame = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.02, 0.06), frame);
      backFrame.position.set(0, 0.74, -0.56);
      backFrame.rotation.x = -0.12;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 10), frame);
      post.position.y = 0.06;
      head.add(seat, back, backFrame, post);
      const tips = std(0x6ef3ff, { emissive: 0x6ef3ff, emissiveIntensity: 1.2 });
      // the cannons tilt together on a hinge between the armrests
      const guns = new THREE.Group();
      guns.position.set(0, 0.8, 0.18);
      head.add(guns);
      for (const sx of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.7), frame);
        arm.position.set(sx * 0.5, 0.52, 0.05);
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.08), frame);
        strut.position.set(sx * 0.5, 0.34, 0.05);
        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.7), frame);
        housing.position.set(sx * 0.66, 0, 0);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 1.0, 12), std(0x8a93c8, { metalness: 0.85, roughness: 0.2 }));
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(sx * 0.66, 0, 0.57);
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 12), tips);
        tip.rotation.x = Math.PI / 2;
        tip.position.set(sx * 0.66, 0, 1.06);
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8), cushion);
        grip.position.set(sx * 0.42, 0.68, 0.38);
        guns.add(housing, barrel, tip);
        head.add(arm, strut, grip);
      }
      const plate = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.42, 0.07), frame);
      plate.position.set(0, 0.28, 0.5);
      plate.rotation.x = 0.35;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.05, 0.08), glow);
      trim.position.set(0, 0.48, 0.57);
      trim.rotation.x = 0.35;
      head.add(plate, trim);
      if (this.shadows) head.traverse((o) => ((o as THREE.Mesh).castShadow = (o as THREE.Mesh).isMesh));
      this.scene.add(head);
      this.turretObjs.set(t.id, { head, guns, glow, tips, ring, yaw: 0, pitch: 0 });
    }
  }

  private syncTurrets(list: Turret[], view: GameView, dt: number) {
    for (const t of list) {
      const o = this.turretObjs.get(t.id);
      if (!o) continue;
      const target = Math.atan2(t.aimX, t.aimZ);
      let d = target - o.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      o.yaw += d * Math.min(1, dt * 18);
      o.head.rotation.y = o.yaw;
      o.pitch += ((t.pitch ?? 0) - o.pitch) * Math.min(1, dt * 18);
      o.guns.rotation.x = -o.pitch; // + pitch = muzzles up
      const op = t.operator ? view.players.find((p) => p.id === t.operator) : undefined;
      const col = op ? TEAM_COLORS[op.team].hex : 0xffffff;
      o.glow.color.setHex(col);
      o.glow.emissive.setHex(col);
      o.glow.emissiveIntensity = op ? 1.6 : 0.5 + Math.sin(this.time * 3) * 0.2;
      const overheated = view.time < t.overheatedUntil;
      const heat = overheated ? 1 : t.heat / TURRET_HEAT_MAX;
      o.tips.emissive.setRGB(0.43 + 0.57 * heat, 0.95 * (1 - heat) + 0.1, 1 - heat);
      o.tips.emissiveIntensity = overheated ? 0.6 + Math.round((Math.sin(this.time * 18) + 1) / 2) * 1.4 : 1.2 + heat;
      o.ring.rotation.z += dt * (op ? 2 : 0.5);
    }
  }

  /** A shared additive material per colour and kind (bolts come and go many times a second). */
  private fxMat(kind: 'core' | 'glow' | 'halo', color: number) {
    const key = `${kind}:${color}`;
    let m = this.fxMats.get(key);
    if (!m) {
      const base = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
      m =
        kind === 'halo'
          ? new THREE.SpriteMaterial({ ...base, map: this.radialGlow(), color, opacity: 0.95 })
          : new THREE.MeshBasicMaterial({ ...base, color: kind === 'core' ? 0xffffff : color, opacity: kind === 'core' ? 1 : 0.55 });
      this.fxMats.set(key, m);
    }
    return m;
  }

  /** A glow that pops and fades: muzzle flashes, impacts. */
  flash(x: number, y: number, z: number, color: number, size = 1, dur = 0.12, grow = 1.6) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.radialGlow(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);
    this.flashes.push({ sprite, age: 0, dur, size, grow });
  }

  private updateFlashes(dt: number) {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += dt;
      const k = f.age / f.dur;
      if (k >= 1) {
        this.scene.remove(f.sprite);
        f.sprite.material.dispose();
        this.flashes.splice(i, 1);
        continue;
      }
      f.sprite.scale.setScalar(f.size * (1 + (f.grow - 1) * k));
      f.sprite.material.opacity = 1 - k * k;
    }
  }

  private syncBolts(list: Bolt[], dt: number) {
    const ids = new Set(list.map((b) => b.id));
    for (const [id, o] of this.boltObjs) {
      if (!ids.has(id)) {
        // impact: a bright pop plus a spray of embers
        const p = o.group.position;
        this.flash(p.x, p.y, p.z, o.color, 0.9, 0.16, 2.2);
        this.flash(p.x, p.y, p.z, 0xffffff, 0.35, 0.1, 1.8);
        this.burst(p.x, p.y, p.z, o.color, 12, 4, 4);
        this.scene.remove(o.group);
        this.boltObjs.delete(id);
      }
    }
    for (const b of list) {
      let o = this.boltObjs.get(b.id);
      if (!o) {
        const w = b.turret === null ? weaponOf(b.weapon) : null;
        const color = w?.color ?? TEAM_COLORS[b.team].glowHex;
        const group = new THREE.Group();
        const streak: THREE.Object3D[] = [];
        const tube = (kind: 'core' | 'glow', r: number) => {
          const m = new THREE.Mesh(this.streakGeo, this.fxMat(kind, color));
          m.scale.set(r, r, 1);
          m.renderOrder = 3;
          group.add(m);
          streak.push(m);
        };
        const halo = (size: number) => {
          const sp = new THREE.Sprite(this.fxMat('halo', color) as THREE.SpriteMaterial);
          sp.scale.setScalar(size);
          group.add(sp);
        };
        const orb = (r: number, kind: 'core' | 'glow') => {
          const m = new THREE.Mesh(this.orbGeo, this.fxMat(kind, color));
          m.scale.setScalar(r);
          group.add(m);
        };
        let len = 1.7;
        if (!w) {
          // turret cannon: a thick, long bolt
          tube('glow', 0.17);
          tube('core', 0.055);
          halo(1.1);
          len = 2.4;
        } else if (w.id === 'cryo') {
          orb(0.12, 'core');
          orb(0.26, 'glow');
          tube('glow', 0.16);
          halo(1.3);
          len = 0.9;
        } else if (w.id === 'nova') {
          orb(0.2, 'core');
          orb(0.42, 'glow');
          halo(2.3);
          tube('glow', 0.22);
          len = 1.1;
        } else if (w.id === 'scatter') {
          tube('glow', 0.07);
          tube('core', 0.022);
          halo(0.45);
          len = 0.7;
        } else {
          tube('glow', 0.11);
          tube('core', 0.032);
          halo(0.7);
          len = w.id === 'twin' ? 1.3 : 1.7;
        }
        this.scene.add(group);
        // start at the shooter's muzzle: same height as the barrel, and from the gun hand's side
        let lift = 0;
        let sx = 0;
        let sz = 0;
        const m = w ? this.avatars.get(b.owner)?.av.muzzleWorld(new THREE.Vector3()) : null;
        if (m) {
          lift = Math.max(0, Math.min(1.1, m.y - b.y));
          const sp = Math.hypot(b.vx, b.vz) || 1;
          const ux = b.vx / sp;
          const uz = b.vz / sp;
          const dx = m.x - b.x;
          const dz = m.z - b.z;
          const along = dx * ux + dz * uz;
          sx = dx - ux * along;
          sz = dz - uz * along;
          if (Math.hypot(sx, sz) > 1.2) sx = sz = 0;
        } else if (w) lift = 0.45;
        o = { group, streak, len, speed: Math.hypot(b.vx, b.vy, b.vz), color, life: 0, bx: b.x, by: b.y, bz: b.z, age: 0, lift, sx, sz };
        this.boltObjs.set(b.id, o);
      }
      // New server position? rebase; otherwise extrapolate between snapshots.
      if (b.x !== o.bx || b.y !== o.by || b.z !== o.bz) {
        o.bx = b.x;
        o.by = b.y;
        o.bz = b.z;
        o.age = 0;
      } else o.age += dt;
      o.life += dt;
      const age = Math.min(o.age, 0.25);
      const g = o.group;
      const side = Math.max(0, 1 - o.life / 0.3);
      g.position.set(b.x + b.vx * age + o.sx * side, b.y + b.vy * age + o.lift, b.z + b.vz * age + o.sz * side);
      g.lookAt(g.position.x + b.vx, g.position.y + b.vy, g.position.z + b.vz);
      // the streak grows out of the muzzle instead of appearing behind it, and flickers slightly
      const L = Math.min(o.len, 0.15 + o.life * o.speed) * (0.92 + Math.random() * 0.16);
      for (const m of o.streak) m.scale.z = L;
      if (Math.random() < 0.35) this.burst(g.position.x, g.position.y, g.position.z, o.color, 1, 0.5, 0);
    }
  }

  private addBeam(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number) {
    const a = new THREE.Vector3(x0, y0, z0);
    const b = new THREE.Vector3(x1, y1, z1);
    const len = a.distanceTo(b);
    if (len < 0.05) return;
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const make = (r: number, c: number, op: number) => {
      const m = new THREE.Mesh(
        this.beamGeo,
        new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      m.scale.set(r, len, r);
      m.position.copy(mid);
      // cylinders stand along +y: tip them onto the beam direction
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      this.scene.add(m);
      return m;
    };
    this.beams.push({ core: make(0.05, 0xffffff, 1), glow: make(0.17, color, 0.7), age: 0 });
    this.flash(x0, y0, z0, color, 0.9, 0.1, 1.5);
    this.flash(x1, y1, z1, color, 1.1, 0.2, 2.2);
    this.burst(x1, y1, z1, color, 16, 4, 2);
    for (let k = 0; k <= 1; k += 0.125) this.burst(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, z0 + (z1 - z0) * k, color, 1, 1.2, 0);
  }

  private updateBeams(dt: number) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const bm = this.beams[i];
      bm.age += dt;
      const k = 1 - bm.age / 0.32;
      if (k <= 0) {
        for (const m of [bm.core, bm.glow]) {
          this.scene.remove(m);
          (m.material as THREE.Material).dispose();
        }
        this.beams.splice(i, 1);
        continue;
      }
      (bm.core.material as THREE.MeshBasicMaterial).opacity = k;
      (bm.glow.material as THREE.MeshBasicMaterial).opacity = 0.7 * k;
      bm.glow.scale.x = bm.glow.scale.z = 0.17 * (0.6 + k * 0.4);
    }
  }

  private radialGlow() {
    if (this.glowTex) return this.glowTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(c);
    return this.glowTex;
  }

  /** Team emblem printed on both sides of the flag cloth. */
  private flagTexture(team: Team) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const g = c.getContext('2d')!;
    const main = TEAM_COLORS[team].main;
    const grad = g.createLinearGradient(0, 0, 256, 160);
    grad.addColorStop(0, main);
    grad.addColorStop(1, team === 'red' ? '#a3122f' : '#1546a8');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 160);
    // hoist band and trim
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(0, 0, 22, 160);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 6;
    g.strokeRect(25, 6, 225, 148);
    // emblem: a winged chevron crest
    g.save();
    g.translate(140, 80);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(0, -46);
    g.lineTo(34, -20);
    g.lineTo(28, 30);
    g.lineTo(0, 50);
    g.lineTo(-28, 30);
    g.lineTo(-34, -20);
    g.closePath();
    g.fill();
    g.fillStyle = main;
    g.beginPath();
    g.moveTo(0, -24);
    g.lineTo(20, -2);
    g.lineTo(10, -2);
    g.lineTo(10, 26);
    g.lineTo(-10, 26);
    g.lineTo(-10, -2);
    g.lineTo(-20, -2);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(side * 38, -18 + k * 14);
        g.lineTo(side * (66 - k * 6), -30 + k * 14);
        g.lineTo(side * (60 - k * 6), -20 + k * 14);
        g.lineTo(side * 38, -8 + k * 14);
        g.closePath();
        g.fill();
      }
    }
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildCores() {
    for (const team of ['red', 'blue'] as Team[]) {
      // flag ring: a glowing dashed edge and a faint fill (defenders can't camp inside it)
      const zg = new THREE.Group();
      const edge = new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team].glowHex, transparent: true, opacity: 0.75, depthWrite: false });
      const fill = new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team].hex, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
      const SEG = 28;
      for (let i = 0; i < SEG; i++) {
        const a0 = (i / SEG) * Math.PI * 2;
        const dash = new THREE.Mesh(new THREE.RingGeometry(FLAG_ZONE_R - 0.12, FLAG_ZONE_R, 6, 1, a0, ((Math.PI * 2) / SEG) * 0.6), edge);
        dash.rotation.x = -Math.PI / 2;
        zg.add(dash);
      }
      const disc = new THREE.Mesh(new THREE.CircleGeometry(FLAG_ZONE_R - 0.12, 48), fill);
      disc.rotation.x = -Math.PI / 2;
      zg.add(disc);
      zg.visible = false;
      this.scene.add(zg);
      this.zoneRings.set(team, { group: zg, edge, fill });
      const col = TEAM_COLORS[team].hex;
      const glowCol = TEAM_COLORS[team].glowHex;
      const group = new THREE.Group();
      // The flag: a pole with a gold finial and a waving cloth. `mast` pivots at the foot of the pole
      // (it lies down when the flag is dropped).
      const mast = new THREE.Group();
      const POLE = 3.2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, POLE, 10), std(0xd8dde8, { metalness: 0.85, roughness: 0.25 }));
      pole.position.y = POLE / 2;
      const gold = std(0xffc94a, { metalness: 0.9, roughness: 0.25, emissive: 0x6a4a00, emissiveIntensity: 0.4 });
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 10), gold);
      finial.position.y = POLE + 0.2;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), gold);
      knob.position.y = POLE + 0.02;
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.18, 10), gold);
      foot.position.y = 0.09;
      const W = 1.7;
      const H = 1.05;
      const clothGeo = new THREE.PlaneGeometry(W, H, 16, 6);
      clothGeo.translate(W / 2 + 0.06, 0, 0); // hoist edge on the pole
      const cloth = new THREE.Mesh(
        clothGeo,
        new THREE.MeshStandardMaterial({ map: this.flagTexture(team), side: THREE.DoubleSide, roughness: 0.75, metalness: 0, emissive: col, emissiveIntensity: 0.18 }),
      );
      cloth.position.y = POLE - H / 2 - 0.08;
      const pos = clothGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
      const clothRest = pos && Number(pos.count) > 0 ? Float32Array.from(pos.array as Float32Array) : null;
      mast.add(pole, finial, knob, foot, cloth);
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.radialGlow(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }),
      );
      halo.scale.set(2.6, 2.6, 1);
      halo.position.y = POLE - 0.5;
      group.add(mast, halo);
      const light = new THREE.PointLight(col, 22, 10, 2);
      light.position.y = POLE - 0.6;
      group.add(light);
      this.scene.add(group);
      // Beacon for a dropped core + return-timer ring
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.25, 30, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      beacon.visible = false;
      this.scene.add(beacon);
      const timer = new THREE.Mesh(
        new THREE.RingGeometry(1.25, 1.45, 48, 1, 0, Math.PI * 2),
        new THREE.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
      );
      timer.rotation.x = -Math.PI / 2;
      timer.visible = false;
      this.scene.add(timer);
      // Spawn dock: a small hover pad with a team ring, parked under the core's current home spot
      const dock = new THREE.Group();
      const dockPad = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.32, 24), std(0x222a44, { emissive: col, emissiveIntensity: 0.45, metalness: 0.6 }));
      dockPad.position.y = 0.16;
      const dockRing = new THREE.Mesh(
        new THREE.RingGeometry(1.35, 1.6, 48),
        new THREE.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
      );
      dockRing.rotation.x = -Math.PI / 2;
      dockRing.position.y = 0.03;
      dock.add(dockPad, dockRing);
      this.scene.add(dock);
      this.cores.set(team, { group, light, cloth, clothRest, mast, beacon, timer, dock });
    }
  }

  /** Towers, jump pads, laser gates, warp portals, the reactor monument and base halos. */
  private buildFeatures() {
    const T = this.T;
    if (this.T.id !== 'metro') for (const t of TOWERS) this.buildTower(t); // Metro City: trees, fountain, gazebos are its own models

    // Jump pads (a two-way pad gets one at each end)
    for (const j of padLaunches()) {
      const g = new THREE.Group();
      g.position.set(j.x, FLOOR_Y[j.level] + 0.02, j.z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.4, 0.18, 32), T.id === 'neon' ? std(0x1b2246, { metalness: 0.8, roughness: 0.3 }) : std(T.pillar.color, { metalness: 0.1, roughness: 0.7 }));
      base.position.y = 0.07;
      const ringMat = new THREE.MeshBasicMaterial({ color: T.pad, transparent: true });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.15, 40), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.17;
      const dir = Math.atan2(j.to.x - j.x, j.to.z - j.z);
      const chevrons = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const c = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.34, 3, 1), new THREE.MeshBasicMaterial({ color: T.pad, transparent: true }));
        c.rotation.x = -Math.PI / 2;
        c.rotation.z = Math.PI / 2;
        c.position.set(0, 0.18, -0.45 + k * 0.42);
        chevrons.add(c);
      }
      chevrons.rotation.y = dir;
      g.add(base, ring, chevrons);
      this.scene.add(g);
      // faint dotted arc showing where it sends you
      const pts: number[] = [];
      const y1 = FLOOR_Y[j.to.level];
      const steps = Math.max(26, Math.round(Math.hypot(j.to.x - j.x, j.to.z - j.z) * 0.8));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        pts.push(j.x + (j.to.x - j.x) * t, y1 * t + Math.sin(Math.PI * t) * (j.apex ?? jumpApex(Math.hypot(j.to.x - j.x, j.to.z - j.z))) + 0.2, j.z + (j.to.z - j.z) * t);
      }
      const arc = new THREE.Points(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)),
        new THREE.PointsMaterial({ color: T.pad, size: 0.14, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      this.scene.add(arc);
      const landing = new THREE.Mesh(
        new THREE.RingGeometry(0.6, 0.8, 32),
        new THREE.MeshBasicMaterial({ color: T.pad, transparent: true, opacity: 0.5, depthWrite: false }),
      );
      landing.rotation.x = -Math.PI / 2;
      landing.position.set(j.to.x, y1 + 0.04, j.to.z);
      this.scene.add(landing);
      this.life.push({
        update: (time) => {
          const k = (time * 1.6 + j.id * 0.3) % 1;
          chevrons.children.forEach((c, i) => {
            ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.75 * Math.max(0, Math.sin((k - i * 0.25) * Math.PI * 2));
          });
          ringMat.opacity = 0.6 + Math.sin(time * 4) * 0.3;
          if (Math.random() < 0.3) this.burst(j.x + (Math.random() - 0.5) * 1.6, 0.3, j.z + (Math.random() - 0.5) * 1.6, T.pad, 1, 0.5, -3);
        },
      });
    }

    // Laser gates
    for (const gt of LASER_GATES) {
      const vertical = gt.hd > gt.hw;
      const len = (vertical ? gt.hd : gt.hw) * 2;
      const posts: THREE.MeshStandardMaterial[] = [];
      for (const sgn of [-1, 1]) {
        const pm = std(T.id === 'neon' ? 0x2a2f5c : T.pillar.color, { emissive: T.gate.post, emissiveIntensity: 0.3, metalness: T.id === 'neon' ? 0.7 : 0.1 });
        posts.push(pm);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.2, 0.5), pm);
        post.position.set(gt.x + (vertical ? 0 : sgn * (len / 2 + 0.25)), 1.1, gt.z + (vertical ? sgn * (len / 2 + 0.25) : 0));
        this.scene.add(post);
      }
      const beams: THREE.Mesh[] = [];
      const mats: THREE.MeshBasicMaterial[] = [];
      for (let k = 0; k < 4; k++) {
        const m = new THREE.MeshBasicMaterial({ color: T.gate.beam, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
        const beam = new THREE.Mesh(new THREE.BoxGeometry(vertical ? 0.06 : len, 0.07, vertical ? len : 0.06), m);
        beam.position.set(gt.x, 0.35 + k * 0.45, gt.z);
        this.scene.add(beam);
        beams.push(beam);
        mats.push(m);
      }
      const sheet = new THREE.MeshBasicMaterial({ color: T.gate.post, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.8), sheet);
      plane.position.set(gt.x, 1.0, gt.z);
      if (vertical) plane.rotation.y = Math.PI / 2;
      this.scene.add(plane);
      beams.push(plane);
      mats.push(sheet);
      this.gateObjs.push({ beams, mats, posts });
    }

    // Warp portals (deliberately subtle — they're the secret passages)
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const sg = sc.getContext('2d')!;
    sg.translate(64, 64);
    for (let k = 0; k < 4; k++) {
      sg.rotate(Math.PI / 2);
      sg.strokeStyle = T.warp.swirl;
      sg.lineWidth = 5;
      sg.beginPath();
      for (let a = 0; a < 5; a += 0.1) sg.lineTo(Math.cos(a) * a * 11, Math.sin(a) * a * 11);
      sg.stroke();
    }
    const swirl = new THREE.CanvasTexture(sc);
    for (const w of WARPS) {
      for (const e of [w.a, w.b]) {
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(0.95, 32),
          new THREE.MeshBasicMaterial({ map: swirl, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(e.x, 0.03, e.z);
        this.scene.add(disc);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.04, 6, 32), new THREE.MeshBasicMaterial({ color: T.warp.rim }));
        rim.rotation.x = Math.PI / 2;
        rim.position.set(e.x, 0.05, e.z);
        this.scene.add(rim);
        this.life.push({
          update: (time) => {
            disc.rotation.z = -time * 2.2;
            if (Math.random() < 0.08) this.burst(e.x, 0.2, e.z, T.warp.rim, 1, 0.4, -1.5);
          },
        });
      }
    }

    // Reactor monument floating over mid-field (neon skyway only)
    if (T.id === 'neon') {
      const reactor = new THREE.Group();
      reactor.position.set(0, TOP_Y + 8, 0);
      const coreMat = std(0xe6fbff, { emissive: 0x6ef3ff, emissiveIntensity: 2.5 });
      const coreBall = new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, 2), coreMat);
      reactor.add(coreBall);
      const rings: THREE.Mesh[] = [];
      [
        [3.2, 0x6ef3ff],
        [4.2, 0xff8fa3],
        [5.2, 0x8ec5ff],
      ].forEach(([r, col], i) => {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r as number, 0.12, 10, 80),
          std(col as number, { emissive: col as number, emissiveIntensity: 1.5, metalness: 0.6 }),
        );
        ring.rotation.x = Math.PI / 2 + i * 0.5;
        reactor.add(ring);
        rings.push(ring);
      });
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.radialGlow(), color: 0x6ef3ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      halo.scale.set(12, 12, 1);
      reactor.add(halo);
      const rlight = new THREE.PointLight(0x6ef3ff, 60, 30, 2);
      reactor.add(rlight);
      this.scene.add(reactor);
      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.35, 60, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      column.position.set(0, 41, 0);
      this.scene.add(column);
      this.life.push({
        update: (time, dt) => {
          rings[0].rotation.z += dt * 0.6;
          rings[1].rotation.y += dt * 0.45;
          rings[2].rotation.x += dt * 0.3;
          coreBall.rotation.y += dt * 0.8;
          reactor.position.y = TOP_Y + 8 + Math.sin(time * 0.6) * 0.4;
          coreMat.emissiveIntensity = 2.2 + Math.sin(time * 3) * 0.5;
          if (Math.random() < 0.25) this.burst((Math.random() - 0.5) * 2, TOP_Y + 6.5, (Math.random() - 0.5) * 2, 0x9ff6ff, 1, 1, -2);
        },
      });
    }

    // Base halos
    for (const team of (MAP_MODE === 'zombies' ? [] : ['red', 'blue']) as Team[]) {
      const b = BASE_POS[team];
      const col = TEAM_COLORS[team].hex;
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.1, 8, 64), std(col, { emissive: col, emissiveIntensity: 1.6 }));
      ringA.rotation.x = Math.PI / 2;
      ringA.position.set(b.x, UPPER_Y + 4.5, b.z);
      const ringB = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.06, 8, 64), new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team].glowHex }));
      ringB.rotation.x = Math.PI / 2;
      ringB.position.set(b.x, UPPER_Y + 5.3, b.z);
      this.scene.add(ringA, ringB);
      this.life.push({
        update: (time) => {
          ringA.rotation.x = Math.PI / 2 + Math.sin(time * 0.7) * 0.12;
          ringA.rotation.y = Math.cos(time * 0.5) * 0.12;
          ringB.position.y = UPPER_Y + 5.3 + Math.sin(time * 1.2) * 0.25;
        },
      });
    }
  }

  /** One tower obstacle, styled by theme (all styles keep the same round footprint). */
  private buildTower(t: { x: number; z: number; r: number }) {
    const T = this.T;
    const built: THREE.Object3D[] = [];
    const add = (m: THREE.Object3D, x: number, y: number, z: number) => {
      m.position.set(x, y, z);
      this.scene.add(m);
      built.push(m);
      return m;
    };
    // Realistic obstacle models, swapped in for the simple shapes once loaded. `fit` sizes the model's footprint to
    // the solid obstacle you bump into; trees keep their natural shape (the trunk is the solid part).
    const TOWER_PROPS: Partial<Record<string, { name: string; height: number; fit: boolean; y?: number }>> = {
      tree: { name: 'jungle-tree', height: 8 + (Math.abs(t.x * 7 + t.z * 3) % 2), fit: false },
      pine: { name: 'sky-pine', height: 7 + (Math.abs(t.x * 5 + t.z * 3) % 1.5), fit: false },
      boulder: { name: 'glacier-rock', height: t.r * 2.1, fit: true },
      column: { name: 'desert-column', height: 4.6 + (Math.abs(t.x * 7 + t.z * 3) % 3) * 0.3, fit: true },
      spire: { name: 'volcano-spire', height: 6.2, fit: true },
      coolant: { name: 'neon-coolant', height: 4.2, fit: true },
    };
    const tp = T.props ? TOWER_PROPS[T.tower] : undefined;
    if (tp) {
      void loadProp(tp.name).then((pm) => {
        if (!pm || this.disposed) return;
        const mesh = new THREE.Mesh(pm.geometry, pm.material);
        const H = tp.height;
        const k = tp.fit
          ? Math.min(1.8, Math.max(0.6, (t.r * 2.1) / (pm.width * H)))
          : Math.min(1.5, Math.max(1, (t.r * 2) / (H * 0.1)));
        mesh.scale.set(H * k, H, H * k);
        mesh.position.set(t.x, tp.y ?? -0.15, t.z);
        mesh.rotation.y = (t.x * 13 + t.z * 7) % (Math.PI * 2);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        for (const o of built) this.scene.remove(o);
      });
    }
    switch (T.tower) {
      case 'coolant': {
        add(new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r * 1.08, 3.6, 28), std(0x232b5c, { metalness: 0.75, roughness: 0.3 })), t.x, 1.8, t.z);
        for (let k = 0; k < 3; k++) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(t.r + 0.03, 0.06, 8, 40), new THREE.MeshBasicMaterial({ color: 0x6ef3ff }));
          band.rotation.x = Math.PI / 2;
          add(band, t.x, 0.6 + k * 1.1, t.z);
        }
        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(t.r * 0.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
          std(0x9ff6ff, { emissive: 0x6ef3ff, emissiveIntensity: 1.4, transparent: true, opacity: 0.85 }),
        );
        add(cap, t.x, 3.6, t.z);
        this.life.push({
          update: (time) => {
            if (Math.random() < 0.12) this.burst(t.x + (Math.random() - 0.5), 4.3, t.z + (Math.random() - 0.5), 0xbfefff, 1, 0.6, -1.4);
            (cap.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + Math.sin(time * 2 + t.x) * 0.4;
          },
        });
        break;
      }
      case 'boulder': {
        const ice = new THREE.Mesh(
          new THREE.DodecahedronGeometry(t.r * 1.12, 0),
          std(T.towerColor, { roughness: 0.1, metalness: 0.1, emissive: 0x2a6aa0, emissiveIntensity: 0.35, flatShading: true }),
        );
        ice.scale.set(1, 1.5, 1);
        ice.rotation.y = t.x * 0.37;
        add(ice, t.x, t.r * 1.2, t.z);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(t.r * 0.85, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), std(0xffffff, { roughness: 0.7, metalness: 0 }));
        cap.scale.set(1, 0.45, 1);
        add(cap, t.x, t.r * 2.55, t.z);
        const glint = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.radialGlow(), color: T.towerGlow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }),
        );
        glint.scale.set(t.r * 2.5, t.r * 2.5, 1);
        add(glint, t.x, t.r * 1.3, t.z);
        break;
      }
      case 'column': {
        const stone = std(T.towerColor, { roughness: 0.9, metalness: 0 });
        const h = 3.6 + (Math.abs(t.x * 7 + t.z * 3) % 3) * 0.3; // capital stays under the 6 m decks
        add(new THREE.Mesh(new THREE.BoxGeometry(t.r * 2.3, 0.5, t.r * 2.3), stone), t.x, 0.25, t.z);
        add(new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.92, t.r, h, 14), stone), t.x, 0.5 + h / 2, t.z);
        add(new THREE.Mesh(new THREE.BoxGeometry(t.r * 2.2, 0.45, t.r * 2.2), stone), t.x, 0.5 + h + 0.22, t.z);
        // carved gold bands
        for (const k of [0.3, 0.75]) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(t.r * 0.95, 0.05, 6, 28), std(0xe8b860, { emissive: 0xffb040, emissiveIntensity: 0.4, metalness: 0.6 }));
          band.rotation.x = Math.PI / 2;
          add(band, t.x, 0.5 + h * k, t.z);
        }
        break;
      }
      case 'spire': {
        const rock = std(T.towerColor, { roughness: 0.95, metalness: 0.05, flatShading: true });
        add(new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.3, t.r * 1.05, 5.2, 7), rock), t.x, 2.6, t.z);
        add(new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.15, t.r * 0.5, 2.2, 6), rock), t.x + t.r * 0.35, 1.1, t.z - t.r * 0.4);
        const cracks = new THREE.MeshBasicMaterial({ color: T.towerGlow });
        for (let k = 0; k < 3; k++) {
          const crack = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.4 + k * 0.5, 0.06), cracks);
          const a = k * 2.1 + t.x;
          const rr = t.r * (0.95 - k * 0.12);
          crack.rotation.z = 0.15;
          add(crack, t.x + Math.cos(a) * rr, 0.9 + k * 0.4, t.z + Math.sin(a) * rr);
        }
        // glow from the cracks without a real light (lights are expensive on phones)
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.radialGlow(), color: T.towerGlow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }),
        );
        glow.scale.set(t.r * 3, t.r * 2, 1);
        add(glow, t.x, 0.9, t.z);
        this.life.push({
          update: (time) => {
            if (Math.random() < 0.08) this.burst(t.x + (Math.random() - 0.5) * 0.4, 5.3, t.z + (Math.random() - 0.5) * 0.4, 0x6a5a58, 1, 0.5, -1.2);
            (glow.material as THREE.SpriteMaterial).opacity = 0.45 + Math.sin(time * 3 + t.z) * 0.15;
          },
        });
        break;
      }
      case 'pine': {
        add(new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.28, t.r * 0.4, 2, 7), std(T.towerColor, { roughness: 1, metalness: 0 })), t.x, 1, t.z);
        const needles = std(0x2e5a3a, { roughness: 0.9, metalness: 0, flatShading: true });
        for (let k = 0; k < 3; k++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r * (1.25 - k * 0.3), 2.4, 8), needles);
          add(cone, t.x, 2.2 + k * 1.35, t.z);
        }
        // a stone ring round the trunk: it's the solid part you bump into
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r * 1.05, 0.4, 14), std(0x7a7e8e, { roughness: 0.9, metalness: 0 }));
        add(ring, t.x, 0.2, t.z);
        break;
      }
      case 'tree':
      default: {
        const bark = std(T.towerColor, { roughness: 1, metalness: 0 });
        add(new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.62, t.r, 5.4, 9), bark), t.x, 2.7, t.z);
        // buttress roots
        for (let k = 0; k < 4; k++) {
          const a = k * (Math.PI / 2) + t.x;
          const root = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.6, 5), bark);
          root.rotation.z = Math.cos(a) * 0.9;
          root.rotation.x = -Math.sin(a) * 0.9;
          add(root, t.x + Math.cos(a) * t.r * 0.9, 0.45, t.z + Math.sin(a) * t.r * 0.9);
        }
        const leaf = std(0x2f6a2a, { roughness: 0.9, metalness: 0, flatShading: true });
        const leaf2 = std(0x4a8a34, { roughness: 0.9, metalness: 0, flatShading: true });
        const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(t.r * 2.1, 0), leaf);
        c1.scale.set(1, 0.6, 1);
        add(c1, t.x, 5.8, t.z);
        const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(t.r * 1.4, 0), leaf2);
        c2.scale.set(1, 0.6, 1);
        add(c2, t.x + 0.4, 6.7, t.z - 0.3);
        // hanging vines
        const vine = new THREE.MeshBasicMaterial({ color: 0x3a7a2a });
        for (let k = 0; k < 5; k++) {
          const a = k * 1.3 + t.z;
          const len = 1.2 + (k % 3) * 0.6;
          add(new THREE.Mesh(new THREE.BoxGeometry(0.05, len, 0.05), vine), t.x + Math.cos(a) * t.r * 1.6, 5.4 - len / 2, t.z + Math.sin(a) * t.r * 1.6);
        }
        break;
      }
    }
  }

  /** Ambient life for the natural themes (neon has drones, billboards and searchlights). */
  private buildThemeLife() {
    const T = this.T;
    // Braziers just outside the fence at the corners and halfway along the long sides
    const brazierSpots: [number, number][] = [
      [-HALF_W - 3, -HALF_D - 3],
      [HALF_W + 3, -HALF_D - 3],
      [-HALF_W - 3, HALF_D + 3],
      [HALF_W + 3, HALF_D + 3],
      [0, -HALF_D - 3],
      [0, HALF_D + 3],
    ];
    if (T.id === 'desert' || T.id === 'jungle' || T.id === 'volcano') {
      const stone = std(T.pillar.color, { roughness: 0.9, metalness: 0 });
      const flameCol = T.id === 'jungle' ? 0xffb050 : T.id === 'volcano' ? 0xff5a1a : 0xffa040;
      for (const [x, z] of brazierSpots) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.4, 8), stone);
        post.position.set(x, 1.2, z);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.5, 0.5, 10), stone);
        bowl.position.set(x, 2.6, z);
        const fire = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.radialGlow(), color: flameCol, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
        );
        fire.position.set(x, 3.2, z);
        fire.scale.set(2.2, 2.6, 1);
        this.scene.add(post, bowl, fire);
        const ph = x * 0.3 + z;
        this.life.push({
          update: (t) => {
            const f = 1 + Math.sin(t * 11 + ph) * 0.08 + Math.sin(t * 17 + ph) * 0.05;
            fire.scale.set(2.2 * f, 2.6 * f, 1);
            if (Math.random() < 0.35) this.burst(x + (Math.random() - 0.5) * 0.6, 3, z + (Math.random() - 0.5) * 0.6, flameCol, 1, 0.8, -3);
          },
        });
      }
    }

    if (T.id === 'glacier') {
      // aurora ribbons across the sky
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createLinearGradient(0, 64, 0, 0);
      gr.addColorStop(0, 'rgba(90,255,180,0.0)');
      gr.addColorStop(0.2, 'rgba(90,255,180,0.55)');
      gr.addColorStop(0.6, 'rgba(140,120,255,0.35)');
      gr.addColorStop(1, 'rgba(140,120,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 64);
      for (let x = 0; x < 256; x += 6) {
        g.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`;
        g.fillRect(x, 0, 3, 64);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      for (let i = 0; i < 3; i++) {
        const seg = 48;
        const geo = new THREE.PlaneGeometry(320, 40, seg, 1);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const base = Float32Array.from(pos.array as Float32Array);
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, opacity: 0.55 });
        const ribbon = new THREE.Mesh(geo, mat);
        ribbon.position.set(-40 + i * 50, 120 + i * 18, -180 + i * 60);
        ribbon.rotation.set(-0.3, 0.3 * i, 0);
        this.scene.add(ribbon);
        this.life.push({
          update: (t) => {
            for (let k = 0; k <= seg; k++) {
              for (const row of [0, 1]) {
                const vi = row * (seg + 1) + k;
                const bx = base[vi * 3];
                pos.setZ(vi, Math.sin(bx * 0.02 + t * 0.4 + i) * 18);
                pos.setY(vi, base[vi * 3 + 1] + Math.sin(bx * 0.035 + t * 0.6 + i * 2) * 5);
              }
            }
            pos.needsUpdate = true;
            tex.offset.x += 0.0006;
            mat.opacity = 0.45 + Math.sin(t * 0.3 + i) * 0.15;
          },
        });
      }
    }

    if (T.id === 'volcano') {
      // the far volcanoes belch glowing ash now and then
      const vents = [
        [Math.cos(((20 + 0) / 160) * Math.PI * 2) * 300, Math.sin(((20 + 0) / 160) * Math.PI * 2) * 300, 70],
        [Math.cos((95 / 160) * Math.PI * 2) * 300, Math.sin((95 / 160) * Math.PI * 2) * 300, 55],
      ];
      const smokeMat = new THREE.SpriteMaterial({ map: this.radialGlow(), color: 0x3a2a28, transparent: true, depthWrite: false, fog: false, opacity: 0.6 });
      for (const [vx, vz, vh] of vents) {
        const puffs: THREE.Sprite[] = [];
        for (let i = 0; i < 10; i++) {
          const s = new THREE.Sprite(smokeMat);
          s.userData.k = i / 10;
          this.scene.add(s);
          puffs.push(s);
        }
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.radialGlow(), color: 0xff5a1a, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
        );
        glow.position.set(vx, vh, vz);
        glow.scale.set(40, 26, 1);
        this.scene.add(glow);
        this.life.push({
          update: (t, dt) => {
            for (const p of puffs) {
              p.userData.k = (p.userData.k + dt * 0.04) % 1;
              const k = p.userData.k as number;
              p.position.set(vx + k * 40, vh + k * 110, vz + k * 10);
              p.scale.setScalar(20 + k * 70);
            }
            (glow.material as THREE.SpriteMaterial).opacity = 0.6 + Math.sin(t * 1.7 + vx) * 0.25;
          },
        });
      }
    }

    if (T.id === 'jungle' || T.id === 'desert' || T.id === 'sky') {
      // birds wheeling high overhead
      const birdMat = new THREE.MeshBasicMaterial({ color: T.id === 'jungle' ? 0x1a2a18 : T.id === 'sky' ? 0x2a2a44 : 0x3a2a1a, side: THREE.DoubleSide });
      for (let i = 0; i < 7; i++) {
        const bird = new THREE.Group();
        const wings: THREE.Mesh[] = [];
        for (const sgn of [-1, 1]) {
          const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.28), birdMat);
          w.position.x = sgn * 0.45;
          const pivot = new THREE.Group();
          pivot.add(w);
          pivot.userData.sgn = sgn;
          bird.add(pivot);
          wings.push(pivot as unknown as THREE.Mesh);
        }
        this.scene.add(bird);
        const radius = 20 + (i % 3) * 14;
        const height = 18 + (i % 4) * 4;
        const speed = 0.12 + (i % 3) * 0.04;
        const off = (i / 7) * Math.PI * 2;
        this.life.push({
          update: (t) => {
            const a = off + t * speed;
            bird.position.set(Math.cos(a) * radius * 1.5, height + Math.sin(t + i) * 1.2, Math.sin(a) * radius);
            bird.rotation.y = -a;
            for (const w of wings) w.rotation.z = (w.userData.sgn as number) * Math.sin(t * 7 + i) * 0.6;
          },
        });
      }
    }
  }

  private syncGates(time: number) {
    LASER_GATES.forEach((g, i) => {
      const o = this.gateObjs[i];
      if (!o) return;
      const st = gateState(g, time);
      const flicker = st === 'warn' ? (Math.sin(time * 40) > 0 ? 0.45 : 0.05) : 0;
      o.beams.forEach((b, k) => {
        const isSheet = k === o.beams.length - 1;
        b.visible = st !== 'off';
        o.mats[k].opacity = st === 'on' ? (isSheet ? 0.14 + Math.sin(time * 20) * 0.03 : 0.9) : flicker * (isSheet ? 0.2 : 1);
      });
      for (const p of o.posts) p.emissiveIntensity = st === 'on' ? 1.6 : st === 'warn' ? 0.8 + flicker : 0.25;
    });
  }

  /** Ambient arena life: drones, billboards, searchlights, pulsing pads, wall trims. */
  private buildLife() {
    const T = this.T;
    // Wall top trims (lit edges make obstacles readable at a low camera)
    const trimMat = new THREE.MeshBasicMaterial({ color: T.wall.trim ?? T.wall.edge });
    for (const w of T.id === 'metro' ? [] : WALLS) {
      if (T.wall.trim !== null) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(w.hw * 2 + 0.04, 0.06, w.hd * 2 + 0.04), trimMat);
        trim.position.set(w.x, 1.53, w.z);
        this.scene.add(trim);
      }
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(w.hw * 2 + 0.02, 0.08, w.hd * 2 + 0.02),
        new THREE.MeshBasicMaterial({ color: w.x < 0 ? 0xff3b5c : 0x2f80ff, transparent: true, opacity: 0.7 }),
      );
      stripe.position.set(w.x, 0.35, w.z);
      this.scene.add(stripe);
    }

    // Pulsing base pads
    for (const team of (MAP_MODE === 'zombies' ? [] : ['red', 'blue']) as Team[]) {
      const b = BASE_POS[team];
      const pulse = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.75, 48),
        new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team].glowHex, transparent: true, depthWrite: false }),
      );
      pulse.rotation.x = -Math.PI / 2;
      pulse.position.set(b.x, 0.03, b.z);
      this.scene.add(pulse);
      const phase = team === 'red' ? 0 : 0.5;
      this.life.push({
        update: (t) => {
          const k = (t * 0.6 + phase) % 1;
          pulse.scale.setScalar(1 + k * 4.6);
          (pulse.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
        },
      });
    }

    if (T.id !== 'neon') return this.buildThemeLife();

    // Patrol drones circling overhead
    for (let i = 0; i < 6; i++) {
      const d = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 0.9), std(0x2a3160, { metalness: 0.8, roughness: 0.3 }));
      d.add(body);
      const rotors: THREE.Mesh[] = [];
      for (const [rx, rz] of [
        [0.55, 0.55],
        [-0.55, 0.55],
        [0.55, -0.55],
        [-0.55, -0.55],
      ]) {
        const r = new THREE.Mesh(
          new THREE.CircleGeometry(0.32, 12),
          new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
        );
        r.rotation.x = -Math.PI / 2;
        r.position.set(rx, 0.16, rz);
        d.add(r);
        rotors.push(r);
      }
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff3b5c : 0x2f80ff }));
      lamp.position.y = -0.18;
      d.add(lamp);
      this.scene.add(d);
      const radius = (14 + (i % 3) * 9) * (HALF_D / 28);
      const speed = 0.12 + (i % 4) * 0.035;
      const height = 9 + (i % 3) * 2.5;
      const off = (i / 6) * Math.PI * 2;
      this.life.push({
        update: (t) => {
          const a = off + t * speed * (i % 2 ? 1 : -1);
          d.position.set(Math.cos(a) * radius * 1.6, height + Math.sin(t * 1.3 + i) * 0.5, Math.sin(a) * radius);
          d.rotation.y = -a;
          for (const r of rotors) r.rotation.z += 0.9;
          (lamp.material as THREE.MeshBasicMaterial).color.setHex(Math.sin(t * 6 + i) > 0.6 ? 0xffffff : i % 2 ? 0xff3b5c : 0x2f80ff);
        },
      });
    }

    // Holographic billboards beyond the north and south fences
    const makeBoard = (text: string, sub: string, color: string) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 192;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(0,0,0,0)';
      g.clearRect(0, 0, 512, 192);
      g.strokeStyle = color;
      g.lineWidth = 4;
      g.strokeRect(6, 6, 500, 180);
      g.font = '900 86px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = color;
      g.fillText(text, 256, 108);
      g.font = '600 26px system-ui, sans-serif';
      g.fillStyle = '#ffffff';
      g.fillText(sub, 256, 158);
      for (let y = 0; y < 192; y += 4) {
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.fillRect(0, y, 512, 2);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    const boards: [number, number, string, string, string][] = [
      [0, -HALF_D - 7, 'FLAGFALL', 'SKYWAY ARENA', '#6ef3ff'],
      [0, HALF_D + 7, 'CAPTURE', 'FIRST TEAM TO SCORE WINS', '#ff8fa3'],
    ];
    for (const [x, z, text, sub, color] of boards) {
      const mat = new THREE.MeshBasicMaterial({
        map: makeBoard(text, sub, color),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const board = new THREE.Mesh(new THREE.PlaneGeometry(18, 6.75), mat);
      board.position.set(x, 7.5, z);
      if (z > 0) board.rotation.y = Math.PI;
      this.scene.add(board);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 4.5, 8), std(0x2a3160, { metalness: 0.7 }));
      post.position.set(x, 2.25, z);
      this.scene.add(post);
      this.life.push({
        update: (t) => {
          mat.opacity = 0.75 + Math.sin(t * 2) * 0.1 + (Math.random() < 0.02 ? -0.4 : 0);
          board.position.y = 7.5 + Math.sin(t * 0.8 + x) * 0.15;
        },
      });
    }

    // Sweeping searchlights from the four corners
    const beamMat = () =>
      new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (const [cx, cz] of [
      [-HALF_W - 3, -HALF_D - 3],
      [HALF_W + 3, -HALF_D - 3],
      [-HALF_W - 3, HALF_D + 3],
      [HALF_W + 3, HALF_D + 3],
    ]) {
      const pivot = new THREE.Group();
      pivot.position.set(cx, 0.5, cz);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(3.5, 40, 20, 1, true), beamMat());
      beam.position.y = 20;
      const arm = new THREE.Group();
      arm.add(beam);
      pivot.add(arm);
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 1, 12), std(0x2a3160, { metalness: 0.7 }));
      pivot.add(housing);
      this.scene.add(pivot);
      const base = Math.atan2(-cx, -cz);
      this.life.push({
        update: (t) => {
          arm.rotation.set(0.75 + Math.sin(t * 0.35 + cx) * 0.15, 0, 0);
          pivot.rotation.y = base + Math.sin(t * 0.25 + cz) * 0.7 + Math.PI;
        },
      });
    }
  }

  private buildPowerups() {
    const geos: Record<PowerKind, THREE.BufferGeometry> = {
      speed: new THREE.OctahedronGeometry(0.42),
      shield: new THREE.TorusGeometry(0.34, 0.12, 10, 24),
      charge: new THREE.TetrahedronGeometry(0.5),
    };
    const cols: Record<PowerKind, number> = { speed: 0xffd23f, shield: 0x4cc9f0, charge: 0xff4fd8 };
    POWERUP_SPAWNS.forEach((p, i) => {
      const baseY = FLOOR_Y[p.level];
      const g = new THREE.Group();
      const m = new THREE.Mesh(geos[p.kind], std(cols[p.kind], { emissive: cols[p.kind], emissiveIntensity: 1.4 }));
      m.name = 'gem';
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.9, 32),
        new THREE.MeshBasicMaterial({ color: cols[p.kind], transparent: true, opacity: 0.25 }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = -0.98;
      // a glowing pad ring and a soft column of light, so pickups read from across the map
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.7, 0.86, 40),
        new THREE.MeshBasicMaterial({ color: cols[p.kind], transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.97;
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.78, 2.2, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: cols[p.kind], transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      shaft.position.y = 0.1;
      g.add(m, disc, ring, shaft);
      g.position.set(p.x, baseY + 1, p.z);
      this.scene.add(g);
      this.powerups.set(i + 1, g);
      // the realistic pickup (energy cell / shield emitter / plasma core) replaces the gem once loaded
      void loadProp(`power-${p.kind}`).then((pm) => {
        if (!pm || this.disposed) return;
        const mat = (pm.material as THREE.MeshStandardMaterial).clone();
        if (mat.map) {
          // its glowing parts light up (the texture doubles as the glow map)
          mat.emissive = new THREE.Color(0xffffff);
          mat.emissiveMap = mat.map;
          mat.emissiveIntensity = 0.45;
        }
        const real = new THREE.Mesh(pm.geometry, mat);
        const h = 1.25;
        real.scale.setScalar(h);
        real.position.y = -h / 2;
        real.castShadow = true;
        m.geometry = new THREE.BufferGeometry(); // hide the placeholder gem, keep its spin / bob
        m.add(real);
      });
    });
  }

  // ------------------------------------------------------------- effects

  burst(x: number, y: number, z: number, color: number, count: number, speed = 6, gravity = 9) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.pNext;
      this.pNext = (this.pNext + 1) % PARTICLES;
      this.pPos[k * 3] = x;
      this.pPos[k * 3 + 1] = y;
      this.pPos[k * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 0.9 + 0.1;
      const sp = speed * (0.4 + Math.random() * 0.6);
      this.pVel[k * 3] = Math.cos(a) * sp * Math.sqrt(1 - u * u);
      this.pVel[k * 3 + 1] = u * sp;
      this.pVel[k * 3 + 2] = Math.sin(a) * sp * Math.sqrt(1 - u * u);
      this.pLife[k] = 0.6 + Math.random() * 0.6;
      this.pGrav[k] = gravity;
      this.pCol[k * 3] = c.r;
      this.pCol[k * 3 + 1] = c.g;
      this.pCol[k * 3 + 2] = c.b;
    }
  }

  /** King of the Hill: a gold ring + disc + light beam that turns team colour while held. */
  private updateHill(view: GameView, dt: number) {
    const h = view.mode === 'koth' ? view.hill : undefined;
    if (!h) {
      if (this.hill) this.hill.group.visible = false;
      return;
    }
    if (!this.hill || this.hill.r !== h.r) {
      if (this.hill) this.scene.remove(this.hill.group);
      const group = new THREE.Group();
      const add = { transparent: true, depthWrite: false, side: THREE.DoubleSide } as const;
      const edge = new THREE.MeshBasicMaterial({ color: 0xffc83d, opacity: 0.85, ...add });
      const fill = new THREE.MeshBasicMaterial({ color: 0xffc83d, opacity: 0.16, ...add });
      const beam = new THREE.MeshBasicMaterial({ color: 0xffc83d, opacity: 0.12, blending: THREE.AdditiveBlending, ...add });
      const ringM = new THREE.Mesh(new THREE.RingGeometry(h.r - 0.22, h.r, 64), edge);
      ringM.rotation.x = -Math.PI / 2;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(h.r - 0.22, 64), fill);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = -0.01;
      const dashes = new THREE.Group();
      const SEG = 16;
      for (let i = 0; i < SEG; i++) {
        const a0 = (i / SEG) * Math.PI * 2;
        const d = new THREE.Mesh(new THREE.RingGeometry(h.r - 0.8, h.r - 0.55, 4, 1, a0, ((Math.PI * 2) / SEG) * 0.55), edge);
        d.rotation.x = -Math.PI / 2;
        dashes.add(d);
      }
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r, 2.2, 64, 1, true), beam);
      wall.position.y = 1.1;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 40, 16, 1, true), beam);
      pillar.position.y = 20;
      group.add(ringM, disc, dashes, wall, pillar);
      this.scene.add(group);
      this.hill = { group, edge, fill, beam, dashes, r: h.r };
    }
    const o = this.hill;
    o.group.visible = true;
    o.group.position.set(h.x, heightAt(h.x, h.z, h.level) + 0.06, h.z);
    o.dashes.rotation.y += dt * (h.owner && !h.contested ? 0.9 : 0.3);
    const col = h.contested ? (Math.sin(this.time * 10) > 0 ? 0xffffff : 0xffc83d) : h.owner ? TEAM_COLORS[h.owner].hex : 0xffc83d;
    o.edge.color.setHex(col);
    o.fill.color.setHex(col);
    o.beam.color.setHex(col);
    const pulse = Math.sin(this.time * (h.owner ? 4 : 2));
    o.edge.opacity = 0.7 + pulse * 0.2;
    o.fill.opacity = (h.owner ? 0.22 : 0.12) + pulse * 0.05;
    o.beam.opacity = (h.owner ? 0.16 : 0.09) + pulse * 0.03;
  }

  ring(x: number, z: number, color: number, max = 6, dur = 0.7, y = 0) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.1, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, dur, max });
  }

  /** Visual reactions to game events. */
  handleEvents(events: GameEvent[], view: GameView) {
    const P = (id: string) => view.players.find((p) => p.id === id);
    const ABILITY_COLORS: Record<string, number> = {
      pulse: 0xffd23f,
      burst: 0xffe066,
      barrier: 0x3ddc97,
      trap: 0x3ddc97,
      aegis: 0x4cc9f0,
      field: 0xfff1a8,
      cloak: 0xb388ff,
      phantom: 0xb388ff,
      slam: 0xff8c42,
      roar: 0x7cff5a,
      buddy: 0x7cff5a,
      glide: 0x5ad1ff,
      tailwind: 0xbff3ff,
      lasso: 0xffb347,
      stampede: 0xffb347,
      flash: 0xffffff,
      grounded: 0x9fe8ff,
      callhome: 0x2dd4bf,
      dadjoke: 0x818cf8,
      bearhug: 0x818cf8,
      shimmer: 0xff9fd0,
      leap: 0xff8c42,
    };
    for (const e of events) {
      if ((e.t === 'tag' || e.t === 'whiff' || e.t === 'shieldBlock') && !(e.t === 'tag' && e.turret)) {
        this.avatars.get(e.by)?.av.punch();
      }
      if (e.t === 'ability') {
        const av = this.avatars.get(e.by)?.av;
        av?.cast(ABILITY_COLORS[e.kind] ?? 0xffffff);
        av?.act(e.kind);
      }
      if (e.t === 'blast') {
        const a = this.avatars.get(e.by)?.av;
        a?.shoot();
        const pv = view.players.find((x) => x.id === e.by);
        if (pv && !pv.hidden) {
          const c = weaponOf(pv.weapon).color ?? TEAM_COLORS[pv.team].glowHex;
          const m = a?.muzzleWorld(new THREE.Vector3()) ?? new THREE.Vector3(pv.x + pv.fx * 0.75, pv.y + 1.3, pv.z + pv.fz * 0.75);
          this.flash(m.x, m.y, m.z, c, 0.8, 0.09, 1.5);
          this.flash(m.x, m.y, m.z, 0xffffff, 0.3, 0.06, 1.4);
          this.burst(m.x, m.y, m.z, c, 4, 2.5, 1);
        }
      }
      if (e.t === 'beam') {
        const w = weaponOf(view.players.find((x) => x.id === e.by)?.weapon ?? 'lance');
        // the beam leaves the gun's muzzle and stays level with it
        const m = this.avatars.get(e.by)?.av.muzzleWorld(new THREE.Vector3());
        const lift = m ? Math.max(0, Math.min(1.1, m.y - e.y0)) : 0.3;
        this.addBeam(m?.x ?? e.x0, m?.y ?? e.y0 + lift, m?.z ?? e.z0, e.x1, e.y1 + lift, e.z1, w.color ?? TEAM_COLORS[e.team].glowHex);
      }
      if (e.t === 'baseHit') {
        // a zombie smashing the command post: it swings, splinters and sparks fly off the crates
        this.avatars.get(e.by)?.av.punch();
        const d = this.defend;
        const bx = d ? d.x + (e.x - d.x) * 0.55 : e.x;
        const bz = d ? d.z + (e.z - d.z) * 0.55 : e.z;
        this.burst(bx, 1.1, bz, 0x8a6a3a, 8, 3, 9);
        this.burst(bx, 1.2, bz, 0xffc060, 5, 4, 6);
      }
      if (e.t === 'explosion') {
        const c = weaponOf('nova').color ?? 0xc04dff;
        this.burst(e.x, e.y, e.z, c, 46, 7, 4);
        this.burst(e.x, e.y, e.z, 0xffffff, 14, 4, 2);
        const floorY = Math.max(0, e.y - 1);
        this.ring(e.x, e.z, c, e.r, 0.45, floorY);
        this.ring(e.x, e.z, 0xffffff, e.r * 0.6, 0.3, floorY);
      }
      if (e.t === 'frozen') {
        const pv = view.players.find((x) => x.id === e.victim);
        if (pv && !pv.hidden) {
          this.burst(pv.x, pv.y + 1.2, pv.z, 0xbff4ff, 26, 3.5, 2);
          this.ring(pv.x, pv.z, 0x9fe8ff, 2.2, 0.5, pv.y);
        }
      }
      if (e.t === 'zapped') {
        const pv = view.players.find((x) => x.id === e.victim);
        if (pv && !pv.hidden) this.burst(pv.x, pv.y + 1.1, pv.z, 0xffd166, 18, 4, 3);
      }
      switch (e.t) {
        case 'blink': {
          // streak of light between the two points (only your own team sees this)
          const n = 18;
          for (let i = 0; i <= n; i++) {
            const k = i / n;
            this.burst(e.x1 + (e.x2 - e.x1) * k, e.y + 1, e.z1 + (e.z2 - e.z1) * k, 0xb388ff, 2, 1.5, 0);
          }
          this.ring(e.x2, e.z2, 0xb388ff, 3, 0.4, e.y);
          break;
        }
        case 'slam': {
          // Vanguard's Shockwave: a fast double ring along the floor, dust and sparks
          this.ring(e.x, e.z, 0xff8c42, 8.2, 0.55, e.y);
          this.ring(e.x, e.z, 0xffd2a0, 5.5, 0.4, e.y);
          this.ring(e.x, e.z, 0xffffff, 3, 0.25, e.y);
          this.burst(e.x, e.y + 0.3, e.z, 0x8a7a66, 40, 9, 3);
          this.burst(e.x, e.y + 0.4, e.z, 0xffa040, 30, 10, 5);
          const me = view.players.find((x) => x.id === this.myId);
          if (me && Math.hypot(me.x - e.x, me.z - e.z) < 14) this.shake = Math.max(this.shake, e.by === this.myId ? 0.25 : 0.18);
          break;
        }
        case 'roar': {
          // Connor's Lion Roar: green sound rings rolling out
          for (const [r, d] of [[6.2, 0.5], [4.2, 0.4], [2.4, 0.3]] as const) this.ring(e.x, e.z, 0x7cff5a, r, d, e.y + 1.2);
          this.burst(e.x, e.y + 1.5, e.z, 0xb6ff9a, 22, 6, 0);
          break;
        }
        case 'tailwind': {
          this.ring(e.x, e.z, 0xbff3ff, 7.2, 0.6, e.y + 0.1);
          this.burst(e.x, e.y + 1, e.z, 0xffffff, 30, 7, -1);
          break;
        }
        case 'lasso': {
          // the rope whips out from her hand and loops round whoever she caught
          const by = P(e.by);
          const from = by ? new THREE.Vector3(by.x + by.fx * 0.3, by.y + 1.45, by.z + by.fz * 0.3) : new THREE.Vector3(e.x1, e.y + 1.4, e.z1);
          this.throwRope(from, new THREE.Vector3(e.x2, e.y + 0.9, e.z2), true);
          this.burst(e.x2, e.y + 0.9, e.z2, 0xffcf5a, 14, 3, 3);
          break;
        }
        case 'lassoMiss': {
          const from = new THREE.Vector3(e.x + e.fx * 0.3, e.y + 1.45, e.z + e.fz * 0.3);
          this.throwRope(from, new THREE.Vector3(e.x + e.fx * 9, e.y + 0.1, e.z + e.fz * 9), false);
          break;
        }
        case 'grounded': {
          // Mom's finger-point: an icy streak to whoever she grounded, who freezes
          const n = 14;
          for (let i = 0; i <= n; i++) {
            const k = i / n;
            this.burst(e.x1 + (e.x2 - e.x1) * k, e.y + 1.3, e.z1 + (e.z2 - e.z1) * k, 0x9fe8ff, 1, 0.5, 0);
          }
          this.burst(e.x2, e.y + 1, e.z2, 0xd8f6ff, 22, 4, 2);
          this.ring(e.x2, e.z2, 0x9fe8ff, 1.8, 0.4, e.y);
          break;
        }
        case 'callHome': {
          this.burst(e.x1, e.y + 1, e.z1, 0x2dd4bf, 26, 5, -2);
          this.ring(e.x2, e.z2, 0x2dd4bf, 2.5, 0.45, 0);
          this.burst(e.x2, 1, e.z2, 0xb8fff2, 26, 5, -2);
          break;
        }
        case 'dadJoke': {
          // groan waves rolling out
          for (const [r, d] of [[8.2, 0.7], [5.4, 0.55], [2.8, 0.4]] as const) this.ring(e.x, e.z, 0x818cf8, r, d, e.y + 0.4);
          this.burst(e.x, e.y + 2, e.z, 0xc7cbff, 16, 3, -1);
          break;
        }
        case 'bearHug': {
          const v = P(e.victim);
          if (v) {
            this.burst(v.x, v.y + 1.1, v.z, 0xffc0cb, 18, 3, -1);
            this.ring(v.x, v.z, 0x818cf8, 1.2, 0.4, v.y);
          }
          break;
        }
        case 'flash': {
          // Anna's Flash Selfie: a blinding pop from her phone and a fan of sparkle in front of her
          this.burst(e.x + e.fx * 0.6, e.y + 1.4, e.z + e.fz * 0.6, 0xffffff, 30, 9, 0);
          for (let i = 1; i <= 9; i++) {
            const spread = i * 0.55;
            for (const k of [-1, 0, 1]) this.burst(e.x + e.fx * i - e.fz * spread * k * 0.8, e.y + 1.2, e.z + e.fz * i + e.fx * spread * k * 0.8, i % 2 ? 0xffd6ec : 0xffffff, 1, 1.2, 0);
          }
          const me = view.players.find((x) => x.id === this.myId);
          if (me && e.by !== this.myId && Math.hypot(me.x - e.x, me.z - e.z) < 9.5) {
            const dx = me.x - e.x;
            const dz = me.z - e.z;
            const d = Math.hypot(dx, dz) || 1;
            if ((dx * e.fx + dz * e.fz) / d > 0.6) this.flashT = 1; // caught in it: the screen whites out
          }
          break;
        }
        case 'bump': {
          const v = P(e.victim);
          if (v) this.burst(v.x, v.y + 0.8, v.z, 0xc8a47a, 18, 5, 6);
          break;
        }
        case 'leap': {
          // jets fire on take-off
          this.burst(e.x1, e.y + 0.3, e.z1, 0xffa040, 28, 5, 7);
          this.burst(e.x1, e.y + 0.2, e.z1, 0x6a5e52, 16, 3, 2);
          this.ring(e.x1, e.z1, 0xff8c42, 2.6, 0.35, e.y);
          break;
        }
        case 'launch': {
          // at whichever end they launched from (two-way pads have two)
          const pv = view.players.find((x) => x.id === e.by);
          const j = pv ?? JUMP_PADS.find((x) => x.id === e.pad);
          if (j) {
            const y = pv ? pv.y : 0;
            this.ring(j.x, j.z, this.T.pad, 4, 0.5, y);
            this.burst(j.x, y + 0.5, j.z, this.T.pad, 40, 8, 6);
          }
          break;
        }
        case 'warp': {
          this.burst(e.x1, 1, e.z1, this.T.warp.rim, 35, 4, -2);
          this.burst(e.x2, 1, e.z2, this.T.warp.rim, 35, 4, -2);
          this.ring(e.x2, e.z2, this.T.warp.rim, 3, 0.45);
          break;
        }
        case 'fell': {
          if (e.lava) {
            // a splash of molten rock, flames and a column of smoke
            this.burst(e.x, 0.25, e.z, 0xff5a1a, 44, 6, 4);
            this.burst(e.x, 0.4, e.z, 0xffc23a, 26, 4, 5);
            this.burst(e.x, 1.2, e.z, 0x3a3236, 30, 2.5, 6);
            this.ring(e.x, e.z, 0xff7a2a, 2.6, 0.5, 0.06);
            if (e.id === this.myId) this.shake = 0.6;
            break;
          }
          // a puff of cloud and a warning flash at the edge
          this.burst(e.x, 0.3, e.z, 0xffffff, 26, 4, -1);
          this.burst(e.x, 0.3, e.z, this.T.rimSlab.strip, 14, 3, 2);
          this.ring(e.x, e.z, this.T.rimSlab.strip, 3, 0.45, 0.05);
          if (e.id === this.myId) this.shake = 0.5;
          break;
        }
        case 'decoyPop': {
          this.burst(e.x, e.y + 1, e.z, 0x9ff6ff, 40, 6, 3);
          this.ring(e.x, e.z, 0x9ff6ff, 2.5, 0.4, e.y);
          break;
        }
        case 'tag': {
          const v = P(e.victim);
          if (v) {
            this.burst(v.x, v.y + 1, v.z, TEAM_COLORS[v.team].hex, 40, 7);
            this.burst(v.x, v.y + 1, v.z, 0xffffff, 15, 9);
            this.ring(v.x, v.z, 0xffffff, 3, 0.35, v.y);
          }
          if (e.victim === this.myId) this.shake = 0.6;
          break;
        }
        case 'shieldBlock': {
          const v = P(e.victim);
          if (v) this.burst(v.x, v.y + 1.2, v.z, 0x7fe7ff, 30, 6, 2);
          break;
        }
        case 'steal':
        case 'pickup': {
          const c = this.coreHome[e.core];
          const by = P(e.by);
          const x = by && !by.hidden ? by.x : c.x;
          const z = by && !by.hidden ? by.z : c.z;
          const y = by && !by.hidden ? by.y : 0;
          this.burst(x, y + 1.5, z, TEAM_COLORS[e.core].hex, 35, 6);
          this.ring(x, z, TEAM_COLORS[e.core].hex, 4, 0.7, y);
          for (let i = 0; i < 6; i++) {
            this.timed.push({
              at: this.time + i * 0.08,
              run: () => this.burst(x, y + 0.5, z, i % 2 ? 0xffffff : TEAM_COLORS[e.core].glowHex, 12, 9, 12),
            });
          }
          break;
        }
        case 'capture': {
          const b = BASE_POS[e.team];
          const col = TEAM_COLORS[e.team].hex;
          const glowC = TEAM_COLORS[e.team].glowHex;
          this.ring(b.x, b.z, col, 14, 1.2);
          this.ring(b.x, b.z, 0xffffff, 9, 0.9);
          for (let i = 0; i < 4; i++) this.burst(b.x, 1.5, b.z, i % 2 ? col : 0xffffff, 40, 10);
          // fireworks above the base
          for (let i = 0; i < 7; i++) {
            const fx = b.x + (Math.random() - 0.5) * 12;
            const fz = b.z + (Math.random() - 0.5) * 12;
            const fy = 7 + Math.random() * 5;
            this.timed.push({
              at: this.time + 0.15 + i * 0.22,
              run: () => {
                this.burst(fx, fy, fz, i % 2 ? glowC : 0xffd23f, 55, 7, 3);
                this.burst(fx, fy, fz, 0xffffff, 15, 3, 2);
              },
            });
          }
          this.shake = 0.4;
          break;
        }
        case 'return':
        case 'autoReturn': {
          const b = this.coreHome[e.core];
          this.ring(b.x, b.z, TEAM_COLORS[e.core].hex, 5, undefined, b.y);
          break;
        }
        case 'trapped': {
          const v = P(e.victim);
          if (v) {
            this.burst(v.x, v.y + 0.5, v.z, 0xffee55, 40, 5);
            this.ring(v.x, v.z, 0xffee55, 3, 0.5, v.y);
          }
          if (e.victim === this.myId) this.shake = 0.5;
          break;
        }
        case 'ability': {
          const by = P(e.by);
          if (!by || by.hidden) break;
          if (e.kind === 'pulse') {
            this.ring(by.x, by.z, 0xffd23f, 30, 1.4, by.y);
            this.ring(by.x, by.z, 0xffffff, 18, 1.0, by.y);
          } else if (e.kind === 'aegis') {
            this.ring(by.x, by.z, 0x4cc9f0, 6, 0.6, by.y);
            this.burst(by.x, by.y + 1, by.z, 0x4cc9f0, 30, 4, 1);
          } else if (e.kind === 'cloak') this.burst(by.x, by.y + 1, by.z, 0xb388ff, 45, 3, -1);
          else if (e.kind === 'burst') {
            this.ring(by.x, by.z, 0xffe066, 4, 0.4, by.y);
            this.burst(by.x, by.y + 0.6, by.z, 0xffe066, 30, 5, 2);
          } else if (e.kind === 'field') {
            this.ring(by.x, by.z, 0xfff1a8, 5, 0.5, by.y);
            this.burst(by.x, by.y + 1, by.z, 0xfff1a8, 40, 4, -1);
          }
          else if (e.kind === 'barrier')
            this.burst(by.x + by.fx * 2.2, by.y + 0.7, by.z + by.fz * 2.2, 0x3ddc97, 30, 5);
          else if (e.kind === 'trap') this.ring(by.x, by.z, 0x3ddc97, 1.5, 0.4, by.y);
          break;
        }
        case 'fire': {
          const t = view.turrets.find((x) => x.id === e.turret);
          if (t) {
            const m = muzzleOf(t);
            const by = P(e.by);
            this.burst(m.x, m.y, m.z, by ? TEAM_COLORS[by.team].glowHex : 0xffffff, 18, 5, 2);
            if (e.by === this.myId) this.shake = Math.max(this.shake, 0.12);
          }
          break;
        }
        case 'overheat': {
          const t = view.turrets.find((x) => x.id === e.turret);
          if (t) this.burst(t.x, UPPER_Y + 1.6, t.z, 0xff5533, 30, 3, -2);
          break;
        }
        case 'powerup': {
          const by = P(e.by);
          if (by && !by.hidden) this.burst(by.x, by.y + 1.2, by.z, 0xffffff, 25, 5);
          break;
        }
        case 'zombieHit': {
          const v = P(e.victim);
          this.avatars.get(e.victim)?.av.hit();
          if (v) this.burst(v.x, v.y + 1.2, v.z, 0x9dff5a, e.hp > 0 ? 8 : 20, 4);
          break;
        }
        case 'hillMoved': {
          this.ring(e.x, e.z, 0xffc83d, 7, 0.9, heightAt(e.x, e.z, e.level));
          break;
        }
        case 'respawn': {
          const p = P(e.id);
          if (p) {
            this.ring(p.x, p.z, TEAM_COLORS[p.team].hex, 2.5, 0.5, p.y);
          }
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------- per frame

  setAim(pitch: number) {
    this.myAim = pitch;
  }

  private buildAimFx() {
    const add = { transparent: true, depthWrite: false, fog: false } as const;
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 0.5, ...add });
    const beamGeo = new THREE.CylinderGeometry(0.028, 0.028, 1, 8, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 0.5); // runs from the muzzle (z = 0) to z = 1, stretched to length
    const beam = new THREE.Mesh(beamGeo, beamMat);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, opacity: 0.9, side: THREE.DoubleSide, ...add });
    const dot = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.13, 24), dotMat);
    dot.add(new THREE.Mesh(new THREE.CircleGeometry(0.03, 12), dotMat));
    const lockMat = new THREE.MeshBasicMaterial({ color: 0xff4d5e, opacity: 0.95, side: THREE.DoubleSide, ...add });
    const lock = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      // four corner brackets round the target
      const arc = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, 12, 1, i * (Math.PI / 2) + 0.25, Math.PI / 2 - 0.5), lockMat);
      lock.add(arc);
    }
    for (const o of [beam, dot, lock]) {
      o.renderOrder = 10;
      o.visible = false;
      this.scene.add(o);
    }
    this.aimFx = { beam, dot, lock, beamMat, dotMat, lockMat };
  }

  private updateAim(view: GameView, me: PlayerView | undefined) {
    if (!this.aimFx) this.buildAimFx();
    const fx = this.aimFx!;
    const show = !!me && me.alive && !me.hidden && !me.carrying && me.turret === null && !me.airborne && !me.zombie && view.phase !== 'ended';
    fx.beam.visible = fx.dot.visible = fx.lock.visible = false;
    if (!show || !me) return;
    const w = weaponOf(me.weapon);
    const pitch = this.myAim;
    const tint = new THREE.Color(w.color ?? TEAM_COLORS[me.team].glowHex);
    // muzzle (or chest height if the gun isn't showing)
    const from = new THREE.Vector3();
    const av = this.avatars.get(me.id)?.av;
    if (!av?.muzzleWorld(from)) from.set(me.x + me.fx * 0.5, me.y + MUZZLE_H, me.z + me.fz * 0.5);
    const legal = (o: PlayerView) =>
      w.freeze > 0 || view.mode === 'koth' || view.mode === 'zombies' || o.carrying !== null || o.turret !== null || (me.team === 'red' ? o.x < 0 : o.x > 0);
    const target = aimPick(me, pitch, view.players, w.range, w.assistDeg, legal);
    const to = new THREE.Vector3();
    if (target) {
      to.set(target.x, target.y + MUZZLE_H, target.z);
      fx.lock.visible = true;
      fx.lock.position.copy(to);
      fx.lock.quaternion.copy(this.camera.quaternion);
      fx.lock.rotateZ(this.time * 1.5);
      const pulse = 1 + Math.sin(this.time * 10) * 0.06;
      fx.lock.scale.setScalar(pulse);
      fx.lockMat.color.set(legal(target) ? 0xff4d5e : 0xffb347);
    } else {
      const e = aimEnd(me.x, me.y + MUZZLE_H, me.z, me.fx, me.fz, pitch, w.range);
      to.set(e.x, e.y, e.z);
      fx.dot.visible = true;
      fx.dot.position.copy(to);
      fx.dot.quaternion.copy(this.camera.quaternion);
      // stays about the same size on screen however far away it lands
      fx.dot.scale.setScalar(Math.max(1, this.camera.position.distanceTo(to) * 0.13));
      fx.dotMat.color.copy(tint).lerp(new THREE.Color(0xffffff), 0.5);
      fx.dotMat.opacity = e.hit ? 1 : 0.7;
    }
    const len = from.distanceTo(to);
    if (len > 0.3 && SHOW_SIGHT_LINE) {
      fx.beam.visible = true;
      fx.beam.position.copy(from);
      fx.beam.lookAt(to);
      fx.beam.scale.set(1, 1, len);
      fx.beamMat.color.copy(target ? fx.lockMat.color : tint).lerp(new THREE.Color(0xffffff), 0.25);
      fx.beamMat.opacity = target ? 0.8 : 0.6;
    }
  }

  update(view: GameView, dt: number) {
    if (this.disposed) return;
    this.time += dt;
    const t = this.time;
    this.updateFlash(dt);
    if (this.defend) {
      const d = this.defend;
      const pulse = (t * 0.5) % 1;
      d.ring.scale.setScalar(1 + pulse * 0.25);
      (d.ring.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - pulse);
      d.sign.position.y = 7 + Math.sin(t * 1.5) * 0.12;
      // the guide fades out when the camera is close, so it never blocks your view of the fight
      const cd = Math.hypot(this.camera.position.x - d.x, this.camera.position.z - d.z);
      const near = Math.min(1, Math.max(0, (cd - 7) / 9));
      (d.beam.material as THREE.MeshBasicMaterial).opacity = (0.1 + Math.sin(t * 2.4) * 0.03) * near;
      (d.sign.material as THREE.SpriteMaterial).opacity = near;
      if (d.post) {
        // see-through when it stands between the camera and you (or the camera is right on it)
        const me0 = view.players.find((p) => p.id === this.myId);
        let block = cd;
        if (me0) {
          const ax = this.camera.position.x;
          const az = this.camera.position.z;
          const bx = me0.x - ax;
          const bz = me0.z - az;
          const len2 = bx * bx + bz * bz || 1;
          const u = Math.max(0, Math.min(1, ((d.x - ax) * bx + (d.z - az) * bz) / len2));
          block = Math.hypot(ax + bx * u - d.x, az + bz * u - d.z);
        }
        const k = Math.min(1, Math.max(0.2, (block - 1.2) / 1.3));
        d.post.opacity = k;
        d.post.depthWrite = k > 0.95;
      }
      // a damaged base smokes (more as it gets worse)
      const zw = view.zombies;
      if (zw && zw.baseMax > 0) {
        const hurt = 1 - zw.baseHp / zw.baseMax;
        if (hurt > 0.4 && Math.random() < (hurt - 0.4) * 0.5) this.burst(d.x + (Math.random() - 0.5) * 1.4, 1.8, d.z + (Math.random() - 0.5) * 1.4, 0x2e2a28, 1, 0.5, -1.5);
      }
      if (d.beacon && d.beaconLight) {
        // a rotating emergency light: two quick flashes a second
        const f = Math.max(0, Math.sin(t * 9));
        (d.beacon.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * f;
        d.beaconLight.intensity = 6 * f;
      }
    }
    const me = view.players.find((p) => p.id === this.myId);

    // Characters (players + holograms)
    for (const av of this.avatars.values()) av.seen = false;
    const celebrateTeam = view.phase === 'ended' ? view.winner : undefined;
    for (const p of [...view.players, ...view.decoys]) {
      let entry = this.avatars.get(p.id);
      if (!entry) {
        const relation = p.id === this.myId ? 'me' : p.team === view.viewer ? 'friend' : 'enemy';
        const variant = p.zombie ? [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) : 0;
        const av = new Avatar({ team: p.team, cls: p.cls, skin: p.skin, weapon: p.weapon, relation, castShadows: this.shadows, zombie: p.zombie, variant });
        this.scene.add(av.root);
        entry = { av, seen: true };
        this.avatars.set(p.id, entry);
      }
      entry.seen = true;
      const isMe = p.id === this.myId;
      const friendlyDecoy = !!p.decoy;
      entry.av.update(isMe && !p.zombie ? { ...p, aim: this.myAim } : p, dt, t, {
        viewer: view.viewer,
        celebrate: celebrateTeam === p.team,
        showLabel: !(isMe && this.rig.mode === 'chase') && !p.zombie,
        friendlyDecoy,
      });
      const tc = TEAM_COLORS[p.team];
      entry.av.setLabel(
        isMe ? `▼ ${p.name}` : friendlyDecoy ? `${p.name} · holo` : p.name + (!p.connected ? ' ⚡' : ''),
        isMe ? '#ffffff' : p.team === view.viewer ? tc.glow : '#ffd0d8',
      );
      // Vanguard in the air: jet flames off the back pack
      if (p.cls === 'sky' && p.airborne && p.flight?.jet && !p.hidden && Math.random() < 0.7) {
        // Sky gliding: wind streaks off her outstretched arms
        const r = entry.av.root;
        for (const k of [-1, 1]) this.burst(r.position.x - p.fz * 0.7 * k, r.position.y + 1.25, r.position.z + p.fx * 0.7 * k, 0xffffff, 1, 0.3, 0);
      }
      if ((p.cls === 'boots' || p.dashing) && p.moving && p.dashing && !p.airborne && !p.hidden && !p.cloaked && Math.random() < 0.5) {
        const r = entry.av.root;
        this.burst(r.position.x - p.fx * 0.5, r.position.y + 0.15, r.position.z - p.fz * 0.5, 0xb59a78, 2, 1.5, 2); // dust kicked up
      }
      if (p.cls === 'vanguard' && p.airborne && !p.hidden && !p.cloaked) {
        // twin jets off the pack (either side of the spine), blasting down
        const r = entry.av.root;
        const sx = -p.fz * 0.16;
        const sz = p.fx * 0.16;
        const bx = r.position.x - p.fx * 0.4;
        const bz = r.position.z - p.fz * 0.4;
        const y = r.position.y + 0.85;
        for (const k of [-1, 1]) {
          this.burst(bx + sx * k, y, bz + sz * k, Math.random() < 0.5 ? 0xffa040 : 0xffe08a, 2, 0.6, 30);
          if (Math.random() < 0.25) this.burst(bx + sx * k, y - 0.3, bz + sz * k, 0x5a524a, 1, 0.8, -3);
        }
      }
      // Cosmetic trail
      const fx = effectById(p.effect);
      if (fx.rate > 0 && p.alive && p.moving && !p.hidden && !p.cloaked) {
        entry.av.trailAcc += dt * fx.rate;
        while (entry.av.trailAcc >= 1) {
          entry.av.trailAcc -= 1;
          const c = fx.colors[(Math.random() * fx.colors.length) | 0];
          this.burst(p.x - p.fx * 0.4, p.y + 0.3, p.z - p.fz * 0.4, c === 'team' ? tc.glowHex : c, 1, 0.8, -fx.rise);
        }
      }
    }
    for (const [id, e] of this.avatars) {
      if (!e.seen) {
        this.scene.remove(e.av.root);
        e.av.dispose();
        this.avatars.delete(id);
      }
    }

    // King of the Hill zone
    this.updateHill(view, dt);
    this.metro?.update(dt, view);
    this.updateAim(view, me);

    // Cores (Capture the Flag only)
    const ctf = !view.mode || view.mode === 'ctf';
    for (const c of view.cores) {
      const o = this.cores.get(c.team);
      if (o) {
        o.group.visible = ctf;
        o.dock.visible = ctf;
        o.beacon.visible = ctf && o.beacon.visible;
        o.timer.visible = ctf && o.timer.visible;
        o.light.visible = ctf;
      }
      const zr0 = this.zoneRings.get(c.team);
      if (zr0 && !ctf) zr0.group.visible = false;
    }
    if (ctf) for (const c of view.cores) {
      const obj = this.cores.get(c.team)!;
      // where this core lives right now (it moves to a new spot after each capture)
      const hy = heightAt(c.hx, c.hz, c.hlevel);
      this.coreHome[c.team] = { x: c.hx, z: c.hz, y: hy };
      const atBase = c.hlevel === 0 && Math.hypot(c.hx - BASE_POS[c.team].x, c.hz - BASE_POS[c.team].z) < 0.5;
      obj.dock.visible = !atBase; // the base already has its own pedestal
      obj.dock.position.set(c.hx, hy, c.hz);
      obj.dock.rotation.y += dt * 0.6;
      const zr = this.zoneRings.get(c.team);
      if (zr) {
        zr.group.visible = c.state === 'home';
        zr.group.position.set(c.x, heightAt(c.x, c.z, c.level) + 0.05, c.z);
        zr.group.rotation.y += dt * 0.25;
        zr.edge.opacity = 0.55 + Math.sin(this.time * 2.4) * 0.2;
      }
      const carrier = c.carrier ? view.players.find((p) => p.id === c.carrier) : undefined;
      const hidden = !!carrier && carrier.hidden;
      obj.group.visible = !hidden;
      // a sky beam marks a dropped core, and a fainter one marks a core parked away from its base
      obj.beacon.visible = !hidden && (c.state === 'dropped' || (c.state === 'home' && !atBase));
      obj.timer.visible = !hidden && c.state === 'dropped';
      if (hidden) continue;
      const floor = carrier && c.state === 'carried' ? carrier.y : heightAt(c.x, c.z, c.level);
      const y = floor; // the flag's foot
      let wind = 1.2; // how hard the cloth flaps
      if (c.state === 'carried' && carrier) {
        // worn on the carrier's back like a banner, streaming out behind them
        const fl = Math.hypot(carrier.fx, carrier.fz) || 1;
        const fx = carrier.fx / fl;
        const fz = carrier.fz / fl;
        obj.group.position.set(c.x - fx * 0.32, y + 0.55, c.z - fz * 0.32);
        obj.group.rotation.y = Math.atan2(fz, -fx);
        obj.mast.rotation.set(0, 0, -0.18); // leaning back a little (toward the trailing cloth)
        obj.group.scale.setScalar(0.78);
        wind = carrier.moving ? 3.2 : 1.4;
      } else if (c.state === 'dropped') {
        // lying where it fell, blinking
        obj.group.position.set(c.x, y + 0.08, c.z);
        obj.group.rotation.y = c.team === 'red' ? 0.6 : 2.4;
        obj.mast.rotation.set(0, 0, -1.35);
        obj.group.scale.setScalar(1);
        wind = 0.5;
      } else {
        // planted on its spot, swinging gently in the breeze
        obj.group.position.set(c.x, y, c.z);
        obj.group.rotation.y = Math.sin(t * 0.3 + (c.team === 'red' ? 0 : 2)) * 0.5 + (c.team === 'red' ? 0 : Math.PI);
        obj.mast.rotation.set(0, 0, 0);
        obj.group.scale.setScalar(1);
      }
      // wave the cloth: ripples run from the pole to the free edge, growing toward the edge
      if (obj.clothRest) {
        const pa = obj.cloth.geometry.getAttribute('position') as THREE.BufferAttribute;
        const rest = obj.clothRest;
        const speed = 4 + wind * 2.2;
        for (let i = 0; i < pa.count; i++) {
          const x = rest[i * 3];
          const yy = rest[i * 3 + 1];
          const k = Math.min(1, x / 1.7);
          const z = Math.sin(x * 3.1 - t * speed + yy * 0.8) * 0.16 * k * (0.5 + wind * 0.35) + Math.sin(x * 6.3 - t * speed * 1.6) * 0.04 * k;
          pa.setXYZ(i, x - Math.abs(z) * 0.3, yy - k * k * (wind < 1 ? 0.25 : 0.06), z);
        }
        pa.needsUpdate = true;
        obj.cloth.geometry.computeVertexNormals();
      }
      const blink = c.state === 'dropped' ? 0.55 + 0.45 * Math.sin(t * 10) : 1;
      obj.light.intensity = 22 * blink;
      if (obj.beacon.visible) {
        obj.beacon.position.set(c.x, floor + 15, c.z);
        (obj.beacon.material as THREE.MeshBasicMaterial).opacity =
          c.state === 'dropped' ? 0.18 + 0.12 * Math.sin(t * 6) : 0.1 + 0.04 * Math.sin(t * 2);
      }
      if (obj.timer.visible) {
        const left = Math.max(0, Math.min(1, (c.returnAt - view.time) / 10));
        obj.timer.position.set(c.x, floor + 0.05, c.z);
        obj.timer.scale.setScalar(0.4 + left * 0.6);
      }
      if (c.state === 'carried' && Math.random() < 0.4) {
        this.burst(c.x, y + 2.6, c.z, TEAM_COLORS[c.team].glowHex, 1, 1, 1);
      }
    }
    for (const l of this.life) l.update(t, dt);
    this.syncGates(view.time);
    for (let i = this.timed.length - 1; i >= 0; i--) {
      if (this.timed[i].at <= t) {
        this.timed[i].run();
        this.timed.splice(i, 1);
      }
    }

    // Power-ups
    for (const pu of view.powerups) {
      const g = this.powerups.get(pu.id);
      if (!g) continue;
      g.visible = pu.active;
      const gem = g.getObjectByName('gem');
      if (gem) {
        gem.rotation.y += dt * 1.2;
        gem.position.y = Math.sin(t * 2.5 + pu.id) * 0.15;
      }
    }

    for (const b of this.boosts) {
      const m = b.material as THREE.MeshBasicMaterial;
      if (m.map) m.map.offset.x -= dt * 1.5;
    }
    this.syncTurrets(view.turrets, view, dt);
    this.syncBolts(view.bolts, dt);
    this.updateBeams(dt);
    this.syncBarriers(view.barriers);
    this.syncTraps(view.traps, view);

    // Thrown lassos
    for (let i = this.ropes.length - 1; i >= 0; i--) {
      const r = this.ropes[i];
      r.t += dt;
      const k = r.t / r.dur;
      for (const m of r.mats) (m as THREE.MeshStandardMaterial).opacity = k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4);
      if (k >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        for (const m of r.mats) m.dispose();
        this.ropes.splice(i, 1);
      }
    }

    // Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = r.t / r.dur;
      const s = 0.5 + k * r.max;
      r.mesh.scale.set(s, s, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 * (1 - k));
      if (k >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      }
    }

    // Victory confetti
    if (view.phase === 'ended' && this.celebrating === undefined) {
      this.celebrating = view.winner ?? null;
      this.celebrateT = 0;
    }
    if (this.celebrating !== undefined) {
      this.celebrateT += dt;
      if (this.celebrateT < 6 && Math.random() < 0.8) {
        const palette = this.celebrating
          ? [TEAM_COLORS[this.celebrating].hex, 0xffffff, 0xffd23f]
          : [0xff3b5c, 0x2f80ff, 0xffd23f];
        const cx = this.celebrating ? BASE_POS[this.celebrating].x : 0;
        for (let i = 0; i < 6; i++) {
          this.burst(
            cx + (Math.random() - 0.5) * 22,
            9 + Math.random() * 3,
            (Math.random() - 0.5) * 18,
            palette[(Math.random() * palette.length) | 0],
            1,
            1.5,
            2.2,
          );
        }
      }
      if (this.celebrateT < 3 && Math.random() < 0.15) {
        const cx = this.celebrating ? BASE_POS[this.celebrating].x : (Math.random() - 0.5) * 30;
        this.burst(cx + (Math.random() - 0.5) * 8, 6, (Math.random() - 0.5) * 8, 0xffffff, 40, 8, 4);
      }
    }

    // Speed trails
    for (const p of view.players) {
      if (!p.hidden && p.alive && p.moving && (p.speedy || p.dashing) && Math.random() < 0.6) {
        this.burst(p.x, p.y + 0.3, p.z, p.dashing ? 0xffd23f : 0xfff1a8, 1, 0.8, 0);
      }
    }

    this.updateParticles(dt);
    this.updateFlashes(dt);
    this.updateCamera(me, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private syncBarriers(list: Barrier[]) {
    const ids = new Set(list.map((b) => b.id));
    for (const [id, b] of this.barriers) {
      if (!ids.has(id)) {
        this.burst(b.mesh.position.x, 0.7, b.mesh.position.z, 0x3ddc97, 15, 3);
        this.scene.remove(b.mesh);
        this.barriers.delete(id);
      }
    }
    for (const b of list) {
      let e = this.barriers.get(b.id);
      if (!e) {
        const col = TEAM_COLORS[b.team].hex;
        const geo = new THREE.BoxGeometry(b.hw * 2, 1.4, b.hd * 2);
        const mesh = new THREE.Group();
        const box = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.7,
            transparent: true,
            opacity: 0.5,
          }),
        );
        box.position.y = 0.7;
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geo),
          new THREE.LineBasicMaterial({ color: 0xffffff }),
        );
        edges.position.y = 0.7;
        mesh.add(box, edges);
        mesh.position.set(b.x, FLOOR_Y[b.level ?? 0], b.z);
        this.scene.add(mesh);
        e = { mesh, born: this.time };
        this.barriers.set(b.id, e);
      }
      const k = Math.min(1, (this.time - e.born) * 6);
      e.mesh.scale.y = Math.max(0.01, k);
    }
  }

  private syncTraps(list: Trap[], view: GameView) {
    const ids = new Set(list.map((t) => t.id));
    for (const [id, g] of this.traps) {
      if (!ids.has(id)) {
        this.scene.remove(g);
        this.traps.delete(id);
      }
    }
    for (const tr of list) {
      let g = this.traps.get(tr.id);
      if (!g) {
        g = new THREE.Group();
        const col = TEAM_COLORS[tr.team].hex;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.55, 0.85, 6),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.04;
        g.add(ring);
        for (let i = 0; i < 4; i++) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 6), new THREE.MeshBasicMaterial({ color: 0xffee55 }));
          const a = (i / 4) * Math.PI * 2;
          spike.position.set(Math.cos(a) * 0.4, 0.15, Math.sin(a) * 0.4);
          g.add(spike);
        }
        g.position.set(tr.x, heightAt(tr.x, tr.z, tr.level ?? 0), tr.z);
        this.scene.add(g);
        this.traps.set(tr.id, g);
      }
      g.rotation.y += 0.02;
      const enemy = tr.team !== view.viewer;
      g.scale.setScalar(enemy ? 1 + Math.sin(this.time * 8) * 0.15 : 1);
    }
  }

  private updateParticles(dt: number) {
    for (let i = 0; i < PARTICLES; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) {
        this.pPos[i * 3 + 1] = -999;
        continue;
      }
      this.pVel[i * 3 + 1] -= this.pGrav[i] * dt;
      this.pPos[i * 3] += this.pVel[i * 3] * dt;
      this.pPos[i * 3 + 1] += this.pVel[i * 3 + 1] * dt;
      this.pPos[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;
      if (this.pPos[i * 3 + 1] < 0.05) {
        this.pPos[i * 3 + 1] = 0.05;
        this.pVel[i * 3 + 1] *= -0.4;
      }
    }
    const geo = this.points.geometry;
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Fraction (0..1) of the way from (x0,z0) to (x1,z1) before the line enters a column / building
   *  taller than the camera (1 = nothing in the way). */
  private camBlock(x0: number, z0: number, x1: number, z1: number, camY: number) {
    let best = 1;
    const dx = x1 - x0;
    const dz = z1 - z0;
    for (const p of PILLARS) {
      if (columnHeight(p) < camY - 0.5) continue;
      const m = 0.3;
      const minX = p.x - p.hw - m;
      const maxX = p.x + p.hw + m;
      const minZ = p.z - p.hd - m;
      const maxZ = p.z + p.hd + m;
      if (x0 > minX && x0 < maxX && z0 > minZ && z0 < maxZ) continue; // starting inside: ignore
      let t0 = 0;
      let t1 = 1;
      for (const [o, d, lo, hi] of [
        [x0, dx, minX, maxX],
        [z0, dz, minZ, maxZ],
      ]) {
        if (Math.abs(d) < 1e-9) {
          if (o < lo || o > hi) {
            t0 = 2;
            break;
          }
          continue;
        }
        let a = (lo - o) / d;
        let b = (hi - o) / d;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a);
        t1 = Math.min(t1, b);
      }
      if (t0 <= t1 && t0 < best) best = t0;
    }
    return best;
  }

  private updateCamera(me: PlayerView | undefined, dt: number) {
    const aspect = this.camera.aspect;
    const portrait = aspect < 1;
    const chase = this.rig.mode === 'chase';
    const fov = chase ? (portrait ? 78 : 66) : portrait ? 60 : 50;
    if (fov !== this.lastFov) {
      this.lastFov = fov;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // The shadow-casting sun follows the action.
    if (this.shadows) {
      this.sun.position.set(this.camTarget.x + this.T.sun.pos[0], this.camTarget.y + this.T.sun.pos[1], this.camTarget.z + this.T.sun.pos[2]);
      this.sun.target.position.copy(this.camTarget);
    }
    if (this.celebrating !== undefined && this.celebrateT > 1.2) {
      const focus = this.celebrating ? BASE_POS[this.celebrating] : { x: 0, z: 0 };
      const a = (this.celebrateT - 1.2) * 0.35;
      const r = this.celebrating ? 14 : 30;
      const goal = new THREE.Vector3(focus.x + Math.sin(a) * r, this.celebrating ? 9 : 26, focus.z + Math.cos(a) * r);
      this.camera.position.lerp(goal, 1 - Math.exp(-dt * 2));
      this.camTarget.lerp(new THREE.Vector3(focus.x, 1, focus.z), 1 - Math.exp(-dt * 2));
      this.camera.lookAt(this.camTarget);
      return;
    }
    if (chase) {
      if (me) {
        this.camTarget.lerp(new THREE.Vector3(me.x, Math.max(me.y, -3) + 1.4, me.z), 1 - Math.exp(-dt * (me.alive ? 16 : 2))); // after a fall the camera stays at the edge
      }
      const f = this.rig.forward();
      // indoors (under a deck, e.g. City Hall's lobby): pull in close and stay under the ceiling
      const indoors = !!me && me.alive && me.level === 0 && onPlatform(me.x, me.z, 1);
      this.indoorK += ((indoors ? 1 : 0) - this.indoorK) * Math.min(1, dt * 4);
      const dist = (portrait ? 9.5 : 7.5) * (1 - this.indoorK * 0.5);
      const back = Math.cos(this.rig.pitch) * dist;
      const up = Math.sin(this.rig.pitch) * dist;
      // never below the floor you're standing on (a low camera is how you aim up)
      let gy = Math.max(0.6, this.camTarget.y - 0.8, this.camTarget.y + up);
      if (this.indoorK > 0.01) gy = gy + (Math.min(gy, UPPER_Y - 0.6) - gy) * this.indoorK;
      const goal = new THREE.Vector3(this.camTarget.x - f.x * back, gy, this.camTarget.z - f.z * back);
      // don't let a building or wall come between you and the camera: pull it in in front of them
      const t = this.camBlock(this.camTarget.x, this.camTarget.z, goal.x, goal.z, goal.y);
      if (t < 1) {
        const k = Math.max(0.12, t - 0.04);
        goal.x = this.camTarget.x + (goal.x - this.camTarget.x) * k;
        goal.z = this.camTarget.z + (goal.z - this.camTarget.z) * k;
      }
      if (this.T.id === 'metro') {
        // the city's edge is a wall of buildings: keep the camera on this side of it
        goal.x = Math.max(-HALF_W + 0.4, Math.min(HALF_W - 0.4, goal.x));
        goal.z = Math.max(-HALF_D + 0.4, Math.min(HALF_D - 0.4, goal.z));
      }
      this.camera.position.lerp(goal, 1 - Math.exp(-dt * 20));
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 1.5);
        this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.5;
        this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.5;
      }
      // aiming up: look up with the gun so you can see what you're shooting at
      const lift = Math.max(0, this.myAim) * 7;
      this.camera.lookAt(this.camTarget.x + f.x * 3, this.camTarget.y + 0.2 + lift, this.camTarget.z + f.z * 3);
      return;
    }
    if (me) this.camTarget.lerp(new THREE.Vector3(me.x, Math.max(me.y, -3), me.z), 1 - Math.exp(-dt * (me.alive ? 10 : 2)));
    // overhead: high and steep behind the player, turned and tilted by the rig
    const dist = portrait ? 30.4 : 22.7;
    const height = Math.sin(this.rig.overPitch) * dist;
    const backO = Math.cos(this.rig.overPitch) * dist;
    const of = this.rig.forward();
    const goal = new THREE.Vector3(this.camTarget.x - of.x * backO, this.camTarget.y + height, this.camTarget.z - of.z * backO);
    this.camera.position.lerp(goal, 1 - Math.exp(-dt * 8));
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.5);
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.z += (Math.random() - 0.5) * this.shake;
    }
    const ahead = portrait ? 1 : 0.5;
    this.camera.lookAt(this.camTarget.x + of.x * ahead, this.camTarget.y, this.camTarget.z + of.z * ahead);
  }

  resize() {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = el.clientWidth || window.innerWidth;
    const h = el.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.lastFov = 0; // recomputed next frame for the current camera mode
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.disposed = true;
    this.resizeObs.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) {
        const withMap = mat as THREE.Material & { map?: THREE.Texture | null };
        withMap.map?.dispose();
        mat.dispose();
      }
    });
    this.renderer.dispose();
  }
}
