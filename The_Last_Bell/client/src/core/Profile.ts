/**
 * Local player progression. Stored per-device in LocalStorage; never used
 * for authoritative multiplayer decisions (documented device-specific).
 */
import { XP } from '../../../shared/constants.js';

export interface ProfileData {
  kit?:number;
  streak?:number;
  longest?:number;
  nickname: string;
  color: string;
  xp: number;
  matches: number;
  escapes: number;
  ghostWins: number;
  rescues: number;
  objectives: number;
  bestEscapeTimeSec: number; // 0 = none yet
  survivalTimeSec: number;
  ghostSightings: Record<string, number>;
  achievements: string[];
  unlockedColors: string[];
}

const KEY = 'tlb.profile.v1';

export const ACHIEVEMENTS: { id: string; label: string; test: (p: ProfileData) => boolean }[] = [
  {id:'streak3',label:'Three nights out — escape three times in a row',test:p=>(p.longest??0)>=3},
  { id: 'first_match', label: 'First Bell — finish your first match', test: (p) => p.matches >= 1 },
  { id: 'first_escape', label: 'Homework Done — escape once', test: (p) => p.escapes >= 1 },
  { id: 'escape_5', label: 'Truant — escape 5 times', test: (p) => p.escapes >= 5 },
  { id: 'rescue_1', label: 'Good Samaritan — revive a teammate', test: (p) => p.rescues >= 1 },
  { id: 'rescue_5', label: 'School Nurse — 5 revives', test: (p) => p.rescues >= 5 },
  { id: 'obj_10', label: 'Handy — complete 10 objectives', test: (p) => p.objectives >= 10 },
  { id: 'level_5', label: 'Senior — reach level 5', test: (p) => levelForXp(p.xp) >= 5 },
  { id: 'ghost_win', label: 'Detention Forever — survive a match the ghost wins', test: (p) => p.ghostWins >= 1 },
];

export function levelForXp(xp: number): number {
  // 300 XP per level, gentle curve.
  return 1 + Math.floor(Math.sqrt(xp / 300));
}

export function xpForLevel(level: number): number {
  return 300 * (level - 1) * (level - 1);
}

export function loadProfile(): ProfileData {
  const fresh: ProfileData = {
    nickname: '',
    color: '#B03A2E',
    xp: 0,
    matches: 0,
    escapes: 0,
    ghostWins: 0,
    rescues: 0,
    objectives: 0,
    bestEscapeTimeSec: 0,
    survivalTimeSec: 0,
    ghostSightings: {},
    achievements: [],
    unlockedColors: [],
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh;
    return { ...fresh, ...(JSON.parse(raw) as Partial<ProfileData>) };
  } catch {
    return fresh;
  }
}

export function saveProfile(p: ProfileData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Storage unavailable — progression stays in memory for this session.
  }
}

export interface MatchSummary {
  escaped: boolean;
  survivedDawn?:boolean;
  winner: 'survivors' | 'ghost' | '';
  matchTimeSec: number;
  rescues: number;
  objectives: number;
  ghostId: string;
}

/** Apply a finished match to the profile; returns XP gained and new achievements. */
export function applyMatchToProfile(p: ProfileData, m: MatchSummary): { xpGained: number; newAchievements: string[] } {
  let xp = XP.COMPLETE_MATCH;
  xp += m.objectives * (XP.OBJECTIVE + XP.FUSE / 3 | 0);
  xp += m.rescues * XP.REVIVE;
  if(m.survivedDawn) xp += XP.ESCAPE;
  if (m.escaped) {
    xp += XP.ESCAPE;
    if (p.bestEscapeTimeSec === 0 || m.matchTimeSec < p.bestEscapeTimeSec) {
      p.bestEscapeTimeSec = Math.round(m.matchTimeSec);
    }
    p.escapes++;
  }
  if (m.winner === 'ghost') p.ghostWins++;
  p.xp += xp;
  p.matches++;
  p.streak=(m.escaped||m.survivedDawn)?(p.streak??0)+1:0;
  p.longest=Math.max(p.longest??0,p.streak);
  p.rescues += m.rescues;
  p.objectives += m.objectives;
  p.survivalTimeSec += Math.round(m.matchTimeSec);
  if (m.ghostId) p.ghostSightings[m.ghostId] = (p.ghostSightings[m.ghostId] ?? 0) + 1;

  const earned: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (!p.achievements.includes(a.id) && a.test(p)) {
      p.achievements.push(a.id);
      earned.push(a.label);
    }
  }
  // Cosmetic colour unlocks at levels 2 and 4 (no pay-to-win, local only).
  const lvl = levelForXp(p.xp);
  if (lvl >= 2 && !p.unlockedColors.includes('#3E6B7A')) p.unlockedColors.push('#3E6B7A');
  if (lvl >= 4 && !p.unlockedColors.includes('#5B3A6B')) p.unlockedColors.push('#5B3A6B');
  saveProfile(p);
  return { xpGained: xp, newAchievements: earned };
}
