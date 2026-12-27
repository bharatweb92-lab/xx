/**
 * V0.4 — investigation: eight tools, a data-driven evidence matrix and the
 * identification rules that tell a survivor which ghost is hunting them.
 *
 * Design rules enforced here:
 *  - every ghost has exactly one CONFIRMED fingerprint (two confirmed clues)
 *    plus a set of WEAK clues shared with other ghosts, so a single reading
 *    never identifies anything;
 *  - atmospheric noise (cold spots, radio hiss, single EMF spike) can never
 *    confirm an unrelated ghost;
 *  - the matrix is data only — the server validates each discovery against the
 *    live ghost and only then writes it into the shared journal.
 */
import type { GhostId } from './GhostTypes.js';
import { GHOST_IDS, GHOST_TYPES } from './GhostTypes.js';

export type EvidenceTool =
  | 'emf'
  | 'thermometer'
  | 'radio'
  | 'uv'
  | 'camera'
  | 'motion'
  | 'sound'
  | 'journal';

export interface EvidenceToolDef {
  id: EvidenceTool;
  name: string;
  short: string;
  key: string;
  description: string;
  /** Charge model: 'battery' drains while active, 'uses' is per trigger. */
  resource: 'none' | 'battery' | 'uses';
  maxCharge: number;
  /** Seconds of active use per charge unit (battery tools). */
  descriptionShort?: string;
  xp: number;
}

export const EVIDENCE_TOOLS: Record<EvidenceTool, EvidenceToolDef> = {
  emf: {
    id: 'emf',
    name: 'ELECTROMAGNETIC READER',
    short: 'EMF',
    key: '5',
    description: 'Five-level electromagnetic activity meter. Level 5 only reads when a ghost is genuinely close and active.',
    resource: 'battery',
    maxCharge: 100,
    xp: 10,
  },
  thermometer: {
    id: 'thermometer',
    name: 'DIGITAL THERMOMETER',
    short: 'TEMP',
    key: '6',
    description: 'Room temperature in tenths of a degree. Supernatural cold zones read far below ambient.',
    resource: 'battery',
    maxCharge: 100,
    xp: 10,
  },
  radio: {
    id: 'radio',
    name: 'SPIRIT RADIO',
    short: 'RADIO',
    key: '7',
    description: 'Sweeps for supernatural responses and answers with pre-recorded words. Never uses a microphone.',
    resource: 'battery',
    maxCharge: 100,
    xp: 15,
  },
  uv: {
    id: 'uv',
    name: 'UV FLASHLIGHT',
    short: 'UV',
    key: '8',
    description: 'Reveals residue, handprints and disturbed documents left by supernatural activity.',
    resource: 'battery',
    maxCharge: 100,
    xp: 15,
  },
  camera: {
    id: 'camera',
    name: 'PHOTOGRAPHIC CAMERA',
    short: 'CAMERA',
    key: '9',
    description: 'Captures in-game evidence. Twelve exposures per match; the gallery stays on this device.',
    resource: 'uses',
    maxCharge: 12,
    xp: 40,
  },
  motion: {
    id: 'motion',
    name: 'MOTION SENSOR',
    short: 'MOTION',
    key: '0',
    description: 'Place up to three sensors. They report supernatural movement inside 9 m and can be picked back up.',
    resource: 'uses',
    maxCharge: 3,
    xp: 20,
  },
  sound: {
    id: 'sound',
    name: 'SOUND DETECTOR',
    short: 'SOUND',
    key: '-',
    description: 'Directional read-out of abnormal game-generated audio. Nothing from the real world is ever captured.',
    resource: 'battery',
    maxCharge: 100,
    xp: 15,
  },
  journal: {
    id: 'journal',
    name: 'GHOST JOURNAL',
    short: 'JOURNAL',
    key: 'J',
    description: 'The investigation notebook: descriptions, collected evidence, suspected ghost, weaknesses and teammate findings.',
    resource: 'none',
    maxCharge: 0,
    xp: 0,
  },
};

