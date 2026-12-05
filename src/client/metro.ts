// METRO CITY scenery: streets with markings and crosswalks, sidewalks, lawns, the fountain plaza,
// parking lots, the pond and basketball court, realistic buildings / trees / cars (Meshy models),
// a ring of city blocks beyond the fence, street lights, and live traffic that drives the streets
// (and stops for anyone standing in the road). Purely visual: collisions come from the MapDef.
import * as THREE from 'three';
import { loadProp, type PropModel } from './models';
import { tex } from './themes';
import { HALF_D, HALF_W } from '../game/constants';
import { METRO_BUILDINGS, METRO_FOUNTAIN, METRO_GAZEBOS, METRO_LOTS, METRO_PARKED, METRO_POND, METRO_ROADS, METRO_TREES } from '../game/maps/metro';
import type { GameView, Rect } from '../game/types';

type PhotoFn = (url: string, rx: number, ry: number) => THREE.Texture;

const ROAD_Y = 0.02;
const MARK_Y = 0.035;
const LANE_OFF = 1.75; // lane centre from the road's centre line

/** Lawns (park areas) and plaza paving, drawn over the sidewalk floor. */
const LAWNS: Rect[] = [
  // the park round the fountain plaza
  { x: -11.5, z: -8, hw: 6.5, hd: 8.5 },
  { x: 11.5, z: -8, hw: 6.5, hd: 8.5 },
  { x: -11, z: 6.5, hw: 7, hd: 3.5 },
  { x: 11, z: 6.5, hw: 7, hd: 3.5 },
  // block lawns
  { x: -33, z: -9, hw: 7, hd: 5 },
  { x: 33, z: -9, hw: 7, hd: 5 },
  { x: -32, z: 13, hw: 6, hd: 8 },
  { x: 32, z: 13, hw: 6, hd: 8 },
  { x: -12, z: 26.5, hw: 6.5, hd: 6.5 },
  { x: 22, z: 26.5, hw: 4.5, hd: 6.5 },
  { x: -55, z: 26, hw: 3, hd: 6 },
  { x: 55, z: 26, hw: 3, hd: 6 },
];
/** The basketball court (south-east lawn) and the playground (north-east, where the west has its gazebo). */
const COURT: Rect = { x: 32, z: 13, hw: 4.2, hd: 7 };

const rnd = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

interface Car {
  obj: THREE.Object3D;
  route: THREE.Vector3[];
  len: number[];
  total: number;
  d: number;
  v: number;
  vmax: number;
}

export class Metro {
  private group = new THREE.Group();
  private cars: Car[] = [];
  private spray?: THREE.Points;
  private sprayV?: Float32Array;
  private water: THREE.MeshStandardMaterial[] = [];
  private t = 0;
  private disposed = false;

