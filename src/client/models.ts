'use client';

// Realistic character models (made with Meshy) that replace the built-in block characters, one
// class at a time. Each GLB holds a ~10k-triangle textured, rigged body and its idle / walk / run
// clips. Models load once in the background; avatars show the block character until theirs is ready.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ClassId } from '../game/types';

/** Classes that have a model so far, and its file name. */
/** Model keys: the four classes, plus the Zombie Survival zombie (one body for walkers, runners and brutes). */
export type ModelKey = ClassId | 'zombie' | ZombieModel;
/** The realistic zombies (each zombie that rises picks one of these bodies). */
/** Bodies for walkers and runners. Brutes always use ZOMBIE_BRUTE. */
export const ZOMBIE_MODELS = ['zrunner1', 'zrunner2', 'zwanderer', 'zglowing', 'zhungry', 'zghoul'] as const;
export const ZOMBIE_BRUTE = 'zbrute' as const;
export type ZombieModel = (typeof ZOMBIE_MODELS)[number] | typeof ZOMBIE_BRUTE;
const FILES: Partial<Record<ModelKey, string>> = {
  scout: 'scout.glb',
  engineer: 'engineer.glb',
  guardian: 'guardian.glb',
  shadow: 'shadow.glb',
  vanguard: 'vanguard.glb',
  rex: 'rex.glb',
  sky: 'sky.glb',
  boots: 'boots.glb',
  anna: 'anna.glb',
  mom: 'mom.glb',
  dad: 'dad.glb',
  zombie: 'zombie.glb',
  zrunner1: 'zombies/zrunner1.glb',
  zrunner2: 'zombies/zrunner2.glb',
  zwanderer: 'zombies/zwanderer.glb', // The Decayed Wanderer, from the Meshy community
  zglowing: 'zombies/zglowing.glb', // Glowing-Eyed Undead Survivor (community)
  zhungry: 'zombies/zhungry.glb', // Zombie Hungry Woman (community)
  zghoul: 'zombies/zghoul.glb', // ragged-gown ghoul (community)
  zbrute: 'zombies/zbrute.glb', // Brute Zombie (community): the brutes' body
};
/** Height per class (the Guardian stands a little taller, the Scout a touch leaner). */
const HEIGHT: Partial<Record<ModelKey, number>> = { guardian: 2.02, scout: 1.88, zombie: 1.92, rex: 1.5, sky: 1.6, boots: 1.48, anna: 1.78, mom: 1.8, dad: 1.9 };

export interface CharacterModel {
  scene: THREE.Object3D;
  /** Clips by name: idle / walk / run for everyone; the zombie adds shamble (walkers) and lumber (brutes). */
  clips: Record<string, THREE.AnimationClip>;
  /** Uniform scale that makes the model the block character's height. */
  scale: number;
  /** Offset that stands its feet on y = 0 (after scaling). */
  lift: number;
}

/** Where a model file is served: /models/ in the web app; the solo page passes its own URLs. */
function urlOf(file: string) {
  const g = globalThis as { __FF_MODEL_URLS?: Record<string, string>; __FF_MODEL_BASE?: string };
  return g.__FF_MODEL_URLS?.[file] ?? (g.__FF_MODEL_BASE ?? '/models/') + file;
}

/** Matches the block character (helmet top ≈ 1.9 before the shared avatar scale). */
const TARGET_HEIGHT = 1.9;

const ready = new Map<ModelKey, CharacterModel>();
const failed = new Set<ModelKey>();
const waiting = new Map<ModelKey, Set<(m: CharacterModel) => void>>();
let loader: GLTFLoader | null = null;

export const hasModel = (cls: ModelKey) => !!FILES[cls] && !failed.has(cls);

