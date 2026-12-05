// Visual themes, one per map style. The renderer reads these instead of hard-coded colours;
// the NEON theme reproduces the original look exactly.
import type { ThemeId } from '../game/maps/types';

/** Photo texture files live in public/textures (the solo page maps them to its uploaded copies). */
export const tex = (name: string) => {
  const file = `textures/${name}.webp`;
  const g = globalThis as { __FF_MODEL_URLS?: Record<string, string>; __FF_MODEL_BASE?: string };
  return g.__FF_MODEL_URLS?.[file] ?? (g.__FF_MODEL_BASE ? g.__FF_MODEL_BASE.replace(/models\/$/, '') : '/') + file;
};

export type Skyline = 'city' | 'peaks' | 'dunes' | 'volcanoes' | 'canopy' | 'clouds';
export type FloorStyle = 'hex' | 'snow' | 'sand' | 'basalt' | 'moss' | 'grass';
export type WallStyle = 'panel' | 'ice' | 'sandstone' | 'basalt' | 'mossy' | 'castle';
export type TowerStyle = 'coolant' | 'boulder' | 'column' | 'spire' | 'tree' | 'pine';
export type Weather = 'none' | 'snow' | 'dust' | 'ash' | 'fireflies' | 'wisps';

export interface Theme {
  id: ThemeId;
  background: number;
  fog: { color: number; near: number; far: number };
  hemi: { sky: number; ground: number; intensity: number };
  sun: { color: number; intensity: number; pos: [number, number, number] };
  rim: { color: number; intensity: number };
  exposure: number;
  /** Sky gradient stops, top (0) to bottom (1). */
  sky: [number, string][];
  stars: number; // how many
  skyline: Skyline;
  /** Distant scenery colour(s). */
  horizon: number[];
  /** Ground under the arena / beyond the fence. */
  surround: { color: number; line?: string };
  floor: { style: FloorStyle; stops: string[]; tint: string; seam: string; lane: string };
  /** Team energy veins on the floor (0 = off). */
  veins: number;
  wall: { style: WallStyle; color: number; hi: string; lo: string; seam: string; edge: number; edgeOpacity: number; trim: number | null };
  /** Photo textures (seamless tiles) for a realistic floor and walls, metres per tile; painted look when absent. */
  photo?: { ground: string; groundTile: number; wall: string; wallTile: number; glow?: number };
  /** Realistic 3D scenery props (public/models/props/<name>.glb) replacing the simple shapes, when present. */
  props?: boolean;
  /** Raised arena rim. */
  rimSlab: { color: number; strip: number };
  fence: string; // rgba prefix like 'rgba(110,243,255,'
  deck: { color: number; emissive: number; emissiveIntensity: number; opacity: number; edge: number; topEdge: number; rail: number; roughness: number };
  ramp: { color: number; emissive: number };
  pillar: { color: number; emissive: number; ring: number };
  boost: string;
  tower: TowerStyle;
  towerColor: number;
  towerGlow: number;
  pad: number;
  gate: { beam: number; post: number };
  warp: { rim: number; swirl: string };
  weather: Weather;
  /** Particle tint for ambient bursts (pads, towers). */
  dust: number;
}