  constructor(
    private scene: THREE.Scene,
    private photo: PhotoFn,
    private shadows: boolean,
  ) {
    scene.add(this.group);
    this.buildGround();
    this.buildMarkings();
    this.flushMarks();
    this.buildPlaza();
    this.buildCourt();
    this.buildPonds();
    this.buildBuildings();
    this.buildOuterCity();
    this.buildTrees();
    this.buildFeatures();
    this.buildParked();
    this.buildLights();
    this.buildTraffic();
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.group);
  }

  // ------------------------------------------------------------- ground

  /** Road paint is many small strips: collect them per material and draw each set as one instanced mesh. */
  private marks = new Map<THREE.Material, { r: Rect; y: number }[]>();
  private mark(r: Rect, mat: THREE.Material, y: number) {
    let l = this.marks.get(mat);
    if (!l) this.marks.set(mat, (l = []));
    l.push({ r, y });
  }
  private flushMarks() {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mx = new THREE.Matrix4();
    for (const [mat, list] of this.marks) {
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach(({ r, y }, i) => inst.setMatrixAt(i, mx.makeScale(r.hw * 2, 1, r.hd * 2).setPosition(r.x, y, r.z)));
      inst.receiveShadow = true;
      this.group.add(inst);
    }
    this.marks.clear();
  }

  private flat(r: Rect, mat: THREE.Material, y: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.hw * 2, r.hd * 2), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x, y, r.z);
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private surface(name: string, r: Rect, tile: number, y: number, color = 0xffffff, rough = 0.95) {
    const map = this.photo(tex(name), (r.hw * 2) / tile, (r.hd * 2) / tile);
    return this.flat(r, new THREE.MeshStandardMaterial({ map, color, roughness: rough, metalness: 0 }), y);
  }

  private buildGround() {
    for (const r of METRO_ROADS) this.surface('metro-asphalt', r, 6, ROAD_Y, 0xb8b8b8, 0.9);
    // curbs along every road edge (a thin concrete lip)
    const curb = new THREE.MeshStandardMaterial({ color: 0xbdb8ae, roughness: 0.9 });
    for (const r of METRO_ROADS) {
      const along = r.lanes === 'x';
      for (const s of [-1, 1]) {
        const g = new THREE.BoxGeometry(along ? r.hw * 2 : 0.25, 0.12, along ? 0.25 : r.hd * 2);
        const m = new THREE.Mesh(g, curb);
        m.position.set(along ? r.x : r.x + s * (r.hw + 0.12), 0.06, along ? r.z + s * (r.hd + 0.12) : r.z);
        m.receiveShadow = true;
        this.group.add(m);
      }
    }
    for (const l of LAWNS) this.surface('metro-grass', l, 4, 0.03, 0xd8e8c8);
    for (const lot of METRO_LOTS) {
      this.surface('metro-asphalt', lot, 6, ROAD_Y, 0x9a9a9a, 0.9);
      this.paintBays(lot);
    }
  }

  /** White parking-bay lines across a lot. */
  private bayPaint = new THREE.MeshBasicMaterial({ color: 0xf2f2ee, transparent: true, opacity: 0.85 });
  private paintBays(lot: Rect) {
    const white = this.bayPaint;
    const rows = lot.hd * 2 >= 10 ? [lot.z - lot.hd + 2.6, lot.z + lot.hd - 2.6] : [lot.z];
    for (const z of rows) {
      for (let x = lot.x - lot.hw + 0.4; x <= lot.x + lot.hw - 0.4; x += 2.8) this.mark({ x, z, hw: 0.06, hd: 2.4 }, white, MARK_Y);
    }
  }

  private buildMarkings() {
    const yellow = new THREE.MeshBasicMaterial({ color: 0xf2c230, transparent: true, opacity: 0.9 });
    const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f0, transparent: true, opacity: 0.92 });
    const inter = (x: number, z: number) =>
      METRO_ROADS.some((o) => Math.abs(x - o.x) <= o.hw + 0.01 && Math.abs(z - o.z) <= o.hd + 0.01 && o.lanes !== this.cur?.lanes);
    for (const r of METRO_ROADS) {
      this.cur = r;
      const along = r.lanes === 'x';
      const L = along ? r.hw : r.hd;
      const c0 = along ? r.x : r.z;
      // double yellow centre line, broken at intersections
      for (let a = -L + 0.5; a < L - 0.5; a += 1) {
        const x = along ? c0 + a : r.x;
        const z = along ? r.z : c0 + a;
        if (inter(x, z)) continue;
        for (const s of [-0.12, 0.12]) this.mark(along ? { x, z: z + s, hw: 0.5, hd: 0.05 } : { x: x + s, z, hw: 0.05, hd: 0.5 }, yellow, MARK_Y);
      }
      // crosswalks where a road enters an intersection
      for (const end of [-1, 1]) {
        const a = c0 + end * L;
        const probe = along ? inter(a + end * 1.5, r.z) : inter(r.x, a + end * 1.5);
        if (!probe) continue;
        const pos = a - end * 2.2;
        const span = along ? r.hd : r.hw;
        for (let w = -span + 0.5; w <= span - 0.5; w += 0.9) {
          this.mark(along ? { x: pos, z: r.z + w, hw: 1.3, hd: 0.25 } : { x: r.x + w, z: pos, hw: 0.25, hd: 1.3 }, white, MARK_Y);
        }
      }
    }
    this.cur = undefined;
  }
  private cur?: (typeof METRO_ROADS)[number];

  private buildPlaza() {
    // stone paving: a ring round the fountain and the four paths through the park
    const f = METRO_FOUNTAIN;
    const ring = new THREE.Mesh(
      new THREE.CircleGeometry(f.r + 3.5, 64),
      new THREE.MeshStandardMaterial({ map: this.photo(tex('metro-plaza'), 4, 4), roughness: 0.9 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(f.x, 0.04, f.z);
    ring.receiveShadow = true;
    this.group.add(ring);
    for (const r of [
      { x: 0, z: -12, hw: 2.2, hd: 5 },
      { x: 0, z: 7, hw: 2.2, hd: 4 },
      { x: -11.5, z: f.z, hw: 6.5, hd: 1.8 },
      { x: 11.5, z: f.z, hw: 6.5, hd: 1.8 },
    ])
      this.surface('metro-plaza', r, 3, 0.042);
  }

  private buildCourt() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 420;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2e6b52';
    g.fillRect(0, 0, 256, 420);
    g.fillStyle = '#b8443a';
    g.fillRect(14, 14, 228, 392);
    g.strokeStyle = '#f4f4f0';
    g.lineWidth = 4;
    g.strokeRect(14, 14, 228, 392);
    g.beginPath();
    g.moveTo(14, 210);
    g.lineTo(242, 210);
    g.stroke();
    g.beginPath();
    g.arc(128, 210, 34, 0, Math.PI * 2);
    g.stroke();
    for (const y of [14, 406]) {
      const dir = y < 100 ? 1 : -1;
      g.strokeRect(88, dir > 0 ? y : y - 90, 80, 90);
      g.beginPath();
      g.arc(128, y + dir * 90, 30, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(128, y + dir * 18, 96, dir > 0 ? 0.1 : Math.PI + 0.1, dir > 0 ? Math.PI - 0.1 : Math.PI * 2 - 0.1);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.flat(COURT, new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }), 0.045);
    // hoops at each end
    const pole = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, metalness: 0.6, roughness: 0.4 });
    const board = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 });
    const rim = new THREE.MeshStandardMaterial({ color: 0xff5a1a, metalness: 0.5, roughness: 0.4 });
    for (const s of [-1, 1]) {
      const z = COURT.z + s * (COURT.hd - 0.3);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 8), pole);
      p.position.set(COURT.x, 1.7, z + s * 0.4);
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.06), board);
      b.position.set(COURT.x, 3.3, z);
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 6, 20), rim);
      h.rotation.x = Math.PI / 2;
      h.position.set(COURT.x, 3.05, z - s * 0.3);
      this.group.add(p, b, h);
    }
  }

  private buildPonds() {
    for (const sx of [-1, 1]) {
      const p = { ...METRO_POND, x: METRO_POND.x * sx };
      const stone = new THREE.MeshStandardMaterial({ map: this.photo(tex('metro-concrete'), 3, 1), color: 0xd8d2c4, roughness: 0.9 });
      // rim
      for (const [x, z, w, d] of [
        [p.x, p.z - p.hd, p.hw * 2 + 0.6, 0.3],
        [p.x, p.z + p.hd, p.hw * 2 + 0.6, 0.3],
        [p.x - p.hw, p.z, 0.3, p.hd * 2],
        [p.x + p.hw, p.z, 0.3, p.hd * 2],
      ]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), stone);
        m.position.set(x, 0.25, z);
        m.castShadow = m.receiveShadow = true;
        this.group.add(m);
      }
      const water = new THREE.MeshStandardMaterial({ color: 0x3a8ab8, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.9 });
      this.water.push(water);
      this.flat({ x: p.x, z: p.z, hw: p.hw - 0.1, hd: p.hd - 0.1 }, water, 0.3);
    }
  }

  // ------------------------------------------------------------- models

  /** Place a Meshy model, stretched to a footprint (w × d) and height h, turned by `yaw`. */
  private place(pm: PropModel, x: number, z: number, w: number, d: number, h: number, yaw = 0, y = 0, cast = true) {
    const g = pm.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!;
    const sx = b.max.x - b.min.x || 1;
    const sz = b.max.z - b.min.z || 1;
    const turned = Math.abs(Math.sin(yaw)) > 0.7;
    const m = new THREE.Mesh(g, pm.material);
    m.scale.set((turned ? d : w) / sx, h / (b.max.y - b.min.y || 1), (turned ? w : d) / sz);
    m.rotation.y = yaw;
    m.position.set(x, y, z);
    m.castShadow = cast && this.shadows;
    m.receiveShadow = this.shadows;
    this.group.add(m);
    return m;
  }

  private load(name: string, fn: (pm: PropModel) => void) {
    void loadProp(name).then((pm) => {
      if (pm && !this.disposed) fn(pm);
    });
  }

  private buildBuildings() {
    // fallback boxes stand in until the models arrive
    const concrete = new THREE.MeshStandardMaterial({ map: this.photo(tex('metro-concrete'), 4, 6), color: 0xc8c4bc, roughness: 0.9 });
    for (const b of METRO_BUILDINGS) {
      const h = b.kind === 'office' ? 22 : b.kind === 'apartment' ? 19 : b.kind === 'shop' ? 7.6 : 6;
      const box = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, h, b.hd * 2), concrete);
      box.position.set(b.x, h / 2, b.z);
      box.castShadow = box.receiveShadow = this.shadows;
      this.group.add(box);
      const name = b.kind === 'cityhall' ? 'city-cityhall' : `city-${b.kind}`;
      // fronts face the street: west-side blocks look east… the models' fronts are +z, so turn them
      const yaw = b.kind === 'cityhall' ? 0 : b.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      this.load(name, (pm) => {
        box.visible = false;
        if (b.kind === 'cityhall') {
          // the hall itself, roof just under the helipad deck (the domes poke above)
          this.place(pm, b.x, b.z, b.hw * 2 + 0.4, b.hd * 2 + 0.4, 9.2, 0, -0.05);
        } else this.place(pm, b.x, b.z, b.hw * 2, b.hd * 2, h, yaw);
      });
    }
  }

  /** Blocks of buildings beyond the fence on every side, so the city goes on past the arena. */
  private buildOuterCity() {
    const r = rnd(7);
    const spots: { x: number; z: number; w: number; d: number; yaw: number }[] = [];
    const ringX = HALF_W + 9;
    const ringZ = HALF_D + 9;
    for (let x = -HALF_W - 6; x <= HALF_W + 6; x += 15) {
      spots.push({ x, z: -ringZ, w: 13, d: 11, yaw: 0 });
      spots.push({ x, z: ringZ, w: 13, d: 11, yaw: Math.PI });
    }
    for (let z = -HALF_D + 4; z <= HALF_D - 4; z += 15) {
      spots.push({ x: -ringX, z, w: 11, d: 13, yaw: Math.PI / 2 });
      spots.push({ x: ringX, z, w: 11, d: 13, yaw: -Math.PI / 2 });
    }
    const kinds = ['city-office', 'city-apartment', 'city-shop'];
    const heights = [26, 20, 9];
    const fallback = new THREE.MeshStandardMaterial({ color: 0x8a8a90, roughness: 0.9 });
    for (const s of spots) {
      const k = Math.floor(r() * 3);
      const h = heights[k] * (0.8 + r() * 0.5);
      const box = new THREE.Mesh(new THREE.BoxGeometry(s.w, h, s.d), fallback);
      box.position.set(s.x, h / 2, s.z);
      this.group.add(box);
      this.load(kinds[k], (pm) => {
        box.visible = false;
        const turned = Math.abs(Math.sin(s.yaw)) > 0.7;
        this.place(pm, s.x, s.z, turned ? s.d : s.w, turned ? s.w : s.d, h, s.yaw, 0, false);
      });
    }
    // the streets out there
    const outer = new THREE.MeshStandardMaterial({ map: this.photo(tex('metro-asphalt'), 60, 4), color: 0x9a9a9a, roughness: 0.9 });
    for (const z of [-HALF_D - 2.2, HALF_D + 2.2]) this.flat({ x: 0, z, hw: HALF_W + 20, hd: 2 }, outer, -0.4);
  }

  private buildTrees() {
    const spots = [...METRO_TREES];
    // extra street trees on the sidewalks (decor; outside the play lanes)
    for (let x = -60; x <= 60; x += 10) for (const z of [-HALF_D + 1.2, HALF_D - 1.2]) spots.push({ x, z, r: 0.5 });
    const r = rnd(3);
    const fallback = new THREE.MeshStandardMaterial({ color: 0x3f6a32, roughness: 0.9 });
    const balls: THREE.Mesh[] = [];
    for (const t of spots) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), fallback);
      m.position.set(t.x, 3.6, t.z);
      this.group.add(m);
      balls.push(m);
    }
    this.load('city-tree', (pm) => {
      const h = 7;
      const k = h; // model is 1 tall
      const inst = new THREE.InstancedMesh(pm.geometry, pm.material, spots.length);
      const q = new THREE.Quaternion();
      const mx = new THREE.Matrix4();
      spots.forEach((t, i) => {
        const s = k * (0.85 + r() * 0.35);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
        mx.compose(new THREE.Vector3(t.x, 0, t.z), q, new THREE.Vector3(s, s, s));
        inst.setMatrixAt(i, mx);
      });
      inst.castShadow = this.shadows;
      inst.receiveShadow = this.shadows;
      this.group.add(inst);
      for (const b of balls) b.visible = false;
    });
  }

  private buildFeatures() {
    const f = METRO_FOUNTAIN;
    // fountain: basin + water + a spray of droplets (the model replaces the basin when it loads)
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(f.r, f.r + 0.2, 0.8, 40), new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.8 }));
    basin.position.set(f.x, 0.4, f.z);
    this.group.add(basin);
    const water = new THREE.MeshStandardMaterial({ color: 0x4aa8d8, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.85 });
    this.water.push(water);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(f.r - 0.35, 40), water);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(f.x, 0.72, f.z);
    this.group.add(pool);
    this.load('city-fountain', (pm) => {
      basin.visible = false;
      this.place(pm, f.x, f.z, f.r * 2.05, f.r * 2.05, 3.4, 0, 0);
    });
    const N = 260;
    const pos = new Float32Array(N * 3);
    this.sprayV = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) this.sprayV[i * 4 + 3] = Math.random() * 1.6; // age
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.spray = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xdff4ff, size: 0.12, transparent: true, opacity: 0.8, depthWrite: false }));
    this.spray.frustumCulled = false;
    this.group.add(this.spray);

    // gazebo (west) and playground (east)
    for (const g of METRO_GAZEBOS) {
      const name = g.x < 0 ? 'city-gazebo' : 'city-playground';
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(g.r, g.r, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0xc8b8a0 }));
      stand.position.set(g.x, 1.3, g.z);
      this.group.add(stand);
      this.load(name, (pm) => {
        stand.visible = false;
        const s = g.x < 0 ? g.r * 2.4 : g.r * 3;
        this.place(pm, g.x, g.z, s, s, g.x < 0 ? 3.6 : 3, g.x < 0 ? 0 : Math.PI / 2);
      });
    }
    // the grand stair: step edges across the ramp up to City Hall
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x8a8478, roughness: 0.9 });
    const lowZ = -17;
    const highZ = -28.5;
    for (let k = 1; k < 24; k++) {
      const t = k / 24;
      const step = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.05, 0.12), stepMat);
      step.position.set(0, 6 * t + 0.16, lowZ + (highZ - lowZ) * t);
      step.rotation.x = Math.atan2(6, lowZ - highZ);
      this.group.add(step);
    }
    // helipad marking on the City Hall roof
    const hall = METRO_BUILDINGS.find((b) => b.kind === 'cityhall')!;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 256, 256);
    g.strokeStyle = '#f2c230';
    g.lineWidth = 14;
    g.beginPath();
    g.arc(128, 128, 104, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#f4f4f0';
    g.fillRect(84, 64, 22, 128);
    g.fillRect(150, 64, 22, 128);
    g.fillRect(84, 117, 88, 22);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(hall.x, 6.16, hall.z);
    pad.renderOrder = 6; // over the roof deck (which is drawn as see-through glass on other maps)
    this.group.add(pad);
  }

  private carModels: PropModel[] = [];
  private onCars: (() => void)[] = [];
  private withCars(fn: () => void) {
    if (this.carModels.length) fn();
    else this.onCars.push(fn);
  }

  /** A car mesh (length along +x in the model; we turn it so it runs along +z, its heading). */
  private carMesh(k: number): THREE.Object3D {
    const holder = new THREE.Group();
    const pm = this.carModels[k % this.carModels.length];
    const g = pm.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!;
    const len = 4.4;
    const s = len / (b.max.x - b.min.x || 1);
    const m = new THREE.Mesh(g, pm.material);
    m.scale.setScalar(s);
    m.rotation.y = -Math.PI / 2; // model +x -> +z
    m.castShadow = this.shadows;
    holder.add(m);
    return holder;
  }

  private buildParked() {
    let pending = 3;
    const got: (PropModel | null)[] = [];
    for (const n of ['city-sedan', 'city-taxi', 'city-suv']) {
      void loadProp(n).then((pm) => {
        if (pm) got.push(pm);
        if (--pending === 0 && !this.disposed) {
          this.carModels = got.filter((x): x is PropModel => !!x);
          if (this.carModels.length) for (const f of this.onCars.splice(0)) f();
        }
      });
    }
    // simple stand-ins until the models load
    const body = new THREE.MeshStandardMaterial({ color: 0x8a8e98, metalness: 0.5, roughness: 0.4 });
    const stand: THREE.Mesh[] = [];
    for (const p of METRO_PARKED) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.hw * 2 * 0.9, 1.3, p.hd * 2 * 0.9), body);
      m.position.set(p.x, 0.65, p.z);
      this.group.add(m);
      stand.push(m);
    }
    this.withCars(() => {
      METRO_PARKED.forEach((p, i) => {
        stand[i].visible = false;
        const c = this.carMesh(i * 7 + 1);
        c.position.set(p.x, 0, p.z);
        c.rotation.y = p.axis === 'z' ? (i % 2 ? 0 : Math.PI) : (i % 2 ? Math.PI / 2 : -Math.PI / 2);
        this.group.add(c);
      });
    });
  }

  private buildLights() {
    const r = rnd(11);
    const spots: { x: number; z: number; yaw: number }[] = [];
    for (const rd of METRO_ROADS) {
      const along = rd.lanes === 'x';
      const L = along ? rd.hw : rd.hd;
      for (let a = -L + 4; a <= L - 4; a += 14) {
        const side = spots.length % 2 ? 1 : -1;
        spots.push(
          along
            ? { x: rd.x + a, z: rd.z + side * (rd.hd + 0.7), yaw: side > 0 ? Math.PI : 0 }
            : { x: rd.x + side * (rd.hw + 0.7), z: rd.z + a, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2 },
        );
      }
    }
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.85 });
    const bulb = new THREE.SphereGeometry(0.16, 8, 6);
    for (const s of spots) {
      const g = new THREE.Mesh(bulb, glowMat);
      g.position.set(s.x - Math.sin(s.yaw) * 0.9, 5.1, s.z - Math.cos(s.yaw) * 0.9);
      this.group.add(g);
    }
    this.load('city-streetlamp', (pm) => {
      for (const s of spots) this.place(pm, s.x, s.z, 1.6, 0.5, 5.6, s.yaw + (r() > 2 ? 0 : 0), 0, false);
    });
  }

  // ------------------------------------------------------------- traffic

  /** A closed loop of road-centre corners -> a smooth lane path (drives on the right). */
  private lanePath(corners: [number, number][]): THREE.Vector3[] {
    const n = corners.length;
    const pts: THREE.Vector3[] = [];
    // offset each segment to its right-hand lane
    const seg = corners.map((c, i) => {
      const d = corners[(i + 1) % n];
      const dx = d[0] - c[0];
      const dz = d[1] - c[1];
      const l = Math.hypot(dx, dz) || 1;
      const ux = dx / l;
      const uz = dz / l;
      // right of travel (x right, z down): (-uz, ux)
      const ox = -uz * LANE_OFF;
      const oz = ux * LANE_OFF;
      return { a: { x: c[0] + ox, y: c[1] + oz }, b: { x: d[0] + ox, y: d[1] + oz }, u: { x: ux, y: uz } };
    });
    const R = 3.2;
    const add = (p: { x: number; y: number }, u: { x: number; y: number }, k: number) => ({ x: p.x + u.x * k, y: p.y + u.y * k });
    for (let i = 0; i < n; i++) {
      const s = seg[i];
      const nx = seg[(i + 1) % n];
      // straight part, trimmed for the rounded corners
      const a = add(s.a, s.u, R);
      const b = add(s.b, s.u, -R);
      pts.push(new THREE.Vector3(a.x, 0, a.y), new THREE.Vector3(b.x, 0, b.y));
      // corner: a quadratic curve from the end of this segment to the start of the next
      const corner = { x: (s.b.x + nx.a.x) / 2, y: (s.b.y + nx.a.y) / 2 };
      const p0 = b;
      const p2 = add(nx.a, nx.u, R);
      for (let k = 1; k < 6; k++) {
        const t = k / 6;
        const x = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * corner.x + t * t * p2.x;
        const z = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * corner.y + t * t * p2.y;
        pts.push(new THREE.Vector3(x, 0, z));
      }
    }
    return pts;
  }

  private buildTraffic() {
    const loops: [number, number][][] = [
      // the big loop: outer streets, round the park, both avenues
      [
        [-62, -36],
        [-22, -36],
        [-22, 14],
        [22, 14],
        [22, -36],
        [62, -36],
        [62, 37.5],
        [-62, 37.5],
      ],
      // the cross street and its blocks, each side (one clockwise, one the other way)
      [
        [-62, 0],
        [-62, -36],
        [-22, -36],
        [-22, 0],
      ],
      [
        [62, 0],
        [62, 37.5],
        [0, 37.5],
        [0, 14],
        [22, 14],
        [22, 0],
      ],
      [
        [-62, 37.5],
        [-62, 0],
        [-22, 0],
        [-22, 14],
        [0, 14],
        [0, 37.5],
      ],
      [
        [62, -36],
        [62, 0],
        [22, 0],
        [22, -36],
      ],
    ];
    const perLoop = [6, 2, 3, 3, 2];
    const r = rnd(5);
    this.withCars(() => {
      loops.forEach((corners, li) => {
        const route = this.lanePath(corners);
        const len: number[] = [0];
        for (let i = 1; i <= route.length; i++) len.push(len[i - 1] + route[i - 1].distanceTo(route[i % route.length]));
        const total = len[len.length - 1];
        for (let k = 0; k < perLoop[li]; k++) {
          const obj = this.carMesh(li * 5 + k);
          // headlights / tail lights for the evening
          const head = new THREE.MeshBasicMaterial({ color: 0xfff2d0 });
          const tail = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
          for (const s of [-0.65, 0.65]) {
            const h = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), head);
            h.position.set(s, 0.72, 2.2);
            const t = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), tail);
            t.position.set(s, 0.8, -2.2);
            obj.add(h, t);
          }
          this.group.add(obj);
          const vmax = 7 + r() * 3;
          this.cars.push({ obj, route, len, total, d: (total * k) / perLoop[li] + r() * 4, v: vmax, vmax });
        }
      });
    });
  }

  private at(c: Car, d: number, out: THREE.Vector3, dir: THREE.Vector3) {
    d = ((d % c.total) + c.total) % c.total;
    let lo = 0;
    let hi = c.len.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c.len[mid] <= d) lo = mid;
      else hi = mid;
    }
    const a = c.route[lo];
    const b = c.route[(lo + 1) % c.route.length];
    const seg = c.len[lo + 1] - c.len[lo] || 1;
    out.lerpVectors(a, b, (d - c.len[lo]) / seg);
    dir.subVectors(b, a).normalize();
  }

  update(dt: number, view: GameView) {
    this.t += dt;
    // water shimmer
    for (const w of this.water) w.opacity = 0.84 + Math.sin(this.t * 2) * 0.04;
    // fountain spray: droplets thrown up from the centre, falling back into the pool
    if (this.spray && this.sprayV) {
      const pos = this.spray.geometry.attributes.position as THREE.BufferAttribute;
      const f = METRO_FOUNTAIN;
      const v = this.sprayV;
      for (let i = 0; i < pos.count; i++) {
        let age = v[i * 4 + 3] + dt;
        if (age > 1.6) {
          age = 0;
          const a = Math.random() * Math.PI * 2;
          const sp = 0.6 + Math.random() * 1.4;
          v[i * 4] = Math.cos(a) * sp;
          v[i * 4 + 1] = 6 + Math.random() * 1.5;
          v[i * 4 + 2] = Math.sin(a) * sp;
        }
        v[i * 4 + 3] = age;
        pos.setXYZ(i, f.x + v[i * 4] * age, 3.2 + v[i * 4 + 1] * age - 4.9 * age * age, f.z + v[i * 4 + 2] * age);
      }
      pos.needsUpdate = true;
    }
    // traffic: keep a gap to the car ahead on the same loop; stop for anyone in the road
    const p = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const people = view.players.filter((o) => o.alive && !o.hidden && o.level === 0 && !o.airborne);
    for (const c of this.cars) {
      let want = c.vmax;
      for (const o of this.cars) {
        if (o === c || o.route !== c.route) continue;
        const gap = (((o.d - c.d) % c.total) + c.total) % c.total;
        if (gap < 9) want = Math.min(want, Math.max(0, (gap - 6) * 2));
      }
      this.at(c, c.d, p, dir);
      for (const o of people) {
        const dx = o.x - p.x;
        const dz = o.z - p.z;
        const ahead = dx * dir.x + dz * dir.z;
        const side = Math.abs(dx * dir.z - dz * dir.x);
        if (ahead > -1.5 && ahead < 9 && side < 1.9) want = Math.min(want, Math.max(0, (ahead - 3) * 1.5));
      }
      c.v += Math.max(-14 * dt, Math.min(5 * dt, want - c.v));
      c.d += c.v * dt;
      this.at(c, c.d, p, dir);
      c.obj.position.set(p.x, ROAD_Y, p.z);
      const yaw = Math.atan2(dir.x, dir.z);
      let dy = yaw - c.obj.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      c.obj.rotation.y += dy * Math.min(1, dt * 10);
    }
  }
}
