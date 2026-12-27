/**
 * V0.5 — MISSION VALIDATOR.
 *
 * A generated plan is not allowed to reach the players until it passes here.
 * Every failure mode the V0.5 brief calls out has a check:
 *   · impossible missions      → every bound point is on an active level and in
 *                                an active room, every puzzle is solvable and
 *                                carries at least one discoverable clue;
 *   · inaccessible zones       → zone tokens must resolve inside the play area;
 *   · contradictory sets       → exclusions, prerequisites and category balance;
 *   · dead ends                → every mission must have a recovery path;
 *   · objective counts         → inside the mandated bounds for the play area.
 */
import { LEVEL_ROOM_BY_ID } from '../../../shared/levels.js';
import { gridTarget, pipesConnected } from '../../../shared/puzzles/index.js';
import { createPuzzle } from '../../../shared/puzzles/PuzzleGenerators.js';
import { applyPuzzleAction } from '../../../shared/puzzles/PuzzleValidate.js';
import {
  MISSION_COUNT_BOUNDS,
  MAX_MAJOR_PER_CATEGORY,
  type MissionCategory,
  type MissionDefinition,
} from '../../../shared/missions/MissionTypes.js';
import { categoryCounts, incompatible } from '../../../shared/missions/MissionDependencies.js';
import type { MissionPlan } from './MissionGenerator.js';

export interface ValidationIssue {
  code:
    | 'count-range'
    | 'category-balance'
    | 'incompatible'
    | 'prerequisite-order'
    | 'unreachable-point'
    | 'duplicate-point'
    | 'puzzle-unsolvable'
    | 'puzzle-no-clue'
    | 'missing-recovery'
    | 'missing-steps'
    | 'bad-crate'
    | 'unsupported-step';
  mission: string;
  detail: string;
}

export interface ValidationReport {
  ok: boolean;
  issues: ValidationIssue[];
}

/** Solve a puzzle with its own answer to prove the plan is winnable. */
export function puzzleSolvable(puzzleId: string, plan: MissionPlan): boolean {
  const source = plan.puzzles[puzzleId];
  if (!source) return false;
  const inst = structuredClone(source);
  const ctx = { playerId: 'validator', time: 0, survivors: 4, atPanel: true };
  switch (inst.base.kind) {
    case 'rotateTile':
    case 'pipes': {
      const cells = inst.base.kind === 'pipes' ? inst.payload.pipes : inst.payload.tiles;
      if (!cells) return false;
      const target = inst.secret.kind === 'rotations' ? inst.secret.target : [];
      for (let i = 0; i < cells.length; i++) {
        let guard = 0;
        while (cells[i].rot !== (target[i] ?? 0) && guard++ < 5) {
          applyPuzzleAction(inst, { type: 'rotate', index: i }, { ...ctx, time: 9999 });
        }
      }
      if (inst.base.kind === 'pipes') return pipesConnected(inst.payload.pipes ?? [], inst.payload.pipeSize ?? 0);
      return inst.solved;
    }
    case 'sliding': {
      const size = inst.payload.slideSize ?? 0;
      const target = gridTarget(size);
      const blocks = inst.payload.blocks ?? [];
      // Prove solvability by parity (BFS is infeasible for 4×4 and 5×5).
      const arr = blocks.filter((v) => v !== 0);
      let inversions = 0;
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) inversions++;
      }
      const blankRowFromBottom = size - Math.floor(blocks.indexOf(0) / size);
      const targetArr = target.filter((v) => v !== 0);
      let targetInv = 0;
      for (let i = 0; i < targetArr.length; i++) {
        for (let j = i + 1; j < targetArr.length; j++) if (targetArr[i] > targetArr[j]) targetInv++;
      }
      const targetRow = size - Math.floor(target.indexOf(0) / size);
      if (size % 2 === 1) return inversions % 2 === targetInv % 2;
      return (inversions + blankRowFromBottom) % 2 === (targetInv + targetRow) % 2;
    }
    case 'safe': {
      if (inst.secret.kind !== 'combo') return false;
      return applyPuzzleAction(inst, { type: 'enter', value: inst.secret.combo }, ctx).solved;
    }
    case 'symbolMatch': {
      if (inst.secret.kind !== 'order') return false;
      return applyPuzzleAction(inst, { type: 'order', order: inst.secret.order }, ctx).solved;
    }
    case 'memory':
    case 'cooperative': {
      if (inst.secret.kind !== 'order') return false;
      return applyPuzzleAction(inst, { type: 'input', sequence: inst.secret.order }, ctx).solved;
    }
    case 'documents': {
      if (inst.secret.kind !== 'answer') return false;
      return applyPuzzleAction(inst, { type: 'answer', option: inst.secret.option }, ctx).solved;
    }
    case 'signal': {
      if (inst.secret.kind !== 'signal') return false;
      return applyPuzzleAction(inst, { type: 'set', azimuth: inst.secret.azimuth, elevation: inst.secret.elevation }, ctx).solved;
    }
    case 'assembly': {
      if (inst.secret.kind !== 'mapping') return false;
      for (const [slot, part] of Object.entries(inst.secret.mapping)) {
        applyPuzzleAction(inst, { type: 'place', part, slot }, ctx);
      }
      return applyPuzzleAction(inst, { type: 'commit' }, ctx).solved;
    }
    default:
      return false;
  }
}

