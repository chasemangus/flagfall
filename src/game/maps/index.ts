// Map registry. Add a map: write its MapDef file and list it here.
import { DESERT } from './desert';
import { GLACIER } from './glacier';
import { JUNGLE } from './jungle';
import { NEON } from './neon';
import { SKY } from './sky';
import { VOLCANO } from './volcano';
import type { MapDef, MapId } from './types';

// Listed in picker order.
export const MAPS: Record<MapId, MapDef> = {
  sky: SKY,
  neon: NEON,
  glacier: GLACIER,
  desert: DESERT,
  volcano: VOLCANO,
  jungle: JUNGLE,
} as Record<MapId, MapDef>;
export const MAP_IDS = Object.keys(MAPS) as MapId[];
export const DEFAULT_MAP: MapId = 'neon';
