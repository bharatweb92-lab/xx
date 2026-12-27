/**
 * V0.5 — THE PUZZLE ENGINE (shared types).
 *
 * Ten puzzle kinds, all of which:
 *  - are generated from a KNOWN SOLVED configuration (never a random unsolvable
 *    board) — see `PuzzleGenerators.ts`;
 *  - are validated on the SERVER — the client only sends intents, and the
 *    answer/secret never leaves the server for the kinds where knowing it would
 *    trivialise the puzzle (`PuzzleValidate.ts`);
 *  - render with mouse, keyboard, touch and gamepad-style d-pad navigation;
 *  - survive interruption: the state lives on the server, so closing the panel,
 *    walking away, disconnecting or being chased loses nothing.
 *
 * Symbol identification is ALWAYS shape + name + glyph, never colour alone
 * (`.shape` carries a distinct silhouette for every symbol so the puzzles are
 * solvable with colour-vision deficiency and on a greyscale screen).
 */

export type PuzzleKind =
  | 'symbolMatch'
  | 'rotateTile'
  | 'safe'
  | 'pipes'
  | 'memory'
  | 'sliding'
  | 'documents'
  | 'signal'
  | 'cooperative'
  | 'assembly';

export type PuzzleDifficulty = 'easy' | 'normal' | 'hard';

export const PUZZLE_KINDS: readonly PuzzleKind[] = [
  'symbolMatch',
  'rotateTile',
  'safe',
  'pipes',
  'memory',
  'sliding',
  'documents',
  'signal',
  'cooperative',
  'assembly',
];

/** Shapes are distinct silhouettes — the accessibility contract for puzzles. */
export type SymbolShape =
  | 'bell'
  | 'eye'
  | 'key'
  | 'star'
  | 'crescent'
  | 'triangle'
  | 'square'
  | 'circle'
  | 'cross'
  | 'spiral'
  | 'diamond'
  | 'arrow';

export const PUZZLE_SYMBOLS: readonly SymbolShape[] = [
  'bell',
  'eye',
  'key',
  'star',
  'crescent',
  'triangle',
  'square',
  'circle',
  'cross',
  'spiral',
  'diamond',
  'arrow',
];

export const SYMBOL_LABELS: Record<SymbolShape, string> = {
  bell: 'Bell',
  eye: 'Eye',
  key: 'Key',
  star: 'Star',
  crescent: 'Crescent',
  triangle: 'Triangle',
  square: 'Square',
  circle: 'Circle',
  cross: 'Cross',
  spiral: 'Spiral',
  diamond: 'Diamond',
  arrow: 'Arrow',
};

/** A clue is a sentence discovered in the building; it never ships with the answer. */
export interface PuzzleClue {
  id: string;
  text: string;
  /** Where it was found (room id) — filled in by the mission binding. */
  roomId?: string;
  level?: string;
}

/** What every puzzle instance exposes publicly. */
export interface PuzzleBase {
  id: string;
  kind: PuzzleKind;
  difficulty: PuzzleDifficulty;
  title: string;
  /** One-line instruction, already localised into plain English. */
  prompt: string;
  /** Clues the team has actually discovered (subset of the definition's clues). */
  clues: PuzzleClue[];
  /** Seconds a wrong answer locks the panel (mechanical feedback, not a fail). */
  lockoutSeconds: number;
}

// ---------------------------------------------------------------- payloads

export interface TileCell {
  glyph: 'line' | 'corner' | 'tee' | 'blank';
  /** 0..3 quarter turns from the solved orientation. */
  rot: number;
}

export interface PipeCell {
  kind: 'source' | 'sink' | 'straight' | 'elbow' | 'tee' | 'blocked';
  rot: number;
}

export interface DocSheet {
  id: string;
  title: string;
  lines: string[];
}

export interface AssemblySlot {
  id: string;
  label: string;
  /** Silhouette the correct part must match. */
  accepts: SymbolShape;
}

export interface AssemblyPart {
  id: string;
  shape: SymbolShape;
  label: string;
}

export interface PuzzlePayload {
  /** symbolMatch / memory / cooperative */
  symbols?: SymbolShape[];
  slots?: number;
  /** cooperative: what each seat can see. */
  viewerSees?: 'sequence' | 'controls';
  controllerSees?: 'sequence' | 'controls';
  displayMs?: number;
  /** rotateTile */
  tileSize?: number;
  tiles?: TileCell[];
  /** pipes */
  pipeSize?: number;
  pipes?: PipeCell[];
  /** safe */
  digits?: number;
  dialMax?: number;
  attempts?: number;
  /** sliding */
  slideSize?: number;
  blocks?: number[];
  /** documents */
  docs?: DocSheet[];
  question?: string;
  options?: string[];
  /** signal */
  azimuthMax?: number;
  elevationMax?: number;
  tolerance?: number;
  /** assembly */
  assemblySlots?: AssemblySlot[];
  parts?: AssemblyPart[];
}

/** Public view of a puzzle — exactly what a client may know. */
export interface PuzzleView extends PuzzleBase {
  payload: PuzzlePayload;
  /** Milliseconds of server lockout remaining after a wrong attempt. */
  lockedFor: number;
  solved: boolean;
  /** Who is allowed to act ('' = anybody at the panel). */
  actorId?: string;
  /** Live feedback line ("The dial clicks past nine…"). */
  feedback: string;
}

// ---------------------------------------------------------------- actions

export type PuzzleAction =
  | { type: 'order'; order: SymbolShape[] }
  | { type: 'rotate'; index: number; dir?: 1 | -1 }
  | { type: 'enter'; value: string }
  | { type: 'input'; sequence: SymbolShape[] }
  | { type: 'move'; index: number }
  | { type: 'answer'; option: string }
  | { type: 'set'; azimuth: number; elevation?: number }
  | { type: 'adjust'; axis: 'azimuth' | 'elevation'; delta: number }
  | { type: 'place'; part: string; slot: string }
  | { type: 'commit' }
  | { type: 'reset' };

export interface PuzzleResult {
  ok: boolean;
  /** Player-facing feedback (never the answer). */
  message: string;
  solved: boolean;
  /** Filled when the action was rejected outright. */
  reason?: string;
  /** True when a wrong answer started a lockout. */
  locked?: boolean;
}

export const PUZZLE_SIZES: Record<PuzzleKind, Record<PuzzleDifficulty, number>> = {
  symbolMatch: { easy: 3, normal: 4, hard: 5 },
  rotateTile: { easy: 3, normal: 4, hard: 5 },
  safe: { easy: 3, normal: 4, hard: 5 },
  pipes: { easy: 4, normal: 5, hard: 6 },
  memory: { easy: 3, normal: 5, hard: 6 },
  sliding: { easy: 3, normal: 4, hard: 4 },
  documents: { easy: 2, normal: 3, hard: 4 },
  signal: { easy: 1, normal: 2, hard: 3 },
  cooperative: { easy: 3, normal: 4, hard: 5 },
  assembly: { easy: 3, normal: 4, hard: 5 },
};

/** Server-side lockout after a wrong answer, per kind. */
export const PUZZLE_LOCKOUT: Record<PuzzleKind, number> = {
  symbolMatch: 3,
  rotateTile: 0.6,
  safe: 5,
  pipes: 0.6,
  memory: 4,
  sliding: 0.4,
  documents: 2.5,
  signal: 1.2,
  cooperative: 3,
  assembly: 2,
};
