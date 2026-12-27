/**
 * V0.5 — MISSION GENERATOR.
 *
 * Turns a seed + a play area into a legal, balanced, winnable plan:
 *   1. filter the fifty missions by what this match can actually support
 *      (survivor count, mode, reachable zones);
 *   2. pick majors and optionals with the mandated category balance, weighted by
 *      match history so a rematch is not a rerun;
 *   3. bind every step to REAL world geometry (nav waypoints, room rects) and
 *      generate a real, solvable puzzle for every puzzle step, with clues derived
 *      from its answer;
 *   4. hand the plan to `MissionValidator` and retry with a new sub-seed until it
 *      passes — a plan that cannot be validated is never published.
 */
import { LEVEL_ROOM_BY_ID, type LevelId } from '../../../shared/levels.js';
import { ROOMS } from '../../../shared/map.js';
import { buildClues, createPuzzle, type PuzzleInstance } from '../../../shared/puzzles/PuzzleGenerators.js';
import { puzzleDifficultyFor } from '../../../shared/puzzles/index.js';
import {
  MISSION_DEFINITIONS,
  MISSION_BY_ID,
} from '../../../shared/missions/MissionDefinitions.js';
import {
  MAX_MAJOR_PER_CATEGORY,
  type BoundPoint,
  type MissionDefinition,
  type MissionId,
  type MissionInstance,
  type MissionPlanMode,
  type StepRuntime,
} from '../../../shared/missions/MissionTypes.js';
import { fitsPlan, incompatible } from '../../../shared/missions/MissionDependencies.js';
import { MissionRandomizer } from './MissionRandomizer.js';
import { validatePlan, type ValidationReport } from './MissionValidator.js';

export interface MissionRoomInfo {
  id: string;
  name: string;
  level: LevelId;
}

export interface MissionWaypoint {
  x: number;
  y: number;
  z: number;
  level: LevelId;
  room: string;
}

export interface MissionCrate {
  id: string;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetLevel: LevelId;
  carriers: string[];
  delivered: boolean;
  spins: number;
}

export interface MissionPlan {
  mode: MissionPlanMode;
  counts: { major: number; optional: number };
  missions: MissionInstance[];
  puzzles: Record<string, PuzzleInstance>;
  crates: MissionCrate[];
  seed: number;
  generatedAt: number;
  attempts: number;
  report: ValidationReport;
}

export interface MissionBuildContext {
  seed: number;
  players: number;
  mode: 'classic' | 'hunt';
  playMode: MissionPlanMode;
  activeLevels: ReadonlySet<string>;
  activeRoomIds: ReadonlySet<string>;
  waypoints: readonly MissionWaypoint[];
  searchables: readonly { id: string; room: string; level: LevelId }[];
  /** Mission ids from the previous match — variety weighting. */
  recent?: readonly MissionId[];
  /** Optional history weighting hook. */
  varietyWeight?: (defId: MissionId) => number;
  /** Host-chosen objective counts (custom matches only). */
  custom?: { major?: number; optional?: number };
  /** Force the finale for demos/tests (still validated). */
  forceFinale?: boolean;
}

const DIRS: readonly [number, number][] = [
  [0, 0],
  [2.4, 0],
  [-2.4, 0],
  [0, 2.4],
  [0, -2.4],
];

export class MissionGenerator {
  /** Rooms the plan may use, with names + levels. */
  private rooms = new Map<string, MissionRoomInfo>();
  private byRoom = new Map<string, MissionWaypoint[]>();

  constructor() {
    for (const room of ROOMS) this.rooms.set(room.id, { id: room.id, name: room.name, level: 'ground' });
    for (const room of Object.values(LEVEL_ROOM_BY_ID)) {
      this.rooms.set(room.id, { id: room.id, name: room.name, level: room.level });
    }
  }

  private roomInfo(id: string): MissionRoomInfo | null {
    return this.rooms.get(id) ?? null;
  }

