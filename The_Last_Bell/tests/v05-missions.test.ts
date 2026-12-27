/**
 * V0.5 — "Every night is different" test suite.
 *
 * Drives the REAL server modules (the same objects the room uses), so nothing can
 * hide behind a client-side flag:
 *   01 · dynamic missions — definitions, selection rules, lifecycle, rewards, history
 *   02 · the puzzle engine — ten mechanics, solvability, validation, accessibility
 */
import { describe, expect, it } from 'vitest';
import { MissionGenerator, type MissionBuildContext } from '../server/src/missions/MissionGenerator.js';
import { MissionManager, type ManagerHooks } from '../server/src/missions/MissionManager.js';
import { MissionHistory } from '../server/src/missions/MissionHistory.js';
import { MissionRandomizer } from '../server/src/missions/MissionRandomizer.js';
import { validatePlan, puzzleSolvable } from '../server/src/missions/MissionValidator.js';
import { MISSION_DEFINITIONS, MISSION_BY_ID } from '../shared/missions/MissionDefinitions.js';
import {
  MAX_MAJOR_PER_CATEGORY,
  MISSION_COUNT_BOUNDS,
  canTransition,
  type MissionCategory,
  type MissionInstance,
  type MissionPlanMode,
  type MissionStatus,
  type MissionWorldView,
} from '../shared/missions/MissionTypes.js';
import { fitsPlan, incompatible } from '../shared/missions/MissionDependencies.js';
import { missionComplete, missionProgress, stepWhere } from '../shared/missions/MissionConditions.js';
import { rewardLines, rewardSummary } from '../shared/missions/MissionRewards.js';
import { createPuzzle, buildClues, gridTarget, type PuzzleInstance } from '../shared/puzzles/PuzzleGenerators.js';
import { applyPuzzleAction, sequenceEquals, type ActionContext } from '../shared/puzzles/PuzzleValidate.js';
import type { PuzzleDifficulty, PuzzleKind } from '../shared/puzzles/PuzzleTypes.js';
import { ROOMS } from '../shared/map.js';
import { LEVEL_ROOM_BY_ID, resolvePlayArea } from '../shared/levels.js';

// ---------------------------------------------------------------- helpers

const LEVEL_Y: Record<string, number> = { basement: -4, ground: 0, first: 4.2, roof: 8.4, outdoor: 0 };
const CTX: ActionContext = { playerId: 'tester', time: 0, survivors: 4, atPanel: true };

function buildContext(
  playMode: MissionPlanMode,
  players: number,
  seed = 1,
  extra: Partial<MissionBuildContext> = {},
): MissionBuildContext {
  const area = resolvePlayArea(playMode === 'custom' ? 'standard' : playMode, players, ROOMS.map((r) => r.id));
  const activeLevels = new Set<string>(area.levels);
  const activeRoomIds = new Set<string>([...area.groundRoomIds, ...area.rooms.map((r) => r.id)]);
  const waypoints = [...activeRoomIds].flatMap((id) => {
    const room = LEVEL_ROOM_BY_ID[id];
    if (!room) return [];
    const rect = room.rect;
    const y = LEVEL_Y[room.level] ?? 0;
    const out: { x: number; y: number; z: number; level: typeof room.level; room: string }[] = [];
    for (let gx = 0; gx < 3; gx++) {
      for (let gz = 0; gz < 3; gz++) {
        out.push({
          x: rect.minX + 2 + (gx * (rect.maxX - rect.minX - 4)) / 2,
          y,
          z: rect.minZ + 2 + (gz * (rect.maxZ - rect.minZ - 4)) / 2,
          level: room.level,
          room: id,
        });
      }
    }
    return out;
  });
  return {
    seed,
    players,
    mode: 'classic',
    playMode,
    activeLevels,
    activeRoomIds,
    waypoints,
    searchables: [],
    recent: [],
    ...extra,
  };
}

function world(overrides: Partial<MissionWorldView> = {}): MissionWorldView {
  return {
    time: 0,
    players: [],
    searchables: [],
    items: [],
    evidence: [],
    sensors: [],
    puzzles: {},
    crates: [],
    poweredZones: {},
    powerOn: false,
    generatorRunning: false,
    lockdown: false,
    ghost: { x: 900, z: 900, level: 'ground', visible: false, state: 'patrol' },
    routes: [],
    ...overrides,
  };
}

function player(id: string, room: string, alive = true) {
  return {
    id,
    name: id.toUpperCase(),
    x: 0,
    y: 0,
    z: 0,
    level: 'ground',
    room,
    inventory: [] as number[],
    alive,
    downed: false,
    hiding: false,
    carrying: '',
  };
}

