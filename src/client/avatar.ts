'use client';

// Character models + animation. Used by the in-game renderer and the Garage preview.

import type { ZombieKind } from '../game/types';
import { weaponOf, type WeaponDef } from '../game/weapons';
import * as THREE from 'three';
import { CLASSES, LASSO_WINDUP, TEAM_COLORS } from '../game/constants';
import { skinById } from '../game/cosmetics';
import { cancelGun, cancelModel, gunInstance, instantiate, requestGun, requestModel, ZOMBIE_BRUTE, ZOMBIE_MODELS, type CharacterModel, type GunModel, type ModelInstance, type ModelKey } from './models';
import type { ClassId, PlayerView, Team } from '../game/types';

export type Relation = 'me' | 'friend' | 'enemy' | 'preview';

export interface AvatarOpts {
  team: Team;
  cls: ClassId;
  skin: string;
  /** Hand blaster model (see weapons.ts); defaults to the Pulse Blaster. */
  weapon?: string;
  relation: Relation;
  castShadows: boolean;
  /** Zombie Survival: draw a shambling green zombie of this kind instead of a soldier. */
  zombie?: ZombieKind;
  /** which zombie body (a number from the zombie's id) */
  variant?: number;
}

export const AVATAR_SCALE = 1.3;

/** Length of each gun model in the hand (avatar units, before AVATAR_SCALE). */
export const GUN_LENGTH: Record<string, number> = { pulse: 0.7, twin: 0.72, lance: 0.92, cryo: 0.72, scatter: 0.68, nova: 0.8 };

/** Eye / visor glow per class (standard skin), matched to the class art. */
const CLASS_EYES: Record<ClassId, number> = { rex: 0x7cff5a, sky: 0x5ad1ff, boots: 0xffb347, anna: 0xff5fa2, mom: 0x2dd4bf, dad: 0x818cf8, scout: 0xff3a1f, engineer: 0x4cb8ff, guardian: 0x6ef3ff, shadow: 0xc77dff, vanguard: 0xff8c42 };

