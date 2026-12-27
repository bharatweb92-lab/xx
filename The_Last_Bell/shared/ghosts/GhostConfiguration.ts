/**
 * V0.4 — ghost configuration, personality modifiers and balance.
 *
 * The 5 ghosts × 6 personality modifiers = 30 primary behaviour combinations.
 * A modifier never changes what a ghost *is* (its evidence, warning, movement
 * envelope and abilities stay its own); it changes how often and how long the
 * ghost does the things it already does. That keeps every ghost recognisable.
 */
import type { GhostId, GhostPersonality, GhostMovement } from './GhostTypes.js';
import { GHOST_IDS, GHOST_PERSONALITIES, GHOST_TYPES, isGhostId, isGhostPersonality } from './GhostTypes.js';

/** How a personality reshapes decisions. All values are multipliers unless noted. */
export interface PersonalityModifiers {
  id: GhostPersonality;
  name: string;
  description: string;
  /** Multiplies how far away a noise is heard (attention, not literal volume). */
  hearing: number;
  /** Multiplies patrol/investigate speed. Never touches hunt speed. */
  move: number;
  /** Multiplies how quickly the ghost commits to a decision (lower = faster). */
  decisionDelay: number;
  /** Multiplies hunt frequency (how easily it escalates to a chase). */
  aggression: number;
  /** Multiplies how long it keeps searching a lost trail. */
  persistence: number;
  /** Multiplies how often it triggers abilities. */
  abilityRate: number;
  /** Multiplies how often it picks paranormal events through the director. */
  eventRate: number;
  /** Multiplies how much it re-uses its favourite rooms. */
  territory: number;
  /** Multiplies randomness in patrol picking (higher = less predictable). */
  chaos: number;
}

export const PERSONALITIES: Record<GhostPersonality, PersonalityModifiers> = {
  patient: {
    id: 'patient',
    name: 'PATIENT',
    description: 'Watches longer, commits later, moves with intent. The quietest way to be terrifying.',
    hearing: 1.0,
    move: 0.95,
    decisionDelay: 1.35,
    aggression: 0.75,
    persistence: 1.25,
    abilityRate: 0.9,
    eventRate: 0.85,
    territory: 1.0,
    chaos: 0.7,
  },
  aggressive: {
    id: 'aggressive',
    name: 'AGGRESSIVE',
    description: 'Investigates sooner, hunts more often, gives up later.',
    hearing: 1.15,
    move: 1.06,
    decisionDelay: 0.7,
    aggression: 1.4,
    persistence: 1.1,
    abilityRate: 1.2,
    eventRate: 1.15,
    territory: 1.0,
    chaos: 1.0,
  },
  curious: {
    id: 'curious',
    name: 'CURIOUS',
    description: 'Checks what changed: opened doors, searched drawers, moved chairs, used stairs.',
    hearing: 1.1,
    move: 1.0,
    decisionDelay: 0.9,
    aggression: 0.95,
    persistence: 1.15,
    abilityRate: 1.1,
    eventRate: 1.1,
    territory: 0.85,
    chaos: 1.05,
  },
  deceptive: {
    id: 'deceptive',
    name: 'DECEPTIVE',
    description: 'Leans on distractions, false trails and misleading activity before it commits.',
    hearing: 1.0,
    move: 1.0,
    decisionDelay: 0.95,
    aggression: 0.9,
    persistence: 1.0,
    abilityRate: 1.45,
    eventRate: 1.35,
    territory: 0.9,
    chaos: 1.15,
  },
  territorial: {
    id: 'territorial',
    name: 'TERRITORIAL',
    description: 'Claims rooms and returns to them. Leaving its wing is a decision, not a habit.',
    hearing: 1.05,
    move: 1.0,
    decisionDelay: 1.0,
    aggression: 1.05,
    persistence: 1.3,
    abilityRate: 1.0,
    eventRate: 1.0,
    territory: 1.6,
    chaos: 0.8,
  },
  unpredictable: {
    id: 'unpredictable',
    name: 'UNPREDICTABLE',
    description: 'Changes plan mid-plan; uses abilities in unusual orders.',
    hearing: 1.05,
    move: 1.02,
    decisionDelay: 0.85,
    aggression: 1.1,
    persistence: 0.95,
    abilityRate: 1.25,
    eventRate: 1.2,
    territory: 0.7,
    chaos: 1.6,
  },
};