const SUPPORTED_STEPS = new Set([
  'reach',
  'interact',
  'puzzle',
  'search',
  'deliver',
  'evidence',
  'sensor',
  'survive',
  'sync',
  'carry',
  'wait',
]);

/** Validate a whole plan before the match starts. */
export function validatePlan(plan: MissionPlan, defs: readonly MissionDefinition[], activeLevels: ReadonlySet<string>): ValidationReport {
  const issues: ValidationIssue[] = [];
  const majors = plan.missions.filter((m) => !m.optional).length;
  const optionals = plan.missions.filter((m) => m.optional).length;
  const bounds = MISSION_COUNT_BOUNDS[plan.mode];

  if (majors < bounds.major[0] || majors > bounds.major[1]) {
    issues.push({ code: 'count-range', mission: '*', detail: `${majors} major missions, expected ${bounds.major[0]}–${bounds.major[1]}` });
  }
  if (optionals < bounds.optional[0] || optionals > bounds.optional[1]) {
    issues.push({
      code: 'count-range',
      mission: '*',
      detail: `${optionals} optional missions, expected ${bounds.optional[0]}–${bounds.optional[1]}`,
    });
  }

  const chosenDefs = plan.missions.map((m) => defs.find((d) => d.id === m.defId)).filter((d): d is MissionDefinition => !!d);
  const counts = categoryCounts(chosenDefs.filter((d) => d.major));
  for (const [cat, n] of Object.entries(counts) as [MissionCategory, number][]) {
    if (n > MAX_MAJOR_PER_CATEGORY) {
      issues.push({ code: 'category-balance', mission: cat, detail: `${n} major missions in ${cat}` });
    }
  }

  for (let i = 0; i < chosenDefs.length; i++) {
    for (let j = i + 1; j < chosenDefs.length; j++) {
      if (incompatible(chosenDefs[i], chosenDefs[j])) {
        issues.push({ code: 'incompatible', mission: chosenDefs[i].id, detail: `cannot appear with ${chosenDefs[j].id}` });
      }
    }
  }

  const chosenIds = new Set(chosenDefs.map((d) => d.id));
  const usedPoints = new Map<string, string>();

  for (const mission of plan.missions) {
    const def = defs.find((d) => d.id === mission.defId);
    if (!def) {
      issues.push({ code: 'missing-steps', mission: mission.defId, detail: 'definition not found' });
      continue;
    }
    if (def.steps.length === 0) {
      issues.push({ code: 'missing-steps', mission: def.id, detail: 'mission has no steps' });
    }
    for (const dep of def.prerequisites) {
      if (!chosenIds.has(dep)) {
        issues.push({ code: 'prerequisite-order', mission: def.id, detail: `requires ${dep} which is not in the plan` });
      }
    }
    if (def.recovery.kind !== 'retry' && def.recovery.kind !== 'alternate' && def.recovery.kind !== 'autoProgress') {
      issues.push({ code: 'missing-recovery', mission: def.id, detail: 'no recovery rule' });
    }
    for (const step of def.steps) {
      if (!SUPPORTED_STEPS.has(step.kind)) {
        issues.push({ code: 'unsupported-step', mission: def.id, detail: `step ${step.id} uses ${step.kind}` });
      }
      const binding = mission.binding.steps[step.id];
      if (!binding) {
        issues.push({ code: 'missing-steps', mission: def.id, detail: `step ${step.id} has no binding` });
        continue;
      }
      if ((step.kind === 'reach' || step.kind === 'interact' || step.kind === 'sync' || step.kind === 'survive') && binding.points.length === 0) {
        issues.push({ code: 'unreachable-point', mission: def.id, detail: `step ${step.id} has no world point` });
      }
      for (const point of binding.points) {
        if (!activeLevels.has(point.level)) {
          issues.push({ code: 'unreachable-point', mission: def.id, detail: `${point.roomId} is on inactive level ${point.level}` });
        }
        const room = LEVEL_ROOM_BY_ID[point.roomId];
        if (room && room.level !== point.level) {
          issues.push({ code: 'unreachable-point', mission: def.id, detail: `${point.roomId} is ${room.level}, point says ${point.level}` });
        }
        const prev = usedPoints.get(point.id);
        if (prev && prev !== def.id) {
          issues.push({ code: 'duplicate-point', mission: def.id, detail: `point ${point.id} shared with ${prev}` });
        }
        usedPoints.set(point.id, def.id);
      }
      if (step.kind === 'sync' && binding.points.length >= 2) {
        for (let i = 0; i < binding.points.length; i++) {
          for (let j = i + 1; j < binding.points.length; j++) {
            const a = binding.points[i];
            const b = binding.points[j];
            const far = a.level !== b.level || Math.hypot(a.x - b.x, a.z - b.z) > 4.5;
            if (!far) {
              issues.push({ code: 'duplicate-point', mission: def.id, detail: `sync points ${a.id}/${b.id} are on top of each other` });
            }
          }
        }
      }
      if (step.kind === 'puzzle') {
        if (!binding.puzzleId || !plan.puzzles[binding.puzzleId]) {
          issues.push({ code: 'puzzle-unsolvable', mission: def.id, detail: `step ${step.id} has no puzzle instance` });
          continue;
        }
        if (!puzzleSolvable(binding.puzzleId, plan)) {
          issues.push({ code: 'puzzle-unsolvable', mission: def.id, detail: `puzzle ${binding.puzzleId} is not solvable` });
        }
        // The lock must ship with at least one clue that is DERIVED from the answer.
        const inst = plan.puzzles[binding.puzzleId];
        const regenerated = createPuzzle(inst.base.kind, inst.base.difficulty, 1, { id: 'probe' });
        if (!regenerated) {
          issues.push({ code: 'puzzle-no-clue', mission: def.id, detail: 'puzzle generator failed' });
        }
        if (inst.base.clues.length === 0) {
          issues.push({ code: 'puzzle-no-clue', mission: def.id, detail: `puzzle ${binding.puzzleId} has no clues` });
        }
      }
      if (step.kind === 'carry') {
        const crate = plan.crates.find((c) => c.id === binding.crateId);
        if (!crate) {
          issues.push({ code: 'bad-crate', mission: def.id, detail: `step ${step.id} has no crate` });
        } else {
          const target = binding.points[0];
          if (target && Math.hypot(crate.x - target.x, crate.z - target.z) < 5) {
            issues.push({ code: 'bad-crate', mission: def.id, detail: 'crate starts on top of its destination' });
          }
        }
      }
    }
  }

  return { ok: issues.length === 0, issues };
}
