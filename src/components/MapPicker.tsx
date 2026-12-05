"use client";

// Map choice: one card per map with a top-down layout preview drawn from the map data,
// plus a "Random" card. Used by Play vs Bots and the online lobby.

import { useState } from "react";
import CardRail from "./CardRail";
import Swiper from "./Swiper";
import { MAPS, MAP_IDS } from "../game/maps";
import type { MapDef, MapId } from "../game/maps/types";
import { THEMES } from "../client/themes";

export type MapChoice = MapId | "random";

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** Resolves 'random' (or anything unknown) to a real map id. */
export function resolveMap(choice: string | undefined): MapId {
  if (choice && (MAP_IDS as string[]).includes(choice)) return choice as MapId;
  return MAP_IDS[(Math.random() * MAP_IDS.length) | 0];
}

export function MapPreview({
  map,
  className,
}: {
  map: MapDef;
  className?: string;
}) {
  const T = THEMES[map.theme];
  const W = map.halfW * 2;
  const D = map.halfD * 2;
  const pad = 2;
  const ground = T.floor.stops[Math.floor(T.floor.stops.length / 2)];
  const rect = (
    r: { x: number; z: number; hw: number; hd: number },
    fill: string,
    extra: Record<string, unknown> = {},
    key?: string | number,
  ) => (
    <rect
      key={key}
      x={r.x - r.hw}
      y={r.z - r.hd}
      width={r.hw * 2}
      height={r.hd * 2}
      fill={fill}
      {...extra}
    />
  );
  return (
    <svg
      className={className}
      viewBox={`${-map.halfW - pad} ${-map.halfD - pad} ${W + pad * 2} ${D + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${map.name} layout`}
    >
      <rect
        x={-map.halfW - pad}
        y={-map.halfD - pad}
        width={W + pad * 2}
        height={D + pad * 2}
        fill={hex(T.background)}
      />
      {map.islands ? (
        // floating islands over the void
        map.islands.map((i, k) =>
          "r" in i ? (
            <circle key={`i${k}`} cx={i.x} cy={i.z} r={i.r} fill={ground} />
          ) : (
            <rect
              key={`i${k}`}
              x={i.x - i.hw}
              y={i.z - i.hd}
              width={i.hw * 2}
              height={i.hd * 2}
              fill={ground}
            />
          ),
        )
      ) : map.bounds ? (
        // shaped arena: ground inside the outline, cliffs (darker) around it
        <>
          <rect
            x={-map.halfW}
            y={-map.halfD}
            width={W}
            height={D}
            fill={map.theme === "volcano" ? "#5a3428" : "#8fb4d6"}
            rx={1.5}
          />
          {map.bounds.map((i, k) =>
            "r" in i ? (
              <circle key={`b${k}`} cx={i.x} cy={i.z} r={i.r} fill={ground} />
            ) : (
              <rect
                key={`b${k}`}
                x={i.x - i.hw}
                y={i.z - i.hd}
                width={i.hw * 2}
                height={i.hd * 2}
                fill={ground}
              />
            ),
          )}
        </>
      ) : (
        <rect
          x={-map.halfW}
          y={-map.halfD}
          width={W}
          height={D}
          fill={ground}
          rx={1.5}
        />
      )}
      {/* team halves */}
      <rect
        x={-map.halfW}
        y={-map.halfD}
        width={map.halfW}
        height={D}
        fill="rgba(255,59,92,0.10)"
      />
      <rect
        x={0}
        y={-map.halfD}
        width={map.halfW}
        height={D}
        fill="rgba(47,128,255,0.10)"
      />
      {map.bounds && (
        <clipPath id={`clip-${map.id}`}>
          {map.bounds.map((i, k) =>
            "r" in i ? (
              <circle key={k} cx={i.x} cy={i.z} r={i.r} />
            ) : (
              <rect
                key={k}
                x={i.x - i.hw}
                y={i.z - i.hd}
                width={i.hw * 2}
                height={i.hd * 2}
              />
            ),
          )}
        </clipPath>
      )}
      {/* lava that runs on under the cliffs is hidden there, as in the game */}
      <g clipPath={map.bounds ? `url(#clip-${map.id})` : undefined}>
        {(map.lava ?? []).map((r, i) => rect(r, "#ff5a1a", {}, `l${i}`))}
      </g>
      {map.walls.map((r, i) =>
        rect(
          r,
          hex(T.wall.color),
          { stroke: "rgba(0,0,0,0.35)", strokeWidth: 0.3 },
          `w${i}`,
        ),
      )}
      {map.towers.map((t, i) => (
        <circle
          key={`t${i}`}
          cx={t.x}
          cy={t.z}
          r={t.r}
          fill={hex(T.towerColor)}
          stroke={hex(T.towerGlow)}
          strokeWidth={0.35}
        />
      ))}
      {map.platforms
        .filter((p) => (p.level ?? 1) === 1)
        .map((p, i) =>
          rect(
            p,
            hex(T.deck.color),
            { opacity: 0.75, stroke: hex(T.deck.edge), strokeWidth: 0.35 },
            `p1${i}`,
          ),
        )}
      {map.ramps.map((r, i) =>
        rect(r, hex(T.deck.color), { opacity: 0.55 }, `r${i}`),
      )}
      {map.platforms
        .filter((p) => p.level === 2)
        .map((p, i) =>
          rect(
            p,
            "#ffd36e",
            { opacity: 0.85, stroke: "#fff2c0", strokeWidth: 0.35 },
            `p2${i}`,
          ),
        )}
      {map.islands &&
        map.jumpPads.map((j) => (
          // flight routes across the void
          <line
            key={`f${j.id}`}
            x1={j.x}
            y1={j.z}
            x2={j.to.x}
            y2={j.to.z}
            stroke={hex(T.pad)}
            strokeWidth={0.9}
            strokeDasharray="2.5 2"
            opacity={0.8}
          />
        ))}
      {map.jumpPads.map((j) => (
        <circle
          key={`j${j.id}`}
          cx={j.x}
          cy={j.z}
          r={map.islands ? 2.2 : 1.4}
          fill={hex(T.pad)}
        />
      ))}
      {map.turrets.map((t, i) => (
        <circle
          key={`g${i}`}
          cx={t.x}
          cy={t.z}
          r={1.1}
          fill="#ffffff"
          stroke="#000"
          strokeWidth={0.3}
        />
      ))}
      {(["red", "blue"] as const).map((team) => (
        <circle
          key={team}
          cx={map.base[team].x}
          cy={map.base[team].z}
          r={4.5}
          fill={
            team === "red" ? "rgba(255,59,92,0.55)" : "rgba(47,128,255,0.55)"
          }
          stroke={team === "red" ? "#ff3b5c" : "#2f80ff"}
          strokeWidth={0.8}
        />
      ))}
    </svg>
  );
}

