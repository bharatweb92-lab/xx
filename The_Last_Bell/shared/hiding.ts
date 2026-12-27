/**
 * V0.5.3 "FEEL THE FEAR" — hiding as a real mechanic.
 *
 * V0.5.1 hiding was a teleport: the camera snapped to a spot and the player became
 * invisible. V0.5.3 gives every hiding place a *kind* with its own transition
 * length, eye height, cover quality and noise signature, so entering a metal
 * cupboard feels different from sliding under a teacher's desk — and so the ghost
 * can reason about them differently.
 *
 * The geometry comes from the hiding spots the school already has
 * (`shared/map.ts` + `shared/levels.ts`); this module adds the behaviour and
 * validates that every place is enterable and leavable without getting stuck.
 */
import { HIDING_SPOTS } from './map.js';
import { LEVEL_HIDING_SPOTS, LEVEL_BY_ID, LEVEL_ROOM_BY_ID, type LevelId } from './levels.js';
import { isWalkableAt } from './navigation.js';

export type HideKind =
  | 'metal-cupboard'
  | 'wooden-cabinet'
  | 'under-desk'
  | 'under-bench'
  | 'cubicle'
  | 'curtains'
  | 'shelves'
  | 'bus-seats'
  | 'under-stairs'
  | 'water-tank';

export interface HideProfile {
  kind: HideKind;
  /** Fully enclosed places cannot be seen into at all from outside. */
  enclosed: boolean;
  /** Seconds to get in / out (the camera moves, it does not snap). */
  enterSeconds: number;
  exitSeconds: number;
  /** Eye height while hidden, above the floor. */
  eyeHeight: number;
  /** 0..1 — how much of the ghost's line of sight this place removes. */
  cover: number;
  /** Multiplier applied to noise the hider makes (a cupboard muffles you). */
  noiseMul: number;
  /** How far the head may turn inside (radians). */
  headRoom: number;
  /** Short, physical label used by the prompt. */
  label: string;
}

export const HIDE_PROFILES: Readonly<Record<HideKind, HideProfile>> = {
  'metal-cupboard': { kind: 'metal-cupboard', enclosed: true, enterSeconds: 0.85, exitSeconds: 0.6, eyeHeight: 1.35, cover: 0.92, noiseMul: 0.45, headRoom: 0.5, label: 'Cupboard' },
  'wooden-cabinet': { kind: 'wooden-cabinet', enclosed: true, enterSeconds: 0.9, exitSeconds: 0.65, eyeHeight: 1.3, cover: 0.9, noiseMul: 0.5, headRoom: 0.45, label: 'Cabinet' },
  'under-desk': { kind: 'under-desk', enclosed: false, enterSeconds: 0.7, exitSeconds: 0.6, eyeHeight: 0.68, cover: 0.55, noiseMul: 0.7, headRoom: 0.9, label: 'Under the desk' },
  'under-bench': { kind: 'under-bench', enclosed: false, enterSeconds: 0.65, exitSeconds: 0.6, eyeHeight: 0.6, cover: 0.45, noiseMul: 0.75, headRoom: 0.85, label: 'Under the bench' },
  cubicle: { kind: 'cubicle', enclosed: true, enterSeconds: 0.8, exitSeconds: 0.6, eyeHeight: 1.45, cover: 0.88, noiseMul: 0.55, headRoom: 0.6, label: 'Cubicle' },
  curtains: { kind: 'curtains', enclosed: false, enterSeconds: 0.6, exitSeconds: 0.6, eyeHeight: 1.6, cover: 0.35, noiseMul: 1, headRoom: 0.7, label: 'Behind the curtains' },
  shelves: { kind: 'shelves', enclosed: false, enterSeconds: 0.6, exitSeconds: 0.6, eyeHeight: 1.5, cover: 0.5, noiseMul: 0.95, headRoom: 0.75, label: 'Behind the shelves' },
  'bus-seats': { kind: 'bus-seats', enclosed: false, enterSeconds: 0.6, exitSeconds: 0.6, eyeHeight: 0.85, cover: 0.5, noiseMul: 0.8, headRoom: 0.8, label: 'Behind the seats' },
  'under-stairs': { kind: 'under-stairs', enclosed: false, enterSeconds: 0.6, exitSeconds: 0.6, eyeHeight: 1.1, cover: 0.6, noiseMul: 0.85, headRoom: 0.7, label: 'Under the stairs' },
  'water-tank': { kind: 'water-tank', enclosed: false, enterSeconds: 0.6, exitSeconds: 0.6, eyeHeight: 1.4, cover: 0.4, noiseMul: 1, headRoom: 0.9, label: 'Behind the tank' },
};

/** Level hiding-spot kinds map onto the ten behaviours above. */
const KIND_MAP: Record<string, HideKind> = {
  cupboard: 'metal-cupboard',
  cabinet: 'wooden-cabinet',
  desk: 'under-desk',
  cubicle: 'cubicle',
  curtain: 'curtains',
  shelf: 'shelves',
  bus: 'bus-seats',
  understair: 'under-stairs',
  tank: 'water-tank',
  shelter: 'water-tank',
  bench: 'under-bench',
};

/** Ground-floor spots have no kind in the map: read them from their room. */
function kindForGroundRoom(room: string): HideKind {
  if (room.includes('washroom')) return 'cubicle';
  if (room.includes('storage') || room.includes('principal') || room.includes('staff')) return 'wooden-cabinet';
  return 'metal-cupboard';
}

export interface HideSpot {
  id: string;
  kind: HideKind;
  level: LevelId;
  room: string;
  /** Where the camera ends up. */
  x: number;
  z: number;
  yaw: number;
  /** Where the player stands before entering (validated walkable). */
  standX: number;
  standZ: number;
  capacity: number;
  profile: HideProfile;
}