export const TOOL_ORDER: readonly EvidenceTool[] = ['emf', 'thermometer', 'radio', 'uv', 'camera', 'motion', 'sound', 'journal'];

/** ---------------------------------------------------------------- evidence ids */

export type EvidenceId =
  // Headmaster
  | 'moving_chalk'
  | 'attendance_register'
  | 'bell_activity'
  // Hollow
  | 'emf_surge'
  | 'cold_zone'
  | 'shadow_residue'
  // Echo
  | 'radio_interference'
  | 'direction_anomaly'
  | 'phantom_door'
  // Observer
  | 'motion_anomaly'
  | 'photo_silhouette'
  | 'observation_shift'
  // Imitator
  | 'duplicate_silhouette'
  | 'distorted_photo'
  | 'inconsistent_reflection';

export interface EvidenceDef {
  id: EvidenceId;
  ghost: GhostId;
  name: string;
  clue: string;
  tool: EvidenceTool;
  /** Confirmed evidence counts towards identification; weak evidence is a hint. */
  strength: 'weak' | 'confirmed';
  /** Reading threshold the tool must reach for this evidence to be recorded. */
  threshold: number;
  xp: number;
}

export const EVIDENCE_DEFS: Record<EvidenceId, EvidenceDef> = {
  moving_chalk: { id: 'moving_chalk', ghost: 'headmaster', name: 'Moving chalk', clue: 'A stick of chalk slides across a desk on its own.', tool: 'camera', strength: 'confirmed', threshold: 0.6, xp: 30 },
  attendance_register: { id: 'attendance_register', ghost: 'headmaster', name: 'Register anomaly', clue: 'The attendance register has a new name in yesterday\'s handwriting.', tool: 'uv', strength: 'confirmed', threshold: 0.6, xp: 30 },
  bell_activity: { id: 'bell_activity', ghost: 'headmaster', name: 'Bell activity', clue: 'The bell rope is still moving, and the bell has no clapper.', tool: 'sound', strength: 'weak', threshold: 0.5, xp: 10 },

  emf_surge: { id: 'emf_surge', ghost: 'hollow', name: 'EMF surge', clue: 'The reader spikes to five with no wiring nearby.', tool: 'emf', strength: 'confirmed', threshold: 0.75, xp: 30 },
  cold_zone: { id: 'cold_zone', ghost: 'hollow', name: 'Cold zone', clue: 'A room reads nine degrees below the corridor outside it.', tool: 'thermometer', strength: 'confirmed', threshold: 0.7, xp: 30 },
  shadow_residue: { id: 'shadow_residue', ghost: 'hollow', name: 'Shadow residue', clue: 'Something darker than the shadow it sits in, and it does not move when the light does.', tool: 'uv', strength: 'weak', threshold: 0.55, xp: 10 },

  radio_interference: { id: 'radio_interference', ghost: 'echo', name: 'Radio interference', clue: 'The sweep answers every question with the same word, half a second late.', tool: 'radio', strength: 'confirmed', threshold: 0.7, xp: 30 },
  direction_anomaly: { id: 'direction_anomaly', ghost: 'echo', name: 'Directional anomaly', clue: 'The detector points left; the sound is on the right.', tool: 'sound', strength: 'confirmed', threshold: 0.65, xp: 30 },
  phantom_door: { id: 'phantom_door', ghost: 'echo', name: 'Phantom door', clue: 'A door you clearly heard open is still shut, and cold to the touch.', tool: 'camera', strength: 'weak', threshold: 0.5, xp: 10 },

  motion_anomaly: { id: 'motion_anomaly', ghost: 'observer', name: 'Motion anomaly', clue: 'A sensor reports movement only while nobody is looking at it.', tool: 'motion', strength: 'confirmed', threshold: 0.65, xp: 30 },
  photo_silhouette: { id: 'photo_silhouette', ghost: 'observer', name: 'Photographic silhouette', clue: 'The photograph shows a grey figure that was not there when the shutter opened.', tool: 'camera', strength: 'confirmed', threshold: 0.7, xp: 40 },
  observation_shift: { id: 'observation_shift', ghost: 'observer', name: 'Observation shift', clue: 'It stands closer every time you look back, and exactly as far as when you do not.', tool: 'thermometer', strength: 'weak', threshold: 0.5, xp: 10 },

  duplicate_silhouette: { id: 'duplicate_silhouette', ghost: 'imitator', name: 'Duplicate silhouette', clue: 'Two of the same teammate, one of them wrong at the shoulder.', tool: 'camera', strength: 'confirmed', threshold: 0.7, xp: 40 },
  distorted_photo: { id: 'distorted_photo', ghost: 'imitator', name: 'Distorted photograph', clue: 'The face resolves a frame after the body does.', tool: 'camera', strength: 'confirmed', threshold: 0.65, xp: 40 },
  inconsistent_reflection: { id: 'inconsistent_reflection', ghost: 'imitator', name: 'Inconsistent reflection', clue: 'A reflection that does not carry a flashlight.', tool: 'uv', strength: 'weak', threshold: 0.5, xp: 10 },
};

