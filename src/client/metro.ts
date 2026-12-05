// METRO CITY scenery: streets with markings and crosswalks, sidewalks, lawns, the fountain plaza,
// parking lots, the pond and basketball court, realistic buildings / trees / cars (Meshy models),
// a ring of city blocks beyond the fence, street lights, and live traffic that drives the streets
// (and stops for anyone standing in the road). Purely visual: collisions come from the MapDef.
import * as THREE from 'three';
import { loadProp, type PropModel } from './models';
import { tex } from './themes';
import { HALF_D, HALF_W, MAP_DEF } from '../game/constants';
import { carPose, routesOf } from '../game/traffic';
import { METRO_BUILDINGS, METRO_HALL, METRO_HALL_COLUMNS, METRO_HALL_WALLS, METRO_FOUNTAIN, METRO_GAZEBOS, METRO_LAWNS, METRO_LOTS, METRO_OUTER, METRO_PARKED, METRO_POND, METRO_ROADS, METRO_TREES } from '../game/maps/metro';
import type { GameView, Rect } from '../game/types';

type PhotoFn = (url: string, rx: number, ry: number) => THREE.Texture;

const ROAD_Y = 0.02;
const MARK_Y = 0.035;

/** The basketball court (south-east lawn) and the playground (north-east, where the west has its gazebo). */
const COURT: Rect = { x: 32, z: 13, hw: 4.2, hd: 7 };

const rnd = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

