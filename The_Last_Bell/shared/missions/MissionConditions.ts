/**
 * V0.5 — MISSION CONDITIONS.
 *
 * Pure evaluation of one mission step against a snapshot of the real world.
 * The server builds `MissionWorldView` every tick from the authoritative state;
 * these functions decide what has genuinely been achieved. Keeping them pure is
 * what lets the whole mission system be tested without sockets.
 */
import type {
  MissionDefinition,
  MissionInstance,
  MissionStepDef,
  MissionWorldView,
  StepBinding,
  StepEvaluation,
  StepRuntime,
  BoundPoint,
} from './MissionTypes.js';
import { ROOMS } from '../map.js';
import { LEVEL_ROOM_BY_ID } from '../levels.js';

export const DEFAULT_RADIUS = 3.2;

const ROOM_BY_ID: Record<string, { name: string }> = Object.fromEntries(ROOMS.map((r) => [r.id, r]));

function sameLevel(a: string, b: string): boolean {
  return a === b;
}

function dist2d(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

/** A player counts as "at" a point when alive, present and on the right floor. */
export function playerAt(
  player: { x: number; z: number; level: string; alive: boolean; downed: boolean; hiding: boolean },
  point: BoundPoint,
  radius = DEFAULT_RADIUS,
): boolean {
  if (!player.alive || player.downed || player.hiding) return false;
  if (!sameLevel(player.level, point.level)) return false;
  return dist2d(player.x, player.z, point.x, point.z) <= radius;
}

/** Nearest bound point a player is standing at, if any. */
export function pointAt(
  player: { x: number; z: number; level: string; alive: boolean; downed: boolean; hiding: boolean },
  points: readonly BoundPoint[],
  radius = DEFAULT_RADIUS,
): BoundPoint | null {
  for (const point of points) if (playerAt(player, point, radius)) return point;
  return null;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Evaluate one step. `rt` is the previous runtime (read-only here); the result
 * carries the new values so the caller decides what to persist.
 */
export function evaluateStep(
  step: MissionStepDef,
  binding: StepBinding,
  rt: StepRuntime,
  view: MissionWorldView,
  dt: number,
): StepEvaluation {
  const radius = step.radius ?? DEFAULT_RADIUS;
  const alive = view.players.filter((p) => p.alive && !p.downed);
  const base: StepEvaluation = {
    done: rt.done,
    progress: rt.progress,
    count: rt.count,
    heldBy: rt.heldBy,
    contributors: [...rt.contributors],
  };
  if (rt.done) return base;

  switch (step.kind) {
    case 'reach': {
      const hit = alive.find((p) => pointAt(p, binding.points, radius));
      if (hit) return { ...base, done: true, progress: 1, contributors: add(hit.id, base.contributors) };
      return { ...base, blocked: 'nobody has reached the location yet' };
    }

    case 'interact': {
      const seconds = Math.max(0.5, step.seconds ?? 4);
      const holder = view.players.find((p) => p.id === rt.heldBy);
      if (!holder || !alive.includes(holder) || !pointAt(holder, binding.points, radius)) {
        return { ...base, heldBy: '', blocked: 'hold the control at the marked panel' };
      }
      const progress = clamp01(rt.progress + dt / seconds);
      return {
        ...base,
        progress,
        done: progress >= 1,
        heldBy: holder.id,
        contributors: add(holder.id, base.contributors),
      };
    }

    case 'puzzle': {
      const state = binding.puzzleId ? view.puzzles[binding.puzzleId] : undefined;
      if (state?.solved) return { ...base, done: true, progress: 1 };
      return { ...base, progress: 0, blocked: 'the mechanism is not solved yet' };
    }

    case 'search': {
      const wanted = Math.max(1, step.count ?? 1);
      const rooms = new Set(binding.roomIds);
      const opened = view.searchables.filter(
        (s) => s.opened && (rooms.size === 0 || rooms.has(s.room)),
      );
      const count = Math.min(wanted, opened.length);
      const contributors = [...base.contributors];
      for (const s of opened) if (s.byId && !contributors.includes(s.byId)) contributors.push(s.byId);
      return {
        ...base,
        count,
        progress: clamp01(count / wanted),
        done: count >= wanted,
        contributors,
        blocked: count < wanted ? `searched ${count}/${wanted}` : undefined,
      };
    }

    case 'deliver': {
      const itemType = step.item ?? 0;
      for (const p of alive) {
        const has = view.items.some((i) => i.holderId === p.id && i.type === itemType && i.active);
        if (!has) continue;
        if (pointAt(p, binding.points, radius + 0.6)) {
          return { ...base, done: true, progress: 1, contributors: add(p.id, base.contributors) };
        }
      }
      return { ...base, blocked: `bring the item to the marked spot` };
    }

    case 'evidence': {
      const wanted = Math.max(1, step.count ?? 1);
      const accepted = new Set(step.evidence ?? []);
      const found = view.evidence.filter((e) => (accepted.size === 0 ? true : accepted.has(e as never)));
      const count = Math.min(wanted, found.length);
      return {
        ...base,
        count,
        progress: clamp01(count / wanted),
        done: count >= wanted,
        blocked: count < wanted ? `confirmed ${count}/${wanted}` : undefined,
      };
    }

    case 'sensor': {
      const wanted = Math.max(1, step.count ?? 1);
      const rooms = new Set(binding.roomIds);
      const triggers = view.sensors
        .filter((s) => rooms.size === 0 || rooms.has(s.room))
        .reduce((sum, s) => sum + s.triggers, 0);
      const count = Math.min(wanted, triggers);
      return {
        ...base,
        count,
        progress: clamp01(count / wanted),
        done: count >= wanted,
        blocked: count < wanted ? `${count}/${wanted} sensor triggers` : undefined,
      };
    }

    case 'survive': {
      const seconds = Math.max(1, step.seconds ?? 20);
      const present = alive.some(
        (p) =>
          pointAt(p, binding.points, radius) ||
          (binding.roomIds.length > 0 && binding.roomIds.includes(p.room)),
      );
      if (!present) return { ...base, blocked: 'someone must stay in the area' };
      const progress = clamp01(rt.progress + dt / seconds);
      return { ...base, progress, done: progress >= 1, contributors: base.contributors };
    }

    case 'sync': {
      const points = binding.points;
      if (points.length < 2) return { ...base, done: true, progress: 1 };
      const window = Math.max(2, step.window ?? step.seconds ?? 6);
      const perPoint = (rt.pointProgress ?? points.map(() => 0)).slice();
      const solo = alive.length <= 1;
      const contributors = [...base.contributors];
      let all = true;
      for (let i = 0; i < points.length; i++) {
        const who = alive.find((p) => pointAt(p, [points[i]], radius));
        if (who) {
          perPoint[i] = clamp01((perPoint[i] ?? 0) + dt / window);
          if (!contributors.includes(who.id)) contributors.push(who.id);
        } else {
          // Two survivors must be there together; a lone survivor may do it in
          // sequence (progress just doesn't decay for them).
          if (!solo) perPoint[i] = Math.max(0, (perPoint[i] ?? 0) - dt / (window * 2));
        }
        if ((perPoint[i] ?? 0) < 1) all = false;
      }
      const progress = perPoint.reduce((a, b) => a + b, 0) / points.length;
      return {
        ...base,
        pointProgress: perPoint,
        progress,
        done: all,
        contributors,
        blocked: solo ? 'hold both controls in turn' : 'needs two survivors at once',
      };
    }

    case 'carry': {
      const crate = view.crates.find((c) => c.id === binding.crateId);
      if (!crate) return { ...base, blocked: 'the crate is missing' };
      const target = binding.points[0];
      if (!target) return { ...base, done: true, progress: 1 };
      const at = dist2d(crate.x, crate.z, target.x, target.z) <= (step.radius ?? 2.5);
      const progress = at ? 1 : clamp01(rt.progress);
      return {
        ...base,
        progress,
        done: at && sameLevel(crate.level, target.level),
        contributors: crate.carriers.length ? [...new Set([...base.contributors, ...crate.carriers])] : base.contributors,
        blocked: crate.carriers.length === 0 ? 'nobody is carrying the crate' : 'keep moving the crate',
      };
    }

    case 'wait': {
      const seconds = Math.max(1, step.seconds ?? 10);
      const progress = clamp01(rt.progress + dt / seconds);
      return { ...base, progress, done: progress >= 1 };
    }

    default:
      return base;
  }
}

function add(id: string, list: readonly string[]): string[] {
  return id && !list.includes(id) ? [...list, id] : [...list];
}

/** Which steps must be complete for the mission to be complete. */
export function requiredSteps(def: MissionDefinition): string[] {
  const nested = new Set<string>();
  for (const step of def.steps) for (const alt of step.alternatives ?? []) nested.add(alt);
  if (def.mode === 'any') {
    // Every step that is an alternative of another forms one choice group.
    return def.steps.filter((s) => !nested.has(s.id)).map((s) => s.id);
  }
  return def.steps.map((s) => s.id);
}

/** Has a step been satisfied, counting its alternatives? */
export function stepSatisfied(
  def: MissionDefinition,
  inst: MissionInstance,
  stepId: string,
): boolean {
  const step = def.steps.find((s) => s.id === stepId);
  if (!step) return false;
  if (inst.steps[stepId]?.done) return true;
  return (step.alternatives ?? []).some((alt) => inst.steps[alt]?.done);
}

/** Overall mission completion test, honouring `mode`. */
export function missionComplete(def: MissionDefinition, inst: MissionInstance): boolean {
  const required = requiredSteps(def);
  if (required.length === 0) return false;
  return required.every((id) => stepSatisfied(def, inst, id));
}

/** 0..1 progress across the required steps. */
export function missionProgress(def: MissionDefinition, inst: MissionInstance): number {
  const required = requiredSteps(def);
  if (required.length === 0) return 0;
  const total = required.reduce((sum, id) => {
    if (stepSatisfied(def, inst, id)) return sum + 1;
    return sum + clamp01(inst.steps[id]?.progress ?? 0);
  }, 0);
  return clamp01(total / required.length);
}

/** The step the HUD should currently point at (first unfinished required step). */
export function nextStep(def: MissionDefinition, inst: MissionInstance): MissionStepDef | null {
  for (const id of requiredSteps(def)) {
    if (!stepSatisfied(def, inst, id)) return def.steps.find((s) => s.id === id) ?? null;
  }
  return null;
}

/** Room id -> the name a player would actually read on a door. */
function roomLabel(id: string): string {
  const room = LEVEL_ROOM_BY_ID[id] ?? ROOM_BY_ID[id];
  if (room?.name) return room.name;
  return id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Human-readable "where" for a step (point labels, then room names). */
export function stepWhere(binding: StepBinding | undefined): string {
  if (!binding) return '';
  const labels = binding.points.map((p) => p.label).filter((l) => l && !/^[a-z0-9_]+$/.test(l));
  if (labels.length) return labels.slice(0, 4).join(' / ');
  if (binding.points.length) {
    const rooms = [...new Set(binding.points.map((p) => roomLabel(p.roomId)))];
    if (rooms.length) return rooms.slice(0, 4).join(' / ');
  }
  return [...new Set(binding.roomIds.map(roomLabel))].slice(0, 4).join(', ');
}
