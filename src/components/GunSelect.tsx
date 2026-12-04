'use client';

// "Select Laser Gun" showroom: the picked gun spins on a glowing pedestal, an info panel shows its
// stats, a row of cards (real renders of each gun) lets you browse, and EQUIP makes it yours.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildGunModel } from '../client/avatar';
import { gunInstance, gunsReady, requestGun } from '../client/models';
import Swiper from './Swiper';
import CardRail from './CardRail';
import type { Profile } from '../game/progression';
import { equipped } from '../game/progression';
import { WEAPONS, WEAPON_IDS, type WeaponDef, type WeaponId } from '../game/weapons';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** A standalone gun model, posed for display (barrel pointing right). */
function gunGroup(w: WeaponDef) {
  let inner = new THREE.Group();
  const gm = requestGun(w.id);
  if (gm) inner = gunInstance(gm, 1, false).group; // the realistic model once it has loaded
  else buildGunModel(inner, w, w.ui, (p) => new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, ...p }));
  // centre it: the models run from the grip (z≈-0.05) to the muzzle (z≈0.45–0.78)
  const bb = new THREE.Box3().setFromObject(inner);
  const c = new THREE.Vector3();
  bb.getCenter(c);
  inner.position.sub(c);
  const outer = new THREE.Group();
  outer.add(inner);
  const len = Math.max(0.3, bb.max.z - bb.min.z);
  outer.scale.setScalar(1.55 / len); // every gun fills the stage about the same
  return outer;
}

function lights(scene: THREE.Scene, color: number) {
  scene.add(new THREE.HemisphereLight(0xc8dcff, 0x2a0d3a, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2, 3, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(color, 3);
  rim.position.set(-3, 1, -2);
  scene.add(rim);
  const under = new THREE.PointLight(color, 6, 6);
  under.position.set(0, -0.8, 0.6);
  scene.add(under);
  return { rim, under };
}

// ---------------------------------------------------------------- card thumbnails (rendered once)
let thumbCache: Partial<Record<WeaponId, string>> | null = null;
let thumbsHaveModels = false;
/** Card renders of every gun; call again after gunsReady() to swap in the realistic models. */
export function renderThumbs(): Partial<Record<WeaponId, string>> {
  const modelsIn = WEAPON_IDS.every((id) => !!requestGun(id));
  if (thumbCache && (thumbsHaveModels || !modelsIn)) return thumbCache;
  thumbsHaveModels = modelsIn;
  const out: Partial<Record<WeaponId, string>> = {};
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setSize(320, 240, false);
    const cam = new THREE.PerspectiveCamera(30, 320 / 240, 0.1, 20);
    cam.position.set(0, 0.35, 3.3);
    cam.lookAt(0, 0, 0);
    for (const id of WEAPON_IDS) {
      const w = WEAPONS[id];
      const scene = new THREE.Scene();
      lights(scene, w.ui);
      const g = gunGroup(w);
      g.rotation.set(-0.12, Math.PI / 2 - 0.55, 0.12); // three-quarter view, muzzle to the right
      scene.add(g);
      renderer.render(scene, cam);
      out[id] = canvas.toDataURL('image/png');
    }
    renderer.dispose();
    renderer.forceContextLoss?.();
  } catch {
    /* no WebGL: cards fall back to an icon */
  }
  thumbCache = out;
  return out;
}

// ---------------------------------------------------------------- live 3D stage
function GunStage({ weapon }: { weapon: WeaponId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ show: (id: WeaponId) => void } | null>(null);

  useEffect(() => {
    const canvas = ref.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    cam.position.set(0, 0.55, 4.1);
    cam.lookAt(0, -0.15, 0);
    const lit = lights(scene, WEAPONS[weapon].ui);

    // pedestal: dark disc, glowing rings and a soft light column
    const ped = new THREE.Group();
    ped.position.y = -0.95;
    scene.add(ped);
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.4, 0.16, 48),
      new THREE.MeshStandardMaterial({ color: 0x0f1430, metalness: 0.7, roughness: 0.35 }),
    );
    ped.add(disc);
    const ringMats: THREE.MeshBasicMaterial[] = [];
    const rings: THREE.Mesh[] = [];
    for (const [r, t, y] of [
      [1.32, 0.03, 0.09],
      [0.95, 0.018, 0.1],
      [0.55, 0.014, 0.1],
    ] as const) {
      const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      ringMats.push(m);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 72), m);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      ped.add(ring);
      rings.push(ring);
    }
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.0, 1.5, 40, 1, true), beamMat);
    beam.position.y = 0.82;
    ped.add(beam);

    let gun: THREE.Group | null = null;
    let cur: WeaponId = weapon;
    let alive = true;
    void gunsReady().then(() => alive && show(cur)); // swap in the realistic model once it's here
    const show = (id: WeaponId) => {
      const w = WEAPONS[id];
      if (gun) {
        scene.remove(gun);
        gun.traverse((o) => {
          if (o.userData.sharedModel) return; // shared with the model cache
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          (m.material as THREE.Material | undefined)?.dispose?.();
        });
      }
      cur = id;
      gun = gunGroup(w);
      scene.add(gun);
      const c = new THREE.Color(w.ui);
      ringMats.forEach((m, i) => m.color.copy(c).lerp(new THREE.Color(0xffffff), i === 2 ? 0.5 : 0));
      beamMat.color.copy(c);
      lit.rim.color.copy(c);
      lit.under.color.copy(c);
    };
    show(weapon);
    api.current = { show };

    const resize = () => {
      const w = canvas.clientWidth || 300;
      const h = canvas.clientHeight || 240;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);
    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const t = (now - t0) / 1000;
      if (gun) {
        gun.rotation.set(-0.1 + Math.sin(t * 0.9) * 0.05, Math.PI / 2 - 0.45 + Math.sin(t * 0.5) * 0.55, 0.1);
        gun.position.y = 0.12 + Math.sin(t * 1.6) * 0.06;
      }
      rings[0].rotation.z = t * 0.4;
      rings[1].rotation.z = -t * 0.7;
      beamMat.opacity = 0.13 + Math.sin(t * 2.2) * 0.04;
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      api.current = null;
      renderer.dispose();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.current?.show(weapon);
  }, [weapon]);

  return <canvas ref={ref} className="gs-canvas" aria-label={`${WEAPONS[weapon].name}, rotating 3D view`} />;
}