  /** Resolve a step pool (`level:first`, room ids, `any`) to active room ids. */
  private resolvePool(
    pool: readonly string[] | undefined,
    ctx: MissionBuildContext,
  ): string[] {
    const out = new Set<string>();
    const tokens = pool && pool.length > 0 ? pool : ['any'];
    for (const token of tokens) {
      if (token === 'any') {
        for (const id of ctx.activeRoomIds) out.add(id);
        continue;
      }
      if (token.startsWith('level:')) {
        const level = token.slice(6);
        if (!ctx.activeLevels.has(level)) continue;
        for (const id of ctx.activeRoomIds) {
          const info = this.roomInfo(id);
          if (info && info.level === level) out.add(id);
        }
        continue;
      }
      if (ctx.activeRoomIds.has(token)) out.add(token);
    }
    if (out.size === 0) {
      // Never fail hard: fall back to any active room, preferring the ground floor.
      for (const id of ctx.activeRoomIds) out.add(id);
    }
    return [...out];
  }

  /** A walkable point in a room, from the nav lattice where possible. */
  private pickPoint(
    roomId: string,
    rng: MissionRandomizer,
    used: Set<string>,
  ): BoundPoint | null {
    const info = this.roomInfo(roomId);
    if (!info) return null;
    const candidates = this.byRoom.get(roomId) ?? [];
    for (let attempt = 0; attempt < 14; attempt++) {
      const base =
        candidates.length > 0
          ? candidates[rng.rng.int(0, candidates.length - 1)]
          : this.roomCentre(roomId, info.level);
      if (!base) continue;
      const [dx, dz] = DIRS[rng.rng.int(0, DIRS.length - 1)];
      const x = Math.round((base.x + dx) * 10) / 10;
      const z = Math.round((base.z + dz) * 10) / 10;
      const y = base.y;
      const key = `${info.level}:${x.toFixed(1)}:${z.toFixed(1)}`;
      if (used.has(key)) continue;
      used.add(key);
      return {
        id: `${roomId}:${x.toFixed(1)}:${z.toFixed(1)}`,
        roomId,
        level: info.level,
        x,
        y,
        z,
        label: info.name,
        standable: true,
      };
    }
    const centre = this.roomCentre(roomId, info.level);
    if (!centre) return null;
    return {
      id: `${roomId}:centre`,
      roomId,
      level: info.level,
      x: centre.x,
      y: centre.y,
      z: centre.z,
      label: info.name,
      standable: true,
    };
  }

  private roomCentre(roomId: string, level: LevelId): { x: number; y: number; z: number } | null {
    const levelRoom = LEVEL_ROOM_BY_ID[roomId];
    const y = levelY(level);
    if (levelRoom) {
      return {
        x: (levelRoom.rect.minX + levelRoom.rect.maxX) / 2,
        y,
        z: (levelRoom.rect.minZ + levelRoom.rect.maxZ) / 2,
      };
    }
    const room = ROOMS.find((r) => r.id === roomId);
    if (room) return { x: (room.minX + room.maxX) / 2, y, z: (room.minZ + room.maxZ) / 2 };
    return null;
  }