/** The model if it has loaded; otherwise starts loading it and calls `onReady` later (unless it fails). */
export function requestModel(cls: ModelKey, onReady: (m: CharacterModel) => void): CharacterModel | null {
  const file = FILES[cls];
  if (!file || failed.has(cls) || typeof window === 'undefined') return null;
  const got = ready.get(cls);
  if (got) return got;
  let set = waiting.get(cls);
  if (!set) {
    set = new Set();
    waiting.set(cls, set);
    loader ??= new GLTFLoader();
    loader.load(
      urlOf(file),
      (gltf) => {
        const scene = gltf.scene;
        scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(scene);
        const h = Math.max(0.01, box.max.y - box.min.y);
        const scale = (HEIGHT[cls] ?? TARGET_HEIGHT) / h;
        const clips: Record<string, THREE.AnimationClip> = {};
        for (const a of gltf.animations as THREE.AnimationClip[]) clips[a.name] = a;
        // layering for aiming while standing: the aim clip's upper body over a stance's legs
        if (clips.aimwalk) clips.aimUpper = splitClip(clips.aimwalk, 'aimUpper', false);
        for (const n of ['alert', 'idle', 'reload', 'lookaround']) if (clips[n]) clips[`${n}Lower`] = splitClip(clips[n], `${n}Lower`, true);
        // ability moves: the whole body while standing, the arms over the run while moving
        for (const n of ['ab1', 'ab2', 'twirl']) if (clips[n]) clips[`${n}Upper`] = splitClip(clips[n], `${n}Upper`, false);
        for (const n of ['gunrun', 'run', 'walk']) if (clips[n]) clips[`${n}Lower`] = splitClip(clips[n], `${n}Lower`, true);
        const m: CharacterModel = { scene, clips, scale, lift: -box.min.y * scale };
        ready.set(cls, m);
        for (const cb of waiting.get(cls) ?? []) cb(m);
        waiting.delete(cls);
      },
      undefined,
      (err) => {
        console.warn(`[FLAGFALL] ${cls} model unavailable, using the built-in character`, err);
        failed.add(cls);
        waiting.delete(cls);
      },
    );
  }
  set.add(onReady);
  return null;
}

/** Stop waiting for a model (the avatar went away first). */
export function cancelModel(cls: ModelKey, onReady: (m: CharacterModel) => void) {
  waiting.get(cls)?.delete(onReady);
}

/** Hips and legs; everything else (spine, head, arms) is the upper body. */
const LOWER = /^(Hips|LeftUpLeg|LeftLeg|LeftFoot|LeftToeBase|RightUpLeg|RightLeg|RightFoot|RightToeBase)\./;
function splitClip(c: THREE.AnimationClip, name: string, lower: boolean) {
  return new THREE.AnimationClip(name, c.duration, c.tracks.filter((t) => LOWER.test(t.name) === lower));
}

export interface ModelInstance {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  materials: THREE.MeshStandardMaterial[];
  rightHand: THREE.Object3D | null;
  head: THREE.Object3D | null;
  rim: { value: THREE.Color };
  rimStrength: { value: number };
}

/** A posable copy with its own materials (opacity / team glow per player; textures and meshes shared). */
export function instantiate(m: CharacterModel, teamHex: number, castShadows: boolean): ModelInstance {
  const root = new THREE.Group();
  const body = cloneSkinned(m.scene);
  body.scale.setScalar(m.scale);
  body.position.y = m.lift;
  root.add(body);
  const rim = { value: new THREE.Color(teamHex) };
  const rimStrength = { value: 0.9 };
  const materials: THREE.MeshStandardMaterial[] = [];
  const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  body.traverse((o) => {
    o.userData.sharedModel = true; // geometry + textures belong to the cache (see Avatar.dispose)
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadows;
    mesh.frustumCulled = false; // skinned bounds don't follow the animation
    const src = mesh.material as THREE.MeshStandardMaterial;
    let mat = copies.get(src);
    if (!mat) {
      mat = src.clone();
      mat.transparent = true;
      mat.side = THREE.FrontSide;
      // Team trim: a glowing rim light in the team colour around the silhouette
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uRim = rim;
        sh.uniforms.uRimK = rimStrength;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform float uRimK;')
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\n' +
              'float ffRim = 1.0 - abs(dot(normalize(vViewPosition), normal));\n' +
              'totalEmissiveRadiance += uRim * uRimK * pow(ffRim, 2.6);',
          );
      };
      mat.customProgramCacheKey = () => 'ff-rim';
      copies.set(src, mat);
      materials.push(mat);
    }
    mesh.material = mat;
  });
  const find = (name: string) => {
    let hit: THREE.Object3D | null = null;
    body.traverse((o) => {
      if (!hit && o.name === name) hit = o;
    });
    return hit as THREE.Object3D | null;
  };
  const mixer = new THREE.AnimationMixer(body);
  const actions: ModelInstance['actions'] = {};
  for (const [k, c] of Object.entries(m.clips)) {
    const a = mixer.clipAction(c);
    a.play();
    a.setEffectiveWeight(k === 'idle' ? 1 : 0);
    actions[k] = a;
  }
  return { root, mixer, actions, materials, rightHand: find('RightHand'), head: find('Head'), rim, rimStrength };
}