// ---------------------------------------------------------------- icons
const I = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const StatIcon = {
  rate: (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle {...I} cx="12" cy="12" r="7" />
      <path {...I} d="M12 2v4M12 18v4M2 12h4M18 12h4" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    </svg>
  ),
  range: (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle {...I} cx="12" cy="12" r="9" />
      <circle {...I} cx="12" cy="12" r="5" />
      <path {...I} d="M12 12l7-7M15 5h4v4" />
    </svg>
  ),
  power: (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor" />
    </svg>
  ),
  shot: (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M4 20l6-6M9 9l6 6M14 4l6 6-8 8-6-6z" {...I} />
    </svg>
  ),
};

function shotLine(w: WeaponDef) {
  const kind = w.blast ? `Bomb · ${w.blast} m blast` : w.freeze > 0 ? `Freezes ${w.freeze}s` : w.kind === 'beam' ? 'Instant beam' : w.pellets > 1 ? `${w.pellets} shots per pull` : 'Laser bolt';
  return `${kind} · ${(1 / w.cooldown).toFixed(1)}/s · ${w.range} m`;
}

/**
 * The slidable row of gun cards (with arrows, fading edges, dots and a swipe hint).
 * Used by the garage showroom and by the online lobby / bot-match setup.
 */
export function GunRail({
  value,
  onChange,
  equipped,
  thumbs: given,
  disabled,
}: {
  value: WeaponId;
  onChange: (id: WeaponId) => void;
  /** Gun that gets the corner check mark. */
  equipped?: WeaponId;
  /** Pre-rendered card art (rendered here if not passed). */
  thumbs?: Partial<Record<WeaponId, string>>;
  disabled?: boolean;
}) {
  const [own, setOwn] = useState<Partial<Record<WeaponId, string>>>({});
  useEffect(() => {
    if (given) return;
    const t = setTimeout(() => setOwn(renderThumbs()), 30);
    void gunsReady().then(() => setOwn(renderThumbs()));
    return () => clearTimeout(t);
  }, [given]);
  const thumbs = given ?? own;
  return (
    <CardRail
      items={WEAPON_IDS.map((id) => ({ id, label: WEAPONS[id].name, color: hex(WEAPONS[id].ui) }))}
      value={value}
      onChange={onChange}
      label="Laser guns"
      noun="guns"
      disabled={disabled}
      cardClass={(_, on) => `gs-card ${on ? 'sel' : ''}`}
      renderCard={(id) => (
        <>
          {id === equipped && <span className="gs-check" aria-label="Equipped">✓</span>}
          <span className="gs-art">{thumbs[id] ? <img src={thumbs[id]} alt="" /> : <span className="gs-art-ph" />}</span>
          <b>{WEAPONS[id].name}</b>
          <span className="gs-sub">{WEAPONS[id].short}</span>
        </>
      )}
    />
  );
}

