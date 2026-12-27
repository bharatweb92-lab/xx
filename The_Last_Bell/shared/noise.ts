/**
 * V0.4 — gameplay noise events.
 *
 * Every sound the ghost may react to is a game event with a kind, a position and
 * a nominal radius. Microphones are never involved: nothing from the real world
 * reaches this system.
 *
 * Attenuation is computed from the same height-aware occlusion factor the audio
 * engine uses, so what a player hears and what the ghost hears agree.
 */
import { occlusionFactor, type Box3, hasLineOfSight3 } from './physics3.js';
import type { LevelId } from './levels.js';

export type NoiseKind =
  | 'crouchStep'
  | 'walk'
  | 'sprint'
  | 'doorSlow'
  | 'doorSlam'
  | 'dropSmall'
  | 'dropHeavy'
  | 'searchDrawer'
  | 'openCupboard'
  | 'repairGenerator'
  | 'startGenerator'
  | 'schoolBell'
  | 'metalStairs'
  | 'sprintStairs'
  | 'flashlightClick'
  | 'distractor'
  | 'revive'
  | 'scream'
  | 'glass'
  | 'ability';

/** Nominal audible radius in metres at full volume through open space. */
export const NOISE_RADIUS: Record<NoiseKind, number> = {
  crouchStep: 1.5,
  walk: 5,
  sprint: 14,
  doorSlow: 4,
  doorSlam: 16,
  dropSmall: 7,
  dropHeavy: 15,
  searchDrawer: 4,
  openCupboard: 6,
  repairGenerator: 18,
  startGenerator: 35,
  schoolBell: 55,
  metalStairs: 20,
  sprintStairs: 20,
  flashlightClick: 2,
  distractor: 22,
  revive: 8,
  scream: 24,
  glass: 18,
  ability: 12,
};

/** How suspicious each kind is: a bell or a generator pulls the ghost harder. */
export const NOISE_PRIORITY: Record<NoiseKind, number> = {
  crouchStep: 0.2,
  walk: 0.5,
  sprint: 1.0,
  doorSlow: 0.55,
  doorSlam: 1.15,
  dropSmall: 0.6,
  dropHeavy: 1.0,
  searchDrawer: 0.7,
  openCupboard: 0.8,
  repairGenerator: 1.2,
  startGenerator: 1.6,
  schoolBell: 1.8,
  metalStairs: 1.1,
  sprintStairs: 1.25,
  flashlightClick: 0.15,
  distractor: 1.3,
  revive: 0.9,
  scream: 1.5,
  glass: 1.1,
  ability: 0.5,
};

export interface NoiseEvent {
  kind: NoiseKind;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  /** Player who caused it ('' for environmental sounds). */
  sourceId: string;
  time: number;
  /** 0..1 loudness multiplier (sprinting on metal > sprinting on carpet). */
  loudness: number;
}

export function makeNoise(
  kind: NoiseKind,
  pos: { x: number; y: number; z: number; level: LevelId },
  sourceId = '',
  time = 0,
  loudness = 1,
): NoiseEvent {
  return { kind, x: pos.x, y: pos.y, z: pos.z, level: pos.level, sourceId, time, loudness };
}

export interface HearingResult {
  heard: boolean;
  /** 0..1 confidence in the *position*, not just the existence of a sound. */
  confidence: number;
  /** Where the ghost believes the sound came from (jittered when faint). */
  x: number;
  z: number;
  level: LevelId;
  distance: number;
  effectiveRadius: number;
}

/**
 * Can a listener at `listener` hear `noise`?
 *
 * Walls and floors muffle; distance falls off quadratically-ish. The returned
 * position is blurred by the uncertainty implied by distance and occlusion, so
 * a faint sound never hands over an exact coordinate.
 */
export function hearNoise(
  listener: { x: number; y: number; z: number; level: LevelId; hearingMul?: number },
  noise: NoiseEvent,
  opts: { colliders?: Box3[]; levels?: readonly LevelId[]; jitter?: () => number } = {},
): HearingResult {
  const base = NOISE_RADIUS[noise.kind] * Math.max(0.2, noise.loudness) * (listener.hearingMul ?? 1);
  const distance = Math.hypot(noise.x - listener.x, noise.z - listener.z);
  let attenuation = 1;
  if (opts.colliders && opts.colliders.length > 0) {
    const to = { x: noise.x, y: noise.y + 1.0, z: noise.z };
    const from = { x: listener.x, y: listener.y + 1.6, z: listener.z };
    const occl = occlusionFactor(from, to, opts.colliders, listener.level, noise.level);
    // Occlusion is 0..1; keep a floor so a bell through two walls is still faint.
    attenuation = Math.max(0.12, 1 - occl * 0.85);
    if (noise.level !== listener.level) {
      // A sound on another floor is muffled harder unless it is the bell/scream.
      const soft = noise.kind === 'schoolBell' || noise.kind === 'scream' || noise.kind === 'startGenerator';
      attenuation *= soft ? 0.7 : 0.45;
      // Sight is irrelevant for sound, but a slab between floors still leaks
      // through stairwells: only reduce, never silence.
    }
  }
  const effectiveRadius = base * attenuation;
  const heard = distance <= effectiveRadius;
  const closeness = heard ? Math.max(0, 1 - distance / Math.max(0.001, effectiveRadius)) : 0;
  const confidence = heard ? Math.min(1, 0.35 + closeness * 0.65) : 0;
  const j = opts.jitter ?? Math.random;
  const blur = heard ? (1 - confidence) * Math.min(9, distance * 0.55) : 0;
  const ang = j() * Math.PI * 2;
  const rad = j() * blur;
  return {
    heard,
    confidence,
    x: noise.x + Math.cos(ang) * rad,
    z: noise.z + Math.sin(ang) * rad,
    level: noise.level,
    distance,
    effectiveRadius,
  };
}

/** Convenience: does the segment cross a closed door? (doors are not sounds) */
export function visibleThroughOpenDoor(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  colliders: Box3[],
): boolean {
  return hasLineOfSight3(from, to, colliders);
}