function RandomPreview({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 144 88"
      role="img"
      aria-label="Random map"
    >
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
      <text
        x="72"
        y="58"
        textAnchor="middle"
        fontSize="44"
        fontWeight="900"
        fill="rgba(255,255,255,0.9)"
      >
        ?
      </text>
    </svg>
  );
}

const MAP_COLOR: Record<string, string> = {
  neon: "#ff3bd4",
  glacier: "#7fe3ff",
  desert: "#ffb347",
  volcano: "#ff5a2a",
  jungle: "#45e07a",
  metro: "#ffb35a",
  sky: "#8ec5ff",
  random: "#c9d4ff",
};

type MapView = "swipe" | "cards";
const VIEW_KEY = "ff_map_view";

/**
 * Map choice. Swipe view (default): one big map at a time, swipe or use the arrows, like the gun picker.
 * Cards view: every map as a small card. A button under the picker switches between them (remembered).
 * With onChoose (the online lobby), browsing only previews and a Choose button commits the pick.
 */
export default function MapPicker({
  value,
  onChange,
  onChoose,
  disabled,
}: {
  value: MapChoice;
  onChange?: (m: MapChoice) => void;
  onChoose?: (m: MapChoice) => void;
  disabled?: boolean;
}) {
  const choices: MapChoice[] = [...MAP_IDS, "random"];
  const [view, setView] = useState<MapView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "swipe";
    } catch {
      return "swipe";
    }
  });
  const switchView = () => {
    const v: MapView = view === "swipe" ? "cards" : "swipe";
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private mode */
    }
  };
  const [preview, setPreview] = useState<MapChoice>(value);
  const shown = onChoose ? preview : value;
  const pick = (m: MapChoice) => (onChoose ? setPreview(m) : onChange?.(m));
  const colorOf = (id: MapChoice) =>
    MAP_COLOR[id === "random" ? "random" : MAPS[id].theme] ?? "#8ec5ff";
  return (
    <>
      {view === "swipe" ? (
        <div
          className="map-swipe"
          style={{ "--gun": colorOf(shown) } as React.CSSProperties}
        >
          <Swiper
            items={choices}
            value={shown}
            onChange={(m) => !disabled && pick(m)}
            accent={colorOf}
            noun="map"
          >
            {shown === "random" ? (
              <RandomPreview className="msw-prev" />
            ) : (
              <MapPreview map={MAPS[shown]} className="msw-prev" />
            )}
          </Swiper>
          <MapInfo choice={shown} />
        </div>
      ) : (
        <>
          <CardRail
            items={choices.map((id) => ({
              id,
              label: id === "random" ? "Random map" : MAPS[id].name,
              color: colorOf(id),
            }))}
            value={shown}
            onChange={pick}
            label="Map"
            noun="maps"
            colWidth={150}
            disabled={disabled}
            cardClass={(id, on) =>
              `map-card theme-${id === "random" ? "random" : MAPS[id].theme} ${on ? "on" : ""}`
            }
            renderCard={(id) =>
              id === "random" ? (
                <>
                  <RandomPreview className="map-prev" />
                  <span className="map-meta">
                    <b>Random</b>
                    <span className="map-size">Any</span>
                  </span>
                </>
              ) : (
                <>
                  <MapPreview map={MAPS[id]} className="map-prev" />
                  <span className="map-meta">
                    <b>{MAPS[id].name}</b>
                    <span className="map-size">{MAPS[id].size}</span>
                  </span>
                </>
              )
            }
          />
          <MapSummary choice={shown} />
        </>
      )}
      <button type="button" className="map-view-toggle" onClick={switchView}>
        {view === "swipe" ? "▦ Show all maps as cards" : "⇆ Back to swipe view"}
      </button>
      {onChoose && (
        <button
          type="button"
          className="btn primary"
          disabled={disabled}
          onClick={() => onChoose(preview)}
        >
          ✓ Choose {preview === "random" ? "Random map" : MAPS[preview].name}
        </button>
      )}
    </>
  );
}