/** One-glance summary of a gun (name, what it does, stat bars) for the lobby and match setup. */
export function GunSummary({ id }: { id: WeaponId }) {
  const w = WEAPONS[id];
  return (
    <div className="gs-mini" style={{ '--gun': hex(w.ui) } as React.CSSProperties}>
      <div className="gs-mini-head">
        <b>{w.name}</b>
        <span className="small">{shotLine(w)}</span>
      </div>
      <div className="small gs-mini-tag">{w.tagline}</div>
      <div className="gs-mini-stats">
        {(
          [
            ['rate', 'Rate', w.bars.rate],
            ['range', 'Range', w.bars.range],
            ['power', 'Power', w.bars.power],
          ] as const
        ).map(([k, label, n]) => (
          <span key={k} className="gs-mini-stat">
            <span className="gs-ic">{StatIcon[k]}</span>
            <span className="small">{label}</span>
            <span className="gs-bars" role="img" aria-label={`${label} ${n} of 5`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <i key={i} className={i <= n ? 'full' : ''} />
              ))}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- screen
export default function GunSelectScreen({
  back,
  profile,
  setProfile,
}: {
  back: React.ReactNode;
  profile: Profile;
  setProfile: (p: Profile) => void;
}) {
  const current = equipped(profile, profile.loadout.cls).weapon;
  const [sel, setSel] = useState<WeaponId>(current);
  const w = WEAPONS[sel];
  const isOn = sel === current;
  const equip = () => setProfile({ ...profile, loadout: { ...profile.loadout, weapon: sel } });

  return (
    <main className="page gs-page" style={{ '--gun': hex(w.ui) } as React.CSSProperties}>
      <header className="gs-top">{back}</header>
      <div className="gs-banner">
        <span className="gs-stripes" aria-hidden="true" />
        <h2>Select Laser Gun</h2>
        <span className="gs-stripes right" aria-hidden="true" />
      </div>

      <section className="gs-stage">
        <div className="gs-hero">
          <Swiper items={WEAPON_IDS} value={sel} onChange={setSel} accent={(id) => hex(WEAPONS[id].ui)} noun="gun">
            <GunStage weapon={sel} />
          </Swiper>
        </div>
        <div className="gs-panel">
          {isOn && <span className="gs-badge">✓ Equipped</span>}
          <h3>{w.name}</h3>
          <p className="gs-tagline">{w.tagline}</p>
          {(
            [
              ['rate', 'Fire Rate', w.bars.rate],
              ['range', 'Range', w.bars.range],
              ['power', 'Power', w.bars.power],
            ] as const
          ).map(([k, label, n]) => (
            <div key={k} className="gs-stat">
              <span className="gs-ic">{StatIcon[k]}</span>
              <span className="gs-label">{label}</span>
              <span className="gs-bars" role="img" aria-label={`${label} ${n} of 5`}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <i key={i} className={i <= n ? 'full' : ''} />
                ))}
              </span>
            </div>
          ))}
          <div className="gs-foot">
            <span className="gs-ic">{StatIcon.shot}</span>
            {shotLine(w)}
          </div>
          {w.color === null && <p className="gs-note">Its shots and muzzle glow in your team’s colour in matches.</p>}
        </div>
      </section>


      <div className="gs-cta">
        <span className="gs-chev" aria-hidden="true">
          ‹‹
        </span>
        <button type="button" className="gs-equip" onClick={equip} disabled={isOn}>
          {isOn ? 'Equipped' : 'Equip'}
        </button>
        <span className="gs-chev" aria-hidden="true">
          ››
        </span>
      </div>
    </main>
  );
}