function makeLabelTexture(text: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '700 28px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.min(240, g.measureText(text).width + 28);
  g.fillStyle = 'rgba(5,8,22,0.72)';
  const x = 128 - w / 2;
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, 12, w, 40, 20);
  else g.rect(x, 12, w, 40);
  g.fill();
  g.fillStyle = color;
  g.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Avatar {
  readonly root = new THREE.Group();
  private yawG = new THREE.Group();
  private body = new THREE.Group(); // tilts (lean / fall)
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private scarf: THREE.Object3D[] = [];
  /** Engineer's hovering drone (bobs and turns on its own). */
  private drone: THREE.Group | null = null;
  /** See-through hologram materials (shield, grid panel) with their own base opacity. */
  private holo: { m: THREE.Material & { opacity: number }; base: number }[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  private coreLight: THREE.MeshStandardMaterial;
  private shield: THREE.Mesh;
  private field: THREE.Mesh;
  private stun = new THREE.Group();
  /** Cryo Ray: a block of ice around a frozen player. */
  private ice: THREE.Group = new THREE.Group();
  private marker: THREE.Mesh | null = null;
  private ring: THREE.Mesh;
  private blob: THREE.Mesh;
  readonly label: THREE.Sprite;
  private labelKey = '';
  private walk = Math.random() * 6;
  private yawNow = 0;
  private yawVel = 0;
  private deadT = 0;
  private wasAlive = true;
  private spawnT = 1;
  private punchT = 1;
  private shootT = 1;
  /** Hand blaster, pivoting at the right glove so it can stay pointed forward. */
  private gun = new THREE.Group();
  private gunTip: THREE.MeshStandardMaterial | null = null;
  private castT = 1;
  private castColor = new THREE.Color(0xffffff);
  trailAcc = 0;
  private sizeK = 1;
  /** Realistic model (when this class has one and it has loaded); the block body is hidden then. */
  private model: ModelInstance | null = null;
  /** Blend weight per clip name (the model fades between them). */
  private clipW: Record<string, number> = {};
  private animT = 0;
  private aim = 0;
  private jetLean = 0;
  private idleDance = false;
  private aimUntil = -1;
  private stillFor = 0;
  private nextFidget = 5 + Math.random() * 6;
  private fidget: { name: string; until: number } | null = null;
  private disposed = false;
  private readonly onModel = (m: CharacterModel) => {
    if (!this.disposed) this.useModel(m);
  };
  private static tmpV = new THREE.Vector3();
  private muzzle: THREE.Object3D | null = null;

  /** Where shots leave the barrel, in world space (null when the gun isn't showing). */
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.root.visible || !this.gun.visible || this.opts.zombie) return null;
    this.root.updateMatrixWorld(true);
    if (this.muzzle) return this.muzzle.getWorldPosition(out);
    return this.gun.localToWorld(out.set(0, 0.03, 0.5));
  }
  private readonly onGun = (m: GunModel) => {
    if (!this.disposed) this.useGun(m);
  };

  /** Swap the block blaster for the gun's realistic model (a small glow at the muzzle still flares on each shot). */
  private useGun(m: GunModel) {
    const w = weaponOf(this.opts.weapon);
    for (const c of [...this.gun.children]) {
      this.gun.remove(c);
      c.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    const len = GUN_LENGTH[w.id] ?? 0.62;
    const inst = gunInstance(m, len, true);
    inst.group.position.set(0, -0.02, -0.04);
    this.gun.add(inst.group);
    this.mats.push(...inst.materials);
    const hex = w.color ?? TEAM_COLORS[this.opts.team].glowHex;
    const tip = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 2.2, transparent: true });
    this.mats.push(tip);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), tip);
    glow.position.copy(m.muzzle).multiplyScalar(len).add(inst.group.position);
    this.gun.add(glow);
    this.muzzle = glow;
    this.gunTip = tip;
  }
  private zSkin?: THREE.MeshStandardMaterial;
  private hitT = 1;

  constructor(private opts: AvatarOpts) {
    const team = TEAM_COLORS[opts.team];
    const cls = CLASSES[opts.cls];
    const skin = skinById(opts.skin);
    const accent = skin.trim ?? new THREE.Color(cls.color).getHex();
    const Z = opts.zombie;
    this.sizeK = Z === 'brute' ? 1.35 : Z === 'runner' ? 0.92 : 1;
    const M = (p: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25, transparent: true, ...p });
      this.mats.push(m);
      return m;
    };
    // Painted look: dark gunmetal plates over a charcoal suit, team colour on the shoulders,
    // forearms, shins, chest stripe and back so teams still read at a glance, class-coloured eyes.
    const eyeHex = skin.id === 'standard' ? CLASS_EYES[opts.cls] : skin.visor;
    const armor = M({ color: team.hex, emissive: team.hex, emissiveIntensity: opts.relation === 'enemy' ? 0.32 : 0.2, roughness: 0.38, metalness: 0.35 });
    const metal = M({ color: skin.metal, metalness: Math.max(0.55, skin.metalness), roughness: Math.min(0.42, skin.roughness) });
    const plate = M({ color: new THREE.Color(skin.metal).lerp(new THREE.Color(0x8c96b4), skin.id === 'standard' ? 0.32 : 0.12), metalness: 0.75, roughness: 0.32 });
    const suit = M({ color: 0x15161f, metalness: 0.2, roughness: 0.75 });
    const cloth = M({ color: new THREE.Color(team.hex).multiplyScalar(0.42), roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    const glow = M({ color: team.glowHex, emissive: team.glowHex, emissiveIntensity: 1.8 });
    const accentM = M({ color: accent, emissive: accent, emissiveIntensity: 1.6 });
    const visor = M({ color: eyeHex, emissive: eyeHex, emissiveIntensity: 2.6, roughness: 0.1 });
    const mask = M({ color: 0x07080d, metalness: 0.4, roughness: 0.35 });
    if (Z) {
      // rotting skin, torn grey-green rags, sickly glowing eyes
      const skinHex = Z === 'brute' ? 0x5f7a3c : Z === 'runner' ? 0x88a04a : 0x6f8f4a;
      armor.color.setHex(skinHex);
      armor.emissive.setHex(0x1d3a10);
      armor.emissiveIntensity = 0.35;
      armor.roughness = 0.95;
      armor.metalness = 0;
      metal.color.setHex(0x3c3a2c);
      metal.metalness = 0.05;
      metal.roughness = 0.95;
      plate.color.setHex(skinHex);
      plate.metalness = 0;
      plate.roughness = 0.9;
      suit.color.setHex(0x2c3324);
      cloth.color.setHex(0x3e4632);
      const eye = Z === 'runner' ? 0xffd23a : Z === 'brute' ? 0xff3a1f : 0xc8ff3a;
      visor.color.setHex(eye);
      visor.emissive.setHex(eye);
      for (const g of [glow, accentM]) {
        g.color.setHex(0x9dff5a);
        g.emissive.setHex(0x9dff5a);
        g.emissiveIntensity = 0.8;
      }
      mask.color.setHex(0x4a5e33);
      this.zSkin = armor;
    }
    const coreHex = opts.cls === 'guardian' ? 0xffa030 : accent;
    this.coreLight = M({ color: Z ? 0x9dff5a : coreHex, emissive: Z ? 0x9dff5a : coreHex, emissiveIntensity: 2 });

    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = this.body) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

    this.root.add(this.yawG);
    this.yawG.add(this.body);
    this.body.add(this.torso);

    const heavy = opts.cls === 'guardian' ? 1.25 : opts.cls === 'vanguard' ? 1.15 : opts.cls === 'engineer' ? 1.1 : 0.9; // bulk
    const slim = opts.cls === 'scout' || opts.cls === 'shadow' || opts.cls === 'sky' || opts.cls === 'boots' || opts.cls === 'rex' || opts.cls === 'anna';

    // Legs (pivot at the hip): suit, knee plate, team shin guard, armoured boot
    for (const [leg, sx] of [
      [this.legL, -1],
      [this.legR, 1],
    ] as const) {
      leg.position.set(0.15 * sx * heavy, 0.64, 0);
      this.body.add(leg);
      const thigh = mesh(new THREE.CapsuleGeometry(0.11 * heavy, 0.3, 4, 10), suit, 0, -0.2, 0, leg);
      thigh.scale.set(1, 1, 1.05);
      mesh(box(0.16 * heavy, 0.12, 0.08), plate, 0, -0.31, 0.1, leg); // knee
      mesh(box(0.17 * heavy, 0.24, 0.1), armor, 0, -0.45, 0.07, leg); // shin guard
      mesh(box(0.2 * heavy, 0.13, 0.32), metal, 0, -0.59, 0.05, leg); // boot
      mesh(box(0.03, 0.16, 0.02), accentM, 0.07 * sx * heavy, -0.45, 0.13, leg);
    }

    // Torso: suit, layered chest plates, team stripe, back plate, belt with pouches
    mesh(new THREE.CapsuleGeometry(0.29, 0.3, 4, 14), suit, 0, 1.0, 0, this.torso);
    const chest = mesh(box(0.56, 0.36, 0.2), plate, 0, 1.14, 0.17, this.torso);
    chest.rotation.x = -0.08;
    mesh(box(0.44, 0.14, 0.16), metal, 0, 0.9, 0.2, this.torso); // abdomen plate
    mesh(box(0.08, 0.3, 0.02), armor, 0, 1.12, 0.28, this.torso); // team stripe
    mesh(new THREE.SphereGeometry(0.07, 12, 8), this.coreLight, 0, 1.18, 0.29, this.torso);
    mesh(box(0.42, 0.36, 0.08), armor, 0, 1.08, -0.27, this.torso); // back plate: team colour from behind
    mesh(box(0.3, 0.04, 0.02), glow, 0, 1.2, -0.32, this.torso);
    const belt = mesh(new THREE.TorusGeometry(0.31, 0.045, 6, 22), metal, 0, 0.74, 0, this.torso);
    belt.rotation.x = Math.PI / 2;
    for (const px of [-0.2, 0.2]) mesh(box(0.1, 0.12, 0.08), suit, px, 0.72, 0.27, this.torso); // pouches

    // Arms (pivot at the shoulder): team pauldron, suit, forearm guard, armoured glove
    for (const [arm, sx] of [
      [this.armL, -1],
      [this.armR, 1],
    ] as const) {
      arm.position.set(0.42 * sx * Math.sqrt(heavy), 1.27, 0);
      this.torso.add(arm);
      const pad = mesh(new THREE.SphereGeometry(0.17, 14, 10), armor, 0.02 * sx, 0.04, 0, arm);
      pad.scale.set(1.25 * heavy, 0.75 * heavy, 1.25 * heavy);
      const padTrim = mesh(new THREE.TorusGeometry(0.17 * heavy, 0.018, 6, 20), plate, 0.02 * sx, 0.0, 0, arm);
      padTrim.rotation.x = Math.PI / 2;
      mesh(new THREE.CapsuleGeometry(0.075 * heavy, 0.22, 4, 8), suit, 0, -0.2, 0, arm);
      mesh(box(0.15 * heavy, 0.2, 0.15 * heavy), slim ? metal : armor, 0, -0.36, 0, arm); // forearm guard
      mesh(new THREE.SphereGeometry(0.095 * heavy, 10, 8), metal, 0, -0.5, 0.01, arm); // glove
    }

    // Hand blaster in the right glove: grip down, body and barrel forward (+z). Each gun has its own shape.
    this.gun.position.set(0, -0.52, 0.04);
    this.armR.add(this.gun);
    this.gunTip = buildGunModel(this.gun, weaponOf(opts.weapon), team.glowHex, M);
    if (Z) this.gun.visible = false;
    else {
      const gm = requestGun(weaponOf(opts.weapon).id, this.onGun);
      if (gm) this.useGun(gm);
    }

    // Head base (each class adds a hood or a helmet on top)
    this.head.position.set(0, 1.6, 0);
    this.torso.add(this.head);
    mesh(new THREE.SphereGeometry(0.26, 18, 14), slim ? mask : metal, 0, 0, 0, this.head);

    this.addClassParts(opts.cls, { metal, plate, armor, accent: accentM, glow, cloth, visor, mask, suit }, mesh);

    // Shield bubble (power-up / Aegis) and Force Field
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x7fe7ff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.shield.position.y = 1.0;
    this.shield.visible = false;
    this.root.add(this.shield);
    this.field = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.2, 1),
      new THREE.MeshBasicMaterial({ color: 0xfff1a8, wireframe: true, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.field.position.y = 1.0;
    this.field.visible = false;
    this.root.add(this.field);

    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: 0xffee55 }));
      const a = (i / 3) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38);
      this.stun.add(star);
    }
    this.stun.position.y = 2.05;
    this.stun.visible = false;
    this.root.add(this.stun);

    // Ice block (frozen by a Cryo Ray): frosted shell plus brighter edges
    const iceMat = new THREE.MeshStandardMaterial({
      color: 0xbff4ff,
      emissive: 0x4fc8ff,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.42,
      roughness: 0.1,
      metalness: 0.1,
      depthWrite: false,
    });
    this.mats.push(iceMat);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.35, 1.15), iceMat);
    shell.position.y = 1.15;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(shell.geometry),
      new THREE.LineBasicMaterial({ color: 0xe8fcff, transparent: true, opacity: 0.85 }),
    );
    edges.position.y = 1.15;
    this.ice.add(shell, edges);
    this.ice.rotation.y = 0.35;
    this.ice.visible = false;
    this.root.add(this.ice);

    // Friend / foe markers
    const rel = opts.relation;
    const ringColor = rel === 'me' ? 0xffffff : team.hex;
    const ringGeo =
      rel === 'enemy' ? new THREE.RingGeometry(0.72, 0.95, 3, 1) : new THREE.RingGeometry(rel === 'me' ? 0.72 : 0.7, rel === 'me' ? 0.9 : 0.8, 40);
    this.ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: rel === 'friend' ? 0.55 : 0.85, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.ring.visible = rel !== 'preview';
    this.root.add(this.ring);
    if (rel === 'enemy' && !Z) {
      this.marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.3, 4),
        new THREE.MeshBasicMaterial({ color: team.glowHex, transparent: true, depthWrite: false }),
      );
      this.marker.rotation.x = Math.PI;
      this.marker.renderOrder = 9;
      this.root.add(this.marker);
    }

    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.02;
    this.blob.visible = !opts.castShadows;
    this.root.add(this.blob);

    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true }));
    this.label.scale.set(2.2, 0.55, 1);
    this.label.position.y = 2.45;
    this.label.renderOrder = 10;
    this.label.visible = rel !== 'preview';
    this.root.add(this.label);

    if (opts.castShadows) {
      this.body.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
      });
    }
    this.root.scale.setScalar(AVATAR_SCALE * this.sizeK);

    const m = requestModel(this.modelKey, this.onModel);
    if (m) this.useModel(m);
  }

  private get modelKey(): ModelKey {
    if (this.opts.zombie === 'brute') return ZOMBIE_BRUTE;
    return this.opts.zombie ? ZOMBIE_MODELS[(this.opts.variant ?? 0) % ZOMBIE_MODELS.length] : this.opts.cls;
  }

  /** Swap the block body for the class's realistic model (keeps rings, labels, shields and the gun). */
  private useModel(m: CharacterModel) {
    if (this.model) return;
    const Z = this.opts.zombie;
    // zombies glow toxic green (brutes a hotter yellow-green, runners a paler one) instead of a team colour
    const rimHex = Z ? 0x6a8a5a : TEAM_COLORS[this.opts.team].hex;
    const inst = instantiate(m, rimHex, this.opts.castShadows);
    inst.rimStrength.value = Z ? 0.18 : this.opts.relation === 'enemy' ? 1.15 : this.opts.relation === 'preview' ? 0.55 : 0.85;
    // each zombie starts its loops at a different point so a horde doesn't march in step
    if (Z) for (const a of Object.values(inst.actions)) a.time = Math.random() * a.getClip().duration;
    for (const c of this.body.children) c.visible = false;
    this.body.add(inst.root);
    if (!Z) this.body.add(this.gun); // follows the model's right hand (see update)
    this.gun.rotation.set(0, 0, 0);
    this.mats.push(...inst.materials);
    this.model = inst;
  }

  /** Pick what the model is doing and fade the clips: stance / fidgets / gun run / aiming (zombies: idle / shamble / run / lumber). */
  /** which dance plays next (they alternate) and whether one is on now */
  private danceIdx = 0;
  private dancingNow = false;
  private animateModel(p: PlayerView, dt: number, running: boolean, fast: boolean, celebrate = false) {
    const md = this.model!;
    const A = md.actions;
    const Z = this.opts.zombie;
    this.animT += dt;
    // jet pack: legs still (the ready stance) while flying, leaning into the direction of travel
    const jet = !!p.flight?.jet && p.airborne;
    const moving = running && p.alive && p.turret === null && !p.stunned && !jet;
    const lean = jet && running ? 0.32 : 0;
    this.jetLean += (lean - this.jetLean) * Math.min(1, dt * 5);
    if (this.model) this.model.root.rotation.x = this.jetLean;
    const tw: Record<string, number> = {};
    const rate: Record<string, number> = {};
    if (Z) {
      let want = 'idle';
      if (moving) {
        if (Z === 'brute') (want = A.lumber ? 'lumber' : 'walk'), (rate[want] = 1.1);
        else if (Z === 'walker') (want = A.shamble ? 'shamble' : 'walk'), (rate[want] = 1.25);
        else (want = 'run'), (rate[want] = 1);
      }
      tw[A[want] ? want : 'idle'] = 1;
    } else {
      // aiming: rises on each shot, holds briefly, then lowers
      const aimT = p.alive && p.turret === null && !p.carrying && this.animT < this.aimUntil ? 1 : 0;
      this.aim += (aimT - this.aim) * Math.min(1, dt * (aimT ? 14 : 5));
      const a = this.aim;
      if (moving) {
        const run = p.carrying ? 'walk' : A.gunrun ? 'gunrun' : 'run';
        rate[run] = p.carrying ? 1.3 : fast ? 1.35 : 1.05;
        const shoot = !p.carrying && A.runshoot ? a : 0;
        tw[run] = 1 - shoot;
        if (shoot) (tw.runshoot = shoot), (rate.runshoot = fast ? 1.3 : 1.05);
        this.fidget = null;
        this.idleDance = false;
        this.dancingNow = false;
        this.stillFor = 0;
      } else {
        // standing: the ready stance, with an occasional reload or look-around while nothing's happening
        // (the kids dance instead: on the emote button, when their team wins, or after standing about)
        this.stillFor += dt;
        const dances = ['dance', 'dance2'].filter((n) => A[n]);
        const wantDance = dances.length > 0 && p.alive && a < 0.05 && (p.dancing || celebrate);
        if (wantDance && !(this.fidget && dances.includes(this.fidget.name))) {
          const n = celebrate && A.cheer && !this.dancingNow ? 'cheer' : dances[this.danceIdx++ % dances.length];
          A[n].time = 0;
          this.fidget = { name: n, until: this.animT + A[n].getClip().duration - 0.2 };
          this.dancingNow = true;
        }
        if (this.fidget?.name === 'cheer' && this.animT > this.fidget.until && wantDance) this.fidget = null;
        if (!wantDance && this.dancingNow && !this.idleDance) {
          this.fidget = null;
          this.dancingNow = false;
        }
        if (a > 0.05 || !p.alive) (this.fidget = null), (this.idleDance = false), (this.dancingNow = false);
        if (this.fidget && this.animT > this.fidget.until) {
          this.fidget = null;
          this.idleDance = false;
          if (!p.dancing && !celebrate) this.dancingNow = false;
        }
        if (!this.fidget && p.alive && a < 0.05 && this.stillFor > this.nextFidget) {
          // dancers bust a move when left standing; everyone else reloads or looks around
          const pick = dances.length ? dances : ['reload', 'lookaround'].filter((n) => A[n]);
          const n = dances.length ? dances[this.danceIdx++ % dances.length] : pick[Math.floor(Math.random() * pick.length)];
          if (n) {
            A[n].time = 0;
            if (A[`${n}Lower`]) A[`${n}Lower`].time = 0;
            this.fidget = { name: n, until: this.animT + A[n].getClip().duration - 0.25 };
            this.idleDance = dances.includes(n);
            this.dancingNow = this.idleDance;
          }
          this.stillFor = 0;
          this.nextFidget = dances.length ? 5 : 6 + Math.random() * 7;
        }
        const stance = this.fidget?.name ?? (A.alert ? 'alert' : 'idle');
        if (a > 0 && A.aimUpper && A[`${stance}Lower`]) {
          tw[stance] = 1 - a;
          tw[`${stance}Lower`] = a;
          tw.aimUpper = a;
        } else tw[stance] = 1;
      }
    }
    // an ability move overrides: whole body standing, arms only (over the legs of the run) while moving
    if (this.acting?.then && this.animT > this.acting.until && p.alive) {
      const n = this.acting.then;
      A[n].time = 0;
      if (A[`${n}Upper`]) A[`${n}Upper`].time = 0;
      this.acting = { name: n, until: this.animT + Math.min(1.2, A[n].getClip().duration) };
    }
    if (this.acting && (this.animT > this.acting.until || !p.alive || (Z && this.acting.name !== 'attack'))) this.acting = null;
    if (this.acting) {
      const n = this.acting.name;
      for (const key of Object.keys(tw)) tw[key] = 0;
      if (moving && A[`${n}Upper`]) {
        const legs = p.carrying ? 'walk' : A.gunrun ? 'gunrun' : 'run';
        tw[A[`${legs}Lower`] ? `${legs}Lower` : legs] = 1;
        rate[`${legs}Lower`] = rate[legs] ?? 1.05;
        tw[`${n}Upper`] = 1;
      } else tw[n] = 1;
    }
    const k = Math.min(1, dt * 9);
    for (const [name, act] of Object.entries(A)) {
      const w = (this.clipW[name] ?? 0) + ((tw[name] ?? 0) - (this.clipW[name] ?? 0)) * k;
      this.clipW[name] = w;
      act.setEffectiveWeight(w < 0.002 ? 0 : w);
      act.setEffectiveTimeScale(rate[name] ?? 1);
      // a stance's legs-only copy stays in step with the full clip
      const lower = A[`${name}Lower`];
      if (lower) lower.time = act.time;
    }
    md.mixer.update(dt);
    if (this.hitT < 1 && Z) {
      // took a hit but still standing: flash white-hot
      md.rimStrength.value = 0.75 + (1 - this.hitT) * 4;
    } else if (Z) md.rimStrength.value = 0.75;
    if (md.rightHand && !Z) {
      this.root.updateMatrixWorld(true);
      const v = md.rightHand.getWorldPosition(Avatar.tmpV);
      this.body.worldToLocal(v);
      this.gun.position.set(v.x, v.y - 0.06, v.z + 0.04);
      // tilt the gun up / down with the aim
      this.gun.rotation.set(p.turret === null && !p.carrying ? -(p.aim ?? 0) : 0, 0, 0);
      // Ashlynn's lasso: a rope loop spinning above her raised hand
      const twirling = this.acting?.name === 'twirl';
      if (twirling && !this.ropeLoop) {
        const g = new THREE.Group();
        const rope = new THREE.MeshStandardMaterial({ color: 0xd9a55a, roughness: 0.8, emissive: 0x6a3a10, emissiveIntensity: 0.35 });
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.018, 6, 40), rope);
        loop.rotation.x = Math.PI / 2;
        g.add(loop);
        const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.42, 6), rope);
        tail.position.set(0.42, -0.2, 0);
        tail.rotation.z = 0.5;
        g.add(tail);
        this.body.add(g);
        this.ropeLoop = g;
      }
      if (this.ropeLoop) {
        this.ropeLoop.visible = twirling;
        if (twirling) {
          this.ropeLoop.position.set(v.x, v.y + 0.35, v.z);
          this.ropeLoop.rotation.set(0.28, this.animT * 13, 0);
          this.gun.visible = false;
        }
      }
    }
  }

  private addClassParts(
    cls: ClassId,
    m: Record<'metal' | 'plate' | 'armor' | 'accent' | 'glow' | 'cloth' | 'visor' | 'mask' | 'suit', THREE.Material>,
    mesh: (g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number, parent?: THREE.Object3D) => THREE.Mesh,
  ) {
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    /** Hood: a deep cowl over the head, peaked at the back. */
    const hood = (depth: number) => {
      const cowl = mesh(new THREE.SphereGeometry(0.33, 20, 14, Math.PI * 0.62, Math.PI * 1.76, 0, Math.PI * 0.72), m.cloth, 0, 0.03, -0.02, this.head);
      cowl.scale.set(1, 1.08, depth);
      const peak = mesh(new THREE.ConeGeometry(0.16, 0.3, 10), m.cloth, 0, 0.26, -0.16, this.head);
      peak.rotation.x = -0.9;
      const drape = mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.26, 18, 1, true), m.cloth, 0, -0.27, -0.02, this.head);
      drape.scale.z = 0.9;
    };
    /** Two angled glowing eye slits on a dark mask. */
    const slitEyes = () => {
      for (const sx of [-1, 1]) {
        const e = mesh(box(0.1, 0.028, 0.03), m.visor, 0.075 * sx, 0.03, 0.245, this.head);
        e.rotation.z = -0.32 * sx;
        e.rotation.y = 0.28 * sx;
      }
    };
    /** Flowing cloth segments. `hang` is the first segment's resting angle (negative = drooping),
     *  `lift` how far running blows it back; later segments just ripple. */
    const trail = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, segs: number, len: number, mat: THREE.Material, hang: number, lift: number) => {
      let p = parent;
      let py = y;
      let pz = z;
      let px = x;
      for (let i = 0; i < segs; i++) {
        const seg = new THREE.Group();
        seg.position.set(px, py, pz);
        seg.userData = i === 0 ? { base: hang, lift, ripple: 0.12 } : { base: 0.04, lift: 0.1, ripple: 0.14 };
        p.add(seg);
        mesh(box(w * (1 - i * 0.08), 0.03, len), mat, 0, 0, -len / 2, seg);
        this.scarf.push(seg);
        p = seg;
        px = 0;
        py = 0;
        pz = -len;
      }
    };

    if (cls === 'scout') {
      this.torso.scale.set(0.9, 1, 0.9);
      hood(1.0);
      slitEyes();
      // scarf around the neck with two tails streaming behind
      const wrap = mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 20), m.cloth, 0, 1.38, 0.0, this.torso);
      wrap.rotation.x = Math.PI / 2 - 0.15;
      trail(this.torso, 0.08, 1.36, -0.22, 0.14, 3, 0.28, m.cloth, -0.95, 0.85);
      trail(this.torso, -0.06, 1.32, -0.2, 0.11, 2, 0.24, m.cloth, -1.05, 0.8);
      // thigh holster
      mesh(box(0.08, 0.18, 0.12), m.suit, 0.11, -0.2, 0.02, this.legR);
    } else if (cls === 'engineer') {
      // helmet: rounded shell, faceplate ridge, glowing visor slit, ear modules
      const shell = mesh(new THREE.SphereGeometry(0.3, 20, 14), m.plate, 0, 0.03, -0.01, this.head);
      shell.scale.set(1.02, 0.98, 1.05);
      mesh(box(0.34, 0.16, 0.12), m.metal, 0, -0.08, 0.22, this.head); // jaw guard
      mesh(box(0.36, 0.055, 0.06), m.visor, 0, 0.04, 0.27, this.head); // visor slit
      mesh(box(0.05, 0.16, 0.05), m.visor, 0, -0.04, 0.29, this.head); // T-visor
      mesh(box(0.06, 0.32, 0.36), m.metal, 0, 0.25, -0.02, this.head).scale.set(0.8, 0.4, 1); // crest
      for (const sx of [-1, 1]) mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 14), m.metal, 0.29 * sx, 0.0, 0, this.head).rotation.z = Math.PI / 2;
      // backpack
      mesh(box(0.46, 0.46, 0.24), m.metal, 0, 1.08, -0.42, this.torso);
      mesh(box(0.48, 0.06, 0.26), m.accent, 0, 1.2, -0.42, this.torso);
      // wrist hologram grid panel (left forearm)
      const panelMat = new THREE.MeshBasicMaterial({ color: 0x4cb8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const gridMat = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, wireframe: true, transparent: true, opacity: 0.8, depthWrite: false });
      this.holo.push({ m: panelMat, base: 0.35 }, { m: gridMat, base: 0.8 });
      const panel = mesh(new THREE.PlaneGeometry(0.42, 0.34), panelMat, -0.2, -0.36, 0.12, this.armL);
      panel.rotation.y = -0.9;
      const grid = mesh(new THREE.PlaneGeometry(0.42, 0.34, 4, 3), gridMat, -0.2, -0.36, 0.121, this.armL);
      grid.rotation.y = -0.9;
      // hovering drone over the right shoulder
      const drone = new THREE.Group();
      drone.position.set(0.55, 2.05, -0.2);
      this.body.add(drone);
      mesh(box(0.26, 0.14, 0.2), m.metal, 0, 0, 0, drone);
      mesh(new THREE.SphereGeometry(0.06, 12, 8), m.visor, 0, 0, 0.11, drone);
      for (const sx of [-1, 1]) {
        mesh(box(0.08, 0.03, 0.08), m.plate, 0.17 * sx, 0.05, 0, drone);
        const rotor = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.01, 12), m.glow, 0.17 * sx, 0.08, 0, drone);
        rotor.scale.set(1, 1, 1);
      }
      this.drone = drone;
    } else if (cls === 'guardian') {
      this.torso.scale.set(1.12, 1.04, 1.1);
      // tall helmet with a vertical visor and a brow plate
      const shell = mesh(new THREE.SphereGeometry(0.3, 20, 14), m.plate, 0, 0.05, 0, this.head);
      shell.scale.set(1, 1.15, 1.05);
      mesh(box(0.06, 0.24, 0.05), m.visor, 0, 0.0, 0.3, this.head); // vertical visor
      mesh(box(0.28, 0.05, 0.05), m.visor, 0, 0.09, 0.28, this.head); // brow
      mesh(box(0.36, 0.2, 0.14), m.metal, 0, -0.14, 0.2, this.head); // jaw
      mesh(box(0.08, 0.36, 0.4), m.metal, 0, 0.3, -0.02, this.head).scale.set(0.7, 0.5, 1);
      // extra plating
      mesh(box(0.62, 0.12, 0.22), m.metal, 0, 1.32, 0.12, this.torso); // collar
      mesh(box(0.5, 0.5, 0.22), m.metal, 0, 1.06, -0.4, this.torso); // power pack
      // tall curved holo shield on the left arm
      const shieldMat = new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const edgeMat = new THREE.MeshBasicMaterial({ color: 0x9fe4ff, wireframe: true, transparent: true, opacity: 0.75, depthWrite: false });
      this.holo.push({ m: shieldMat, base: 0.28 }, { m: edgeMat, base: 0.75 });
      const g = new THREE.CylinderGeometry(0.8, 0.8, 1.15, 16, 5, true, -0.55, 1.1);
      const holder = new THREE.Group();
      holder.position.set(-0.14, -0.32, 0.12);
      holder.rotation.y = -0.35;
      this.armL.add(holder);
      const sh = mesh(g, shieldMat, 0, 0, -0.62, holder);
      sh.rotation.y = 0;
      mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.15, 8, 4, true, -0.55, 1.1), edgeMat, 0, 0, -0.62, holder);
      mesh(box(0.1, 0.24, 0.08), m.metal, 0, 0, 0.12, holder); // emitter on the forearm
    } else if (cls === 'rex' || cls === 'sky' || cls === 'boots' || cls === 'anna' || cls === 'mom' || cls === 'dad') {
      // the kids (shown until their real model loads): bare head with hair, a t-shirt look
      this.torso.scale.set(0.88, 0.9, 0.88);
      const hair = mesh(new THREE.SphereGeometry(0.31, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), m.cloth, 0, 0.05, -0.01, this.head);
      hair.scale.set(1.05, 1, 1.08);
      if (cls === 'rex' || cls === 'dad') {
        for (const sx of [-1, 1]) mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 14), m.visor, 0.08 * sx, 0.03, 0.27, this.head); // glasses
      } else if (cls === 'sky' || cls === 'anna' || cls === 'mom') {
        mesh(box(0.42, 0.5, 0.06), m.cloth, 0, -0.25, -0.24, this.head); // long hair
      } else {
        const cap = mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.1, 16), m.metal, 0, 0.18, 0, this.head); // cap
        cap.scale.z = 1.05;
        mesh(box(0.1, 0.1, 0.3), m.cloth, 0, -0.05, -0.32, this.head); // ponytail
      }
    } else if (cls === 'vanguard') {
      // heavy trooper: angular helmet with a wide visor slit, big pauldrons, twin-nozzle jump-jet pack
      this.torso.scale.set(1.08, 1.02, 1.06);
      const shell = mesh(new THREE.SphereGeometry(0.3, 16, 12), m.plate, 0, 0.04, 0, this.head);
      shell.scale.set(1.05, 1.02, 1.08);
      mesh(box(0.4, 0.06, 0.06), m.visor, 0, 0.05, 0.27, this.head); // wide visor slit
      mesh(box(0.36, 0.18, 0.14), m.metal, 0, -0.13, 0.2, this.head); // jaw
      for (const sx of [-1, 1]) mesh(box(0.26, 0.14, 0.32), m.metal, 0.36 * sx, 1.26, 0, this.torso); // pauldrons
      mesh(box(0.46, 0.44, 0.2), m.metal, 0, 1.06, -0.38, this.torso); // jet pack
      for (const sx of [-1, 1]) {
        mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.3, 12), m.plate, 0.14 * sx, 0.82, -0.46, this.torso);
        mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12), m.glow, 0.14 * sx, 0.66, -0.46, this.torso);
      }
    } else {
      // shadow: deep hood, purple eye slits, long cloak
      this.torso.scale.set(0.9, 1, 0.9);
      hood(1.12);
      slitEyes();
      for (const sx of [-1, 1]) trail(this.torso, 0.17 * sx, 1.38, -0.24, 0.36, 4, 0.3, m.cloth, -1.42, 0.62);
      mesh(box(0.06, 0.2, 0.06), m.suit, 0.12, -0.24, 0.06, this.legR); // dagger sheath
    }
  }

  /** Zombie took a hit but is still up: flash bright and stagger. */
  hit() {
    this.hitT = 0;
  }

  punch() {
    this.punchT = 0;
    // zombies lunge with their attack clip
    const A = this.model?.actions;
    if (this.opts.zombie && A?.attack) {
      A.attack.time = 0;
      this.acting = { name: 'attack', until: this.animT + Math.min(1.1, A.attack.getClip().duration) };
    }
  }

  /** Blaster shot: snap the arm up to aim, kick back, glow the muzzle. */
  shoot() {
    this.shootT = 0;
    this.aimUntil = this.animT + 0.9; // the model raises its gun (see animateModel)
  }

  cast(color: number) {
    this.castT = 0;
    this.castColor.setHex(color);
  }

  /** Act out an ability (by its key): the move that matches it, if the model has one. */
  private acting: { name: string; until: number; then?: string } | null = null;
  /** Ashlynn's lasso loop, spun overhead during the twirl */
  private ropeLoop: THREE.Group | null = null;
  act(kind: string) {
    const A = this.model?.actions;
    if (!A || this.opts.zombie) return;
    const c = CLASSES[this.opts.cls];
    const name = c.ability.key === kind ? 'ab1' : c.ability2?.key === kind ? 'ab2' : null;
    if (!name || !A[name]) return;
    if (kind === 'lasso' && A.twirl) {
      // twirl it overhead first, then throw (the throw lands LASSO_WINDUP later in the game)
      A.twirl.time = 0.4;
      if (A.twirlUpper) A.twirlUpper.time = 0.4;
      this.acting = { name: 'twirl', until: this.animT + LASSO_WINDUP, then: name };
      return;
    }
    A[name].time = 0;
    if (A[`${name}Upper`]) A[`${name}Upper`].time = 0;
    this.acting = { name, until: this.animT + Math.min(2.4, A[name].getClip().duration) };
    this.fidget = null;
    this.idleDance = false;
    this.dancingNow = false;
  }

  setLabel(text: string, color: string) {
    const key = `${text}|${color}`;
    if (key === this.labelKey) return;
    this.labelKey = key;
    const mat = this.label.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.map = makeLabelTexture(text, color);
    mat.needsUpdate = true;
  }

  /** Animate from a player snapshot. */
  update(
    p: PlayerView,
    dt: number,
    time: number,
    ctx: { viewer: Team; celebrate: boolean; showLabel: boolean; friendlyDecoy: boolean },
  ) {
    this.root.visible = !p.hidden;
    if (p.hidden) return;
    this.root.position.set(p.x, p.y, p.z);

    // Facing, with lean into turns
    const target = Math.atan2(p.fx, p.fz);
    let d = target - this.yawNow;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = d * Math.min(1, dt * 14);
    this.yawNow += turn;
    this.yawVel = this.yawVel * 0.85 + (dt > 0 ? turn / dt : 0) * 0.15;
    this.yawG.rotation.y = this.yawNow;

    const running = p.moving && p.alive && !p.stunned;
    const fast = p.dashing || p.speedy;
    this.walk += dt * (running ? (fast ? 17 : 11.5) : 0);
    const sw = Math.sin(this.walk);

    // Base pose
    let legSwing = running ? sw * 0.85 : this.legL.rotation.x * 0.8;
    let armSwing = running ? -sw * 0.7 : Math.sin(time * 1.6 + this.walk) * 0.05;
    this.body.position.y = running ? Math.abs(sw) * 0.07 : 0;
    this.torso.scale.y = (this.opts.cls === 'guardian' ? 1.04 : 1) * (1 + (running ? 0 : Math.sin(time * 2.2 + this.walk) * 0.015));
    this.body.rotation.x = running ? (fast ? 0.22 : 0.12) : 0;
    this.body.rotation.z = Math.max(-0.25, Math.min(0.25, -this.yawVel * 0.04));
    if (this.model) {
      // the model's own clips carry the bob and lean
      this.body.position.y = 0;
      this.body.rotation.x = running ? 0.03 : 0;
      this.body.rotation.z *= 0.6;
    }
    if (p.stunned && !p.frozen) this.body.rotation.z = Math.sin(time * 12) * 0.16;
    if (!running && !p.alive) legSwing = 0;
    this.legL.rotation.x = legSwing;
    this.legR.rotation.x = -legSwing;
    this.armL.rotation.set(armSwing, 0, -0.08);
    this.armR.rotation.set(-armSwing, 0, 0.08);
    // the Guardian keeps the shield braced in front instead of swinging it
    if (this.opts.cls === 'guardian') this.armL.rotation.set(-0.45 + armSwing * 0.15, 0, -0.12);
    if (p.carrying) {
      // the flag rides on your back; one hand grips the strap over the shoulder
      this.armR.rotation.set(-2.2, 0, 0.35);
    }
    if (p.turret !== null) {
      // seated in the gunner's chair, hands on the grips
      this.body.position.y = 0.06; // hips rest on the cushion (seat top is ~0.67 above the deck)
      this.body.rotation.x = 0;
      this.legL.rotation.x = -1.3;
      this.legR.rotation.x = -1.3;
      this.armL.rotation.set(-1.15, 0, 0.12);
      this.armR.rotation.set(-1.15, 0, -0.12);
    }
    if (p.airborne) {
      // tucked jump pose
      this.legL.rotation.x = -1.0;
      this.legR.rotation.x = -0.4;
      this.armL.rotation.set(-2.6, 0, -0.5);
      this.armR.rotation.set(-2.6, 0, 0.5);
      this.body.rotation.x = 0.25;
    }
    // Tag swing
    if (this.punchT < 1) {
      this.punchT = Math.min(1, this.punchT + dt * 4);
      const k = Math.sin(this.punchT * Math.PI);
      this.armR.rotation.x = -1.7 * k;
      this.torso.rotation.y = -0.4 * k;
    } else this.torso.rotation.y = 0;
    // Blaster shot: arm up level with the shoulder, quick recoil, muzzle flare
    if (this.shootT < 1) {
      this.shootT = Math.min(1, this.shootT + dt * 2.6);
      const k = this.shootT < 0.15 ? this.shootT / 0.15 : 1 - (this.shootT - 0.15) / 0.85;
      const kick = this.shootT < 0.25 ? Math.sin((this.shootT / 0.25) * Math.PI) : 0;
      this.armR.rotation.set(-1.5 * k - 0.35 * kick, 0, 0.05);
      this.torso.rotation.y = 0.18 * k;
      if (this.gunTip) this.gunTip.emissiveIntensity = 2.2 + kick * 8;
    } else if (this.gunTip) this.gunTip.emissiveIntensity = 2.2;
    // keep the blaster pointing forward whatever the arm is doing; hide it in the turret seat
    this.gun.visible = p.turret === null;
    if (!this.model) this.gun.rotation.x = -this.armR.rotation.x;
    // Ability cast
    if (this.castT < 1) {
      this.castT = Math.min(1, this.castT + dt * 2.4);
      const k = Math.sin(this.castT * Math.PI);
      this.armL.rotation.set(-2.4 * k, 0, -0.6 * k);
      this.armR.rotation.set(-2.4 * k, 0, 0.6 * k);
      this.coreLight.emissive.copy(this.castColor);
      this.coreLight.emissiveIntensity = 2 + k * 6;
    } else this.coreLight.emissiveIntensity = 2;
    if (this.opts.zombie && this.model) {
      this.gun.visible = false;
      if (this.hitT < 1) {
        this.hitT = Math.min(1, this.hitT + dt * 4);
        this.body.rotation.x -= 0.3 * (1 - this.hitT); // stagger back
      }
    } else if (this.opts.zombie) {
      // the classic shamble: arms out in front, hunched forward, head lolling
      const lurch = running ? Math.sin(this.walk * 0.5) : Math.sin(time * 1.3);
      this.armL.rotation.set(-1.45 + lurch * 0.12, 0, -0.1 + lurch * 0.06);
      this.armR.rotation.set(-1.4 - lurch * 0.12, 0, 0.1 + lurch * 0.06);
      this.body.rotation.x += 0.22;
      this.body.rotation.z += lurch * 0.08;
      this.head.rotation.set(0.25, 0, 0.3 + lurch * 0.1);
      this.gun.visible = false;
      if (this.hitT < 1) {
        this.hitT = Math.min(1, this.hitT + dt * 4);
        const k = 1 - this.hitT;
        this.body.rotation.x -= 0.4 * k;
        if (this.zSkin) {
          this.zSkin.emissive.setRGB(0.11 + k, 0.23 + k, 0.06 + k);
          this.zSkin.emissiveIntensity = 0.35 + k * 1.5;
        }
      }
    }
    // Scarf flow
    this.scarf.forEach((seg, i) => {
      const u = seg.userData as { base: number; lift: number; ripple: number };
      seg.rotation.x = u.base + (running ? u.lift : 0) + Math.sin(time * (running ? 12 : 3.5) + i * 0.9) * u.ripple * (running ? 1.6 : 0.6);
    });
    // Victory hop
    let hop = 0;
    if (ctx.celebrate && p.alive && !this.dancingNow) {
      hop = Math.abs(Math.sin(time * 6 + this.walk)) * 0.45;
      this.armL.rotation.set(-2.9, 0, -0.4);
      this.armR.rotation.set(-2.9, 0, 0.4);
    }
    this.body.position.y += hop;

    // Death and respawn
    if (!p.alive) {
      if (this.wasAlive) this.deadT = 0;
      this.deadT += dt;
      this.body.rotation.x = -Math.min(1, this.deadT * 5) * (Math.PI / 2);
      this.body.position.y = -Math.min(0.5, this.deadT * 0.3);
    } else if (!this.wasAlive) this.spawnT = 0;
    this.wasAlive = p.alive;
    this.spawnT = Math.min(1, this.spawnT + dt * 3);
    const pop = this.spawnT < 1 ? 0.3 + 0.7 * (1 - Math.pow(1 - this.spawnT, 3)) + Math.sin(this.spawnT * Math.PI) * 0.15 : 1;
    this.root.scale.setScalar(AVATAR_SCALE * this.sizeK * pop);

    if (this.model) {
      this.animateModel(p, dt, running, fast, ctx.celebrate);
      if (this.dancingNow) this.gun.visible = false; // both hands free to dance
    }

    // Opacity
    let op = 1;
    if (p.cloaked) op = p.team === ctx.viewer ? 0.35 : 0.5 + Math.sin(time * 20) * 0.15;
    if (ctx.friendlyDecoy) op = 0.4 + Math.sin(time * 14) * 0.12;
    if (p.invuln && p.alive && !p.field) op *= 0.5 + 0.5 * Math.round((Math.sin(time * 25) + 1) / 2);
    if (!p.connected) op *= 0.35;
    if (!p.alive) op *= Math.max(0.25, 1 - this.deadT);
    for (const m of this.mats) m.opacity = op;
    for (const h of this.holo) h.m.opacity = h.base * op * (0.85 + Math.sin(time * 9) * 0.15);
    if (this.drone) {
      this.drone.position.y = 2.05 + Math.sin(time * 2.2) * 0.08;
      this.drone.rotation.y = Math.sin(time * 0.8) * 0.5;
    }

    this.shield.visible = p.shielded && p.alive;
    if (this.shield.visible) this.shield.scale.setScalar(1 + Math.sin(time * 6) * 0.04);
    this.field.visible = p.field && p.alive;
    if (this.field.visible) {
      this.field.rotation.y += dt * 1.5;
      this.field.rotation.x += dt * 0.7;
      (this.field.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(time * 18) * 0.25;
    }
    this.stun.visible = p.stunned && !p.frozen;
    this.ice.visible = !!p.frozen && p.alive;
    this.stun.rotation.y += dt * 6;
    const rm = this.ring.material as THREE.MeshBasicMaterial;
    if (this.opts.relation === 'enemy') {
      this.ring.rotation.z += dt * 1.5;
      rm.opacity = 0.55 + Math.sin(time * 5) * 0.3;
    } else if (this.opts.relation === 'me') rm.opacity = 0.55 + Math.sin(time * 4) * 0.3;
    this.ring.visible = p.alive && this.opts.relation !== 'preview';
    if (this.marker) {
      this.marker.visible = p.alive;
      this.marker.position.y = 2.25 + Math.sin(time * 4) * 0.08;
      this.marker.rotation.y += dt * 2;
    }
    this.label.visible = ctx.showLabel;
    this.label.position.y = this.marker ? 2.62 : 2.4;
  }

  dispose() {
    this.disposed = true;
    cancelModel(this.modelKey, this.onModel);
    cancelGun(weaponOf(this.opts.weapon).id, this.onGun);
    this.model?.mixer.stopAllAction();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (o.userData.sharedModel) {
        // meshes and textures are shared with the model cache: only this player's material copies go
        if (m.isMesh) (m.material as THREE.Material).dispose();
        return;
      }
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat) {
        (mat as THREE.Material & { map?: THREE.Texture | null }).map?.dispose();
        mat.dispose();
      }
    });
  }
}

