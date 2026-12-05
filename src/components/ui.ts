import type { ClassId, Team } from '../game/types';

export const CLASS_ICON: Record<ClassId, string> = {
  rex: '🦁',
  sky: '✈️',
  boots: '🤠',
  anna: '📸',
  mom: '👩',
  dad: '👨',
  scout: '⚡',
  engineer: '🔧',
  guardian: '🛡️',
  shadow: '👁️',
  vanguard: '🚀',
};

export const TEAM_NAME: Record<Team, string> = { red: 'RED', blue: 'BLUE' };

export function fmtTime(sec: number) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function loadName() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('ff_name') ?? '';
}

export function saveName(n: string) {
  localStorage.setItem('ff_name', n.trim().slice(0, 16));
}

export function cleanName(n: string) {
  return n.replace(/[^\p{L}\p{N} _\-.!]/gu, '').trim().slice(0, 16);
}
