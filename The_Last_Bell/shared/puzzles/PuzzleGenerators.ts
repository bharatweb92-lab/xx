/**
 * V0.5 — puzzle GENERATION.
 *
 * Every generator starts from a known-solved configuration and scrambles it with
 * legal operations only, so a generated board is always solvable:
 *   · rotateTile — a solved board is quarter-turned; "turn everything back" works.
 *   · pipes — a real intake→drain path is laid out first, encoded as (kind, rot),
 *     then scrambled by rotation. Water connectivity is the win condition, so the
 *     board is only ever scrambled into a dis-connected state.
 *   · sliding — the solved arrangement is walked BACKWARDS by random legal moves.
 *   · safe / symbolMatch / documents / signal / cooperative / assembly — the
 *     answer is chosen first and every clue is then DERIVED from it, so a clue can
 *     never contradict the lock.
 *
 * The instance keeps the answer on the server (`secret`). Clients receive only
 * `payload` + the clues the team has genuinely discovered.
 */
import { RNG } from '../rng.js';
import { DIRS, encodeOpenings, pipesConnected, type Dir } from './PuzzleRules.js';
import {
  PUZZLE_LOCKOUT,
  PUZZLE_SIZES,
  PUZZLE_SYMBOLS,
  SYMBOL_LABELS,
  type AssemblyPart,
  type AssemblySlot,
  type DocSheet,
  type PipeCell,
  type PuzzleBase,
  type PuzzleClue,
  type PuzzleDifficulty,
  type PuzzleKind,
  type PuzzlePayload,
  type SymbolShape,
  type TileCell,
} from './PuzzleTypes.js';

export type PuzzleSecret =
  | { kind: 'order'; order: SymbolShape[] }
  | { kind: 'rotations'; target: number[] }
  | { kind: 'combo'; combo: string }
  | { kind: 'sequence'; sequence: SymbolShape[] }
  | { kind: 'grid'; target: number[] }
  | { kind: 'answer'; option: string }
  | { kind: 'signal'; azimuth: number; elevation: number }
  | { kind: 'mapping'; mapping: Record<string, string> };

export interface PuzzleInstance {
  base: PuzzleBase;
  payload: PuzzlePayload;
  secret: PuzzleSecret;
  /** Snapshot of the scramble, so `reset` can never solve the puzzle. */
  initialState: PuzzlePayload;
  solved: boolean;
  attempts: number;
  /** Server time until which the panel is locked. */
  lockedUntil: number;
  feedback: string;
  /** Co-op: which seats have opened the panel. */
  seats: string[];
  /** Co-op: both seats needed (false for the solo fallback). */
  requiresTwo: boolean;
  /** Co-op solo fallback: after this many seconds one seat sees both halves. */
  revealAfter: number;
  createdAt: number;
  /** signal: live dial positions (server state, echoed to the panel). */
  feedbackState?: { azimuth: number; elevation: number };
  /** assembly: slotId -> partId placements. */
  placement?: Record<string, string>;
}

const TITLES: Record<PuzzleKind, string> = {
  symbolMatch: 'Symbol Lock',
  rotateTile: 'Wiring Panel',
  safe: 'Mechanical Safe',
  pipes: 'Pipe Alignment',
  memory: 'Memory Board',
  sliding: 'Sliding Mechanism',
  documents: 'Document Comparison',
  signal: 'Signal Alignment',
  cooperative: 'Split Console',
  assembly: 'Equipment Assembly',
};

const PROMPTS: Record<PuzzleKind, string> = {
  symbolMatch: 'Press the symbols in the order the clues describe. A wrong order resets the lock.',
  rotateTile:
    'Rotate the tiles until every pathway lines up. Tap a tile to turn it clockwise; hold Shift or press the arrow keys to turn anti-clockwise.',
  safe: 'Enter the combination found in the building. Wrong entries lock the dial for a few seconds.',
  pipes: 'Rotate the pipe segments so water flows from the intake to the drain. Blocked squares cannot move.',
  memory: 'Watch the sequence, then repeat it. You may replay it as often as you like.',
  sliding:
    'Slide the blocks to the stamped order. Tap a block beside the gap to move it; reset any time.',
  documents: 'Read the sheets and pick the one that does not match the rest.',
  signal: 'Turn the azimuth and elevation until the signal locks. The readout says whether you are getting warmer.',
  cooperative:
    'One seat reads the sequence, the other has the buttons. Say it out loud, or use the quick symbols.',
  assembly: 'Match every component to the housing with the same silhouette, then commit.',
};