/**
 * Build a hand-blaster model into `g` (grip at the origin, barrel along +z, ~0.5–0.8 long).
 * Shared by the characters and the garage's gun showroom. Returns the muzzle material (it flares on a shot).
 */
export function buildGunModel(
  g: THREE.Group,
  w: WeaponDef,
  glowHex: number,
  M: (p: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial = (p) => new THREE.MeshStandardMaterial(p),
): THREE.MeshStandardMaterial {
  const hex = w.color ?? glowHex;
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  };
  const gunMetal = M({ color: 0x2a2f3d, metalness: 0.7, roughness: 0.32 });
  const plate = M({ color: 0x8c96b4, metalness: 0.75, roughness: 0.3 });
  const glow = M({ color: hex, emissive: hex, emissiveIntensity: 1.8 });
  const tipM = M({ color: hex, emissive: hex, emissiveIntensity: 2.2 });
  const cyl = (r1: number, r2: number, len: number, m: THREE.Material, x: number, y: number, z: number, seg = 10) => {
    const c = mesh(new THREE.CylinderGeometry(r1, r2, len, seg), m, x, y, z);
    c.rotation.x = Math.PI / 2;
    return c;
  };
  mesh(box(0.06, 0.15, 0.08), gunMetal, 0, -0.06, -0.02).rotation.x = 0.25; // grip
  switch (w.id) {
    case 'twin': // two barrels side by side on a wide body
      mesh(box(0.15, 0.1, 0.3), gunMetal, 0, 0.03, 0.1);
      mesh(box(0.155, 0.03, 0.2), glow, 0, 0.085, 0.08);
      for (const sx of [-0.042, 0.042]) {
        cyl(0.024, 0.028, 0.2, plate, sx, 0.03, 0.33);
        cyl(0.03, 0.03, 0.04, tipM, sx, 0.03, 0.44);
      }
      break;
    case 'lance': // long rifle-like barrel wrapped in glowing coils
      mesh(box(0.09, 0.11, 0.34), gunMetal, 0, 0.03, 0.1);
      cyl(0.022, 0.026, 0.5, plate, 0, 0.03, 0.5);
      for (let i = 0; i < 3; i++) mesh(new THREE.TorusGeometry(0.04, 0.011, 6, 14), glow, 0, 0.03, 0.34 + i * 0.12);
      mesh(box(0.03, 0.05, 0.12), gunMetal, 0, 0.11, 0.14); // scope
      cyl(0.03, 0.03, 0.04, tipM, 0, 0.03, 0.76);
      break;
    case 'cryo': // chunky body with a frosted canister on top
      mesh(box(0.11, 0.11, 0.28), gunMetal, 0, 0.03, 0.1);
      mesh(new THREE.SphereGeometry(0.07, 12, 10), glow, 0, 0.13, 0.06);
      mesh(new THREE.TorusGeometry(0.072, 0.012, 6, 16), plate, 0, 0.13, 0.06).rotation.x = Math.PI / 2;
      cyl(0.03, 0.05, 0.14, plate, 0, 0.03, 0.3);
      for (let i = 0; i < 4; i++) {
        const fin = mesh(box(0.012, 0.06, 0.07), glow, Math.cos((i * Math.PI) / 2) * 0.05, 0.03 + Math.sin((i * Math.PI) / 2) * 0.05, 0.3);
        fin.rotation.z = (i * Math.PI) / 2;
      }
      cyl(0.05, 0.05, 0.04, tipM, 0, 0.03, 0.39);
      break;
    case 'scatter': // short and fat, three-barrel cluster
      mesh(box(0.13, 0.13, 0.26), gunMetal, 0, 0.03, 0.08);
      mesh(box(0.135, 0.03, 0.18), glow, 0, 0.1, 0.06);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
        cyl(0.026, 0.03, 0.14, plate, Math.cos(a) * 0.038, 0.03 + Math.sin(a) * 0.038, 0.27);
        cyl(0.028, 0.028, 0.03, tipM, Math.cos(a) * 0.038, 0.03 + Math.sin(a) * 0.038, 0.35);
      }
      break;
    case 'nova': // bulky launcher: wide flared muzzle and a glowing plasma chamber
      mesh(box(0.13, 0.13, 0.3), gunMetal, 0, 0.04, 0.08);
      mesh(new THREE.SphereGeometry(0.075, 14, 12), glow, 0, 0.04, 0.12); // chamber (pokes out the sides)
      mesh(new THREE.TorusGeometry(0.078, 0.014, 6, 18), plate, 0, 0.04, 0.12).rotation.y = Math.PI / 2;
      mesh(box(0.04, 0.06, 0.16), gunMetal, 0, 0.13, 0.04); // carry handle
      cyl(0.055, 0.045, 0.16, plate, 0, 0.04, 0.3);
      cyl(0.085, 0.06, 0.08, gunMetal, 0, 0.04, 0.41); // flared muzzle
      cyl(0.07, 0.07, 0.02, tipM, 0, 0.04, 0.455);
      break;
    default: // Pulse Blaster
      mesh(box(0.09, 0.1, 0.3), gunMetal, 0, 0.03, 0.1);
      mesh(box(0.095, 0.03, 0.2), glow, 0, 0.085, 0.08);
      cyl(0.028, 0.034, 0.18, plate, 0, 0.03, 0.32);
      cyl(0.036, 0.036, 0.04, tipM, 0, 0.03, 0.42);
  }
  return tipM;
}