function build(): HideSpot[] {
  const out: HideSpot[] = [];
  for (const h of HIDING_SPOTS) {
    const kind = kindForGroundRoom(h.room);
    const profile = HIDE_PROFILES[kind];
    // Stand one metre out from the spot, away from the wall it hugs.
    const standX = h.x + Math.sin(h.yaw);
    // Approach the storage door at an angle to clear the end of the shelving.
    const standZ = h.z + (kind==='cubicle'?1.15:h.room==='storage'?-.55:0);
    out.push({
      id: h.id,
      kind,
      level: 'ground',
      room: h.room,
      x: h.x,
      z: h.z,
      yaw: -h.yaw,
      standX: isWalkableAt('ground', standX, standZ) ? standX : h.x,
      standZ: isWalkableAt('ground', standX, standZ) ? standZ : h.z,
      capacity: 1,
      profile,
    });
  }
  for (const h of LEVEL_HIDING_SPOTS) {
    const kind = KIND_MAP[h.kind] ?? 'wooden-cabinet';
    const profile = HIDE_PROFILES[kind];
    const standX = h.x + Math.cos(h.yaw) * 1.0;
    const standZ = h.z - Math.sin(h.yaw) * 1.0;
    const ok = isWalkableAt(h.level, standX, standZ);
    out.push({
      id: h.id,
      kind,
      level: h.level,
      room: LEVEL_ROOM_BY_ID[h.room] ? h.room : h.room,
      x: h.x,
      z: h.z,
      yaw: h.yaw,
      standX: ok ? standX : h.x,
      standZ: ok ? standZ : h.z,
      capacity: Math.max(1, h.capacity ?? 1),
      profile,
    });
  }
  return out;
}

export const HIDE_SPOTS: readonly HideSpot[] = Object.freeze(build());

export const HIDE_COUNTS = (() => {
  const byKind: Record<string, number> = {};
  const byLevel: Record<string, number> = {};
  for (const s of HIDE_SPOTS) {
    byKind[s.kind] = (byKind[s.kind] ?? 0) + 1;
    byLevel[s.level] = (byLevel[s.level] ?? 0) + 1;
  }
  return { total: HIDE_SPOTS.length, byKind, byLevel, enclosed: HIDE_SPOTS.filter((s) => s.profile.enclosed).length };
})();

export function hideSpotById(id: string): HideSpot | undefined {
  return HIDE_SPOTS.find((s) => s.id === id);
}

/** Every hiding place must be enterable, leavable and on a real level. */
export function validateHideSpots(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const s of HIDE_SPOTS) {
    if (seen.has(s.id)) problems.push(`duplicate hiding spot ${s.id}`);
    seen.add(s.id);
    if (!LEVEL_BY_ID[s.level]) problems.push(`${s.id}: unknown level ${s.level}`);
    if (!isWalkableAt(s.level, s.standX, s.standZ)) problems.push(`${s.id}: no standing room to enter`);
    if (s.capacity < 1) problems.push(`${s.id}: zero capacity`);
    if (!(s.profile.cover > 0 && s.profile.cover < 1)) problems.push(`${s.id}: bad cover ${s.profile.cover}`);
    if (s.profile.enterSeconds <= 0 || s.profile.exitSeconds <= 0) problems.push(`${s.id}: bad transition`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Occupancy and transitions
// ---------------------------------------------------------------------------

export type HideResult = 'ok' | 'occupied' | 'wrong-floor' | 'too-far' | 'already-hidden';

/** May this player enter this spot right now? */
export function canEnterHide(
  spot: HideSpot,
  player: { x: number; z: number; level: string; hiding: boolean },
  occupants: number,
): HideResult {
  if (player.hiding) return 'already-hidden';
  if (player.level !== spot.level) return 'wrong-floor';
  if (occupants >= spot.capacity) return 'occupied';
  const d = Math.hypot(player.x - spot.standX, player.z - spot.standZ);
  if (d > 2.2) return 'too-far';
  return 'ok';
}

export interface HideTransition {
  /** 0..1 through the move (0 = at the stand point, 1 = settled inside). */
  t: number;
  /** Where the camera sits at t. */
  eyeHeight: number;
}

/**
 * The camera path of an entry (dir = 1) or exit (dir = -1). Height eases from the
 * standing eye height to the spot's own eye height, so a desk dip reads as a
 * crouch-and-slide rather than a teleport.
 */
export function hideTransition(spot: HideSpot, elapsed: number, dir: 1 | -1, standEye = 1.65): HideTransition {
  const seconds = dir === 1 ? spot.profile.enterSeconds : spot.profile.exitSeconds;
  const raw = Math.max(0, Math.min(1, elapsed / seconds));
  const t = dir === 1 ? raw : 1 - raw;
  const eased = t * t * (3 - 2 * t); // smoothstep: no snap at either end
  return { t: eased, eyeHeight: standEye + (spot.profile.eyeHeight - standEye) * eased };
}

/** How visible a hidden player is to a ghost at `distance`, 0 = hidden. */
export function concealment(spot: HideSpot, distance: number, moving: boolean): number {
  const base = spot.profile.cover;
  // Movement gives you away; being close does too.
  const moveMul = moving ? 0.55 : 1;
  const distMul = distance < 2.5 ? 0.75 : 1;
  return Math.max(0, Math.min(1, base * moveMul * distMul));
}

/** Noise the hider makes is muffled by the enclosure. */
export function hideNoise(spot: HideSpot, noise: number): number {
  return noise * spot.profile.noiseMul;
}
