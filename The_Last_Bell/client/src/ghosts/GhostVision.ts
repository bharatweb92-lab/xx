/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * Per-ghost supernatural vision grades for the human ghost.
 *
 * The V0.2 overlay (client/src/ghost/GhostVision.ts) owns the geometry and the
 * particles; this module only decides what the world looks like through *this*
 * ghost's eyes. Cheap by design: a CSS custom-property flip plus one class.
 */
import type { GhostId } from '../../../shared/ghosts/GhostTypes.js';

export interface VisionProfile {
  /** CSS filter applied to the 3D canvas while in spirit form. */
  filter: string;
  /** Overlay tint. */
  tint: string;
  /** Marker colour for survivors this ghost can see. */
  marker: string;
  /** Particle tint. */
  motes: number;
  /** 0..1 — how strongly the grade is applied. */
  strength: number;
  label: string;
}

export const VISION_PROFILES: Record<GhostId, VisionProfile> = {
  headmaster: {
    filter: 'saturate(0.35) contrast(1.15) brightness(0.92)',
    tint: 'rgba(40,52,70,0.30)',
    marker: '#ff9c6a',
    motes: 0xffb98a,
    strength: 0.8,
    label: 'Authority sight — the building reads as a register: rooms, names, absences.',
  },
  hollow: {
    filter: 'saturate(0.2) contrast(1.25) brightness(0.82) hue-rotate(-12deg)',
    tint: 'rgba(10,26,24,0.42)',
    marker: '#9ff5d8',
    motes: 0x9ff5d8,
    strength: 1,
    label: 'Cold sight — heat and breath glow; light is almost meaningless.',
  },
  echo: {
    filter: 'saturate(0.4) contrast(1.1) brightness(0.95) hue-rotate(12deg)',
    tint: 'rgba(26,40,60,0.34)',
    marker: '#8fd4ff',
    motes: 0x8fd4ff,
    strength: 0.85,
    label: 'Residual sight — movement leaves a smear that lingers a second.',
  },
  observer: {
    filter: 'grayscale(0.75) contrast(1.3) brightness(0.78)',
    tint: 'rgba(18,18,20,0.48)',
    marker: '#ffe9a8',
    motes: 0xffe9a8,
    strength: 1,
    label: 'Watching sight — what you look at becomes clearer; what you do not, does not exist.',
  },
  imitator: {
    filter: 'saturate(0.6) contrast(1.05) brightness(0.98)',
    tint: 'rgba(30,26,44,0.28)',
    marker: '#d8c8ff',
    motes: 0xd8c8ff,
    strength: 0.7,
    label: 'Borrowed sight — you see them as they see each other.',
  },
};

/** Apply a ghost's grade to the existing V0.2 overlay element. */
export function applyGhostVision(el: HTMLElement | null, ghost: GhostId | undefined, strength = 1): void {
  if (!el) return;
  const p = VISION_PROFILES[(ghost ?? 'headmaster') as GhostId] ?? VISION_PROFILES.headmaster;
  el.style.setProperty('--ghost-tint', p.tint);
  el.style.setProperty('--ghost-strength', String(p.strength * strength));
  el.dataset.ghost = ghost ?? 'headmaster';
  el.style.background = `radial-gradient(circle at 50% 45%, transparent 30%, ${p.tint} 100%)`;
}

export function visionFilter(ghost: GhostId | undefined): string {
  return VISION_PROFILES[(ghost ?? 'headmaster') as GhostId]?.filter ?? 'none';
}
