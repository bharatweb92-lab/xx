/**
 * V0.4 — OBSERVATION SYSTEM (server-validated).
 *
 * The Observer freezes when it is being watched, so "watched" has to be
 * something the server can trust. The client only ever sends a bounded camera
 * orientation (yaw wrapped, pitch clamped by the room's input validator); this
 * module decides, from that orientation plus position and geometry, whether a
 * player genuinely has the ghost in view.
 *
 * Considered: field of view, maximum observation distance, vertical angle,
 * line of sight through height-banded colliders, floor separation (a slab is not
 * a window), hiding, downed state, and whether the ghost is inside the player's
 * own view cone at all.
 */
import { hasLineOfSight3, type Box3 } from '../../../shared/physics3.js';
import type { LevelId } from '../../../shared/levels.js';

export interface ObserverInput {
  id: string;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  yaw: number;
  pitch: number;
  state: number; // PlayerState
  hidingSpotId: string;
  connected: boolean;
  /** 0..1 — a player in the dark cannot hold a confident observation. */
  light: number;
}

export interface ObservationResult {
  /** Ids of players who genuinely have the ghost in view. */
  observers: string[];
  /** Per-player confidence 0..1 (partial cover still counts a little). */
  confidence: Record<string, number>;
}

export const OBSERVATION = {
  /** Horizontal half-FOV, radians. Humans are generous; this is a game. */
  halfFov: Math.PI / 3.2,
  /** Vertical half-FOV. */
  halfPitch: Math.PI / 4,
  /** Maximum distance at which a figure can be said to be observed. */
  range: 26,
  /** Minimum confidence for the freeze to apply (a glimpse is not a lock). */
  threshold: 0.55,
  /** Being in the dark reduces observation confidence. */
  darkPenalty: 0.55,
} as const;

export class ObservationSystem {
  private last: ObservationResult = { observers: [], confidence: {} };

  get current(): ObservationResult {
    return this.last;
  }

  /** True when at least one living survivor has a confident view of the ghost. */
  isObserved(): boolean {
    return this.last.observers.length > 0;
  }

  update(
    players: readonly ObserverInput[],
    ghost: { x: number; y: number; z: number; level: LevelId },
    colliders: readonly Box3[],
  ): ObservationResult {
    const observers: string[] = [];
    const confidence: Record<string, number> = {};
    const ghostEye = { x: ghost.x, y: ghost.y + 1.5, z: ghost.z };

    for (const p of players) {
      if (!p.connected) continue;
      if (p.state === 2 || p.state === 3) continue; // eliminated / escaped
      if (p.hidingSpotId) continue;
      const dx = ghost.x - p.x;
      const dz = ghost.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > OBSERVATION.range) continue;
      // Floor separation: a slab is opaque, so no observation through it.
      if (p.level !== ghost.level && Math.abs(p.y - ghost.y) > 1.9) continue;

      // Horizontal angle.
      const forwardYaw = wrap(p.yaw);
      const toGhostYaw = Math.atan2(-dx, -dz); // yaw 0 faces -z in this engine
      let delta = Math.abs(wrap(toGhostYaw - forwardYaw));
      if (delta > Math.PI) delta = Math.PI * 2 - delta;
      if (dist > 1.6 && delta > OBSERVATION.halfFov) continue;

      // Vertical angle: looking at the floor does not count.
      const eyeY = p.y + 1.62;
      const pitchToGhost = Math.atan2(ghostEye.y - eyeY, Math.max(0.3, dist));
      const pitchDelta = Math.abs(pitchToGhost - clampPitch(p.pitch));
      if (pitchDelta > OBSERVATION.halfPitch) continue;

      // Geometry.
      if (!hasLineOfSight3({ x: p.x, y: eyeY, z: p.z }, ghostEye, colliders as Box3[])) continue;

      // Confidence: near and well-centred and lit beats distant and dark.
      const centre = 1 - delta / OBSERVATION.halfFov;
      const proximity = 1 - Math.min(1, dist / OBSERVATION.range);
      let conf = 0.35 + centre * 0.4 + proximity * 0.35;
      if ((p.light ?? 0.5) < 0.3) conf *= 1 - OBSERVATION.darkPenalty * 0.5;
      conf = Math.max(0, Math.min(1, conf));
      confidence[p.id] = conf;
      if (conf >= OBSERVATION.threshold) observers.push(p.id);
    }
    this.last = { observers, confidence };
    return this.last;
  }

  /** Clear observation (used when the Observer flickers out of certainty). */
  clear(): void {
    this.last = { observers: [], confidence: {} };
  }
}

function wrap(a: number): number {
  let v = a % (Math.PI * 2);
  if (v > Math.PI) v -= Math.PI * 2;
  if (v < -Math.PI) v += Math.PI * 2;
  return v;
}

function clampPitch(p: number): number {
  return Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, p));
}