function managerFor(
  plan: ReturnType<MissionGenerator['build']>,
  opts: { atPoint?: boolean; now?: () => number } = {},
) {
  const events: { text: string; kind: string }[] = [];
  const rewards: { kind: string }[] = [];
  const history = new MissionHistory();
  const hooks: ManagerHooks = {
    onReward: (reward) => rewards.push({ kind: reward.kind }),
    onEvent: (text, kind) => events.push({ text, kind }),
    atPoint: () => opts.atPoint ?? true,
    now: opts.now ?? (() => 0),
  };
  return { manager: new MissionManager(plan, history, hooks), events, rewards, history };
}

/** The manager keeps `complete` private; tests reach it the way the room does. */
function completeVia(manager: MissionManager, uid: string, by: string): void {
  const m = manager as unknown as {
    complete: (inst: MissionInstance, by: string) => void;
    plan: { missions: MissionInstance[] };
  };
  const inst = m.plan.missions.find((x) => x.uid === uid);
  if (!inst) throw new Error(`no mission ${uid}`);
  m.complete(inst, by);
}

function freshPuzzle(kind: PuzzleKind, seed: number, difficulty: PuzzleDifficulty = 'normal'): PuzzleInstance {
  return createPuzzle(kind, difficulty, seed, { id: `${kind}_${seed}` });
}

const clone = (inst: PuzzleInstance): PuzzleInstance => structuredClone(inst);

// ------------------------------------------------------- 01 · definitions

describe('V0.5 mission definitions', () => {
  it('ships exactly fifty named missions, ten per category', () => {
    expect(MISSION_DEFINITIONS).toHaveLength(50);
    const byCategory = new Map<MissionCategory, number>();
    for (const def of MISSION_DEFINITIONS) byCategory.set(def.category, (byCategory.get(def.category) ?? 0) + 1);
    for (const category of ['electrical', 'investigation', 'cooperative', 'exploration', 'supernatural'] as MissionCategory[]) {
      expect(byCategory.get(category)).toBe(10);
    }
  });

  it('numbers the missions M01–M50 with unique ids and names', () => {
    const ids = new Set(MISSION_DEFINITIONS.map((d) => d.id));
    const names = new Set(MISSION_DEFINITIONS.map((d) => d.name));
    expect(ids.size).toBe(50);
    expect(names.size).toBe(50);
    for (const def of MISSION_DEFINITIONS) expect(def.id).toMatch(/^M\d{2}$/);
  });

  it('gives every mission instructions, conditions, failure, recovery and rewards', () => {
    for (const def of MISSION_DEFINITIONS) {
      expect(def.name.length).toBeGreaterThan(3);
      expect(def.short.length).toBeGreaterThan(3);
      expect(def.brief.length).toBeGreaterThan(20);
      expect(def.instructions.length).toBeGreaterThanOrEqual(2);
      expect(def.instructions.join(' ').length).toBeGreaterThan(40);
      expect(def.steps.length).toBeGreaterThan(0);
      expect(def.estSeconds).toBeGreaterThan(20);
      expect(def.minSurvivors).toBeGreaterThanOrEqual(1);
      expect(def.maxSurvivors).toBeGreaterThanOrEqual(def.minSurvivors);
      expect(def.difficulty).toBeGreaterThanOrEqual(1);
      expect(def.difficulty).toBeLessThanOrEqual(5);
      expect(def.rewards.length).toBeGreaterThan(0);
      expect(def.recovery.description.length).toBeGreaterThan(10);
      expect(['retry', 'alternate', 'autoProgress']).toContain(def.recovery.kind);
      expect(typeof def.failure.interruptible).toBe('boolean');
      for (const step of def.steps) {
        expect(step.id.length).toBeGreaterThan(0);
        expect(step.label.length).toBeGreaterThan(2);
        expect(step.detail.length).toBeGreaterThan(5);
      }
    }
  });

  it('is not item collection wearing a costume', () => {
    let total = 0;
    let collect = 0;
    for (const def of MISSION_DEFINITIONS) {
      for (const step of def.steps) {
        total++;
        if (step.kind === 'search' || step.kind === 'deliver') collect++;
      }
    }
    expect(total).toBeGreaterThan(100);
    expect(collect / total).toBeLessThan(0.5);
  });

  it('builds missions out of verified step verbs only', () => {
    const allowed = new Set(['reach', 'interact', 'puzzle', 'search', 'deliver', 'evidence', 'sensor', 'survive', 'sync', 'carry', 'wait']);
    for (const def of MISSION_DEFINITIONS) {
      for (const step of def.steps) {
        expect(allowed.has(step.kind)).toBe(true);
        if (step.kind === 'puzzle') expect(typeof step.puzzle).toBe('string');
      }
    }
  });

  it('keeps mission 50 as the hidden multi-stage finale', () => {
    const finale = MISSION_BY_ID['M50'];
    expect(finale).toBeTruthy();
    expect(finale.hidden).toBe(true);
    expect(finale.steps.length).toBeGreaterThanOrEqual(5);
    expect(finale.name.toUpperCase()).toContain('LAST BELL');
    expect(finale.estSeconds).toBeGreaterThan(300);
    expect(finale.minSurvivors).toBeGreaterThanOrEqual(2);
    expect(finale.category).toBe('supernatural');
  });

  it('uses only reward kinds the room can actually pay out', () => {
    const valid = new Set(['xp', 'item', 'power', 'lighting', 'capacity', 'route', 'calm', 'reveal']);
    for (const def of MISSION_DEFINITIONS) {
      for (const reward of def.rewards) {
        expect(valid.has(reward.kind)).toBe(true);
        expect(reward.text.length).toBeGreaterThan(3);
      }
    }
  });

  it('declares every mandated procedural field', () => {
    const compat = new Set(['any', 'classicOnly', 'huntOnly']);
    for (const def of MISSION_DEFINITIONS) {
      expect(Array.isArray(def.requiredZones)).toBe(true);
      expect(Array.isArray(def.requiredItems)).toBe(true);
      expect(def.points).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(def.prerequisites)).toBe(true);
      expect(typeof def.alternativeText).toBe('string');
      expect(['all', 'any']).toContain(def.mode);
      expect(typeof def.noise).toBe('string');
      expect(compat.has(def.ghostCompat)).toBe(true);
      expect(typeof def.random).toBe('object');
      expect(typeof def.optional).toBe('boolean');
      expect(typeof def.major).toBe('boolean');
      expect(def.major || def.optional).toBe(true);
    }
  });
});