export const THEMES: Record<ThemeId, Theme> = {
  metro: {
    // golden-hour downtown: warm low sun, lit windows, soft haze
    id: 'metro',
    background: 0x9ab0c8,
    fog: { color: 0xc8b8a8, near: 70, far: 240 },
    hemi: { sky: 0xd8e4f4, ground: 0x5a5048, intensity: 1.35 },
    sun: { color: 0xffd2a0, intensity: 2.6, pos: [-26, 30, -18] },
    rim: { color: 0x9ec4ff, intensity: 0.7 },
    exposure: 1.05,
    sky: [
      [0, '#3c5a8c'],
      [0.32, '#7a96c0'],
      [0.46, '#e8b890'],
      [0.5, '#ffd8a8'],
      [0.53, '#c8a890'],
      [1, '#6a6460'],
    ],
    stars: 0,
    skyline: 'city',
    horizon: [0x5a6478, 0x6a7088, 0x4a5266],
    surround: { color: 0x5a5a5e },
    floor: { style: 'sand', stops: ['#8a8a8a', '#959595', '#9a9a98', '#959595', '#8a8a8a'], tint: 'rgba(0,0,0,0.06)', seam: 'rgba(0,0,0,0.18)', lane: 'rgba(255,255,255,0.15)' },
    veins: 0,
    wall: { style: 'sandstone', color: 0x9a9a98, hi: '#aaaaaa', lo: '#8a8a8a', seam: '#5a5a5a', edge: 0x5a5a5a, edgeOpacity: 0.25, trim: null },
    rimSlab: { color: 0x7a7a7a, strip: 0xffd090 },
    fence: 'rgba(255,220,170,',
    deck: { color: 0x8a8e96, emissive: 0x1a1c22, emissiveIntensity: 0.1, opacity: 1, edge: 0x5a5e66, topEdge: 0x6a6e76, rail: 0xd8dde6, roughness: 0.8 },
    ramp: { color: 0xc8c2b6, emissive: 0x1a1810 },
    pillar: { color: 0x9a9a98, emissive: 0x111111, ring: 0x5a5a5a },
    boost: 'rgba(255,240,170,0.9)',
    tower: 'tree',
    towerColor: 0x4a7a3a,
    towerGlow: 0xffd090,
    pad: 0x4cc9f0,
    gate: { beam: 0xffcf6a, post: 0x5a5a5a },
    warp: { rim: 0x8ec5ff, swirl: 'rgba(160,210,255,0.9)' },
    weather: 'none',
    dust: 0xe0d8c8,
    photo: { ground: tex('metro-sidewalk'), groundTile: 3, wall: tex('metro-concrete'), wallTile: 2.4 },
  },
  neon: {
    id: 'neon',
    background: 0x060a1c,
    fog: { color: 0x0a1030, near: 45, far: 170 },
    hemi: { sky: 0xa8c8ff, ground: 0x2a1038, intensity: 1.3 },
    sun: { color: 0xfff2e0, intensity: 2.0, pos: [14, 30, 10] },
    rim: { color: 0x8ec5ff, intensity: 0.9 },
    exposure: 1.1,
    sky: [
      [0, '#01020a'],
      [0.32, '#071038'],
      [0.47, '#2a1450'],
      [0.5, '#7a2d6e'],
      [0.53, '#1a0f2e'],
      [1, '#03040c'],
    ],
    stars: 1400,
    skyline: 'city',
    horizon: [0x10163a],
    surround: { color: 0x02040c, line: 'rgba(110,243,255,0.35)' },
    floor: { style: 'hex', stops: ['#2c0d22', '#1a1030', '#11142e', '#0e1838', '#0a1d40'], tint: 'rgba(120,170,255,0.09)', seam: 'rgba(0,0,0,0.45)', lane: 'rgba(255,255,255,0.12)' },
    veins: 0.18,
    wall: { style: 'panel', color: 0x1c2450, hi: '#242e66', lo: '#1d2552', seam: '#6ef3ff', edge: 0x6ef3ff, edgeOpacity: 0.85, trim: 0x6ef3ff },
    rimSlab: { color: 0x10142e, strip: 0x6ef3ff },
    fence: 'rgba(110,243,255,',
    deck: { color: 0x7fd8ff, emissive: 0x1a6aa0, emissiveIntensity: 0.6, opacity: 0.32, edge: 0x6ef3ff, topEdge: 0xffd36e, rail: 0xbaf8ff, roughness: 0.15 },
    ramp: { color: 0x1c2450, emissive: 0x0b1240 },
    pillar: { color: 0x26305e, emissive: 0x2a3a90, ring: 0x6ef3ff },
    boost: 'rgba(255,230,120,0.95)',
    tower: 'coolant',
    towerColor: 0x232b5c,
    towerGlow: 0x6ef3ff,
    pad: 0xc6ff4f,
    gate: { beam: 0xff3355, post: 0xff2244 },
    warp: { rim: 0xb388ff, swirl: 'rgba(200,150,255,0.9)' },
    weather: 'none',
    dust: 0xbfefff,
    photo: { ground: tex('neon-ground'), groundTile: 3, wall: tex('neon-wall'), wallTile: 2.4, glow: 0.9 },
    props: true,
  },
  glacier: {
    id: 'glacier',
    background: 0x9fc4e8,
    fog: { color: 0xc8dcf0, near: 40, far: 150 },
    hemi: { sky: 0xe6f2ff, ground: 0x6a86a8, intensity: 1.6 },
    sun: { color: 0xfff6ea, intensity: 2.4, pos: [20, 26, -12] },
    rim: { color: 0xbfe2ff, intensity: 0.8 },
    exposure: 1.0,
    sky: [
      [0, '#3a6ea8'],
      [0.35, '#7fa8d8'],
      [0.48, '#cfe2f4'],
      [0.52, '#e8f2fb'],
      [1, '#dfe9f2'],
    ],
    stars: 0,
    skyline: 'peaks',
    horizon: [0xdbe7f3, 0xa9c0da, 0x8aa4c4],
    surround: { color: 0xe4eef7 },
    floor: { style: 'snow', stops: ['#c9d9ea', '#dce8f3', '#e8f1f8', '#dce8f3', '#c9d9ea'], tint: 'rgba(120,160,210,0.18)', seam: 'rgba(80,120,170,0.12)', lane: 'rgba(80,130,190,0.18)' },
    veins: 0.1,
    wall: { style: 'ice', color: 0xa8d4f2, hi: '#cfeaff', lo: '#8fc0e6', seam: '#e9f7ff', edge: 0xe9f7ff, edgeOpacity: 0.6, trim: null },
    rimSlab: { color: 0xb8cfe6, strip: 0xe9f7ff },
    fence: 'rgba(200,235,255,',
    deck: { color: 0xbfe8ff, emissive: 0x5aa8e0, emissiveIntensity: 0.35, opacity: 0.55, edge: 0xe9f7ff, topEdge: 0xffffff, rail: 0xe9f7ff, roughness: 0.08 },
    ramp: { color: 0x9cc8ea, emissive: 0x3a78b0 },
    pillar: { color: 0x9cc8ea, emissive: 0x3a78b0, ring: 0xe9f7ff },
    boost: 'rgba(120,200,255,0.95)',
    tower: 'boulder',
    towerColor: 0xa8d4f2,
    towerGlow: 0xd8f0ff,
    pad: 0x5ad8ff,
    gate: { beam: 0x9fe8ff, post: 0x5ab4ff },
    warp: { rim: 0x8fd8ff, swirl: 'rgba(170,230,255,0.9)' },
    weather: 'snow',
    dust: 0xffffff,
    photo: { ground: tex('glacier-ground'), groundTile: 4.5, wall: tex('glacier-wall'), wallTile: 2.4 },
    props: true,
  },
  desert: {
    id: 'desert',
    background: 0xe8a66a,
    fog: { color: 0xe9b47e, near: 45, far: 170 },
    hemi: { sky: 0xffe2b8, ground: 0x9a6a3a, intensity: 1.5 },
    sun: { color: 0xffd9a0, intensity: 2.6, pos: [-24, 20, 14] },
    rim: { color: 0xff9a5a, intensity: 0.8 },
    exposure: 1.0,
    sky: [
      [0, '#4a6ab0'],
      [0.32, '#a08ac0'],
      [0.46, '#f0a870'],
      [0.5, '#ffd090'],
      [0.53, '#e8a06a'],
      [1, '#c88a5a'],
    ],
    stars: 0,
    skyline: 'dunes',
    horizon: [0xe0a868, 0xc88a52, 0xb47844],
    surround: { color: 0xd8a466 },
    floor: { style: 'sand', stops: ['#c8925a', '#d8a66a', '#e2b478', '#d8a66a', '#c8925a'], tint: 'rgba(120,70,30,0.12)', seam: 'rgba(110,70,30,0.22)', lane: 'rgba(255,240,210,0.2)' },
    veins: 0.08,
    wall: { style: 'sandstone', color: 0xc89a62, hi: '#d8ac72', lo: '#b88a54', seam: '#8a6034', edge: 0x8a6034, edgeOpacity: 0.35, trim: null },
    rimSlab: { color: 0xb88a54, strip: 0xffd090 },
    fence: 'rgba(255,210,150,',
    deck: { color: 0xd8b07a, emissive: 0x6a4420, emissiveIntensity: 0.15, opacity: 0.68, edge: 0x8a6034, topEdge: 0xffd36e, rail: 0xf0d0a0, roughness: 0.85 },
    ramp: { color: 0xc89a62, emissive: 0x3a2410 },
    pillar: { color: 0xd2a66c, emissive: 0x3a2410, ring: 0x8a6034 },
    boost: 'rgba(255,240,170,0.9)',
    tower: 'column',
    towerColor: 0xd2a66c,
    towerGlow: 0xffd090,
    pad: 0xffc23a,
    gate: { beam: 0xffcf6a, post: 0xc87a2a },
    warp: { rim: 0xffd36e, swirl: 'rgba(255,220,140,0.9)' },
    weather: 'dust',
    dust: 0xf0c890,
    photo: { ground: tex('desert-ground'), groundTile: 4, wall: tex('desert-wall'), wallTile: 2.4 },
    props: true,
  },
  volcano: {
    id: 'volcano',
    background: 0x1a0806,
    fog: { color: 0x2a0e08, near: 35, far: 140 },
    hemi: { sky: 0xff9a6a, ground: 0x1a0606, intensity: 1.0 },
    sun: { color: 0xffb27a, intensity: 1.8, pos: [10, 28, 18] },
    rim: { color: 0xff5a2a, intensity: 1.2 },
    exposure: 1.15,
    sky: [
      [0, '#0a0204'],
      [0.3, '#2a0a08'],
      [0.46, '#6a1a0e'],
      [0.5, '#c0441a'],
      [0.54, '#3a0e08'],
      [1, '#100404'],
    ],
    stars: 200,
    skyline: 'volcanoes',
    horizon: [0x1a0a08, 0x2a100a],
    surround: { color: 0x120606 },
    floor: { style: 'basalt', stops: ['#2a1210', '#1e0e0c', '#1a0c0a', '#1e0e0c', '#2a1210'], tint: 'rgba(255,90,30,0.07)', seam: 'rgba(0,0,0,0.55)', lane: 'rgba(255,140,80,0.14)' },
    veins: 0.14,
    wall: { style: 'basalt', color: 0x2a1a18, hi: '#3a2420', lo: '#22140f', seam: '#ff5a1a', edge: 0xff6a2a, edgeOpacity: 0.35, trim: 0xff5a1a },
    rimSlab: { color: 0x1a0c0a, strip: 0xff5a1a },
    fence: 'rgba(255,110,40,',
    deck: { color: 0x3a2622, emissive: 0x4a1408, emissiveIntensity: 0.4, opacity: 0.7, edge: 0xff6a2a, topEdge: 0xffd36e, rail: 0xff9a6a, roughness: 0.8 },
    ramp: { color: 0x2a1a18, emissive: 0x2a0a04 },
    pillar: { color: 0x2a1a18, emissive: 0x3a0a04, ring: 0xff5a1a },
    boost: 'rgba(255,170,90,0.95)',
    tower: 'spire',
    towerColor: 0x241614,
    towerGlow: 0xff5a1a,
    pad: 0xffa23a,
    gate: { beam: 0xff6a1a, post: 0xff3a0a },
    warp: { rim: 0xff8a3a, swirl: 'rgba(255,150,80,0.9)' },
    weather: 'ash',
    dust: 0xff8a3a,
    photo: { ground: tex('volcano-ground'), groundTile: 3.5, wall: tex('volcano-wall'), wallTile: 2.2, glow: 0.7 },
    props: true,
  },
  jungle: {
    id: 'jungle',
    background: 0x6a9a7a,
    fog: { color: 0x5a8a6a, near: 25, far: 110 },
    hemi: { sky: 0xd8f0c8, ground: 0x2a4020, intensity: 1.4 },
    sun: { color: 0xfff0c8, intensity: 2.0, pos: [12, 30, -18] },
    rim: { color: 0xb8f0a0, intensity: 0.7 },
    exposure: 1.05,
    sky: [
      [0, '#3a7a9a'],
      [0.35, '#7ab0a8'],
      [0.48, '#b8d8b0'],
      [0.52, '#a0c898'],
      [1, '#4a7050'],
    ],
    stars: 0,
    skyline: 'canopy',
    horizon: [0x2a5a30, 0x3a6a38, 0x4a7a40],
    surround: { color: 0x2a4a24 },
    floor: { style: 'moss', stops: ['#4a5a34', '#566a3c', '#5e7242', '#566a3c', '#4a5a34'], tint: 'rgba(30,60,20,0.18)', seam: 'rgba(20,30,10,0.3)', lane: 'rgba(230,240,190,0.14)' },
    veins: 0.1,
    wall: { style: 'mossy', color: 0x7a7a62, hi: '#8a8a6e', lo: '#6a6a54', seam: '#3a5a24', edge: 0x3a5a24, edgeOpacity: 0.3, trim: null },
    rimSlab: { color: 0x5a5a46, strip: 0x9ad870 },
    fence: 'rgba(170,240,140,',
    deck: { color: 0x8a8a70, emissive: 0x1a2a10, emissiveIntensity: 0.2, opacity: 0.68, edge: 0x3a5a24, topEdge: 0xffd36e, rail: 0xb8a878, roughness: 0.9 },
    ramp: { color: 0x7a7a62, emissive: 0x1a2010 },
    pillar: { color: 0x8a8a70, emissive: 0x1a2010, ring: 0x5a8a34 },
    boost: 'rgba(230,255,150,0.9)',
    tower: 'tree',
    towerColor: 0x5a3a22,
    towerGlow: 0x7ad050,
    pad: 0x8aff5a,
    gate: { beam: 0x5ad03a, post: 0x3a7a24 },
    warp: { rim: 0x7affc8, swirl: 'rgba(150,255,200,0.9)' },
    weather: 'fireflies',
    dust: 0xd8ff8a,
    photo: { ground: tex('jungle-ground'), groundTile: 3.2, wall: tex('jungle-wall'), wallTile: 2.4 },
    props: true,
  },
  sky: {
    id: 'sky',
    background: 0xe8b4b0,
    fog: { color: 0xf0c4bc, near: 90, far: 340 },
    hemi: { sky: 0xffe6d8, ground: 0x4a5a8a, intensity: 1.5 },
    sun: { color: 0xffd2a0, intensity: 2.5, pos: [-26, 22, 12] },
    rim: { color: 0xa8b8ff, intensity: 0.9 },
    exposure: 1.05,
    sky: [
      [0, '#3a4c9a'],
      [0.3, '#7a7ac8'],
      [0.44, '#e898b8'],
      [0.5, '#ffc08a'],
      [0.53, '#f4c4c0'],
      [1, '#c8c8e8'],
    ],
    stars: 0,
    skyline: 'clouds',
    horizon: [0xf6e2e4, 0xf0ccd4, 0xe4bccc],
    surround: { color: 0xe8e2f2 },
    floor: { style: 'grass', stops: ['#5a7a44', '#68884c', '#6e8e50', '#68884c', '#5a7a44'], tint: 'rgba(30,50,20,0.15)', seam: 'rgba(20,30,10,0.3)', lane: 'rgba(255,220,140,0.2)' },
    veins: 0,
    wall: { style: 'castle', color: 0x7a7e8e, hi: '#8a8e9e', lo: '#6a6e7e', seam: '#4a4e5e', edge: 0x4a4e5e, edgeOpacity: 0.35, trim: null },
    rimSlab: { color: 0x5a5a66, strip: 0xffb347 },
    fence: 'rgba(255,200,150,',
    deck: { color: 0x9cc4ff, emissive: 0x3a5ad0, emissiveIntensity: 0.55, opacity: 0.55, edge: 0x7fd8ff, topEdge: 0xffd36e, rail: 0xc8e8ff, roughness: 0.2 },
    ramp: { color: 0x6a6e7e, emissive: 0x1a1e3a },
    pillar: { color: 0x7a7e8e, emissive: 0x1a1e3a, ring: 0x7fd8ff },
    boost: 'rgba(255,190,80,0.95)',
    tower: 'pine',
    towerColor: 0x4a3426,
    towerGlow: 0xffd090,
    pad: 0xffb020,
    gate: { beam: 0xeaf6ff, post: 0x8aa0c8 },
    warp: { rim: 0xb388ff, swirl: 'rgba(200,150,255,0.9)' },
    weather: 'wisps',
    dust: 0xffffff,
    photo: { ground: tex('sky-ground'), groundTile: 3.5, wall: tex('sky-wall'), wallTile: 2.4 },
    props: true,
  },
};
