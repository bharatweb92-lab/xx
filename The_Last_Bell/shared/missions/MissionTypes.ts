/**
 * V0.5 — THE MISSION FRAMEWORK (shared types).
 *
 * A mission is DATA: a list of steps whose progress is derived from the real
 * world (positions, inventories, opened searchables, evidence, sensors, puzzle
 * state, carried crates, powered zones). Nothing here is decorative and nothing
 * is completed by a client flag — the server evaluates every step and owns every
 * lifecycle transition (`ALLOWED_TRANSITIONS`).
 *
 * Step kinds are deliberately small and compositional so all fifty missions are
 * built from the same twelve verified verbs instead of bespoke scripts:
 *
 *   reach    · stand in a place
 *   interact · hold a control for N seconds
 *   puzzle   · solve a real, generated, server-validated puzzle
 *   search   · open N searchable objects in the given rooms
 *   deliver  · bring an item type to a place
 *   evidence · confirm N investigation clues
 *   sensor   · record N triggers on deployed sensors
 *   survive  · stay alive (and present) for N seconds under a condition
 *   sync     · two places held at the same time (sequential for a solo player)
 *   carry    · move a heavy crate from A to B
 *   wait     · a timed window (lockdowns, generator spin-up)
 */
import type { LevelId } from '../levels.js';
import type { NoiseKind } from '../noise.js';
import type { ItemType } from '../constants.js';
import type { EvidenceId } from '../ghosts/GhostEvidence.js';
import type { PuzzleDifficulty, PuzzleKind } from '../puzzles/PuzzleTypes.js';

export type MissionId = string;

export type MissionCategory = 'electrical' | 'investigation' | 'cooperative' | 'exploration' | 'supernatural';

export const MISSION_CATEGORIES: readonly MissionCategory[] = [
  'electrical',
  'investigation',
  'cooperative',
  'exploration',
  'supernatural',
];

export const CATEGORY_LABELS: Record<MissionCategory, string> = {
  electrical: 'Electrical & Power',
  investigation: 'Investigation & Mystery',
  cooperative: 'Cooperative',
  exploration: 'Exploration & Environment',
  supernatural: 'Supernatural & High Risk',
};

// --------------------------------------------------------------- lifecycle

export type MissionStatus =
  | 'unavailable'
  | 'locked'
  | 'available'
  | 'discovered'
  | 'active'
  | 'inProgress'
  | 'interrupted'
  | 'completed'
  | 'failed'
  | 'recoverable';

export const MISSION_STATUSES: readonly MissionStatus[] = [
  'unavailable',
  'locked',
  'available',
  'discovered',
  'active',
  'inProgress',
  'interrupted',
  'completed',
  'failed',
  'recoverable',
];

/**
 * The ONLY legal transitions. Anything else is rejected by the server, which is
 * what stops a client from "completing" a mission it never touched.
 */
export const ALLOWED_TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  unavailable: ['locked', 'available'],
  locked: ['available'],
  available: ['discovered', 'active', 'unavailable', 'locked'],
  discovered: ['active', 'available', 'inProgress'],
  active: ['inProgress', 'interrupted', 'failed', 'completed', 'recoverable'],
  inProgress: ['completed', 'interrupted', 'failed', 'recoverable'],
  interrupted: ['inProgress', 'active', 'recoverable', 'failed'],
  completed: [],
  failed: ['recoverable'],
  recoverable: ['inProgress', 'active', 'failed', 'completed'],
};