function symbolPool(rng: RNG, count: number): SymbolShape[] {
  const pool = [...PUZZLE_SYMBOLS];
  rng.shuffle(pool);
  return pool.slice(0, Math.max(2, count));
}

const label = (s: SymbolShape): string => SYMBOL_LABELS[s];
const ordinal = (n: number): string => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][n] ?? `#${n + 1}`;

// ------------------------------------------------------------------ boards

/** Solved grid + legal quarter-turn scramble. Guaranteed unsolved afterwards. */
function rotationBoard(rng: RNG, size: number): TileCell[] {
  const glyphs: TileCell['glyph'][] = ['line', 'corner', 'tee'];
  const cells: TileCell[] = [];
  for (let i = 0; i < size * size; i++) cells.push({ glyph: rng.pick(glyphs), rot: 0 });
  let turns = 0;
  const target = Math.max(3, Math.floor(size * size * 0.8));
  for (let guard = 0; guard < 600 && turns < target; guard++) {
    const idx = rng.int(0, cells.length - 1);
    cells[idx].rot = (cells[idx].rot + (rng.next() < 0.5 ? 1 : 3)) % 4;
    turns++;
  }
  // A line only reads as "wrong" on odd quarter-turns; force at least one.
  const solvedLike = cells.every((c) => (c.glyph === 'line' ? c.rot % 2 === 0 : c.rot % 4 === 0));
  if (solvedLike) cells[0].rot = 1;
  return cells;
}

/**
 * Lay a real intake→drain path, encode it as pipe cells, then scramble by
 * rotation until water no longer flows.
 */
function pipeBoard(rng: RNG, size: number): { pipes: PipeCell[]; solvedRots: number[] } {
  const total = size * size;
  const path: number[] = [];
  let col = rng.int(0, size - 1);
  path.push(col); // row 0
  for (let row = 1; row < size; row++) {
    path.push(row * size + col); // vertical step
    if (row < size - 1) {
      const target = rng.int(0, size - 1);
      while (col !== target) {
        col += col < target ? 1 : -1;
        path.push(row * size + col);
      }
    }
  }
  const inPath = new Set(path);
  const cells: PipeCell[] = [];
  for (let i = 0; i < total; i++) {
    if (!inPath.has(i)) {
      // Decorative plumbing: never required, adds visual noise.
      cells.push(
        rng.next() < 0.5
          ? { kind: 'blocked', rot: 0 }
          : { kind: rng.pick(['straight', 'elbow', 'tee'] as const), rot: rng.int(0, 3) },
      );
      continue;
    }
    const row = Math.floor(i / size);
    const c = i % size;
    const dirs: Dir[] = [];
    if (row > 0 && inPath.has(i - size)) dirs.push('N');
    if (row < size - 1 && inPath.has(i + size)) dirs.push('S');
    if (c < size - 1 && inPath.has(i + 1) && Math.floor((i + 1) / size) === row) dirs.push('E');
    if (c > 0 && inPath.has(i - 1) && Math.floor((i - 1) / size) === row) dirs.push('W');
    if (i === path[0]) {
      cells.push({ kind: 'source', rot: 0 });
      continue;
    }
    if (i === path[path.length - 1]) {
      cells.push({ kind: 'sink', rot: 0 });
      continue;
    }
    const encoded = encodeOpenings(dirs) ?? { kind: 'tee', rot: 0 };
    cells.push({ kind: encoded.kind, rot: encoded.rot });
  }
  // If the path shape cannot be encoded we refuse to scramble into nonsense:
  // keep it solved-looking so the puzzle is trivially winnable, never impossible.
  if (!pipesConnected(cells, size)) {
    for (const i of path) {
      const row = Math.floor(i / size);
      const c = i % size;
      const dirs: Dir[] = [];
      if (row > 0 && inPath.has(i - size)) dirs.push('N');
      if (row < size - 1 && inPath.has(i + size)) dirs.push('S');
      if (c < size - 1 && inPath.has(i + 1)) dirs.push('E');
      if (c > 0 && inPath.has(i - 1)) dirs.push('W');
      if (i === path[0]) cells[i] = { kind: 'source', rot: 0 };
      else if (i === path[path.length - 1]) cells[i] = { kind: 'sink', rot: 0 };
      else cells[i] = { ...(encodeOpenings(dirs) ?? { kind: 'tee', rot: 0 }) };
    }
  }
  // The solved orientation of every cell, kept so the puzzle can be nudged by
  // recovery/hint mechanics and asserted solvable by tests.
  const solvedRots = cells.map((c) => c.rot);
  // Scramble: rotate working cells only, re-rolling while water still flows.
  for (let attempt = 0; attempt < 40; attempt++) {
    const scramble = cells.map((c) => ({ ...c }));
    for (const c of scramble) {
      if (c.kind === 'blocked' || c.kind === 'source' || c.kind === 'sink') continue;
      c.rot = (c.rot + rng.int(1, 3)) % 4;
    }
    if (!pipesConnected(scramble, size)) return { pipes: scramble, solvedRots };
  }
  // Extremely rare fallback: turn the first two working cells once each.
  const fallback = cells.map((c) => ({ ...c }));
  let turned = 0;
  for (const c of fallback) {
    if (turned >= 2) break;
    if (c.kind === 'blocked' || c.kind === 'source' || c.kind === 'sink') continue;
    c.rot = (c.rot + 1) % 4;
    turned++;
  }
  return { pipes: fallback, solvedRots };
}