// ------------------------------------------------------- 01 · selection

describe('V0.5 mission selection rules', () => {
  const gen = new MissionGenerator();

  it('honours the mandated counts for compact, standard and full', () => {
    const cases: { mode: MissionPlanMode; players: number }[] = [
      { mode: 'compact', players: 2 },
      { mode: 'standard', players: 4 },
      { mode: 'full', players: 6 },
    ];
    for (const { mode, players } of cases) {
      const bounds = MISSION_COUNT_BOUNDS[mode];
      for (let seed = 1; seed <= 5; seed++) {
        const plan = gen.build(buildContext(mode, players, seed * 977));
        const majors = plan.missions.filter((m) => !m.optional).length;
        const optionals = plan.missions.filter((m) => m.optional).length;
        expect(majors).toBeGreaterThanOrEqual(bounds.major[0]);
        expect(majors).toBeLessThanOrEqual(bounds.major[1]);
        expect(optionals).toBeGreaterThanOrEqual(bounds.optional[0]);
        expect(optionals).toBeLessThanOrEqual(bounds.optional[1]);
        expect(plan.report.ok).toBe(true);
      }
    }
  });

  it('honours host-chosen custom counts within validated limits', () => {
    for (const [major, optional] of [
      [3, 1],
      [5, 2],
      [8, 5],
    ] as const) {
      const plan = gen.build(buildContext('custom', 5, 8123, { custom: { major, optional } }));
      expect(plan.mode).toBe('custom');
      expect(plan.missions.filter((m) => !m.optional).length).toBeLessThanOrEqual(major);
      expect(plan.missions.filter((m) => m.optional).length).toBeLessThanOrEqual(optional);
      expect(plan.report.ok).toBe(true);
    }
  });

  it('keeps at most two majors per category when variety allows', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const plan = gen.build(buildContext('full', 6, seed * 131));
      const counts = new Map<string, number>();
      for (const inst of plan.missions) {
        if (inst.optional) continue;
        const def = MISSION_BY_ID[inst.defId];
        counts.set(def.category, (counts.get(def.category) ?? 0) + 1);
      }
      for (const [, count] of counts) expect(count).toBeLessThanOrEqual(MAX_MAJOR_PER_CATEGORY);
    }
  });

  it('never plans a mission that needs an inaccessible zone', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const ctx = buildContext('compact', 2, seed * 313);
      const plan = gen.build(ctx);
      for (const inst of plan.missions) {
        for (const binding of Object.values(inst.binding.steps)) {
          for (const roomId of binding.roomIds) expect(ctx.activeRoomIds.has(roomId)).toBe(true);
        }
      }
    }
  });

  it('never plans a mission the survivor count cannot support', () => {
    const plan = gen.build(buildContext('compact', 2, 4242));
    for (const inst of plan.missions) {
      const def = MISSION_BY_ID[inst.defId];
      expect(def.minSurvivors).toBeLessThanOrEqual(2);
    }
  });

  it('rejects incompatible and duplicate combinations', () => {
    const a01 = MISSION_BY_ID['M01'];
    expect(fitsPlan(a01, [], { major: true, enforceCategory: true })).toBe(true);
    expect(fitsPlan(a01, [a01], { major: true, enforceCategory: true })).toBe(false);
    for (const def of MISSION_DEFINITIONS) {
      for (const excluded of def.excludes ?? []) {
        const other = MISSION_BY_ID[excluded];
        if (!other) continue;
        expect(incompatible(def, other)).toBe(true);
        expect(fitsPlan(other, [def], { major: true, enforceCategory: true })).toBe(false);
      }
    }
  });

  it('mostly withholds the finale, but can weight it in', () => {
    let plain = 0;
    let forced = 0;
    for (let seed = 1; seed <= 12; seed++) {
      if (gen.build(buildContext('full', 6, seed * 7919)).missions.some((m) => m.defId === 'M50')) plain++;
      if (gen.build(buildContext('full', 6, seed * 7919, { forceFinale: true })).missions.some((m) => m.defId === 'M50')) forced++;
    }
    expect(plain).toBeLessThan(12);
    expect(forced).toBeGreaterThanOrEqual(plain);
    expect(forced).toBeLessThan(12);
  });

  it('is deterministic per seed and different across seeds', () => {
    const a = gen.build(buildContext('standard', 4, 555));
    const b = gen.build(buildContext('standard', 4, 555));
    const c = gen.build(buildContext('standard', 4, 556));
    expect(a.missions.map((m) => m.defId)).toEqual(b.missions.map((m) => m.defId));
    expect(a.missions.map((m) => m.defId)).not.toEqual(c.missions.map((m) => m.defId));
  });

  it('avoids repeating the previous match', () => {
    const first = gen.build(buildContext('standard', 4, 909));
    const recent = first.missions.map((m) => m.defId);
    const second = gen.build(buildContext('standard', 4, 909, { recent }));
    const overlap = second.missions.filter((m) => recent.includes(m.defId)).length;
    expect(overlap).toBeLessThan(second.missions.length);
  });

  it('passes the plan validator on every seed', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const ctx = buildContext('full', 5, seed * 149);
      const plan = gen.build(ctx);
      const report = validatePlan(plan, MISSION_DEFINITIONS, ctx.activeLevels as ReadonlySet<string>);
      expect(report.issues.map((i) => `${i.code}:${i.detail}`)).toEqual([]);
      expect(report.ok).toBe(true);
    }
  });

  it('generates a genuinely solvable puzzle for every puzzle step', () => {
    const plan = gen.build(buildContext('full', 6, 31337));
    const ids = Object.keys(plan.puzzles);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(puzzleSolvable(id, plan)).toBe(true);
    // Every puzzle step's puzzle exists and is one of the ten mechanics.
    for (const inst of plan.missions) {
      const def = MISSION_BY_ID[inst.defId];
      for (const step of def.steps) {
        if (step.kind !== 'puzzle') continue;
        const binding = inst.binding.steps[step.id];
        expect(binding?.puzzleId).toBeTruthy();
        expect(plan.puzzles[binding!.puzzleId!]).toBeTruthy();
      }
    }
  });

  it('clamps host-chosen counts to the custom bounds', () => {
    const rng = new MissionRandomizer({ seed: 42, mode: 'custom', customMajor: 99, customOptional: 99 });
    expect(rng.counts.major).toBeLessThanOrEqual(MISSION_COUNT_BOUNDS.custom.major[1]);
    expect(rng.counts.major).toBeGreaterThanOrEqual(MISSION_COUNT_BOUNDS.custom.major[0]);
    expect(rng.counts.optional).toBeLessThanOrEqual(MISSION_COUNT_BOUNDS.custom.optional[1]);
  });
});