// ------------------------------------------------------------------------------------------- guns
// Laser guns (made with Meshy): each GLB is normalised to 1 unit long, grip at the origin, barrel along +Z,
// with its muzzle point in the root's extras. The block guns from buildGunModel stay as the fallback.
export interface GunModel {
  scene: THREE.Object3D;
  muzzle: THREE.Vector3;
}
const GUN_IDS = ['pulse', 'twin', 'lance', 'cryo', 'scatter', 'nova'];
const gunReady = new Map<string, GunModel>();
const gunFailed = new Set<string>();
const gunWaiting = new Map<string, Set<(m: GunModel) => void>>();
let gunsSettled: Promise<void> | null = null;

/** The gun model if loaded; otherwise starts loading it and calls `onReady` later (unless it fails). */
export function requestGun(id: string, onReady?: (m: GunModel) => void): GunModel | null {
  if (!GUN_IDS.includes(id) || gunFailed.has(id) || typeof window === 'undefined') return null;
  const got = gunReady.get(id);
  if (got) return got;
  let set = gunWaiting.get(id);
  if (!set) {
    set = new Set();
    gunWaiting.set(id, set);
    loader ??= new GLTFLoader();
    loader.load(
      urlOf(`guns/${id}.glb`),
      (gltf) => {
        const top = gltf.scene.children[0];
        const mz = (top?.userData?.muzzle as number[] | undefined) ?? [0, 0.1, 0.65];
        const m: GunModel = { scene: gltf.scene, muzzle: new THREE.Vector3(mz[0], mz[1], mz[2]) };
        gunReady.set(id, m);
        for (const cb of gunWaiting.get(id) ?? []) cb(m);
        gunWaiting.delete(id);
      },
      undefined,
      (err) => {
        console.warn(`[FLAGFALL] ${id} gun model unavailable, using the built-in gun`, err);
        gunFailed.add(id);
        gunWaiting.delete(id);
      },
    );
  }
  if (onReady) set.add(onReady);
  return null;
}

export function cancelGun(id: string, onReady: (m: GunModel) => void) {
  gunWaiting.get(id)?.delete(onReady);
}

/** Resolves once every gun has loaded or failed (for the picker's card renders). */
export function gunsReady(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  gunsSettled ??= Promise.all(
    GUN_IDS.map(
      (id) =>
        new Promise<void>((done) => {
          if (requestGun(id, () => done()) || gunFailed.has(id)) return done();
          // also settle on failure
          const poll = setInterval(() => {
            if (gunReady.has(id) || gunFailed.has(id)) {
              clearInterval(poll);
              done();
            }
          }, 250);
        }),
    ),
  ).then(() => undefined);
  return gunsSettled;
}

export const gunLoaded = (id: string) => gunReady.has(id);

/** A copy of the gun `length` units long (grip at the origin, barrel +Z). Own materials when `ownMaterials`. */
export function gunInstance(m: GunModel, length: number, ownMaterials: boolean): { group: THREE.Group; materials: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group();
  const body = m.scene.clone(true);
  body.scale.setScalar(length);
  group.add(body);
  const materials: THREE.MeshStandardMaterial[] = [];
  const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  body.traverse((o) => {
    o.userData.sharedModel = true;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !ownMaterials) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let mat = copies.get(src);
    if (!mat) {
      mat = src.clone();
      mat.transparent = true;
      copies.set(src, mat);
      materials.push(mat);
    }
    mesh.material = mat;
  });
  return { group, materials };
}

// ------------------------------------------------------------------------------------------ props
// Scenery props (Meshy): one mesh each, normalised here to stand on y = 0, centred, 1 unit tall, so a
// placement matrix's scale is simply the prop's height. Many copies draw as one InstancedMesh.
export interface PropModel {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Widest horizontal extent at height 1. */
  width: number;
}
const propCache = new Map<string, Promise<PropModel | null>>();

export function loadProp(name: string): Promise<PropModel | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  let p = propCache.get(name);
  if (!p) {
    loader ??= new GLTFLoader();
    const l = loader;
    p = new Promise((done) => {
      l.load(
        urlOf(`props/${name}.glb`),
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const geos: THREE.BufferGeometry[] = [];
          let material: THREE.Material | null = null;
          gltf.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            geos.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
            material ??= m.material as THREE.Material;
          });
          if (!geos.length || !material) return done(null);
          const geometry = geos[0]; // Meshy props are a single mesh
          geometry.computeBoundingBox();
          const b = geometry.boundingBox!;
          const h = Math.max(0.001, b.max.y - b.min.y);
          geometry.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
          geometry.scale(1 / h, 1 / h, 1 / h);
          geometry.computeBoundingSphere();
          done({ geometry, material, width: Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / h });
        },
        undefined,
        (err) => {
          console.warn(`[FLAGFALL] prop ${name} unavailable, keeping the simple scenery`, err);
          done(null);
        },
      );
    });
    propCache.set(name, p);
  }
  return p;
}