/** Sliding puzzle: solved arrangement walked backwards by legal moves. */
function slidingBoard(rng: RNG, size: number): number[] {
  const total = size * size;
  const board: number[] = [];
  for (let i = 1; i < total; i++) board.push(i);
  board.push(0);
  let empty = total - 1;
  for (let m = 0; m < Math.max(6, size * size * 3); m++) {
    const row = Math.floor(empty / size);
    const col = empty % size;
    const options: number[] = [];
    if (row > 0) options.push(empty - size);
    if (row < size - 1) options.push(empty + size);
    if (col > 0) options.push(empty - 1);
    if (col < size - 1) options.push(empty + 1);
    const pick = rng.pick(options);
    board[empty] = board[pick];
    board[pick] = 0;
    empty = pick;
  }
  return board;
}

function makeDocs(
  rng: RNG,
  difficulty: PuzzleDifficulty,
): { docs: DocSheet[]; answer: string; question: string; options: string[] } {
  const count = PUZZLE_SIZES.documents[difficulty] + 1;
  const rooms = ['Room 4', 'Room 7', 'Room 11', 'Room 12', 'Room 15', 'Room 21'];
  const subjects = ['History', 'Geography', 'Physics', 'Chemistry', 'Mathematics', 'Hindi'];
  const teachers = ['Mr. Rao', 'Ms. Iyer', 'Mrs. Dutta', 'Mr. Menon', 'Ms. Bose'];
  const periods = ['1st period', '2nd period', '3rd period', '4th period', '5th period'];

  const base = {
    room: rng.pick(rooms),
    subject: rng.pick(subjects),
    teacher: rng.pick(teachers),
    period: rng.pick(periods),
    date: `${rng.int(2, 27)}-08-1998`,
    admission: `SR-${rng.int(100, 999)}`,
  };
  const dims = ['room', 'subject', 'teacher', 'period'] as const;
  const dim = rng.pick(dims);
  const alternates: Record<string, string[]> = { room: rooms, subject: subjects, teacher: teachers, period: periods };
  let oddValue = rng.pick(alternates[dim]);
  if (oddValue === base[dim]) oddValue = alternates[dim][0] === base[dim] ? alternates[dim][1] : alternates[dim][0];

  const docs: DocSheet[] = [];
  const oddIndex = rng.int(0, count - 1);
  for (let i = 0; i < count; i++) {
    const value: Record<string, string> = { ...base, [dim]: i === oddIndex ? oddValue : base[dim] };
    docs.push({
      id: `doc_${i}`,
      title: `Timetable copy ${i + 1}`,
      lines: [
        `Class: ${value.room}`,
        `Subject: ${value.subject}`,
        `Teacher: ${value.teacher}`,
        `Slot: ${value.period}`,
        `Issued: ${value.date}`,
        `Admission file: ${value.admission}`,
      ],
    });
  }
  const question =
    dim === 'room'
      ? 'Which copy names a different classroom from the others?'
      : dim === 'subject'
        ? 'Which copy names a different subject from the others?'
        : dim === 'teacher'
          ? 'Which copy names a different teacher from the others?'
          : 'Which copy names a different period from the others?';
  return { docs, answer: `doc_${oddIndex}`, question, options: docs.map((d) => d.id) };
}