export function canTransition(from: MissionStatus, to: MissionStatus): boolean {
  if (from === to) return false;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Statuses that keep ticking. */
export const LIVE_STATUSES: readonly MissionStatus[] = ['active', 'inProgress', 'interrupted', 'recoverable'];

// ------------------------------------------------------------------- steps

export type MissionStepKind =
  | 'reach'
  | 'interact'
  | 'puzzle'
  | 'search'
  | 'deliver'
  | 'evidence'
  | 'sensor'
  | 'survive'
  | 'sync'
  | 'carry'
  | 'wait';

export interface MissionStepDef {
  id: string;
  kind: MissionStepKind;
  /** Short HUD line ("Hold the breaker shut"). */
  label: string;
  /** Long instruction for the journal. */
  detail: string;
  /** How many separate world points to bind (2+ means "at each of these"). */
  points?: number;
  /** puzzle steps */
  puzzle?: PuzzleKind;
  puzzleDifficulty?: PuzzleDifficulty;
  /** interact steps: hold seconds; survive/wait/sync: duration */
  seconds?: number;
  /** sync steps: how long both controls must be held together. */
  window?: number;
  /** search / sensor / evidence counts */
  count?: number;
  /** deliver: which item type must be carried to the point */
  item?: ItemType;
  /** evidence: the accepted clue ids (any `count` of them) */
  evidence?: EvidenceId[];
  /** zones this step prefers — room ids, or `level:<id>` tokens */
  zonePool?: string[];
  /** Radius (metres) that counts as "at" a bound point. */
  radius?: number;
  /** Other steps that can satisfy this one instead (alternative solutions). */
  alternatives?: string[];
}

export interface MissionReward {
  kind: 'xp' | 'item' | 'power' | 'lighting' | 'route' | 'reveal' | 'calm' | 'capacity';
  amount?: number;
  item?: ItemType;
  zone?: string;
  route?: string;
  text: string;
}

export interface MissionFailureRule {
  /** Seconds after activation before the mission fails (0 = untimed). */
  timeout?: number;
  /** Losing all interactors drops it to `interrupted` instead of `failed`. */
  interruptible: boolean;
  /** Every alive survivor being downed fails it. */
  onAllDowned?: boolean;
}

export interface MissionRecoveryRule {
  kind: 'retry' | 'alternate' | 'autoProgress';
  description: string;
  /** Seconds the recovery costs (or how long the auto-progress takes). */
  seconds: number;
}

export interface MissionDefinition {
  id: MissionId;
  name: string;
  category: MissionCategory;
  short: string;
  /** Paragraph shown in the journal when discovered. */
  brief: string;
  /** Concrete instructions, one per line. */
  instructions: string[];
  /** 1 (gentle) … 5 (brutal). Drives puzzle difficulty and step counts. */
  difficulty: 1 | 2 | 3 | 4 | 5;
  minSurvivors: number;
  maxSurvivors: number;
  /** Room ids / level tokens that must be reachable for this mission to exist. */
  requiredZones: string[];
  requiredItems: ItemType[];
  /** Interaction points the generator must bind. */
  points: number;
  prerequisites: MissionId[];
  /** Human-readable alternative completion ("or restore the backup generator"). */
  alternativeText: string;
  /** 'all' = every step; 'any' = one of the alternative steps is enough. */
  mode: 'all' | 'any';
  steps: MissionStepDef[];
  /** Rough time a competent team needs, seconds. */
  estSeconds: number;
  /** Loudest noise this mission makes while in progress. */
  noise: NoiseKind;
  noiseRadius?: number;
  /** Compatibility with the ghost modes. */
  ghostCompat: 'any' | 'classicOnly' | 'huntOnly';
  rewards: MissionReward[];
  failure: MissionFailureRule;
  recovery: MissionRecoveryRule;
  /** Can appear in an optional slot. */
  optional: boolean;
  /** Can appear in a major (mandatory) slot. */
  major: boolean;
  random: { symbols?: number; clues?: number; comboLength?: number; variants?: number };
  /** Escape route this mission opens when completed ('' = none). */
  unlocksRoute?: string;
  /** Hidden until discovered (no HUD entry before that). */
  hidden?: boolean;
  /** Missions that cannot appear together with this one. */
  excludes?: MissionId[];
  /** Power zone this mission restores, when it is an electrical mission. */
  powersZone?: string;
  /** Markdown-free tags for the UI filter row. */
  tags?: string[];
}

// ---------------------------------------------------------------- bindings

export interface BoundPoint {
  id: string;
  roomId: string;
  level: LevelId;
  x: number;
  y: number;
  z: number;
  label: string;
  /** True when the point needs a survivor standing on it (no furniture in the way). */
  standable?: boolean;
}

export interface StepBinding {
  stepId: string;
  points: BoundPoint[];
  /** Rooms this step searches / watches. */
  roomIds: string[];
  /** Puzzle instance id, when the step is a puzzle. */
  puzzleId?: string;
  /** Item instance id for `deliver` steps (server-seeded). */
  itemId?: string;
  /** Crate id for `carry` steps. */
  crateId?: string;
}

export interface MissionBinding {
  steps: Record<string, StepBinding>;
}

// --------------------------------------------------------------- runtime

export interface StepRuntime {
  stepId: string;
  done: boolean;
  /** 0..1 */
  progress: number;
  /** Player currently holding an `interact` control ('' = nobody). */
  heldBy: string;
  /** Derived counter (items searched, triggers recorded, seconds survived). */
  count: number;
  /** Players that have contributed (for sync/co-op scoring). */
  contributors: string[];
  /** Per-point progress for `sync` steps. */
  pointProgress?: number[];
  updatedAt: number;
}

export interface MissionInstance {
  /** Unique per match, e.g. `M07#2`. */
  uid: string;
  defId: MissionId;
  status: MissionStatus;
  optional: boolean;
  binding: MissionBinding;
  steps: Record<string, StepRuntime>;
  discoveredBy: string;
  completedBy: string;
  startedAt: number;
  completedAt: number;
  failedAt: number;
  interruptions: number;
  progress: number;
  /** Current step ids the HUD should point at. */
  activeSteps: string[];
  /** Server time of the last status change (for the recovery timer). */
  statusAt: number;
  /** Filled by recovery/hints. */
  note: string;
}

/** What the room publishes in the schema (public, small). */
export interface MissionView {
  uid: string;
  defId: MissionId;
  name: string;
  category: MissionCategory;
  status: MissionStatus;
  optional: boolean;
  progress: number;
  stepLabel: string;
  /** Room names the mission wants the team in (for the HUD compass). */
  hint: string;
  discovered: boolean;
  reward: string;
  difficulty: number;
  estSeconds: number;
  failed: boolean;
}

/** The `missions` snapshot message (public plan + crates + stats). */
export interface MissionSnapshotMessage {
  mode: string;
  counts: { major: number; optional: number };
  views: MissionView[];
  crates: {
    id: string;
    x: number;
    y: number;
    z: number;
    level: string;
    targetX: number;
    targetZ: number;
    targetLevel: string;
    carriers: string[];
    delivered: boolean;
  }[];
  stats: {
    completed: number;
    failed: number;
    discovered: number;
    optionalCompleted: number;
    majorCompleted: number;
    majorTotal: number;
    optionalTotal: number;
    puzzlesSolved: number;
    puzzlesTotal: number;
  };
  attempts: number;
}

/** Per-player private detail (journal). */
export interface MissionDetail {
  uid: string;
  defId: MissionId;
  name: string;
  category: MissionCategory;
  status: MissionStatus;
  brief: string;
  instructions: string[];
  steps: { id: string; label: string; detail: string; done: boolean; progress: number; where: string }[];
  alternative: string;
  recovery: string;
  rewards: string[];
  clues: { id: string; text: string; roomId?: string }[];
  noise: string;
  optional: boolean;
}

// ------------------------------------------------------------ match plans

export type MissionPlanMode = 'compact' | 'standard' | 'full' | 'custom';

export interface MissionPlanCounts {
  major: number;
  optional: number;
}

/** Selection rules per play area (mandated in the V0.5 brief). */
export const MISSION_PLAN_RULES: Record<MissionPlanMode, MissionPlanCounts> = {
  compact: { major: 3, optional: 2 },
  standard: { major: 5, optional: 3 },
  full: { major: 7, optional: 4 },
  custom: { major: 4, optional: 2 },
};

export const MISSION_COUNT_BOUNDS: Record<MissionPlanMode, { major: [number, number]; optional: [number, number] }> = {
  compact: { major: [2, 3], optional: [1, 2] },
  standard: { major: [4, 6], optional: [2, 3] },
  full: { major: [6, 8], optional: [3, 5] },
  custom: { major: [1, 8], optional: [0, 5] },
};

/** Target durations published to the lobby (minutes). */
export const MISSION_TARGET_MINUTES: Record<MissionPlanMode, [number, number]> = {
  compact: [8, 15],
  standard: [15, 25],
  full: [25, 40],
  custom: [10, 40],
};

/** Never more than two MAJOR objectives from one category (when avoidable). */
export const MAX_MAJOR_PER_CATEGORY = 2;

// --------------------------------------------------------------- messages

export interface MissionWorldView {
  time: number;
  players: MissionPlayerView[];
  searchables: { id: string; room: string; level: string; opened: boolean; byId: string }[];
  items: { id: string; type: number; x: number; z: number; holderId: string; active: boolean }[];
  evidence: string[];
  sensors: { id: string; room: string; level: string; triggers: number }[];
  puzzles: Record<string, { solved: boolean }>;
  crates: { id: string; x: number; z: number; level: string; carriers: string[]; delivered: boolean; targetX: number; targetZ: number }[];
  poweredZones: Record<string, number>;
  powerOn: boolean;
  generatorRunning: boolean;
  lockdown: boolean;
  ghost: { x: number; z: number; level: string; visible: boolean; state: string };
  routes: { id: string; open: boolean }[];
}

export interface MissionPlayerView {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  level: string;
  room: string;
  inventory: number[];
  alive: boolean;
  downed: boolean;
  hiding: boolean;
  carrying: string;
}

/** Progress result of evaluating one step. */
export interface StepEvaluation {
  done: boolean;
  progress: number;
  count: number;
  heldBy: string;
  contributors: string[];
  pointProgress?: number[];
  /** Set when the step cannot progress right now (HUD reason). */
  blocked?: string;
}
