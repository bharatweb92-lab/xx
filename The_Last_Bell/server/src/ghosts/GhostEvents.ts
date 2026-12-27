/**
 * V0.4 — the contract between the ghost brain and the room.
 *
 * The brain never touches Colyseus, never sends a message and never writes the
 * schema. It returns a list of typed events and the room applies them. That
 * keeps every supernatural decision server-authoritative, replayable and
 * unit-testable without a network.
 */
import type { GhostState, PlayerState, DifficultyConfig } from '../../../shared/constants.js';
import type { LevelId } from '../../../shared/levels.js';
import type { AiAbilityId, GhostId, GhostPersonality } from '../../../shared/ghosts/GhostTypes.js';
import type { NoiseEvent } from '../../../shared/noise.js';
import type { EvidenceId } from '../../../shared/ghosts/GhostEvidence.js';

/** A survivor as the ghost may perceive them (authoritative room data). */
export interface GhostPlayerView {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  room: string;
  state: number;
  sprinting: boolean;
  crouching: boolean;
  moving: boolean;
  hidingSpotId: string;
  flashlightOn: boolean;
  /** 0..1 brightness of the room the survivor is standing in. */
  light: number;
  /** True when this survivor is genuinely looking at the ghost (server-validated). */
  observing: boolean;
  /** Seconds until revive/hit protection ends. */
  protection: number;
  connected: boolean;
}

export interface GhostWorldV4 {
  players: GhostPlayerView[];
  /** doorId -> state. */
  doors: ReadonlyMap<string, { open: boolean; locked: boolean; cursed?: boolean;brace?:number }>;
  /** Noise events produced since the last tick. */
  noises: readonly NoiseEvent[];
  difficulty: DifficultyConfig;
  time: number;
  dt: number;
  /** Facility state. */
  powerOn: boolean;
  generatorRunning: boolean;
  /** Rooms currently blacked out (zone ids). */
  blackoutZones: ReadonlySet<string>;
  /** 0..1 progress of the survivors (fuses/generator/key). */
  progress: number;
  /** Hidden match pressure −1..1 from GhostBalance. */
  pressure: number;
  /** Rooms with anchors, used by abilities that relocate or create decoys. */
  rooms: { id: string; x: number; y: number; z: number; level: LevelId; indoor: boolean; light: number }[];
  /** Dark anchor points for the Hollow (precomputed by the room per play area). */
  darkAnchors?: { x: number; y: number; z: number; level: LevelId; light: number }[];
  /** Nav waypoints per level, for decoy paths and patrol variety. */
  waypoints?: { x: number; y: number; z: number; level: LevelId; room: string }[];
  /** True during the role reveal / countdown. */
  frozen?: boolean;
  doorEscapeTactics?:boolean;
}

export type GhostEventV4 =
  | {type:'caughtHiding'|'cupboardWarning';targetId:string;spotId:string}
  | { type: 'attack'; targetId: string }
  | { type: 'doorOpened'; doorId: string }
  | { type: 'stateChange'; from: GhostState; to: GhostState }
  | { type: 'wake' }
  | { type: 'huntStart'; targetId: string }
  | { type: 'huntEnd' }
  | { type: 'warning'; warningId: string; name: string; cue: string; duration: number; targetId: string }
  | { type: 'ability'; ability: AiAbilityId; payload: AbilityPayload }
  | { type: 'visible'; visible: boolean }
  | { type: 'imitationStart'; targetId: string; name: string; color: string }
  | { type: 'imitationEnd' }
  | { type: 'noise'; noise: NoiseEvent }
  | { type: 'evidence'; evidence: EvidenceId; x: number; y: number; z: number; level: LevelId; room: string }
  | { type: 'debug'; note: string };

/** Payload variants the room knows how to apply. */
export interface AbilityPayload {
  /** World target (teleport, decoys, drain anchor). */
  x?: number;
  y?: number;
  z?: number;
  level?: LevelId;
  /** Player target (lockdown target, attendance call, imitation). */
  targetId?: string;
  /** Door ids (lockdown). */
  doors?: string[];
  /** Zone id (power drain / blackout). */
  zone?: string;
  /** Duration in seconds, already balance-adjusted. */
  duration?: number;
  /** Free text for announcements. */
  text?: string;
  /** Navigation path for decoys (false footsteps, duplicates). */
  path?: { x: number; y: number; z: number; level: LevelId }[];
  /** What the decoy should look like. */
  look?: 'ghost' | 'teammate' | 'light' | 'figure';
  /** Player the decoy copies. */
  copyId?: string;
}

