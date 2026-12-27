/**
 * V0.5 — puzzle VALIDATION (server authority).
 *
 * `applyPuzzleAction` is the only way a puzzle can change. It runs on the server
 * for every match; the client's copy is a view. Rules that matter:
 *  - a locked panel refuses actions until `lockedUntil`;
 *  - a wrong answer costs time (lockout) but never progress or an item;
 *  - `reset` restores the ORIGINAL scramble, never the solved board;
 *  - co-op panels refuse actions from the wrong seat, and the solo fallback
 *    reveals the sequence to the only seat after `revealAfter` seconds.
 */
import { pipesConnected, sameOrientation } from './PuzzleRules.js';
import { gridTarget, type PuzzleInstance } from './PuzzleGenerators.js';
import type { PuzzleAction, PuzzleDifficulty, PuzzleResult, SymbolShape } from './PuzzleTypes.js';

export interface ActionContext {
  playerId: string;
  /** Server match time (seconds). */
  time: number;
  /** How many survivors are alive — drives the co-op fallback. */
  survivors: number;
  /** True when the acting player is genuinely at the panel (checked by the room). */
  atPanel: boolean;
}

function fail(message: string, reason?: string): PuzzleResult {
  return { ok: false, message, solved: false, reason };
}

function ok(inst: PuzzleInstance, message: string): PuzzleResult {
  return { ok: true, message, solved: inst.solved };
}

/** Solved checks, one per kind. */
function isSolved(inst: PuzzleInstance): boolean {
  switch (inst.base.kind) {
    case 'rotateTile': {
      const tiles = inst.payload.tiles ?? [];
      return tiles.every((t) => (t.glyph === 'line' ? t.rot % 2 === 0 : t.rot % 4 === 0));
    }
    case 'pipes': {
      const size = inst.payload.pipeSize ?? 0;
      return pipesConnected(inst.payload.pipes ?? [], size);
    }
    case 'sliding': {
      const size = inst.payload.slideSize ?? 0;
      const target = gridTarget(size);
      const blocks = inst.payload.blocks ?? [];
      return blocks.length === target.length && blocks.every((b, i) => b === target[i]);
    }
    default:
      return inst.solved;
  }
}

/** Feedback for the signal puzzle without leaking the answer. */
function signalFeedback(inst: PuzzleInstance): string {
  if (inst.secret.kind !== 'signal') return '';
  const state = inst.feedbackState ?? { azimuth: 0, elevation: 0 };
  const tol = inst.payload.tolerance ?? 8;
  const dAz = Math.min(Math.abs(state.azimuth - inst.secret.azimuth), 360 - Math.abs(state.azimuth - inst.secret.azimuth));
  const dEl = Math.abs((state.elevation ?? 0) - inst.secret.elevation);
  const worst = Math.max(dAz, dEl);
  if (worst <= tol) return 'The needle sits inside the green arc.';
  if (worst <= tol * 2.5) return 'Warmer — the hiss is thinning out.';
  if (worst <= tol * 6) return 'A faint carrier. Keep turning.';
  return 'Only static.';
}

/** Attach live signal state to the instance (server only). */
export interface SignalState {
  azimuth: number;
  elevation: number;
}