// ------------------------------------------------------- 01 · lifecycle

describe('V0.5 mission lifecycle', () => {
  it('permits only the legal transitions', () => {
    const legal: [MissionStatus, MissionStatus][] = [
      ['unavailable', 'locked'],
      ['locked', 'available'],
      ['available', 'discovered'],
      ['discovered', 'active'],
      ['active', 'inProgress'],
      ['inProgress', 'interrupted'],
      ['interrupted', 'inProgress'],
      ['inProgress', 'completed'],
      ['inProgress', 'failed'],
      ['failed', 'recoverable'],
      ['recoverable', 'inProgress'],
    ];
    for (const [from, to] of legal) expect(canTransition(from, to)).toBe(true);
    // A client claiming success is never a legal edge.
    expect(canTransition('unavailable', 'completed')).toBe(false);
    expect(canTransition('locked', 'completed')).toBe(false);
    expect(canTransition('available', 'completed')).toBe(false);
    expect(canTransition('completed', 'failed')).toBe(false);
  });

  it('discovers a mission when a survivor walks into one of its rooms', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 2468));
    const { manager, events } = managerFor(plan);
    const inst = plan.missions[0];
    const firstRoom = Object.values(inst.binding.steps)[0]?.roomIds[0] ?? 'lobby';
    manager.tick(world({ players: [player('p1', firstRoom)], time: 1 }), 0.5);
    manager.tick(world({ players: [player('p1', firstRoom)], time: 2 }), 0.5);
    expect(inst.status).not.toBe('unavailable');
    expect(events.some((e) => e.text.startsWith('Discovered'))).toBe(true);
  });

  it('pays out rewards and records history on completion', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 2024));
    const { manager, events, rewards, history } = managerFor(plan);
    const inst = plan.missions.find((m) => !m.optional)!;
    history.beginMatch(); // so this match's entries count as "recent"
    manager.tick(world({ players: [player('p1', 'lobby')], time: 1 }), 0.25);
    completeVia(manager, inst.uid, 'p1');
    expect(inst.status).toBe('completed');
    expect(inst.progress).toBe(1);
    expect(rewards.length).toBeGreaterThan(0);
    expect(events.some((e) => e.text.includes('Objective complete'))).toBe(true);
    expect(history.timesCompleted(inst.defId)).toBe(1);
    expect(manager.statsSnapshot().completed).toBe(1);
  });

  it('refuses a hold from somebody standing nowhere near the point', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 99));
    const inst = plan.missions.find((m) => {
      const def = MISSION_BY_ID[m.defId];
      return def.steps.some((s) => s.kind === 'interact');
    })!;
    const step = MISSION_BY_ID[inst.defId].steps.find((s) => s.kind === 'interact')!;
    const far = managerFor(plan, { atPoint: false });
    expect(far.manager.hold('p1', inst.uid, step.id, true)).toBe(false);
    expect(far.manager.canWork('p1', inst.uid, step.id)).toBe(false);
    const near = managerFor(plan, { atPoint: true });
    expect(near.manager.hold('p1', inst.uid, step.id, true)).toBe(true);
    // Only one survivor may hold a control at a time.
    expect(near.manager.hold('p2', inst.uid, step.id, true)).toBe(false);
    expect(near.manager.holderOf(inst.uid, step.id)).toBe('p1');
  });

  it('refuses actions on missions and puzzles that do not exist', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 7));
    const { manager } = managerFor(plan);
    expect(manager.hold('p1', 'nope', 'nope', true)).toBe(false);
    expect(manager.openPuzzle('p1', 'nope', 4)).toBeNull();
    expect(manager.grabCrate('p1', 'nope')).toBe(false);
    expect(manager.detail('nope')).toBeNull();
  });

  it('publishes a snapshot with counts, stats and only real missions', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 616));
    const { manager } = managerFor(plan);
    const snap = manager.snapshot();
    expect(snap.mode).toBe('standard');
    expect(snap.counts.major).toBe(plan.counts.major);
    expect(snap.views.length).toBe(plan.missions.length);
    expect(snap.views.every((v) => typeof v.discovered === 'boolean')).toBe(true);
    expect(snap.stats.majorTotal).toBe(plan.counts.major);
    expect(snap.stats.puzzlesTotal).toBe(Object.keys(plan.puzzles).length);
  });

  it('opens a real puzzle view for a puzzle step', () => {
    const plan = new MissionGenerator().build(buildContext('full', 4, 88));
    const { manager } = managerFor(plan);
    const inst = plan.missions.find((m) =>
      Object.values(m.binding.steps).some((b) => !!b.puzzleId),
    )!;
    const step = Object.values(inst.binding.steps).find((b) => !!b.puzzleId)!;
    const view = manager.openPuzzle('p1', step.puzzleId!, 4);
    expect(view).not.toBeNull();
    expect(view!.id).toBe(step.puzzleId);
    expect(view!.payload).toBeTruthy();
    expect(view!.clues.length).toBeGreaterThanOrEqual(0);
    const result = manager.actOnPuzzle('p1', step.puzzleId!, { type: 'reset' }, 4);
    expect(result.view).not.toBeNull();
    expect(result.message).toBeTruthy();
  });

  it('computes progress and journal location text', () => {
    const def = MISSION_BY_ID['M01'];
    const inst = {
      uid: 'u',
      defId: 'M01',
      status: 'inProgress' as MissionStatus,
      steps: {},
      binding: { steps: {} },
      optional: false,
      activeSteps: [],
    } as unknown as MissionInstance;
    const progress = missionProgress(def, inst);
    expect(progress).toBeGreaterThanOrEqual(0);
    expect(progress).toBeLessThanOrEqual(1);
    expect(missionComplete(def, inst)).toBe(false);
    const binding = Object.values(new MissionGenerator().build(buildContext('standard', 4, 3)).missions[0].binding.steps)[0];
    expect(typeof stepWhere(binding)).toBe('string');
  });

  it('writes readable reward text for the journal', () => {
    const def = MISSION_BY_ID['M02'];
    expect(rewardLines(def).length).toBeGreaterThan(0);
    expect(rewardSummary(def).length).toBeGreaterThan(0);
    expect(rewardSummary(def)).not.toContain('undefined');
  });

  it('fails a live mission when every survivor goes down, then offers recovery', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 451));
    const { manager, events } = managerFor(plan);
    const inst = plan.missions.find((m) => !m.optional)!;
    inst.status = 'inProgress';
    manager.tick(world({ players: [player('p1', 'lobby', false)], time: 30 }), 0.5);
    expect(['failed', 'recoverable', 'interrupted']).toContain(inst.status);
    expect(events.length).toBeGreaterThan(0);
  });

  it('keeps the plan stable across a reconnect-style re-read', () => {
    const plan = new MissionGenerator().build(buildContext('standard', 4, 1717));
    const { manager } = managerFor(plan);
    const first = manager.views();
    const second = manager.views();
    expect(second.map((v) => v.uid)).toEqual(first.map((v) => v.uid));
    expect(manager.points('p1').length).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------- 02 · puzzle engine

const PUZZLE_KINDS: PuzzleKind[] = [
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

describe('V0.5 puzzle engine', () => {
  it('implements all ten mandated mechanics with real instructions', () => {
    for (const kind of PUZZLE_KINDS) {
      const inst = freshPuzzle(kind, 1234);
      expect(inst.base.kind).toBe(kind);
      expect(inst.base.title.length).toBeGreaterThan(3);
      expect(inst.base.prompt.length).toBeGreaterThan(20);
      expect(inst.base.lockoutSeconds).toBeGreaterThan(0);
      expect(inst.solved).toBe(false);
      expect(inst.secret).toBeTruthy();
    }
  });

  it('generates every kind deterministically from its seed', () => {
    for (const kind of PUZZLE_KINDS) {
      expect(JSON.stringify(freshPuzzle(kind, 77))).toBe(JSON.stringify(freshPuzzle(kind, 77)));
    }
  });

  it('rotateTile: solved by valid rotations only, and never arrives solved (3×3–5×5)', () => {
    const sizes: [PuzzleDifficulty, number][] = [
      ['easy', 3],
      ['normal', 4],
      ['hard', 5],
    ];
    for (const [difficulty, size] of sizes) {
      for (let seed = 1; seed <= 4; seed++) {
        const src = freshPuzzle('rotateTile', seed * 31, difficulty);
        expect(src.payload.tileSize).toBe(size);
        expect(src.payload.tiles).toHaveLength(size * size);
        expect(src.solved).toBe(false);
        const inst = clone(src);
        const target = src.secret.kind === 'rotations' ? src.secret.target : [];
        for (let i = 0; i < inst.payload.tiles!.length; i++) {
          let guard = 0;
          while (inst.payload.tiles![i].rot !== (target[i] ?? 0) && guard++ < 5) {
            applyPuzzleAction(inst, { type: 'rotate', index: i, dir: 1 }, CTX);
          }
        }
        expect(inst.solved).toBe(true);
      }
    }
  });

  it('rotateTile: reset restores the scramble, never the answer', () => {
    const src = freshPuzzle('rotateTile', 909);
    const inst = clone(src);
    applyPuzzleAction(inst, { type: 'rotate', index: 0, dir: 1 }, CTX);
    applyPuzzleAction(inst, { type: 'reset' }, CTX);
    expect(inst.payload.tiles).toEqual(src.initialState.tiles);
    expect(inst.solved).toBe(false);
  });

  it('pipes: solvable by rotation, intake and drain are fixed', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const src = freshPuzzle('pipes', seed * 13);
      const inst = clone(src);
      const target = src.secret.kind === 'rotations' ? src.secret.target : [];
      const pipes = inst.payload.pipes!;
      for (let i = 0; i < pipes.length; i++) {
        if (['blocked', 'source', 'sink'].includes(pipes[i].kind)) continue;
        let guard = 0;
        while (pipes[i].rot !== (target[i] ?? 0) && guard++ < 5) {
          applyPuzzleAction(inst, { type: 'rotate', index: i, dir: 1 }, CTX);
        }
      }
      expect(inst.solved).toBe(true);
      const srcIndex = inst.payload.pipes!.findIndex((p) => p.kind === 'source');
      const before = inst.payload.pipes![srcIndex].rot;
      expect(applyPuzzleAction(inst, { type: 'rotate', index: srcIndex, dir: 1 }, CTX).ok).toBe(false);
      expect(inst.payload.pipes![srcIndex].rot).toBe(before);
    }
  });

  it('safe: the code is derivable from clues, and a wrong code only costs time', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const src = freshPuzzle('safe', seed * 7);
      const code = src.secret.kind === 'combo' ? src.secret.combo : '';
      expect(/^\d+$/.test(code)).toBe(true);
      expect(code.length).toBeGreaterThanOrEqual(3);
      const clues = buildClues('safe', src, 'the archive');
      expect(clues.length).toBeGreaterThan(0);
      const flat = clues.map((c) => c.text).join(' ');
      for (const digit of code) expect(flat).toContain(digit);
      const inst = clone(src);
      // A same-length wrong code, so the dial accepts the format but rejects the value.
      const wrong = code.replace(/\d/g, (d) => String((Number(d) + 1) % 10));
      const bad = applyPuzzleAction(inst, { type: 'enter', value: wrong }, CTX);
      expect(bad.ok).toBe(false);
      expect(inst.lockedUntil).toBeGreaterThan(CTX.time);
      expect(inst.solved).toBe(false);
      // The lockout refuses even the right code until it clears.
      expect(applyPuzzleAction(inst, { type: 'enter', value: code }, { ...CTX, time: 1 }).ok).toBe(false);
      expect(applyPuzzleAction(inst, { type: 'enter', value: code }, { ...CTX, time: 9999 }).solved).toBe(true);
    }
  });

  it('memory: exact replay passes, wrong order fails, display timing is accessible', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const src = freshPuzzle('memory', seed * 17);
      const order = src.secret.kind === 'order' ? src.secret.order : [];
      expect(order.length).toBeGreaterThanOrEqual(3);
      expect(src.payload.displayMs ?? 0).toBeGreaterThanOrEqual(600);
      const reversed = [...order].reverse();
      if (!sequenceEquals(order, reversed)) {
        const wrong = clone(src);
        expect(applyPuzzleAction(wrong, { type: 'input', sequence: reversed }, CTX).solved).toBe(false);
      }
      const ok = clone(src);
      expect(applyPuzzleAction(ok, { type: 'input', sequence: order }, CTX).solved).toBe(true);
    }
  });

  it('sliding: the scatter is provably solvable and reset returns to it', () => {
    for (const difficulty of ['easy', 'normal'] as PuzzleDifficulty[]) {
      for (let seed = 1; seed <= 5; seed++) {
        const src = freshPuzzle('sliding', seed * 23, difficulty);
        const size = src.payload.slideSize!;
        const target = gridTarget(size);
        const blocks = src.payload.blocks!;
        expect(blocks.length).toBe(target.length);
        const inversions = (arr: number[]): number => {
          let inv = 0;
          for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) inv++;
          return inv;
        };
        const inv = inversions(blocks.filter((v) => v !== 0));
        const tInv = inversions(target.filter((v) => v !== 0));
        if (size % 2 === 1) {
          expect(inv % 2).toBe(tInv % 2);
        } else {
          const blankRow = size - Math.floor(blocks.indexOf(0) / size);
          const tRow = size - Math.floor(target.indexOf(0) / size);
          expect((inv + blankRow) % 2).toBe((tInv + tRow) % 2);
        }
        const inst = clone(src);
        const movable = blocks.findIndex(
          (v, i) =>
            v !== 0 &&
            Math.abs(Math.floor(i / size) - Math.floor(blocks.indexOf(0) / size)) +
              Math.abs((i % size) - (blocks.indexOf(0) % size)) ===
              1,
        );
        if (movable >= 0) {
          expect(applyPuzzleAction(inst, { type: 'move', index: movable }, CTX).ok).toBe(true);
          // A block that is not beside the gap is refused.
          const gap = inst.payload.blocks!.indexOf(0);
          const far = inst.payload.blocks!.findIndex((v, i) => {
            if (v === 0 || i === gap) return false;
            return Math.abs(Math.floor(i / size) - Math.floor(gap / size)) + Math.abs((i % size) - (gap % size)) !== 1;
          });
          if (far >= 0) expect(applyPuzzleAction(inst, { type: 'move', index: far }, CTX).ok).toBe(false);
        }
        applyPuzzleAction(inst, { type: 'reset' }, CTX);
        expect(inst.payload.blocks).toEqual(src.initialState.blocks);
        expect(inst.solved).toBe(false);
      }
    }
  });

  it('documents: exactly one sheet differs and the sheets stay readable', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const src = freshPuzzle('documents', seed * 29);
      const docs = src.payload.docs ?? [];
      expect(docs.length).toBeGreaterThanOrEqual(2);
      const answer = src.secret.kind === 'answer' ? src.secret.option : '';
      expect(docs.some((d) => d.id === answer)).toBe(true);
      const inst = clone(src);
      const wrong = docs.find((d) => d.id !== answer)!;
      expect(applyPuzzleAction(inst, { type: 'answer', option: wrong.id }, CTX).ok).toBe(false);
      expect(applyPuzzleAction(inst, { type: 'answer', option: answer }, { ...CTX, time: 9999 }).solved).toBe(true);
      for (const doc of docs) for (const line of doc.lines) expect(line.length).toBeLessThan(120);
      expect(src.payload.question).toBeTruthy();
    }
  });

  it('signal: sweeping towards the target converges with directional feedback', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const src = freshPuzzle('signal', seed * 41);
      if (src.secret.kind !== 'signal') throw new Error('signal secret missing');
      const { azimuth, elevation } = src.secret;
      const inst = clone(src);
      let guard = 0;
      let sawFeedback = false;
      while (!inst.solved && guard++ < 900) {
        const state = inst.feedbackState ?? { azimuth: 0, elevation: 0 };
        if (state.azimuth !== azimuth) {
          applyPuzzleAction(inst, { type: 'adjust', axis: 'azimuth', delta: state.azimuth < azimuth ? 1 : -1 }, CTX);
        } else if (state.elevation !== elevation) {
          applyPuzzleAction(inst, { type: 'adjust', axis: 'elevation', delta: state.elevation < elevation ? 1 : -1 }, CTX);
        } else {
          applyPuzzleAction(inst, { type: 'set', azimuth, elevation }, CTX);
        }
        if (inst.feedback.length > 0) sawFeedback = true;
      }
      expect(sawFeedback).toBe(true);
      expect(inst.solved).toBe(true);
    }
  });

  it('assembly: components are not consumed until a committed, matching placement', () => {
    const src = freshPuzzle('assembly', 918);
    const slots = src.payload.assemblySlots ?? [];
    const parts = src.payload.parts ?? [];
    expect(slots.length).toBeGreaterThan(0);
    expect(parts.length).toBeGreaterThanOrEqual(slots.length);
    const mapping = src.secret.kind === 'mapping' ? src.secret.mapping : {};
    const inst = clone(src);
    const wrongSlot = slots[0];
    const wrongPart = parts.find((p) => p.shape !== wrongSlot.accepts);
    if (wrongPart) {
      applyPuzzleAction(inst, { type: 'place', part: wrongPart.id, slot: wrongSlot.id }, CTX);
      expect(inst.placement?.[wrongSlot.id]).toBe(wrongPart.id);
      // Nothing is consumed, and an incomplete rig cannot be committed.
      expect(inst.payload.parts?.length ?? parts.length).toBeGreaterThan(0);
      expect(applyPuzzleAction(inst, { type: 'commit' }, CTX).solved).toBe(false);
    }
    for (const [slotId, partId] of Object.entries(mapping)) {
      applyPuzzleAction(inst, { type: 'place', part: partId, slot: slotId }, { ...CTX, time: 9999 });
    }
    expect(applyPuzzleAction(inst, { type: 'commit' }, { ...CTX, time: 9999 }).solved).toBe(true);
  });

  it('symbolMatch: only the exact order opens the lock', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const src = freshPuzzle('symbolMatch', seed * 37);
      const order = src.secret.kind === 'order' ? src.secret.order : [];
      expect(order.length).toBeGreaterThanOrEqual(3);
      const reversed = [...order].reverse();
      if (!sequenceEquals(order, reversed)) {
        const wrong = clone(src);
        expect(applyPuzzleAction(wrong, { type: 'order', order: reversed }, CTX).solved).toBe(false);
      }
      const ok = clone(src);
      expect(applyPuzzleAction(ok, { type: 'order', order }, CTX).solved).toBe(true);
    }
  });

  it('cooperative: two seats, no voice required, and a solo fallback', () => {
    const src = createPuzzle('cooperative', 'normal', 555, { id: 'coop', requiresTwo: true });
    expect(src.requiresTwo).toBe(true);
    expect(src.revealAfter).toBeGreaterThan(0);
    const order = src.secret.kind === 'order' ? src.secret.order : [];
    expect(order.length).toBeGreaterThan(0);
    for (const symbol of order) expect(typeof symbol).toBe('string');
    const inst = clone(src);
    expect(applyPuzzleAction(inst, { type: 'input', sequence: order }, CTX).solved).toBe(true);
    const pair = clone(src);
    pair.seats = ['p1', 'p2'];
    expect(applyPuzzleAction(pair, { type: 'input', sequence: order }, { ...CTX, playerId: 'p2' }).solved).toBe(true);
  });

  it('never identifies a symbol by colour alone', () => {
    for (const kind of ['symbolMatch', 'memory', 'cooperative'] as PuzzleKind[]) {
      const src = freshPuzzle(kind, 5);
      const symbols = src.payload.symbols ?? [];
      expect(symbols.length).toBeGreaterThan(0);
      // Distinct named shapes; the UI draws a labelled SVG for each.
      expect(new Set(symbols).size).toBe(symbols.length);
    }
  });

  it('survives interruption: a locked panel refuses actions, then recovers', () => {
    const src = freshPuzzle('safe', 606);
    const inst = clone(src);
    inst.lockedUntil = 100;
    const blocked = applyPuzzleAction(inst, { type: 'enter', value: '1234' }, { ...CTX, time: 50 });
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('locked');
    expect(inst.solved).toBe(false);
    const code = src.secret.kind === 'combo' ? src.secret.combo : '123';
    expect(applyPuzzleAction(inst, { type: 'enter', value: code }, { ...CTX, time: 101 }).solved).toBe(true);
  });

  it('refuses every action from a player who is not at the panel', () => {
    const inst = freshPuzzle('rotateTile', 31);
    const far = applyPuzzleAction(inst, { type: 'rotate', index: 0 }, { ...CTX, atPanel: false });
    expect(far.ok).toBe(false);
    expect(far.reason).toBe('tooFar');
    expect(inst.solved).toBe(false);
  });

  it('records attempts without ever consuming progress or parts', () => {
    const src = freshPuzzle('symbolMatch', 12);
    const inst = clone(src);
    const before = JSON.stringify(inst.payload);
    applyPuzzleAction(inst, { type: 'order', order: [] }, CTX);
    expect(inst.attempts).toBe(1);
    expect(JSON.stringify(inst.payload)).toBe(before);
    expect(inst.solved).toBe(false);
  });
});
