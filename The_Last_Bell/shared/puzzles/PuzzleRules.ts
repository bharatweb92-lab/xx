/**
 * V0.5 — pipe connectivity rules, shared by the generator (so the solved board
 * can be built as a real path) and the validator (so "solved" means water can
 * actually flow from intake to drain, not "all rotations are zero").
 */
import type { PipeCell } from './PuzzleTypes.js';

export type Dir = 'N' | 'E' | 'S' | 'W';
export const DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'];

export const DIR_DELTA: Record<Dir, { dRow: number; dCol: number }> = {
  N: { dRow: -1, dCol: 0 },
  E: { dRow: 0, dCol: 1 },
  S: { dRow: 1, dCol: 0 },
  W: { dRow: 0, dCol: -1 },
};

const OPPOSITE: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
export const opposite = (d: Dir): Dir => OPPOSITE[d];

/** Openings for a pipe cell in its base orientation (rot = 0). */
const BASE_OPENINGS: Record<PipeCell['kind'], Dir[]> = {
  straight: ['N', 'S'],
  elbow: ['N', 'E'],
  tee: ['N', 'E', 'S'],
  source: ['S'],
  sink: ['N'],
  blocked: [],
};

function rotateDir(dir: Dir, quarterTurns: number): Dir {
  const order: Dir[] = ['N', 'E', 'S', 'W'];
  const start = order.indexOf(dir);
  return order[(start + (quarterTurns % 4) + 4) % 4];
}

/** Which sides of a cell are open, honouring its rotation. */
export function openingsFor(cell: Pick<PipeCell, 'kind' | 'rot'>): Set<Dir> {
  const out = new Set<Dir>();
  for (const dir of BASE_OPENINGS[cell.kind]) out.add(rotateDir(dir, cell.rot));
  return out;
}

/** Encode a set of openings as the (kind, rot) pair that produces them. */
export function encodeOpenings(dirs: Dir[]): { kind: PipeCell['kind']; rot: number } | null {
  const want = new Set(dirs);
  const kinds: PipeCell['kind'][] = ['straight', 'elbow', 'tee'];
  for (const kind of kinds) {
    for (let rot = 0; rot < 4; rot++) {
      const got = openingsFor({ kind, rot });
      if (got.size === want.size && [...want].every((d) => got.has(d))) return { kind, rot };
    }
  }
  return null;
}

/**
 * Does water reach the sink? Breadth-first from every `source`, stepping only
 * through matching openings. Blocked cells never conduct.
 */
export function pipesConnected(pipes: readonly PipeCell[], size: number): boolean {
  if (size <= 0 || pipes.length !== size * size) return false;
  const seen = new Set<number>();
  const queue: number[] = [];
  for (let i = 0; i < pipes.length; i++) {
    if (pipes[i].kind === 'source') {
      seen.add(i);
      queue.push(i);
    }
  }
  if (queue.length === 0) return false;
  while (queue.length > 0) {
    const idx = queue.shift() as number;
    const row = Math.floor(idx / size);
    const col = idx % size;
    const cell = pipes[idx];
    if (cell.kind === 'sink') return true;
    const open = openingsFor(cell);
    for (const dir of open) {
      const { dRow, dCol } = DIR_DELTA[dir];
      const r = row + dRow;
      const c = col + dCol;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const nIdx = r * size + c;
      if (seen.has(nIdx)) continue;
      const neighbour = pipes[nIdx];
      if (neighbour.kind === 'blocked') continue;
      if (!openingsFor(neighbour).has(opposite(dir))) continue;
      seen.add(nIdx);
      queue.push(nIdx);
    }
  }
  return false;
}

/** Half-turn symmetry: straight pipes are identical every 180°. */
export function sameOrientation(cell: Pick<PipeCell, 'kind' | 'rot'>, other: Pick<PipeCell, 'kind' | 'rot'>): boolean {
  if (cell.kind !== other.kind) return false;
  const a = openingsFor(cell);
  const b = openingsFor(other);
  return a.size === b.size && [...a].every((d) => b.has(d));
}