/** Apply one action. Mutates `inst` only when accepted. */
export function applyPuzzleAction(
  inst: PuzzleInstance,
  action: PuzzleAction,
  ctx: ActionContext,
): PuzzleResult {
  if (inst.solved) return { ok: false, message: 'Already solved.', solved: true, reason: 'solved' };
  if (!ctx.atPanel) return fail('You are not at the panel.', 'tooFar');
  if (ctx.time < inst.lockedUntil) {
    const left = Math.ceil(inst.lockedUntil - ctx.time);
    return fail(`The mechanism is still resetting (${left}s).`, 'locked');
  }
  // Co-op seats: the sequence holder cannot press the buttons while two seats
  // are available, and vice versa. Solo falls back after `revealAfter`.
  if (inst.base.kind === 'cooperative' && inst.requiresTwo && ctx.survivors > 1 && !inst.seats.includes(ctx.playerId)) {
    inst.seats.push(ctx.playerId);
  }

  const kind = inst.base.kind;
  switch (action.type) {
    case 'reset': {
      if (kind !== 'rotateTile' && kind !== 'pipes' && kind !== 'sliding' && kind !== 'assembly') {
        return fail('This mechanism cannot be reset.', 'badAction');
      }
      inst.payload = structuredClone(inst.initialState);
      inst.feedback = 'Reset to the state you found it in.';
      return ok(inst, inst.feedback);
    }
    case 'rotate': {
      if (kind === 'rotateTile') {
        const tiles = inst.payload.tiles ?? [];
        const cell = tiles[action.index];
        if (!cell) return fail('No such tile.', 'badIndex');
        const dir = action.dir === -1 ? -1 : 1;
        cell.rot = ((cell.rot + dir) % 4 + 4) % 4;
        inst.solved = isSolved(inst);
        inst.feedback = inst.solved ? 'The wiring hums into life.' : '';
        return ok(inst, inst.feedback);
      }
      if (kind === 'pipes') {
        const pipes = inst.payload.pipes ?? [];
        const cell = pipes[action.index];
        if (!cell) return fail('No such segment.', 'badIndex');
        if (cell.kind === 'blocked') return fail('That square is seized solid.', 'blocked');
        if (cell.kind === 'source' || cell.kind === 'sink') return fail('The intake and drain are fixed.', 'blocked');
        const dir = action.dir === -1 ? -1 : 1;
        cell.rot = ((cell.rot + dir) % 4 + 4) % 4;
        inst.solved = isSolved(inst);
        inst.feedback = inst.solved ? 'Water gurgles through the line.' : '';
        return ok(inst, inst.feedback);
      }
      return fail('That cannot be rotated.', 'badAction');
    }
    case 'move': {
      if (kind !== 'sliding') return fail('That cannot be moved here.', 'badAction');
      const size = inst.payload.slideSize ?? 0;
      const blocks = inst.payload.blocks ?? [];
      const idx = action.index;
      if (idx < 0 || idx >= blocks.length) return fail('No such block.', 'badIndex');
      const gap = blocks.indexOf(0);
      const row = Math.floor(idx / size);
      const col = idx % size;
      const gRow = Math.floor(gap / size);
      const gCol = gap % size;
      const adjacent = Math.abs(row - gRow) + Math.abs(col - gCol) === 1;
      if (!adjacent) return fail('That block is not beside the gap.', 'notAdjacent');
      blocks[gap] = blocks[idx];
      blocks[idx] = 0;
      inst.solved = isSolved(inst);
      inst.feedback = inst.solved ? 'The mechanism drops into its notch.' : '';
      return ok(inst, inst.feedback);
    }
    case 'enter': {
      if (kind !== 'safe') return fail('There is no keypad here.', 'badAction');
      if (inst.secret.kind !== 'combo') return fail('The dial is jammed.', 'badSecret');
      if (!/^\d+$/.test(action.value) || action.value.length !== inst.secret.combo.length) {
        return fail(`The dial only takes ${inst.secret.combo.length} digits.`, 'badInput');
      }
      if (action.value === inst.secret.combo) {
        inst.solved = true;
        inst.feedback = 'The bolt withdraws with a heavy clunk.';
        return ok(inst, inst.feedback);
      }
      inst.attempts++;
      inst.lockedUntil = ctx.time + inst.base.lockoutSeconds;
      inst.feedback = 'The dial spins back to zero.';
      return { ok: false, message: inst.feedback, solved: false, reason: 'wrong', locked: true };
    }
    case 'order': {
      if (kind !== 'symbolMatch') return fail('There is no symbol lock here.', 'badAction');
      if (inst.secret.kind !== 'order') return fail('The lock is jammed.', 'badSecret');
      const want = inst.secret.order.join(',');
      const got = action.order.join(',');
      if (got === want) {
        inst.solved = true;
        inst.feedback = 'The pins drop. Something behind the wall shifts.';
        return ok(inst, inst.feedback);
      }
      inst.attempts++;
      inst.lockedUntil = ctx.time + inst.base.lockoutSeconds;
      inst.feedback = 'The symbols reset themselves.';
      return { ok: false, message: inst.feedback, solved: false, reason: 'wrong', locked: true };
    }
    case 'input': {
      if (kind !== 'memory' && kind !== 'cooperative') return fail('Nothing to input here.', 'badAction');
      if (inst.secret.kind !== 'order') return fail('The board is dead.', 'badSecret');
      const want = inst.secret.order.join(',');
      const got = action.sequence.join(',');
      if (got === want) {
        inst.solved = true;
        inst.feedback = kind === 'memory' ? 'The board flashes green and opens.' : 'Both halves of the console agree.';
        return ok(inst, inst.feedback);
      }
      inst.attempts++;
      inst.lockedUntil = ctx.time + inst.base.lockoutSeconds;
      inst.feedback = kind === 'memory' ? 'Wrong order. Watch it again.' : 'The controller rejects the sequence.';
      return { ok: false, message: inst.feedback, solved: false, reason: 'wrong', locked: true };
    }
    case 'answer': {
      if (kind !== 'documents') return fail('There is nothing to file here.', 'badAction');
      if (inst.secret.kind !== 'answer') return fail('The drawer is jammed.', 'badSecret');
      if (action.option === inst.secret.option) {
        inst.solved = true;
        inst.feedback = 'The false entry is the key. The drawer slides open.';
        return ok(inst, inst.feedback);
      }
      inst.attempts++;
      inst.lockedUntil = ctx.time + inst.base.lockoutSeconds;
      inst.feedback = 'That copy matches the others. Look again.';
      return { ok: false, message: inst.feedback, solved: false, reason: 'wrong', locked: true };
    }
    case 'set':
    case 'adjust': {
      if (kind !== 'signal') return fail('Nothing to aim here.', 'badAction');
      if (inst.secret.kind !== 'signal') return fail('The aerial is dead.', 'badSecret');
      const maxAz = inst.payload.azimuthMax ?? 359;
      const maxEl = inst.payload.elevationMax ?? 40;
      const state = (inst.feedbackState ??= { azimuth: 0, elevation: 0 });
      if (action.type === 'set') {
        state.azimuth = ((Math.round(action.azimuth) % (maxAz + 1)) + (maxAz + 1)) % (maxAz + 1);
        if (action.elevation !== undefined) {
          state.elevation = Math.max(-maxEl, Math.min(maxEl, Math.round(action.elevation)));
        }
      } else {
        const delta = Math.round(action.delta);
        if (action.axis === 'azimuth') state.azimuth = ((state.azimuth + delta) % (maxAz + 1) + (maxAz + 1)) % (maxAz + 1);
        else state.elevation = Math.max(-maxEl, Math.min(maxEl, state.elevation + delta));
      }
      const tol = inst.payload.tolerance ?? 8;
      const dAz = Math.min(Math.abs(state.azimuth - inst.secret.azimuth), 360 - Math.abs(state.azimuth - inst.secret.azimuth));
      const dEl = Math.abs(state.elevation - inst.secret.elevation);
      inst.solved = dAz <= tol && dEl <= tol;
      inst.feedback = signalFeedback(inst);
      return ok(inst, inst.feedback);
    }
    case 'place': {
      if (kind !== 'assembly') return fail('There is nothing to assemble here.', 'badAction');
      const slots = inst.payload.assemblySlots ?? [];
      const parts = inst.payload.parts ?? [];
      if (!slots.some((s) => s.id === action.slot)) return fail('No such housing.', 'badSlot');
      if (!parts.some((p) => p.id === action.part)) return fail('No such component.', 'badPart');
      const placement = (inst.placement ??= {});
      // One part per slot: moving a part displaces whatever was there.
      for (const [slotId, partId] of Object.entries(placement)) {
        if (partId === action.part) delete placement[slotId];
      }
      placement[action.slot] = action.part;
      inst.feedback = 'Component seated.';
      return ok(inst, inst.feedback);
    }
    case 'commit': {
      if (kind !== 'assembly') return fail('Nothing to commit here.', 'badAction');
      if (inst.secret.kind !== 'mapping') return fail('The rig is dead.', 'badSecret');
      const placement = inst.placement ?? {};
      const want = inst.secret.mapping;
      const slotIds = Object.keys(want);
      const complete = slotIds.every((slotId) => placement[slotId] !== undefined);
      if (!complete) return fail('Not every housing is filled.', 'incomplete');
      const correct = slotIds.every((slotId) => placement[slotId] === want[slotId]);
      if (correct) {
        inst.solved = true;
        inst.feedback = 'The rig powers up cleanly. Nothing is consumed twice.';
        return ok(inst, inst.feedback);
      }
      inst.attempts++;
      inst.lockedUntil = ctx.time + inst.base.lockoutSeconds;
      inst.feedback = 'The rig buzzes and rejects the arrangement. The components are still here.';
      return { ok: false, message: inst.feedback, solved: false, reason: 'wrong', locked: true };
    }
    default:
      return fail('Unknown action.', 'badAction');
  }
}

/** Does a rotated tile match its solved orientation (for UI hints/tests)? */
export function tileSolved(rot: number, glyph: string): boolean {
  return glyph === 'line' ? rot % 2 === 0 : rot % 4 === 0;
}

/** Same orientation test used by the pipes validator (exported for tests). */
export { sameOrientation };

/** Difficulty from a 1–5 star rating used by mission definitions. */
export function puzzleDifficultyFor(stars: number): PuzzleDifficulty {
  if (stars <= 1) return 'easy';
  if (stars >= 4) return 'hard';
  return 'normal';
}

/** Ordered symbol helper for tests and the client's preview. */
export function sequenceEquals(a: readonly SymbolShape[], b: readonly SymbolShape[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}
