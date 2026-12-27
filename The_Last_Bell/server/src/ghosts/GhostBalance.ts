/**
 * V0.4 — GHOST BALANCE.
 *
 * Turns the four difficulty presets and the hidden match-pressure score into
 * the handful of numbers the brain actually consumes. Difficulty improves
 * DECISIONS (investigation quality, persistence, route learning) and only then
 * nudges speed — the brief is explicit that "harder" must not mean "faster".
 *
 * Every output is clamped. There is no path through this file that can produce
 * an unavoidable death: the attack pipeline still requires line of sight, a
 * warning window and a range check.
 */
import type { GhostId, GhostPersonality } from '../../../shared/ghosts/GhostTypes.js';
import { PERSONALITIES, clamp } from '../../../shared/ghosts/GhostConfiguration.js';

export type V04Difficulty = 'casual' | 'normal' | 'hard' | 'nightmare';

export interface DifficultyProfile {
  id: V04Difficulty;
  name: string;
  description: string;
  /** Multiplier on every ghost speed (kept deliberately narrow: 0.9–1.1). */
  speedMul: number;
  sightMul: number;
  hearingMul: number;
  /** Seconds of grace before the ghost wakes. */
  dormantTime: number;
  /** Multiplier on hunting frequency. */
  huntMul: number;
  /** How good the search decisions are (0..1) — accuracy of the guess. */
  searchSkill: number;
  /** How strongly route learning weights patrol choices. */
  routeLearning: number;
  /** 0..1 chance the ghost makes a deliberately wrong search choice. */
  mistakeRate: number;
  /** Multiplier on horror-director cadence. */
  eventMul: number;
  /** Defensive resources the match seeds. */
  batteries: number;
  medkits: number;
  /** Seconds of bleedout before a downed player is lost. */
  bleedout: number;
  /** Recovery window after a hunt, in seconds. */
  recovery: number;
  /** How much fear the match generates. */
  fearMul: number;
}

export const DIFFICULTY_PROFILES: Record<V04Difficulty, DifficultyProfile> = {
  casual: {
    id: 'casual',
    name: 'CASUAL',
    description: 'A long grace period, forgiving senses, a ghost that gives up quickly. Plenty of equipment.',
    speedMul: 0.9,
    sightMul: 0.85,
    hearingMul: 0.8,
    dormantTime: 45,
    huntMul: 0.6,
    searchSkill: 0.4,
    routeLearning: 0.4,
    mistakeRate: 0.35,
    eventMul: 1.35,
    batteries: 6,
    medkits: 3,
    bleedout: 90,
    recovery: 40,
    fearMul: 0.7,
  },
  normal: {
    id: 'normal',
    name: 'NORMAL',
    description: 'The intended haunting: the ghost investigates well but can be fooled.',
    speedMul: 1,
    sightMul: 1,
    hearingMul: 1,
    dormantTime: 25,
    huntMul: 1,
    searchSkill: 0.65,
    routeLearning: 1,
    mistakeRate: 0.22,
    eventMul: 1,
    batteries: 4,
    medkits: 2,
    bleedout: 60,
    recovery: 30,
    fearMul: 1,
  },
  hard: {
    id: 'hard',
    name: 'HARD',
    description: 'Better guesses, longer memory, fewer batteries. The ghost learns your routes.',
    speedMul: 1.04,
    sightMul: 1.12,
    hearingMul: 1.2,
    dormantTime: 16,
    huntMul: 1.3,
    searchSkill: 0.82,
    routeLearning: 1.5,
    mistakeRate: 0.12,
    eventMul: 0.85,
    batteries: 3,
    medkits: 1,
    bleedout: 45,
    recovery: 22,
    fearMul: 1.2,
  },
  nightmare: {
    id: 'nightmare',
    name: 'NIGHTMARE',
    description: 'A patient, adaptive, deceptive intelligence with almost no recovery windows.',
    speedMul: 1.08,
    sightMul: 1.2,
    hearingMul: 1.35,
    dormantTime: 10,
    huntMul: 1.55,
    searchSkill: 0.92,
    routeLearning: 1.9,
    mistakeRate: 0.06,
    eventMul: 0.7,
    batteries: 2,
    medkits: 0,
    bleedout: 35,
    recovery: 16,
    fearMul: 1.45,
  },
};

export const isV04Difficulty = (v: unknown): v is V04Difficulty =>
  v === 'casual' || v === 'normal' || v === 'hard' || v === 'nightmare';

