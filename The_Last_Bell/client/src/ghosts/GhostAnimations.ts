/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * Per-ghost animation profiles.
 *
 * Pure functions so the renderer stays cheap and the numbers stay testable.
 * Every ghost moves differently: the Headmaster marches, the Hollow drags and
 * folds, the Echo stutters and double-steps, the Observer hangs and tilts, the
 * Imitator copies a human walk badly.
 */
import type { GhostId } from '../../../shared/ghosts/GhostTypes.js';

export interface AnimSample {
  /** Vertical bob of the body, metres. */
  bob: number;
  /** Side sway, metres. */
  sway: number;
  /** Body lean forward, radians. */
  lean: number;
  /** Head tilt, radians. */
  headTilt: number;
  /** Arm swing, radians (mirrored per arm). */
  armSwing: number;
  /** Robe/skirt flare 0..1. */
  flare: number;
  /** Extra opacity modulation 0..1 (1 = stable). */
  stability: number;
  /** Whole-body scale pulse 1 = none. */
  pulse: number;
}

const BASE: AnimSample = {
  bob: 0,
  sway: 0,
  lean: 0,
  headTilt: 0,
  armSwing: 0,
  flare: 0.15,
  stability: 1,
  pulse: 1,
};

export interface AnimInput {
  time: number;
  /** 0 = idle, 1 = full chase speed. */
  speed01: number;
  hidden: number;
  hunting: boolean;
}

/** Deterministic pseudo-noise without allocating. */
function wob(t: number, seed: number): number {
  return (
    Math.sin(t * 1.7 + seed) * 0.5 +
    Math.sin(t * 3.1 + seed * 2.3) * 0.3 +
    Math.sin(t * 7.9 + seed * 4.7) * 0.2
  );
}

export function ghostAnim(ghost: GhostId, input: AnimInput): AnimSample {
  const { time, speed01, hunting } = input;
  const gait = 5.4 + speed01 * 4.6;
  const step = Math.sin(time * gait);
  const out: AnimSample = { ...BASE };

  switch (ghost) {
    case 'headmaster': {
      // Rigid, formal march. Long coat barely moves; the head leads.
      out.bob = Math.abs(step) * 0.045;
      out.sway = step * 0.012;
      out.lean = -0.02 - speed01 * 0.05;
      out.headTilt = Math.sin(time * 0.7) * 0.03;
      out.armSwing = step * 0.16;
      out.flare = 0.1 + speed01 * 0.12;
      out.stability = 0.97 + wob(time * 0.6, 1) * 0.03;
      if (hunting) out.lean -= 0.12;
      break;
    }
    case 'hollow': {
      // Unjointed drape: the body lags behind the movement, limbs trail.
      const lag = Math.sin(time * (gait * 0.45) - 0.9);
      out.bob = lag * 0.07;
      out.sway = lag * 0.09;
      out.lean = 0.08 + lag * 0.05;
      out.headTilt = lag * 0.22;
      out.armSwing = lag * 0.3;
      out.flare = 0.3 + Math.abs(lag) * 0.28;
      out.stability = 0.9 + wob(time * 0.35, 2) * 0.08;
      if (hunting) out.pulse = 1 + Math.max(0, Math.sin(time * 2.4)) * 0.045;
      break;
    }
    case 'echo': {
      // Stutter-step: motion quantised to a 6 Hz tick, with double hits.
      const t = Math.floor(time * 6) / 6;
      const jitter = Math.sin(t * 33.1) * 0.028;
      out.bob = Math.abs(Math.sin(t * gait)) * 0.05 + jitter;
      out.sway = jitter * 1.6;
      out.lean = -0.03;
      out.headTilt = Math.sin(time * 5.2) * 0.09;
      out.armSwing = Math.sin(t * gait) * 0.22;
      out.flare = 0.16;
      out.stability = 0.82 + Math.abs(wob(time * 1.1, 3)) * 0.18;
      break;
    }
    case 'observer': {
      // Hardly moves at all. Hangs, tilts, watches.
      out.bob = Math.sin(time * 0.9) * 0.035;
      out.sway = Math.sin(time * 0.6) * 0.02;
      out.lean = 0;
      out.headTilt = Math.sin(time * 0.45) * 0.18;
      out.armSwing = Math.sin(time * 0.5) * 0.06;
      out.flare = 0.22;
      out.stability = 1;
      if (hunting) out.pulse = 1 + Math.max(0, Math.sin(time * 1.2)) * 0.02;
      break;
    }
    case 'imitator':
    default: {
      // A human walk with one wrong joint: the shoulders keep going after the
      // hips have stopped.
      const hip = Math.sin(time * gait);
      const shoulder = Math.sin(time * gait + 0.6);
      out.bob = Math.abs(hip) * 0.055;
      out.sway = hip * 0.03;
      out.lean = -0.04 - speed01 * 0.04;
      out.headTilt = shoulder * 0.12;
      out.armSwing = shoulder * 0.34;
      out.flare = 0.12;
      out.stability = 0.94 + wob(time * 0.8, 5) * 0.06;
      break;
    }
  }
  return out;
}

/** How strongly this ghost's aura glows (0..1) — used for its point light. */
export function auraStrength(ghost: GhostId, hunting: boolean): number {
  const table: Record<GhostId, number> = {
    headmaster: 0.5,
    hollow: 0.85,
    echo: 0.7,
    observer: 1.0,
    imitator: 0.35,
  };
  return table[ghost] * (hunting ? 1 : 0.55);
}