/** Garage: the laser gun showroom inline: swipe the 3D gun on its pedestal, see its stats, equip it. */
export function GarageGun({
  profile,
  setProfile,
  onPreview,
}: {
  profile: Profile;
  setProfile: (p: Profile) => void;
  /** The gun being looked at, so the runner preview can hold it. */
  onPreview?: (id: WeaponId) => void;
}) {
  const current = equipped(profile, profile.loadout.cls).weapon;
  const [sel, setSel] = useState<WeaponId>(current);
  const w = WEAPONS[sel];
  const isOn = sel === current;
  const pick = (id: WeaponId) => {
    setSel(id);
    onPreview?.(id);
  };
  return (
    <section className="panel garage-gun" style={{ '--gun': hex(w.ui) } as React.CSSProperties}>
      <h3>Laser gun</h3>
      <div className="gs-hero">
        <Swiper items={WEAPON_IDS} value={sel} onChange={pick} accent={(id) => hex(WEAPONS[id].ui)} noun="gun">
          <GunStage weapon={sel} />
        </Swiper>
      </div>
      <div className="gg-info">
        <div className="gg-title">
          <b>{w.name}</b>
          {isOn && <span className="gs-badge">✓ Equipped</span>}
        </div>
        <p className="gs-tagline">{w.tagline}</p>
        {(
          [
            ['rate', 'Fire Rate', w.bars.rate],
            ['range', 'Range', w.bars.range],
            ['power', 'Power', w.bars.power],
          ] as const
        ).map(([k, label, n]) => (
          <div key={k} className="gs-stat">
            <span className="gs-ic">{StatIcon[k]}</span>
            <span className="gs-label">{label}</span>
            <span className="gs-bars" role="img" aria-label={`${label} ${n} of 5`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <i key={i} className={i <= n ? 'full' : ''} />
              ))}
            </span>
          </div>
        ))}
        <div className="gs-foot">
          <span className="gs-ic">{StatIcon.shot}</span>
          {shotLine(w)}
        </div>
        <button
          type="button"
          className="btn primary"
          disabled={isOn}
          onClick={() => setProfile({ ...profile, loadout: { ...profile.loadout, weapon: sel } })}
        >
          {isOn ? '✓ Equipped' : `Equip ${w.name}`}
        </button>
      </div>
    </section>
  );
}

/** The 3D gun showroom as a picker: swiping changes `value` straight away (online lobby). */
export function GunSwipePicker({ value, onChange }: { value: WeaponId; onChange: (id: WeaponId) => void }) {
  const w = WEAPONS[value];
  return (
    <div className="garage-gun lobby-gun" style={{ '--gun': hex(w.ui) } as React.CSSProperties}>
      <div className="gs-hero">
        <Swiper items={WEAPON_IDS} value={value} onChange={onChange} accent={(id) => hex(WEAPONS[id].ui)} noun="gun">
          <GunStage weapon={value} />
        </Swiper>
      </div>
      <div className="gg-info">
        <div className="gg-title">
          <b>{w.name}</b>
        </div>
        <p className="gs-tagline">{w.tagline}</p>
        {(
          [
            ['rate', 'Fire Rate', w.bars.rate],
            ['range', 'Range', w.bars.range],
            ['power', 'Power', w.bars.power],
          ] as const
        ).map(([k, label, n]) => (
          <div key={k} className="gs-stat">
            <span className="gs-ic">{StatIcon[k]}</span>
            <span className="gs-label">{label}</span>
            <span className="gs-bars" role="img" aria-label={`${label} ${n} of 5`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <i key={i} className={i <= n ? 'full' : ''} />
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