/** Name, size, blurb and what's on the map, under the big swipe preview. */
function MapInfo({ choice }: { choice: MapChoice }) {
  if (choice === "random") {
    return (
      <div className="msw-info">
        <div className="gs-mini-head">
          <b>Random</b>
          <span className="small">Any size</span>
        </div>
        <div className="small gs-mini-tag">
          A different arena every match, picked when it starts.
        </div>
      </div>
    );
  }
  const m = MAPS[choice];
  return (
    <div className="msw-info">
      <div className="gs-mini-head">
        <b>{m.name}</b>
        <span className="small">{m.size}</span>
      </div>
      <div className="small gs-mini-tag">{m.blurb}</div>
      <div className="ms-facts">
        {mapFacts(m).map((f) => (
          <span key={f} className="ms-fact">
            {f}
          </span>
        ))}
      </div>
    </div>
  );
}

const mapFacts = (m: MapDef) =>
  [
    m.islands?.length ? `${m.islands.length} islands` : null,
    m.ramps.length ? `${m.ramps.length} ramps` : null,
    m.jumpPads.length ? `${m.jumpPads.length} jump pads` : null,
    m.turrets.length ? `${m.turrets.length} turrets` : null,
    m.gates.length ? `${m.gates.length} timed gates` : null,
    m.warps.length ? `${m.warps.length} warp portals` : null,
    m.lava?.length ? "lava" : null,
  ].filter((f): f is string => !!f);

/** The chosen map spelled out: a bigger preview, what it's like and what's on it. */
export function MapSummary({ choice }: { choice: MapChoice }) {
  const color =
    MAP_COLOR[choice === "random" ? "random" : MAPS[choice].theme] ?? "#8ec5ff";
  if (choice === "random") {
    return (
      <div
        className="gs-mini ms-mini"
        style={{ "--gun": color } as React.CSSProperties}
      >
        <RandomPreview className="ms-prev" />
        <div>
          <div className="gs-mini-head">
            <b>Random</b>
            <span className="small">Any size</span>
          </div>
          <div className="small gs-mini-tag">
            A different arena every match, picked when it starts.
          </div>
        </div>
      </div>
    );
  }
  const m = MAPS[choice];
  const facts = [
    m.islands?.length ? `${m.islands.length} islands` : null,
    m.ramps.length ? `${m.ramps.length} ramps` : null,
    m.jumpPads.length ? `${m.jumpPads.length} jump pads` : null,
    m.turrets.length ? `${m.turrets.length} turrets` : null,
    m.gates.length ? `${m.gates.length} timed gates` : null,
    m.warps.length ? `${m.warps.length} warp portals` : null,
    m.lava?.length ? "lava" : null,
  ].filter(Boolean);
  return (
    <div
      className="gs-mini ms-mini"
      style={{ "--gun": color } as React.CSSProperties}
    >
      <MapPreview map={m} className="ms-prev" />
      <div>
        <div className="gs-mini-head">
          <b>{m.name}</b>
          <span className="small">{m.size}</span>
        </div>
        <div className="small gs-mini-tag">{m.blurb}</div>
        <div className="ms-facts">
          {facts.map((f) => (
            <span key={f as string} className="ms-fact">
              {f}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