function makeAssembly(
  rng: RNG,
  difficulty: PuzzleDifficulty,
): { slots: AssemblySlot[]; parts: AssemblyPart[]; mapping: Record<string, string> } {
  const count = PUZZLE_SIZES.assembly[difficulty];
  const shapes = symbolPool(rng, count);
  const slotNames = ['Housing', 'Bracket', 'Terminal', 'Coupling', 'Cover', 'Shim'];
  const partNames = ['Copper coil', 'Rubber seal', 'Bakelite plug', 'Steel pin', 'Glass vial', 'Fuse clip'];
  const slots: AssemblySlot[] = shapes.map((shape, i) => ({
    id: `slot_${i}`,
    label: slotNames[i] ?? `Housing ${i + 1}`,
    accepts: shape,
  }));
  const partShapes = rng.shuffle([...shapes]);
  const parts: AssemblyPart[] = partShapes.map((shape, i) => ({
    id: `part_${i}`,
    shape,
    label: partNames[i] ?? `Component ${i + 1}`,
  }));
  const mapping: Record<string, string> = {};
  for (const slot of slots) {
    const part = parts.find((p) => p.shape === slot.accepts && !Object.values(mapping).includes(p.id));
    if (part) mapping[slot.id] = part.id;
  }
  return { slots, parts, mapping };
}

/** Create a fresh, guaranteed-solvable puzzle instance. */
export function createPuzzle(
  kind: PuzzleKind,
  difficulty: PuzzleDifficulty,
  seed: number,
  opts: { id: string; clues?: PuzzleClue[]; requiresTwo?: boolean; createdAt?: number } = { id: 'p' },
): PuzzleInstance {
  const rng = new RNG((seed ^ (kind.length * 2654435761)) >>> 0);
  void rng;
  const innerRng = new RNG(seed >>> 0);
  const base: PuzzleBase = {
    id: opts.id,
    kind,
    difficulty,
    title: TITLES[kind],
    prompt: PROMPTS[kind],
    clues: opts.clues ?? [],
    lockoutSeconds: PUZZLE_LOCKOUT[kind],
  };
  const size = PUZZLE_SIZES[kind][difficulty];
  let payload: PuzzlePayload = {};
  let secret: PuzzleSecret = { kind: 'rotations', target: [] };

  switch (kind) {
    case 'rotateTile': {
      const tiles = rotationBoard(innerRng, size);
      payload = { tileSize: size, tiles };
      secret = { kind: 'rotations', target: tiles.map(() => 0) };
      break;
    }
    case 'pipes': {
      const { pipes, solvedRots } = pipeBoard(innerRng, size);
      payload = { pipeSize: size, pipes };
      secret = { kind: 'rotations', target: solvedRots };
      break;
    }
    case 'sliding': {
      payload = { slideSize: size, blocks: slidingBoard(innerRng, size) };
      secret = { kind: 'grid', target: gridTarget(size) };
      break;
    }
    case 'safe': {
      let combo = '';
      for (let i = 0; i < size; i++) combo += String(innerRng.int(0, 9));
      payload = { digits: size, dialMax: 9, attempts: 0 };
      secret = { kind: 'combo', combo };
      break;
    }
    case 'symbolMatch':
    case 'memory':
    case 'cooperative': {
      const pool = symbolPool(innerRng, Math.max(6, size + 1));
      const order = innerRng.shuffle([...pool]).slice(0, size);
      payload = {
        symbols: kind === 'memory' ? pool : order,
        slots: size,
        displayMs: kind === 'memory' ? (difficulty === 'hard' ? 700 : difficulty === 'normal' ? 950 : 1200) : 0,
        viewerSees: 'sequence',
        controllerSees: 'controls',
      };
      secret = { kind: 'order', order };
      break;
    }
    case 'documents': {
      const { docs, answer, question, options } = makeDocs(innerRng, difficulty);
      payload = { docs, question, options };
      secret = { kind: 'answer', option: answer };
      break;
    }
    case 'signal': {
      const azimuth = innerRng.int(0, 359);
      const elevation = difficulty === 'easy' ? 0 : innerRng.int(-40, 40);
      payload = {
        azimuthMax: 359,
        elevationMax: 40,
        tolerance: difficulty === 'hard' ? 4 : difficulty === 'normal' ? 7 : 12,
      };
      secret = { kind: 'signal', azimuth, elevation };
      break;
    }
    case 'assembly': {
      const { slots, parts, mapping } = makeAssembly(innerRng, difficulty);
      payload = { assemblySlots: slots, parts };
      secret = { kind: 'mapping', mapping };
      break;
    }
  }

  return {
    base,
    payload,
    secret,
    initialState: structuredClone(payload),
    solved: false,
    attempts: 0,
    lockedUntil: 0,
    feedback: '',
    seats: [],
    requiresTwo: opts.requiresTwo ?? false,
    revealAfter: 25,
    createdAt: opts.createdAt ?? 0,
  };
}

