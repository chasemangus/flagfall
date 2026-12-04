'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Avatar } from '../client/avatar';
import { effectById } from '../game/cosmetics';
import type { ClassId, PlayerView, Team } from '../game/types';

/** Rotating 3D preview of a runner with a given class / skin / trail. */
export default function GaragePreview({
  cls,
  skin,
  effect,
  team,
  weapon,
}: {
  cls: ClassId;
  skin: string;
  effect: string;
  team: Team;
  weapon?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return; // no WebGL: the rest of the garage still works
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
    cam.position.set(0, 2.2, 6.2);
    cam.lookAt(0, 1.5, 0);
    scene.add(new THREE.HemisphereLight(0xbcd6ff, 0x301040, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8ec5ff, 1.4);
    rim.position.set(-4, 3, -4);
    scene.add(rim);
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 1.6, 0.18, 48),
      new THREE.MeshStandardMaterial({ color: 0x141a3a, emissive: 0x1a2a6a, emissiveIntensity: 0.5, metalness: 0.6 }),
    );
    pad.position.y = -0.09;
    scene.add(pad);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.5, 0.03, 8, 64),
      new THREE.MeshBasicMaterial({ color: team === 'red' ? 0xff3b5c : 0x2f80ff }),
    );
    ring.rotation.x = Math.PI / 2;
    scene.add(ring);
    const av = new Avatar({ team, cls, skin, weapon, relation: 'preview', castShadows: false });
    scene.add(av.root);

    // tiny particle trail preview
    const fx = effectById(effect);
    const N = 120;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const life = new Float32Array(N);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    scene.add(pts);
    let next = 0;

    const view = {
      id: 'preview',
      x: 0,
      z: 0,
      y: 0,
      fx: 0,
      fz: 1,
      moving: true,
      alive: true,
      hidden: false,
      stunned: false,
      dashing: false,
      speedy: false,
      cloaked: false,
      invuln: false,
      connected: true,
      shielded: false,
      field: false,
      carrying: null,
      turret: null,
      team,
    } as unknown as PlayerView;

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let acc = 0;
    let lastShot = 0;
    const resize = () => {
      const w = canvas.clientWidth || 260;
      const h = canvas.clientHeight || 260;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    resize();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const a = t * 0.6;
      view.fx = Math.sin(a);
      view.fz = Math.cos(a);
      view.moving = Math.sin(t * 0.5) > -0.3;
      // show the blaster off: a shot every couple of seconds while standing
      if (!view.moving && t - lastShot > 1.6) {
        lastShot = t;
        av.shoot();
      }
      av.update(view, dt, t, { viewer: team, celebrate: false, showLabel: false, friendlyDecoy: false });
      // trail
      if (fx.rate > 0 && view.moving) {
        acc += dt * fx.rate * 0.6;
        while (acc >= 1) {
          acc -= 1;
          const c = fx.colors[(Math.random() * fx.colors.length) | 0];
          const color = new THREE.Color(c === 'team' ? (team === 'red' ? 0xff8fa3 : 0x8ec5ff) : c);
          const k = next;
          next = (next + 1) % N;
          pos[k * 3] = -view.fx * 0.5 + (Math.random() - 0.5) * 0.3;
          pos[k * 3 + 1] = 0.4 + Math.random() * 0.4;
          pos[k * 3 + 2] = -view.fz * 0.5 + (Math.random() - 0.5) * 0.3;
          col[k * 3] = color.r;
          col[k * 3 + 1] = color.g;
          col[k * 3 + 2] = color.b;
          life[k] = fx.life;
        }
      }
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        pos[i * 3 + 1] += fx.rise * dt * 0.5;
        if (life[i] <= 0) pos[i * 3 + 1] = -99;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      av.dispose();
      renderer.dispose();
    };
  }, [cls, skin, effect, team, weapon]);
  return <canvas ref={ref} className="garage-canvas" />;
}