export const EVIDENCE_LIST: readonly EvidenceDef[] = Object.values(EVIDENCE_DEFS);

export function evidenceForGhost(ghost: GhostId): EvidenceDef[] {
  return EVIDENCE_LIST.filter((e) => e.ghost === ghost);
}

/** The two confirmed clues that positively identify a ghost. */
export function confirmedEvidence(ghost: GhostId): EvidenceDef[] {
  return evidenceForGhost(ghost).filter((e) => e.strength === 'confirmed');
}

/**
 * Identification from a set of collected evidence ids.
 * Returns every candidate ranked by score, so the journal can show "suspected"
 * long before "identified" — one confirmed clue is never enough.
 */
export interface IdentificationResult {
  candidates: { ghost: GhostId; score: number; confirmed: number; weak: number }[];
  /** The ghost, only when a ghost has both confirmed clues and no rival. */
  identified: GhostId | null;
  /** The strongest candidate while identification is incomplete. */
  suspected: GhostId | null;
}

export function identifyGhost(collected: readonly EvidenceId[]): IdentificationResult {
  const set = new Set(collected);
  const candidates = GHOST_IDS.map((ghost) => {
    let confirmed = 0;
    let weak = 0;
    for (const def of evidenceForGhost(ghost)) {
      if (!set.has(def.id)) continue;
      if (def.strength === 'confirmed') confirmed++;
      else weak++;
    }
    // Two confirmed clues = a full fingerprint; weak clues add confidence only.
    const needed = confirmedEvidence(ghost).length;
    const score = Math.min(1, confirmed / Math.max(1, needed)) * 0.85 + Math.min(0.15, weak * 0.05);
    return { ghost, score: Math.round(score * 100) / 100, confirmed, weak };
  }).sort((a, b) => b.score - a.score);

  const top = candidates[0];
  const second = candidates[1];
  const identified =
    top && top.confirmed >= confirmedEvidence(top.ghost).length && top.score >= 0.85 && (!second || second.score < top.score - 0.1)
      ? top.ghost
      : null;
  const suspected = !identified && top && top.score > 0.12 ? top.ghost : null;
  return { candidates, identified, suspected };
}

/** XP table for the investigation loop (server-clamped, per match). */
export const INVESTIGATION_XP = {
  minorClue: 10,
  confirmedEvidence: 30,
  correctIdentification: 100,
  photograph: 40,
  teammateHelp: 20,
  investigateAndEscape: 150,
  /** Per-evidence cap so a single clue cannot be farmed. */
  maxPerEvidence: 1,
} as const;

/** Ambient readings for the tools when no ghost is near (fake-looking but fair). */
export const AMBIENT = {
  emfBase: 1,
  emfJitter: 0.35,
  temperatureBase: 24.5,
  temperatureJitter: 0.6,
  radioHiss: 0.2,
} as const;

/** Names the journal shows before anything is confirmed. */
export function ghostTitle(ghost: GhostId): string {
  return GHOST_TYPES[ghost].name;
}