/** Target arrangement for a sliding board: 1…n, empty last. */
export function gridTarget(size: number): number[] {
  const total = size * size;
  const target: number[] = [];
  for (let i = 1; i < total; i++) target.push(i);
  target.push(0);
  return target;
}

/** Clues derived FROM the answer — used by missions so every lock has a real hint. */
export function buildClues(kind: PuzzleKind, inst: PuzzleInstance, roomLabel = 'the building'): PuzzleClue[] {
  const clues: PuzzleClue[] = [];
  switch (inst.secret.kind) {
    case 'combo': {
      const combo = inst.secret.combo;
      for (let i = 0; i < combo.length; i++) {
        clues.push({
          id: `clue_${i}`,
          text: `A pencilled note reads: the ${ordinal(i)} number of the combination is ${combo[i]}.`,
          roomId: roomLabel,
        });
      }
      break;
    }
    case 'order': {
      const order = inst.secret.order;
      for (let i = 0; i < order.length; i++) {
        clues.push({
          id: `clue_${i}`,
          text: `Chalk on the wall: the ${ordinal(i)} mark is a ${label(order[i]).toLowerCase()}.`,
          roomId: roomLabel,
        });
      }
      break;
    }
    case 'signal': {
      clues.push({
        id: 'clue_az',
        text: `The antenna log says the dish should face ${inst.secret.azimuth} degrees on the azimuth ring.`,
        roomId: roomLabel,
      });
      if (Math.abs(inst.secret.elevation) > 2) {
        clues.push({
          id: 'clue_el',
          text: `A second line reads: tilt ${Math.abs(inst.secret.elevation)} degrees ${inst.secret.elevation > 0 ? 'up' : 'down'}.`,
          roomId: roomLabel,
        });
      }
      break;
    }
    case 'answer':
      clues.push({ id: 'clue_docs', text: 'Compare the copies line by line — exactly one differs from the rest.', roomId: roomLabel });
      break;
    case 'mapping':
      clues.push({
        id: 'clue_assembly',
        text: 'Each housing is stamped with a silhouette; every component matches exactly one of them.',
        roomId: roomLabel,
      });
      break;
    case 'rotations':
      clues.push({
        id: 'clue_rot',
        text: 'The panel diagram shows the working positions — turn each tile until the pathways line up.',
        roomId: roomLabel,
      });
      break;
    case 'grid':
      clues.push({
        id: 'clue_grid',
        text: `The plate is stamped 1 to ${inst.payload.slideSize ? inst.payload.slideSize ** 2 - 1 : 8}, left to right, top to bottom, gap last.`,
        roomId: roomLabel,
      });
      break;
  }
  if (kind === 'cooperative') {
    clues.push({
      id: 'clue_coop',
      text: 'The console is split: one seat reads the pattern, the other presses the buttons.',
    });
  }
  // Blocks are only decorative for the pipes kind; keep the type referenced.
  void DIRS;
  return clues;
}