interface Car {
  obj: THREE.Object3D;
  r: number;
  d: number;
  yaw: number;
  first: boolean;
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
    for (const l of METRO_LAWNS) this.surface('metro-grass', l, 4, 0.03, 0xd8e8c8);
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
      const h = b.kind === 'office' ? 22 : b.kind === 'apartment' ? 19 : 7.6;
      const box = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, h, b.hd * 2), concrete);
      box.position.set(b.x, h / 2, b.z);
      box.castShadow = box.receiveShadow = this.shadows;
      this.group.add(box);
      // fronts face the street: west-side blocks look east… the models' fronts are +z, so turn them
      const yaw = b.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      this.load(`city-${b.kind}`, (pm) => {
        box.visible = false;
        this.place(pm, b.x, b.z, b.hw * 2, b.hd * 2, h, yaw);
      });
    }
    this.buildHall();
  }

  /** City Hall, built to walk into: stone walls with tall windows and doorways, a marble lobby
   *  lit from the ceiling, two columns, and a columned portico with a pediment and front steps. */
  private buildHall() {
    const H = METRO_HALL;
    const WALL_H = 6;
    // one window bay of stone facade (repeats along each wall)
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#d6cfbf';
    g.fillRect(0, 0, 128, 256);
    g.strokeStyle = 'rgba(90,80,64,0.25)';
    g.lineWidth = 1;
    for (let y = 0; y < 256; y += 16) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(128, y);
      g.stroke();
      for (let x = (y / 16) % 2 ? 0 : 32; x < 128; x += 64) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + 16);
        g.stroke();
      }
    }
    g.fillStyle = '#bfb6a2'; // cornice and string course
    g.fillRect(0, 0, 128, 14);
    g.fillRect(0, 124, 128, 8);
    g.fillRect(0, 236, 128, 20);
    const win = (x: number, y: number, w: number, h: number, arch: boolean) => {
      g.fillStyle = '#9c927e';
      g.fillRect(x - 4, y - 4, w + 8, h + 8);
      const gr = g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, '#3a4c66');
      gr.addColorStop(1, '#ffd9a0'); // warm light inside
      g.fillStyle = gr;
      g.beginPath();
      if (arch) {
        g.moveTo(x, y + h);
        g.lineTo(x, y + w / 2);
        g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
        g.lineTo(x + w, y + h);
      } else g.rect(x, y, w, h);
      g.fill();
      g.strokeStyle = '#e8e2d4';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + w / 2, y + 4);
      g.lineTo(x + w / 2, y + h);
      g.moveTo(x, y + h * 0.55);
      g.lineTo(x + w, y + h * 0.55);
      g.stroke();
    };
    win(40, 26, 48, 88, true);
    win(40, 146, 48, 78, false);
    const bay = new THREE.CanvasTexture(c);
    bay.colorSpace = THREE.SRGBColorSpace;
    bay.wrapS = THREE.RepeatWrapping;
    const plaster = new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.9 });
    const stoneTop = new THREE.MeshStandardMaterial({ color: 0xbfb6a2, roughness: 0.9 });
    const facade = (len: number) => {
      const t = bay.clone();
      t.repeat.set(Math.max(1, Math.round(len / 3.2)), 1);
      t.needsUpdate = true;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
    };
    for (const w of METRO_HALL_WALLS) {
      const alongX = w.hw > w.hd;
      const len = (alongX ? w.hw : w.hd) * 2;
      // face order: +x, -x, +y, -y, +z, -z — the outside face gets the facade, the inside plaster
      const out = alongX ? (w.z > H.z ? 4 : 5) : w.x > H.x ? 0 : 1;
      const mats: THREE.Material[] = [plaster, plaster, stoneTop, stoneTop, plaster, plaster];
      mats[out] = facade(len);
      // the wall ends at doorways show the stone too
      if (alongX) mats[0] = mats[1] = stoneTop;
      else mats[4] = mats[5] = stoneTop;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w.hw * 2, WALL_H, w.hd * 2), mats);
      m.position.set(w.x, WALL_H / 2, w.z);
      m.castShadow = m.receiveShadow = this.shadows;
      this.group.add(m);
    }
    // lintels over the doorways (above head height) and a cornice round the top
    const lintel = new THREE.MeshStandardMaterial({ color: 0xc9c0ac, roughness: 0.8 });
    const frontZ = H.z + H.hd - 0.35;
    const backZ = H.z - H.hd + 0.35;
    for (const [x0, x1, z] of [[-10.25, -7.75, frontZ], [-2, 2, frontZ], [7.75, 10.25, frontZ], [-1.5, 1.5, backZ]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 1.6, 0.8), lintel);
      m.position.set((x0 + x1) / 2, WALL_H - 0.8, z);
      this.group.add(m);
    }
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 3), lintel);
      m.position.set(H.x + sx * (H.hw - 0.35), WALL_H - 0.8, -34.5);
      this.group.add(m);
    }
    const cornice = new THREE.MeshStandardMaterial({ color: 0xcfc6b2, roughness: 0.8 });
    for (const [x, z, w, d] of [
      [H.x, H.z + H.hd + 0.1, H.hw * 2 + 0.8, 0.6],
      [H.x, H.z - H.hd - 0.1, H.hw * 2 + 0.8, 0.6],
      [H.x - H.hw - 0.1, H.z, 0.6, H.hd * 2 + 0.8],
      [H.x + H.hw + 0.1, H.z, 0.6, H.hd * 2 + 0.8],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, d), cornice);
      m.position.set(x, WALL_H - 0.35, z);
      this.group.add(m);
    }
    // marble lobby floor, ceiling lights, and two lamps' worth of warm light inside
    const marble = new THREE.MeshStandardMaterial({ map: this.photo(tex('metro-plaza'), 6, 3), color: 0xf4f0ea, roughness: 0.35, metalness: 0.05 });
    this.flat({ x: H.x, z: H.z, hw: H.hw - 0.7, hd: H.hd - 0.7 }, marble, 0.05);
    const panel = new THREE.MeshBasicMaterial({ color: 0xfff0d0 });
    for (const x of [-10, -3.5, 3.5, 10]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), panel);
      p.rotation.x = Math.PI / 2;
      p.position.set(x, WALL_H - 0.24, H.z);
      this.group.add(p);
    }
    for (const x of [-7, 7]) {
      const l = new THREE.PointLight(0xffd9a8, 30, 16, 1.6);
      l.position.set(x, 4.6, H.z);
      this.group.add(l);
    }
    // columns: two inside holding the roof, four on the portico
    const colMat = new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.6 });
    for (const col of METRO_HALL_COLUMNS) {
      const inside = Math.abs(col.z - H.z) < H.hd;
      const h = inside ? WALL_H - 0.1 : WALL_H - 0.4;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(col.r * 0.85, col.r, h, 18), colMat);
      shaft.position.set(col.x, h / 2, col.z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(col.r * 2.6, 0.35, col.r * 2.6), colMat);
      base.position.set(col.x, 0.18, col.z);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(col.r * 2.6, 0.35, col.r * 2.6), colMat);
      cap.position.set(col.x, h - 0.18, col.z);
      shaft.castShadow = this.shadows;
      this.group.add(shaft, base, cap);
    }
    // portico roof and pediment over the grand doors
    const pz = H.z + H.hd + 1.3;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.5, 2.6), cornice);
    roof.position.set(0, WALL_H - 0.35, pz - 0.4);
    this.group.add(roof);
    const tri = new THREE.Shape();
    tri.moveTo(-8.4, 0);
    tri.lineTo(8.4, 0);
    tri.lineTo(0, 2.3);
    tri.closePath();
    const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.6, bevelEnabled: false }), cornice);
    ped.position.set(0, WALL_H - 0.1, pz + 0.55);
    ped.rotation.y = Math.PI;
    ped.castShadow = this.shadows;
    this.group.add(ped);
    // front steps
    const stepMat = new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.8 });
    for (let k = 0; k < 3; k++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(18 - k * 0.8, 0.07, 2.4 - k * 0.6), stepMat);
      st.position.set(0, 0.035 + k * 0.07, pz + 1.8 - k * 0.3);
      st.receiveShadow = this.shadows;
      this.group.add(st);
    }
  }

  /** The ring of buildings at the edge of the arena (solid, from the map), plus a sparser skyline
   *  beyond the barrier so the city goes on. */
  private buildOuterCity() {
    const fallback = new THREE.MeshStandardMaterial({ map: this.photo(tex('metro-concrete'), 4, 6), color: 0xb8b4ac, roughness: 0.9 });
    const put = (s: { x: number; z: number; w: number; d: number; h: number; yaw: number; kind: string }, cast: boolean) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), fallback);
      box.position.set(s.x, s.h / 2, s.z);
      this.group.add(box);
      this.load(`city-${s.kind}`, (pm) => {
        box.visible = false;
        this.place(pm, s.x, s.z, s.w, s.d, s.h, s.yaw, 0, cast);
      });
    };
    // footprints are in world axes; place() turns the model and fits it to them
    for (const b of METRO_OUTER) put({ x: b.x, z: b.z, w: b.hw * 2, d: b.hd * 2, h: b.h, yaw: b.yaw, kind: b.kind }, true);
    const r = rnd(7);
    const kinds = ['office', 'apartment', 'shop'];
    const heights = [30, 22, 10];
    for (let x = -HALF_W - 8; x <= HALF_W + 8; x += 18)
      for (const sz of [-1, 1]) {
        const k = Math.floor(r() * 3);
        put({ x, z: sz * (HALF_D + 9), w: 15, d: 13, h: heights[k] * (0.8 + r() * 0.5), yaw: sz < 0 ? 0 : Math.PI, kind: kinds[k] }, false);
      }
    for (let z = -HALF_D + 6; z <= HALF_D - 6; z += 18)
      for (const sx of [-1, 1]) {
        const k = Math.floor(r() * 3);
        put({ x: sx * (HALF_W + 9), z, w: 13, d: 15, h: heights[k] * (0.8 + r() * 0.5), yaw: sx < 0 ? Math.PI / 2 : -Math.PI / 2, kind: kinds[k] }, false);
      }
  }

  private buildTrees() {
    const spots = [...METRO_TREES]; // (only on the lawns)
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
    // helipad marking on the City Hall roof
    const hall = METRO_HALL;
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
    m.rotation.y = Math.PI / 2; // the model's nose (-x) points along +z, the way the car drives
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
    // only on open sidewalk: never in a road (or a crossing road), lot, building, pond, or on top of
    // a tree, parked car, the fountain or a gazebo. The whole lamp (pole to lamp head) has to fit.
    const inR = (x: number, z: number, r: Rect, m: number) => Math.abs(x - r.x) <= r.hw + m && Math.abs(z - r.z) <= r.hd + m;
    const clear = (x: number, z: number) =>
      Math.abs(x) < HALF_W - 1 &&
      Math.abs(z) < HALF_D - 1 &&
      !METRO_ROADS.some((r) => inR(x, z, r, 0.45)) &&
      !METRO_LOTS.some((r) => inR(x, z, r, 0.4)) &&
      !METRO_BUILDINGS.some((r) => inR(x, z, r, 0.6)) &&
      !METRO_OUTER.some((r) => inR(x, z, r, 0.6)) &&
      !METRO_PARKED.some((r) => inR(x, z, r, 0.6)) &&
      ![-1, 1].some((sx) => inR(x, z, { ...METRO_POND, x: METRO_POND.x * sx }, 0.5)) &&
      ![...METRO_TREES, ...METRO_GAZEBOS, METRO_FOUNTAIN].some((t) => Math.hypot(x - t.x, z - t.z) < t.r + 1);
    const ok = spots.filter((s) => {
      const ax = Math.cos(s.yaw);
      const az = -Math.sin(s.yaw);
      return clear(s.x, s.z) && clear(s.x + ax * 0.9, s.z + az * 0.9) && clear(s.x - ax * 0.9, s.z - az * 0.9);
    });
    spots.length = 0;
    spots.push(...ok);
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
  // The game simulates the cars (they're solid); here they're drawn where it says, run on
  // smoothly between updates.

  private ensureCars(view: GameView) {
    if (!view.cars || this.cars.length || !this.carModels.length) return;
    view.cars.forEach((vc, i) => {
      const obj = this.carMesh(vc.r * 5 + i);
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
      this.cars.push({ obj, r: vc.r, d: vc.d, yaw: 0, first: true });
    });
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
    // traffic: follow the game's cars, running them on between updates and easing out any error
    this.ensureCars(view);
    const routes = routesOf(MAP_DEF);
    view.cars?.forEach((vc, i) => {
      const c = this.cars[i];
      const route = routes[vc.r];
      if (!c || !route) return;
      c.d += vc.v * dt;
      let err = vc.d - c.d;
      err = ((((err + route.total / 2) % route.total) + route.total) % route.total) - route.total / 2;
      c.d += Math.abs(err) > 8 || c.first ? err : err * Math.min(1, dt * 4);
      const p = carPose(route, c.d);
      c.obj.position.set(p.x, ROAD_Y, p.z);
      const yaw = Math.atan2(p.dx, p.dz);
      let dy = yaw - c.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      c.yaw = c.first ? yaw : c.yaw + dy * Math.min(1, dt * 10);
      c.first = false;
      c.obj.rotation.y = c.yaw;
    });
  }
}