/**
 * Structural handle a per-ghost strategy may call. Implemented by GhostBase, so
 * strategy files never import the brain (no runtime import cycle).
 */
export interface GhostBrainHandle {
  readonly ghost: GhostId;
  x: number;
  z: number;
  y: number;
  level: LevelId;
  yaw: number;
  state: GhostState;
  targetId: string;
  /** Plain-language reason for the current decision (debug panel). */
  intent: string;
  /** Seconds since the current state began. */
  stateTime: number;
  /** Roll a deterministic number. */
  random(): number;
  /** Push an event for the room to apply. */
  emit(ev: GhostEventV4): void;
  /** Commit to a state (respects the FSM guard table). */
  transition(to: GhostState, reason: string): boolean;
  /** Walk to a world point (plans a path). */
  goTo(x: number, z: number, level?: LevelId): boolean;
  /** Freeze movement for `seconds` (watching, waiting, listening). */
  hold(seconds: number): void;
  /** Spend an ability: enforces per-ability cooldown. Returns false if refused. */
  tryAbility(id: AiAbilityId): boolean;
  /** Current ability cooldown remaining (seconds). */
  cooldownOf(id: AiAbilityId): number;
  /** Nearest player that the ghost currently knows about (identity-safe). */
  nearestKnownPlayer(): GhostPlayerView | null;
  /** Players the ghost has positively identified this instant. */
  visiblePlayers(): GhostPlayerView[];
  /** Loudest recent noise the ghost heard. */
  lastHeard(): { x: number; z: number; level: LevelId; confidence: number } | null;
  /** Set the readable intent line shown in the debug panel. */
  setIntent(text: string): void;
  /** Room brightness under the ghost (0..1). */
  ambientLight(): number;
  /** Bounded, decaying memory of everything this ghost has observed. */
  readonly memory: {
    profile(): { sprinty: number; hiders: number; grouped: number; baited: number; fastProgress: number; struggling: number; searchAccuracy: number };
    suspiciousHidingSpots(time: number, min?: number): { spotId: string; suspicion: number }[];
    roomActivity(room: string): number;
    hotRooms(limit?: number): { room: string; score: number }[];
  };
  /** Build a decoy event that walks a real navigation path. */
  decoy(
    kind: 'figure' | 'teammate' | 'light',
    from: { x: number; y: number; z: number; level: LevelId },
    look: AbilityPayload['look'],
    copyId?: string,
  ): GhostEventV4;
}

export interface GhostStrategyContext {
  brain: GhostBrainHandle;
  view: GhostWorldV4;
  dt: number;
  time: number;
}

export interface GhostStrategy {
  readonly id: GhostId;
  /** Optional per-tick ability/behaviour logic. Runs AFTER the FSM. */
  tick?(ctx: GhostStrategyContext): void;
  /** Movement speed override for a state. */
  speed?(state: GhostState, base: number, ctx: GhostStrategyContext): number;
  /** Nudge target-selection scores (utility AI). */
  scoreTarget?(player: GhostPlayerView, score: number, ctx: GhostStrategyContext): number;
  /** Called once when a hunt begins, before the warning is broadcast. */
  onHuntStart?(ctx: GhostStrategyContext & { targetId: string }): void;
  /** Called when the ghost loses its target. */
  onLostTarget?(ctx: GhostStrategyContext): void;
  /** Search priority hint (0..1) for a hiding spot the ghost is considering. */
  hidingBias?(spotId: string): number;
}

/** Helper: human-readable state names for logs, the debug panel and the HUD. */
export const GHOST_STATE_NAMES: Record<number, string> = {
  0: 'DORMANT',
  1: 'PATROL',
  2: 'INVESTIGATE',
  3: 'STALK',
  4: 'SEARCH',
  5: 'CHASE',
  6: 'ATTACK',
  7: 'COOLDOWN',
  8: 'OBSERVE',
  9: 'LISTEN',
  10: 'DECEIVE',
  11: 'MANIFEST',
  12: 'HUNT_WARNING',
  13: 'HUNT',
  14: 'RETREAT',
  15: 'RECOVERY',
};

export function stateName(state: GhostState | number): string {
  return GHOST_STATE_NAMES[state as number] ?? 'UNKNOWN';
}

/** Re-export for convenience in strategy files. */
export type { GhostState, PlayerState, DifficultyConfig, GhostPersonality, GhostId, AiAbilityId };
