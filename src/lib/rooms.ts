'use client';

import type { ClassId, GameMode, Team } from '../game/types';
import { getSupabase } from './supabase';

export type RoomStatus = 'lobby' | 'starting' | 'playing' | 'finished';

export interface RoomPlayer {
  user_id: string;
  name: string;
  team: Team;
  class: ClassId;
  skin?: string;
  weapon?: string;
  effect?: string;
  ready: boolean;
  joined_at: string;
}

export interface MatchResult {
  winner: Team | null;
  scores: Record<Team, number>;
  aborted?: boolean;
}

export interface RoomState {
  id: string;
  code: string;
  host_id: string;
  status: RoomStatus;
  match_seq: number;
  status_changed_at: string;
  last_result: MatchResult | null;
  /** Host's pick ('random' allowed); absent on databases without migration 0004. */
  map?: string;
  /** Map actually being played (resolved when the match starts). */
  match_map?: string | null;
  /** Players per team the match is played at; the game server fills empty slots with bots (absent before migration 0007). */
  team_size?: number;
  bot_skill?: string;
  /** Game mode the host picked (absent before migration 0010 = Capture the Flag). */
  mode?: GameMode;
  /** Match rules the host picked (absent before migration 0013 = defaults). */
  rules?: RoomRules;
  players: RoomPlayer[];
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const createRoom = (name: string) => rpc<string>('ff_create_room', { p_name: name });
export const joinRoom = (code: string, name: string) => rpc<RoomState>('ff_join_room', { p_code: code, p_name: name });
export const getRoom = (code: string) => rpc<RoomState>('ff_get_room', { p_code: code });
export const setLoadout = (code: string, team: Team, cls: ClassId, skin?: string, effect?: string, weapon?: string) =>
  rpc<void>('ff_set_loadout', {
    p_code: code,
    p_team: team,
    p_class: cls,
    p_skin: skin ?? null,
    p_effect: effect ?? null,
    ...(weapon ? { p_weapon: weapon } : {}),
  });
export const setReady = (code: string, ready: boolean) => rpc<void>('ff_set_ready', { p_code: code, p_ready: ready });
export const setRoomOptions = (code: string, teamSize: number, botSkill: string, mode?: GameMode) =>
  rpc<void>('ff_set_room_options', { p_code: code, p_team_size: teamSize, p_bot_skill: botSkill, ...(mode ? { p_mode: mode } : {}) });
export interface RoomRules {
  winScore?: number;
  matchTime?: number;
  hillTarget?: number;
  botStyle?: 'defensive' | 'balanced' | 'aggressive';
  coreSpawn?: 'roam' | 'base';
}
export const setRoomRules = (code: string, rules: RoomRules) => rpc<void>('ff_set_room_rules', { p_code: code, p_rules: rules });
export const setMap = (code: string, map: string) => rpc<void>('ff_set_map', { p_code: code, p_map: map });
export const startMatch = (code: string) => rpc<void>('ff_start_match', { p_code: code });
export const cancelStart = (code: string) => rpc<void>('ff_cancel_start', { p_code: code });
export const returnToLobby = (code: string) => rpc<void>('ff_return_to_lobby', { p_code: code });
export const leaveRoom = (code: string) => rpc<void>('ff_leave_room', { p_code: code });

export function normalizeCode(raw: string) {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}