/** Deterministic pick from a seed (stable across server and replays). */
function pickFrom<T>(list: readonly T[], seed: number, salt: number): T {
  const n = list.length;
  const idx = Math.abs(Math.floor(seed * 2654435761 + salt * 40503)) % n;
  return list[idx];
}

export interface GhostMatchConfiguration {
  ghost: GhostId;
  personality: GhostPersonality;
  adaptive: boolean;
  investigation: boolean;
  /** Ghost identity is hidden until evidence identifies it. */
  hiddenIdentity: boolean;
  /** 0.5 = calm, 1 = normal, 1.5 = relentless. */
  horrorIntensity: number;
  /** Multiplier for environmental/paranormal event frequency. */
  eventFrequency: number;
}

export const DEFAULT_GHOST_CONFIG: GhostMatchConfiguration = {
  ghost: 'headmaster',
  personality: 'patient',
  adaptive: true,
  investigation: true,
  hiddenIdentity: true,
  horrorIntensity: 1,
  eventFrequency: 1,
};

/**
 * Resolve the configuration the room will actually run.
 * `requested` may be 'random' for either field; the seed decides, so a rematch
 * with a new seed produces a different ghost/personality pair (tests 39/40).
 */
export function resolveGhostConfiguration(
  seed: number,
  requested: Partial<GhostMatchConfiguration> = {},
): GhostMatchConfiguration {
  const wantGhost = requested.ghost as unknown;
  const ghost: GhostId = isGhostId(wantGhost) ? wantGhost : pickFrom(GHOST_IDS, seed, 7);
  const wantPersonality = requested.personality as unknown;
  const personality: GhostPersonality = isGhostPersonality(wantPersonality)
    ? wantPersonality
    : pickFrom(GHOST_PERSONALITIES, seed, 13);
  return {
    ghost,
    personality,
    adaptive: requested.adaptive ?? DEFAULT_GHOST_CONFIG.adaptive,
    investigation: requested.investigation ?? DEFAULT_GHOST_CONFIG.investigation,
    hiddenIdentity: requested.hiddenIdentity ?? DEFAULT_GHOST_CONFIG.hiddenIdentity,
    horrorIntensity: clamp(requested.horrorIntensity ?? 1, 0.4, 1.6),
    eventFrequency: clamp(requested.eventFrequency ?? 1, 0.4, 2.0),
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** All 30 combinations — used by the lobby and the tests. */
export function allCombinations(): { ghost: GhostId; personality: GhostPersonality }[] {
  const out: { ghost: GhostId; personality: GhostPersonality }[] = [];
  for (const ghost of GHOST_IDS) for (const personality of GHOST_PERSONALITIES) out.push({ ghost, personality });
  return out;
}

/**
 * Movement speed for a ghost in a state, after its type envelope, personality
 * and the match's speed multiplier. `light` is 0..1 (1 = fully lit) and is only
 * consulted by ghosts that care (the Hollow).
 */
export function speedFor(
  ghost: GhostId,
  kind: 'patrol' | 'search' | 'hunt' | 'observed' | 'imitation',
  opts: { personality?: GhostPersonality; speedMul?: number; light?: number } = {},
): number {
  const def = GHOST_TYPES[ghost];
  const mv: GhostMovement = def.movement;
  const pers = opts.personality ? PERSONALITIES[opts.personality] : null;
  const mul = (opts.speedMul ?? 1) * (pers?.move ?? 1);
  let base: number;
  switch (kind) {
    case 'hunt':
      base = mv.hunt;
      break;
    case 'search':
      base = mv.search;
      break;
    case 'observed':
      base = mv.observed ?? 0.2;
      break;
    case 'imitation':
      base = mv.imitation ?? mv.patrol;
      break;
    default:
      base = mv.patrol;
      break;
  }
  if (ghost === 'hollow' && (kind === 'patrol' || kind === 'search')) {
    const light = clamp(opts.light ?? 0.5, 0, 1);
    const dark = mv.darkPatrol ?? mv.patrol;
    const lit = mv.illuminated ?? mv.patrol;
    base = lit + (dark - lit) * (1 - light);
  }
  const out = base * mul;
  return mv.maxHunt ? Math.min(out, mv.maxHunt) : out;
}

/** Default (AI) ability cadence for a ghost+personality combination. */
export function abilityBudget(ghost: GhostId, personality: GhostPersonality): { rate: number; cooldownMul: number } {
  const pers = PERSONALITIES[personality];
  // Aggressive/deceptive ghosts spend abilities more often; patient ones hold them.
  return { rate: pers.abilityRate, cooldownMul: 1 / Math.max(0.5, pers.abilityRate) };
}
