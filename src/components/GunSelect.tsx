'use client';

// "Select Laser Gun" showroom: the picked gun spins on a glowing pedestal, an info panel shows its
// stats, a row of cards (real renders of each gun) lets you browse, and EQUIP makes it yours.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildGunModel } from '../client/avatar';
import type { Profile } from '../game/progression';
import { equipped } from '../game/progression';
import { WEAPONS, WEAPON_IDS, type WeaponDef, type WeaponId } from '../game/weapons';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** A standalone gun model, posed for display (barrel pointing right). */
function gunGroup(w: WeaponDef) {
  const inner = new THREE.Group();
  buildGunModel(inner, w, w.ui, (p) => new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, ...p }));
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
export function renderThumbs(): Partial<Record<WeaponId, string>> {
  if (thumbCache) return thumbCache;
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
    const show = (id: WeaponId) => {
      const w = WEAPONS[id];
      if (gun) {
        scene.remove(gun);
        gun.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          (m.material as THREE.Material | undefined)?.dispose?.();
        });
      }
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
    return () => clearTimeout(t);
  }, [given]);
  const thumbs = given ?? own;
  // ---- the card rail: arrows, edge fades, dots and a hint so nobody misses the guns off-screen
  const rail = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const [seen, setSeen] = useState<Set<WeaponId>>(new Set());
  const [swiped, setSwiped] = useState(false);
  const measure = () => {
    const el = rail.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    if (el.scrollLeft > 40) setSwiped(true);
    // which cards are (mostly) on screen
    const box = el.getBoundingClientRect();
    const vis = new Set<WeaponId>();
    el.querySelectorAll<HTMLElement>('[data-gun]').forEach((c) => {
      const r = c.getBoundingClientRect();
      if (r.left >= box.left - r.width * 0.4 && r.right <= box.right + r.width * 0.4) vis.add(c.dataset.gun as WeaponId);
    });
    setSeen((prev) => {
      const next = new Set(prev);
      vis.forEach((v) => next.add(v));
      return next.size === prev.size ? prev : next;
    });
  };
  const page = (dir: 1 | -1) => {
    const el = rail.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  const pick = (id: WeaponId) => {
    onChange(id);
    rail.current?.querySelector<HTMLElement>(`[data-gun="${id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    measure();
    window.addEventListener('resize', measure);
    // start with the equipped gun in view, then give the row a little nudge so it reads as slidable
    const card = el.querySelector<HTMLElement>(`[data-gun="${value}"]`);
    if (card && card.offsetLeft + card.offsetWidth > el.clientWidth) el.scrollLeft = card.offsetLeft - el.clientWidth / 2 + card.offsetWidth / 2;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t1 = setTimeout(() => {
      if (el.scrollWidth <= el.clientWidth + 4) return;
      const back = el.scrollLeft;
      const atEnd = back + el.clientWidth >= el.scrollWidth - 4;
      el.scrollTo({ left: back + (atEnd ? -70 : 70), behavior: 'smooth' });
      t2 = setTimeout(() => {
        el.scrollTo({ left: back, behavior: 'smooth' });
        setSwiped(false);
      }, 550);
    }, 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', measure);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="gs-railwrap">
      <div className={`gs-rail ${more.left ? 'more-l' : ''} ${more.right ? 'more-r' : ''}`}>
        {more.left && (
          <button type="button" className="gs-arrow left" aria-label="Show previous guns" onClick={() => page(-1)}>
            ‹
          </button>
        )}
        <div className="gs-cards" role="listbox" aria-label="Laser guns" ref={rail} onScroll={measure}>
          {WEAPON_IDS.map((id) => {
            const g = WEAPONS[id];
            return (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={value === id}
                data-gun={id}
                className={`gs-card ${value === id ? 'sel' : ''}`}
                style={{ '--c': hex(g.ui) } as React.CSSProperties}
                disabled={disabled}
                onClick={() => pick(id)}
              >
                {id === equipped && <span className="gs-check" aria-label="Equipped">✓</span>}
                <span className="gs-art">{thumbs[id] ? <img src={thumbs[id]} alt="" /> : <span className="gs-art-ph" />}</span>
                <b>{g.name}</b>
                <span className="gs-sub">{g.short}</span>
              </button>
            );
          })}
        </div>
        {more.right && (
          <button type="button" className="gs-arrow right" aria-label="Show more guns" onClick={() => page(1)}>
            ›
          </button>
        )}
      </div>
      <div className="gs-dots">
        {WEAPON_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className={`gs-dot ${value === id ? 'on' : ''} ${seen.has(id) ? 'seen' : ''}`}
            style={{ '--c': hex(WEAPONS[id].ui) } as React.CSSProperties}
            aria-label={WEAPONS[id].name}
            onClick={() => pick(id)}
          />
        ))}
        {more.right && !swiped && (
          <span className="gs-hint" aria-hidden="true">
            {WEAPON_IDS.length - seen.size} more — swipe <span className="gs-hint-arrow">›</span>
          </span>
        )}
      </div>

    </div>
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
  const [thumbs, setThumbs] = useState<Partial<Record<WeaponId, string>>>({});
  useEffect(() => {
    // render the card art after first paint so the screen opens instantly
    const t = setTimeout(() => setThumbs(renderThumbs()), 30);
    return () => clearTimeout(t);
  }, []);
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
          <GunStage weapon={sel} />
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
          {w.color === null && <p className="gs-note">Glows in your team’s colour in matches.</p>}
        </div>
      </section>

      <GunRail value={sel} onChange={setSel} equipped={current} thumbs={thumbs} />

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
