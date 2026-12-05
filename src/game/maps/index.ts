// Map registry. Add a map: write its MapDef file and list it here.
import { DESERT } from './desert';
import { GLACIER } from './glacier';
import { JUNGLE } from './jungle';
import { METRO } from './metro';
import { NEON } from './neon';
import { SKY } from './sky';
import { VOLCANO } from './volcano';
import { clearRampLandings } from './clearance';
import type { MapDef, MapId } from './types';

// Listed in picker order.
export const MAPS: Record<MapId, MapDef> = {
  metro: METRO,
  sky: SKY,
  neon: NEON,
  glacier: GLACIER,
  desert: DESERT,
  volcano: VOLCANO,
  jungle: JUNGLE,
} as Record<MapId, MapDef>;
// Nothing may stand in front of a ramp: trim / slide anything that does (every map, present and future).
for (const m of Object.values(MAPS)) clearRampLandings(m);
export const MAP_IDS = Object.keys(MAPS) as MapId[];
export const DEFAULT_MAP: MapId = 'neon';