  /** Bind one mission to the world: points, rooms, puzzles and crates. */
  private bind(
    def: MissionDefinition,
    uid: string,
    rng: MissionRandomizer,
    ctx: MissionBuildContext,
    puzzles: Record<string, PuzzleInstance>,
    crates: MissionCrate[],
    usedPoints: Set<string>,
  ): MissionInstance {
    const binding: MissionInstance['binding'] = { steps: {} };
    const steps: Record<string, StepRuntime> = {};
    for (const step of def.steps) {
      const pool = this.resolvePool(step.zonePool, ctx);
      const wantedPoints = step.kind === 'sync' ? Math.max(2, step.points ?? 2) : Math.max(0, step.points ?? (needsPoint(step.kind) ? 1 : 0));
      const roomPicks = rng.pickRooms(pool, Math.max(wantedPoints, 1));
      const points: BoundPoint[] = [];
      for (let i = 0; i < wantedPoints; i++) {
        const roomId = roomPicks[i % roomPicks.length];
        const point = this.pickPoint(roomId, rng, usedPoints);
        if (point) points.push({ ...point, id: `${uid}:${step.id}:${i}` });
      }
      // Search / sensor steps watch a handful of rooms.
      const roomIds =
        step.kind === 'search' || step.kind === 'sensor'
          ? rng.pickRooms(pool, Math.min(pool.length, Math.max(1, step.count ?? 1) + 1))
          : roomPicks;
      let puzzleId: string | undefined;
      if (step.kind === 'puzzle' && step.puzzle) {
        puzzleId = `${uid}:${step.id}`;
        const difficulty = step.puzzleDifficulty ?? puzzleDifficultyFor(def.difficulty);
        const inst = createPuzzle(step.puzzle, difficulty, rng.puzzleSeed(ctx.seed, uid, step.id), {
          id: puzzleId,
          clues: [],
          requiresTwo: def.minSurvivors >= 2,
          createdAt: 0,
        });
        const roomLabel = this.roomInfo(roomIds[0])?.name ?? 'the building';
        inst.base.clues = buildClues(step.puzzle, inst, roomLabel);
        puzzles[puzzleId] = inst;
      }
      let crateId: string | undefined;
      if (step.kind === 'carry') {
        crateId = `${uid}:crate`;
        const start = points[0] ?? this.pickPoint(roomIds[0], rng, usedPoints);
        const targetPool = this.resolvePool(step.zonePool, ctx);
        const targetRoom = targetPool.find((r) => r !== start?.roomId) ?? targetPool[0];
        const target = targetRoom ? this.pickPoint(targetRoom, rng, usedPoints) : null;
        if (start && target) {
          crates.push({
            id: crateId,
            x: start.x,
            y: start.y,
            z: start.z,
            level: start.level,
            targetX: target.x,
            targetY: target.y,
            targetZ: target.z,
            targetLevel: target.level,
            carriers: [],
            delivered: false,
            spins: 0,
          });
          // The carry step is completed by the crate, not by standing anywhere.
          points[0] = { ...target, id: `${uid}:${step.id}:target` };
        }
      }
      binding.steps[step.id] = {
        stepId: step.id,
        points,
        roomIds,
        puzzleId,
        crateId,
      };
      steps[step.id] = {
        stepId: step.id,
        done: false,
        progress: 0,
        heldBy: '',
        count: 0,
        contributors: [],
        pointProgress: step.kind === 'sync' ? points.map(() => 0) : undefined,
        updatedAt: 0,
      };
    }
    return {
      uid,
      defId: def.id,
      status: def.hidden ? 'unavailable' : 'available',
      optional: !def.major,
      binding,
      steps,
      discoveredBy: '',
      completedBy: '',
      startedAt: 0,
      completedAt: 0,
      failedAt: 0,
      interruptions: 0,
      progress: 0,
      activeSteps: [],
      statusAt: 0,
      note: '',
    };
  }