/** Match facts the pressure score is computed from (all publicly observable). */
export interface PressureInput {
  /** 0..1 objectives completed (fuses + generator + key). */
  objectiveProgress: number;
  matchTime: number;
  aliveCount: number;
  startCount: number;
  /** How many times survivors broke a hunt this match. */
  escapesFromHunts: number;
  /** 0..100 average fear. */
  avgFear: number;
  /** Count of downed/eliminated this match. */
  casualties: number;
  /** Defensive items currently carried by the team. */
  defensiveItems: number;
}

/**
 * Hidden pressure score, −1 (survivors struggling) … +1 (survivors cruising).
 * Used ONLY to scale event cadence and investigation persistence inside strict
 * bounds, and never to invalidate an already-completed objective.
 */
export function pressureScore(input: PressureInput): number {
  const progress = clamp(input.objectiveProgress, 0, 1);
  const survivors = input.startCount > 0 ? input.aliveCount / input.startCount : 1;
  const timePressure = clamp((input.matchTime - 240) / 600, -0.3, 0.5);
  let score = 0;
  score += (progress - 0.5) * 1.1;
  score += (survivors - 0.6) * 0.9;
  score += clamp(input.escapesFromHunts * 0.12, 0, 0.35);
  score -= clamp(input.casualties * 0.18, 0, 0.6);
  score -= clamp(input.defensiveItems * 0.04, 0, 0.25);
  score -= clamp((input.avgFear - 50) / 160, -0.2, 0.25);
  score += timePressure * 0.2;
  return clamp(score, -1, 1);
}

export interface RuntimeTuning {
  speedMul: number;
  sightMul: number;
  hearingMul: number;
  /** 0..1 — how long the ghost keeps searching. */
  persistence: number;
  /** 0..1 — how strongly it prefers learned hot rooms. */
  routeBias: number;
  /** 0..1 — chance of a plausible wrong decision (makes it feel alive). */
  mistakeRate: number;
  /** Multiplier on ability cadence. */
  abilityRate: number;
  /** Multiplier on director cadence. */
  eventRate: number;
  /** Hunt warning length in seconds (never below 3 — test 24). */
  warningDuration: number;
  /** Seconds of post-hunt recovery (never below 12 — test 22). */
  recovery: number;
}

/**
 * Compose difficulty + personality + live pressure into runtime tuning.
 * `adaptive: false` freezes the pressure contribution at neutral, which is what
 * the custom-room toggle does (§5.7).
 */
export function runtimeTuning(
  difficulty: V04Difficulty,
  personality: GhostPersonality,
  pressure: number,
  adaptive: boolean,
  ghost: GhostId,
): RuntimeTuning {
  const d = DIFFICULTY_PROFILES[difficulty];
  const p = PERSONALITIES[personality];
  const press = adaptive ? clamp(pressure, -1, 1) : 0;

  // Survivors doing well → ghost investigates harder, hunts a little more.
  const pressureHunt = 1 + press * 0.22;
  const pressureEvent = 1 + press * 0.3;

  return {
    speedMul: clamp(d.speedMul * p.move, 0.75, 1.15),
    sightMul: clamp(d.sightMul, 0.7, 1.4),
    hearingMul: clamp(d.hearingMul * p.hearing, 0.6, 1.7),
    persistence: clamp(d.searchSkill * p.persistence * (1 + press * 0.15), 0.2, 1),
    routeBias: clamp(d.routeLearning * p.territory * 0.5, 0, 1),
    mistakeRate: clamp(d.mistakeRate / Math.max(0.5, p.decisionDelay), 0, 0.5),
    abilityRate: clamp(d.huntMul * p.abilityRate * pressureHunt, 0.4, 2.2),
    eventRate: clamp(d.eventMul * p.eventRate * pressureEvent, 0.4, 2.4),
    // The Observer needs its full warning; nothing may shorten a tell below 3 s.
    warningDuration: ghost === 'observer' ? 5 : ghost === 'imitator' ? 3.5 : 4,
    recovery: Math.max(12, d.recovery),
  };
}

/** Recoverable items a match should seed, given difficulty and player count. */
export function seededEquipment(difficulty: V04Difficulty, survivors: number): { batteries: number; medkits: number; flashes: number; chalk: number } {
  const d = DIFFICULTY_PROFILES[difficulty];
  const scale = Math.max(1, Math.round(survivors / 2));
  return {
    batteries: d.batteries * scale,
    medkits: d.medkits * scale,
    flashes: Math.max(1, Math.round(scale * (difficulty === 'nightmare' ? 1 : 1.5))),
    chalk: Math.max(1, Math.round(scale * (difficulty === 'casual' ? 2 : 1))),
  };
}
