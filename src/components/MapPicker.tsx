'use client';

// Map choice: one card per map with a top-down layout preview drawn from the map data,
// plus a "Random" card. Used by Play vs Bots, Custom Match and the online lobby.

import { MAPS, MAP_IDS } from '../game/maps';
import type { MapDef, MapId } from '../game/maps/types';
import { THEMES } from '../client/themes';

export type MapChoice = MapId | 'random';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** Resolves 'random' (or anything unknown) to a real map id. */
export function resolveMap(choice: string | undefined): MapId {
  if (choice && (MAP_IDS as string[]).includes(choice)) return choice as MapId;
  return MAP_IDS[(Math.random() * MAP_IDS.length) | 0];
}

export function MapPreview({ map, className }: { map: MapDef; className?: string }) {
  const T = THEMES[map.theme];
  const W = map.halfW * 2;
  const D = map.halfD * 2;
  const pad = 2;
  const ground = T.floor.stops[Math.floor(T.floor.stops.length / 2)];
  const rect = (r: { x: number; z: number; hw: number; hd: number }, fill: string, extra: Record<string, unknown> = {}, key?: string | number) => (
    <rect key={key} x={r.x - r.hw} y={r.z - r.hd} width={r.hw * 2} height={r.hd * 2} fill={fill} {...extra} />
  );
  return (
    <svg
      className={className}
      viewBox={`${-map.halfW - pad} ${-map.halfD - pad} ${W + pad * 2} ${D + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${map.name} layout`}
    >
      <rect x={-map.halfW - pad} y={-map.halfD - pad} width={W + pad * 2} height={D + pad * 2} fill={hex(T.background)} />
      {map.islands ? (
        // floating islands over the void
        map.islands.map((i, k) =>
          'r' in i ? (
            <circle key={`i${k}`} cx={i.x} cy={i.z} r={i.r} fill={ground} />
          ) : (
            <rect key={`i${k}`} x={i.x - i.hw} y={i.z - i.hd} width={i.hw * 2} height={i.hd * 2} fill={ground} />
          ),
        )
      ) : (
        <rect x={-map.halfW} y={-map.halfD} width={W} height={D} fill={ground} rx={1.5} />
      )}
      {/* team halves */}
      <rect x={-map.halfW} y={-map.halfD} width={map.halfW} height={D} fill="rgba(255,59,92,0.10)" />
      <rect x={0} y={-map.halfD} width={map.halfW} height={D} fill="rgba(47,128,255,0.10)" />
      {(map.lava ?? []).map((r, i) => rect(r, '#ff5a1a', {}, `l${i}`))}
      {map.walls.map((r, i) => rect(r, hex(T.wall.color), { stroke: 'rgba(0,0,0,0.35)', strokeWidth: 0.3 }, `w${i}`))}
      {map.towers.map((t, i) => (
        <circle key={`t${i}`} cx={t.x} cy={t.z} r={t.r} fill={hex(T.towerColor)} stroke={hex(T.towerGlow)} strokeWidth={0.35} />
      ))}
      {map.platforms
        .filter((p) => (p.level ?? 1) === 1)
        .map((p, i) => rect(p, hex(T.deck.color), { opacity: 0.75, stroke: hex(T.deck.edge), strokeWidth: 0.35 }, `p1${i}`))}
      {map.ramps.map((r, i) => rect(r, hex(T.deck.color), { opacity: 0.55 }, `r${i}`))}
      {map.platforms
        .filter((p) => p.level === 2)
        .map((p, i) => rect(p, '#ffd36e', { opacity: 0.85, stroke: '#fff2c0', strokeWidth: 0.35 }, `p2${i}`))}
      {map.islands &&
        map.jumpPads.map((j) => (
          // flight routes across the void
          <line key={`f${j.id}`} x1={j.x} y1={j.z} x2={j.to.x} y2={j.to.z} stroke={hex(T.pad)} strokeWidth={0.9} strokeDasharray="2.5 2" opacity={0.8} />
        ))}
      {map.jumpPads.map((j) => (
        <circle key={`j${j.id}`} cx={j.x} cy={j.z} r={map.islands ? 2.2 : 1.4} fill={hex(T.pad)} />
      ))}
      {map.turrets.map((t, i) => (
        <circle key={`g${i}`} cx={t.x} cy={t.z} r={1.1} fill="#ffffff" stroke="#000" strokeWidth={0.3} />
      ))}
      {(['red', 'blue'] as const).map((team) => (
        <circle
          key={team}
          cx={map.base[team].x}
          cy={map.base[team].z}
          r={4.5}
          fill={team === 'red' ? 'rgba(255,59,92,0.55)' : 'rgba(47,128,255,0.55)'}
          stroke={team === 'red' ? '#ff3b5c' : '#2f80ff'}
          strokeWidth={0.8}
        />
      ))}
    </svg>
  );
}

function RandomPreview({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 144 88" role="img" aria-label="Random map">
      <defs>
        <linearGradient id="rnd-g" x1="0" x2="1">
          <stop offset="0" stopColor="#2a1450" />
          <stop offset="0.25" stopColor="#3a6ea8" />
          <stop offset="0.5" stopColor="#c88a5a" />
          <stop offset="0.75" stopColor="#6a1a0e" />
          <stop offset="1" stopColor="#2a5a30" />
        </linearGradient>
      </defs>
      <rect width="144" height="88" fill="url(#rnd-g)" />
      <text x="72" y="58" textAnchor="middle" fontSize="44" fontWeight="900" fill="rgba(255,255,255,0.9)">
        ?
      </text>
    </svg>
  );
}

export default function MapPicker({ value, onChange }: { value: MapChoice; onChange: (m: MapChoice) => void }) {
  return (
    <div className="map-cards" role="radiogroup" aria-label="Map">
      {MAP_IDS.map((id) => {
        const m = MAPS[id];
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            className={`map-card theme-${m.theme} ${value === id ? 'on' : ''}`}
            onClick={() => onChange(id)}
          >
            <MapPreview map={m} className="map-prev" />
            <span className="map-meta">
              <b>{m.name}</b>
              <span className="map-size">{m.size}</span>
            </span>
            <span className="map-blurb">{m.blurb}</span>
          </button>
        );
      })}
      <button
        type="button"
        role="radio"
        aria-checked={value === 'random'}
        className={`map-card theme-random ${value === 'random' ? 'on' : ''}`}
        onClick={() => onChange('random')}
      >
        <RandomPreview className="map-prev" />
        <span className="map-meta">
          <b>Random</b>
          <span className="map-size">Any</span>
        </span>
        <span className="map-blurb">A different arena every match.</span>
      </button>
    </div>
  );
}