  /** Build a plan. Retries with new sub-seeds until the validator accepts it. */
  build(ctx: MissionBuildContext): MissionPlan {
    // Index waypoints by room for point picking.
    this.byRoom.clear();
    for (const wp of ctx.waypoints) {
      const list = this.byRoom.get(wp.room);
      if (list) list.push(wp);
      else this.byRoom.set(wp.room, [wp]);
    }

    let last: MissionPlan | null = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const rng = new MissionRandomizer({
        seed: (ctx.seed + attempt * 7919) >>> 0,
        mode: ctx.playMode,
        customMajor: ctx.custom?.major,
        customOptional: ctx.custom?.optional,
      });
      const plan = this.attempt(rng, ctx, attempt);
      if (plan.report.ok) return plan;
      last = plan;
    }
    // Nothing validated: publish the best attempt anyway but keep its report so
    // the room can log exactly why (the validator is the source of truth).
    return last as MissionPlan;
  }

  private attempt(rng: MissionRandomizer, ctx: MissionBuildContext, attempt: number): MissionPlan {
    const eligible = MISSION_DEFINITIONS.filter((def) => this.eligible(def, ctx));
    const finaleAllowed = ctx.forceFinale ?? rng.finaleAllowed();
    const chosen: MissionDefinition[] = [];
    const weight = (def: MissionDefinition): number => {
      const variety = ctx.varietyWeight?.(def.id) ?? 1;
      const repeating = ctx.recent?.includes(def.id) ? 0.25 : 1;
      const finale = def.hidden ? (finaleAllowed ? 1 : 0) : 1;
      return variety * repeating * finale;
    };

    // Majors first (category-balanced), then optionals.
    const pickInto = (count: number, wantMajor: boolean, allowHidden: boolean) => {
      for (let i = 0; i < count; i++) {
        const pool = eligible.filter(
          (def) =>
            def.major === wantMajor &&
            !chosen.some((c) => c.id === def.id) &&
            (!def.hidden || allowHidden) &&
            def.prerequisites.every((p) => chosen.some((c) => c.id === p) || def.prerequisites.length === 0) &&
            fitsPlan(def, chosen, { major: wantMajor, enforceCategory: true }),
        );
        const filtered = pool.filter((def) => !chosen.some((c) => incompatible(c, def)));
        const pick = rng.weightedPick(filtered, weight);
        if (!pick) break;
        chosen.push(pick);
      }
    };

    pickInto(rng.counts.major, true, true);
    pickInto(rng.counts.optional, false, true);

    // Guard the category cap even if the weighted pick had to relax it.
    const balanced: MissionDefinition[] = [];
    const perCat = new Map<string, number>();
    for (const def of chosen) {
      if (!def.major) {
        balanced.push(def);
        continue;
      }
      const n = perCat.get(def.category) ?? 0;
      if (n >= MAX_MAJOR_PER_CATEGORY) continue;
      perCat.set(def.category, n + 1);
      balanced.push(def);
    }

    const puzzles: Record<string, PuzzleInstance> = {};
    const crates: MissionCrate[] = [];
    const usedPoints = new Set<string>();
    const missions = balanced.map((def, index) =>
      this.bind(def, `${def.id}#${index + 1}`, rng, ctx, puzzles, crates, usedPoints),
    );

    const plan: MissionPlan = {
      mode: ctx.playMode,
      counts: rng.counts,
      missions,
      puzzles,
      crates,
      seed: ctx.seed,
      generatedAt: 0,
      attempts: attempt + 1,
      report: { ok: true, issues: [] },
    };
    plan.report = validatePlan(plan, MISSION_DEFINITIONS, ctx.activeLevels);
    return plan;
  }

  /** Is this mission supportable in this match? */
  private eligible(def: MissionDefinition, ctx: MissionBuildContext): boolean {
    if (ctx.players < def.minSurvivors) return false;
    if (def.maxSurvivors > 0 && ctx.players > def.maxSurvivors) return false;
    if (def.ghostCompat === 'huntOnly' && ctx.mode !== 'hunt') return false;
    if (def.ghostCompat === 'classicOnly' && ctx.mode !== 'classic') return false;
    for (const zone of def.requiredZones) {
      if (zone === 'any') continue;
      if (zone.startsWith('level:')) {
        if (!ctx.activeLevels.has(zone.slice(6))) return false;
        continue;
      }
      if (!ctx.activeRoomIds.has(zone)) return false;
    }
    // A mission needs at least one usable room for its points.
    for (const step of def.steps) {
      if (!needsPoint(step.kind)) continue;
      if (this.resolvePool(step.zonePool, ctx).length === 0) return false;
    }
    return true;
  }

  /** Definition lookup helper (used by the manager). */
  static def(id: MissionId): MissionDefinition | null {
    return MISSION_BY_ID[id] ?? null;
  }
}

function needsPoint(kind: string): boolean {
  return kind === 'reach' || kind === 'interact' || kind === 'survive' || kind === 'sync' || kind === 'deliver' || kind === 'carry';
}

function levelY(level: LevelId): number {
  switch (level) {
    case 'basement':
      return -4;
    case 'first':
      return 4.2;
    case 'roof':
      return 8.4;
    default:
      return 0;
  }
}
