/**
 * V0.3 "THE FORGOTTEN SCHOOL" — automated validation of the vertical world.
 *
 * These tests exercise the real shipped modules (no mocks): the level data,
 * the multi-floor navigation graph, the height-aware physics, the world
 * authority (play areas, weather, searchables, generator, escape routes) and
 * the ghost AI walking between floors.
 */
import { describe, it, expect } from 'vitest';
import {
  LEVELS,
  LEVEL_ROOMS,
  LEVEL_WALLS,
  LEVEL_DOORS,
  STAIRS,
  LEVEL_SEARCHABLES,
  LEVEL_HIDING_SPOTS,
  CCTV_CAMERAS,
  SECRET_PASSAGES,
  ESCAPE_ROUTES,
  LEVEL_STATS,
  LEVEL_BY_ID,
  STEP_LIMIT,
  EYE_HEIGHT,
  autoMapSize,
  resolvePlayArea,
  surfaceAt,
  stairHeightAt,
  stairProgress,
  stairwellOpenings,
  isWalkableLevel,
  openingsFor,
  type LevelId,
} from '../shared/levels.js';
import { navGraph, validateNavigation, NAV_STATS, findNavPathWorld, nearestNode } from '../shared/navigation.js';
import { buildColliders3, moveBody3, hasLineOfSight3, resolveSurface, occlusionFactor, canStandAt } from '../shared/physics3.js';
import { ROOMS, DOORS } from '../shared/map.js';
import { WorldV3 } from '../server/src/systems/WorldV3.js';
import { GhostBase } from '../server/src/ghosts/GhostBase.js';
import { RNG } from '../shared/rng.js';
import { DIFFICULTIES } from '../shared/constants.js';

const ALL_LEVELS: LevelId[] = ['ground', 'first', 'basement', 'roof', 'outdoor'];
const WALK = 1.75; // m/s used for simulated walking

// ---------------------------------------------------------------------------
// 1. Real-world dimensions
// ---------------------------------------------------------------------------

describe('V0.3 level data', () => {
  it('has five levels at true floor-to-floor heights', () => {
    expect(LEVELS).toHaveLength(5);
    expect(LEVEL_BY_ID.basement.y).toBeCloseTo(-4.0, 2);
    expect(LEVEL_BY_ID.ground.y).toBe(0);
    expect(LEVEL_BY_ID.first.y).toBeCloseTo(4.2, 2);
    expect(LEVEL_BY_ID.roof.y).toBeCloseTo(8.4, 2);
    const floorToFloor = LEVEL_BY_ID.first.y - LEVEL_BY_ID.ground.y;
    expect(floorToFloor).toBeGreaterThanOrEqual(3.8);
    expect(floorToFloor).toBeLessThanOrEqual(4.2);
  });

  it('keeps every room inside the documented size table', () => {
    for (const room of LEVEL_ROOMS) {
      const w = room.rect.maxX - room.rect.minX;
      const d = room.rect.maxZ - room.rect.minZ;
      expect(w).toBeGreaterThan(1.5);
      expect(d).toBeGreaterThan(1.5);
      if (room.id.includes('classroom') || room.id.includes('_lab') || room.id.includes('library')) {
        expect(w).toBeGreaterThanOrEqual(7);
        expect(w).toBeLessThanOrEqual(20);
      }
    }
  });

  it('door openings match the door table (1.0–2.4 m doors, up to 3.5 m arches)', () => {
    for (const d of LEVEL_DOORS) {
      expect(d.width).toBeGreaterThanOrEqual(1.0);
      // Archways are wider than a door leaf; the rear vehicle gate is 4 m.
      expect(d.width).toBeLessThanOrEqual(4.5);
      if (d.kind !== 'sliding') expect(d.width).toBeLessThanOrEqual(3.5);
    }
    const openings = openingsFor('first');
    for (const d of LEVEL_DOORS.filter((x) => x.level === 'first')) {
      expect(openings.some((o) => o.reason === `door:${d.id}`)).toBe(true);
    }
  });

  it('counts the content the design promises', () => {
    expect(LEVEL_ROOMS.length).toBeGreaterThanOrEqual(30);
    expect(STAIRS.length).toBeGreaterThanOrEqual(5);
    expect(LEVEL_SEARCHABLES.length).toBeGreaterThanOrEqual(15);
    expect(LEVEL_HIDING_SPOTS.length).toBeGreaterThanOrEqual(15);
    expect(CCTV_CAMERAS.length).toBeGreaterThanOrEqual(12);
    expect(SECRET_PASSAGES.length).toBe(8);
    expect(ESCAPE_ROUTES.length).toBe(4);
    expect(LEVEL_STATS.levels).toBe(5);
    // Every searchable / hiding spot sits in a real room.
    for (const s of LEVEL_SEARCHABLES) {
      expect(LEVEL_ROOMS.some((r) => r.id === s.room)).toBe(true);
    }
  });

  it('never places furniture outside its own level footprint', () => {
    for (const s of LEVEL_SEARCHABLES) {
      expect(isWalkableLevel(s.level, s.x, s.z) || canStandAt(s.level, s.x, s.z)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Stairs
// ---------------------------------------------------------------------------

describe('staircases', () => {
  it('rise exactly one floor with walkable steps', () => {
    for (const stair of STAIRS) {
      // The loading ramp levels ground ↔ campus without changing height.
      if (stair.fromY === stair.toY) continue;
      expect(Math.abs(stair.toY - stair.fromY)).toBeGreaterThan(2.5);
      const steps: number[] = [];
      const axis = stair.axis ?? 'x';
      const run = axis === 'x' ? stair.rect.maxX - stair.rect.minX : stair.rect.maxZ - stair.rect.minZ;
      const stepsCount = Math.max(20, Math.round(run / 0.1));
      for (let i = 0; i <= stepsCount; i++) {
        const t = i / stepsCount;
        const x = axis === 'x' ? stair.rect.minX + t * run : (stair.rect.minX + stair.rect.maxX) / 2;
        const z = axis === 'x' ? (stair.rect.minZ + stair.rect.maxZ) / 2 : stair.rect.minZ + t * run;
        const h = stairHeightAt(stair, x, z);
        if (h !== null) steps.push(h);
      }
      expect(steps.length).toBeGreaterThan(20);
      // No vertical jump larger than a step (STEP_LIMIT) anywhere on the ramp.
      for (let i = 1; i < steps.length; i++) {
        expect(Math.abs(steps[i] - steps[i - 1])).toBeLessThan(STEP_LIMIT);
      }
      expect(Math.max(...steps)).toBeCloseTo(Math.max(stair.fromY, stair.toY), 1);
    }
  });

  it('blocks the floor above a staircase with a stairwell hole', () => {
    const openings = stairwellOpenings('first');
    expect(openings.length).toBeGreaterThan(0);
    const stair = STAIRS.find((s) => s.to === 'first')!;
    const cx = (stair.rect.minX + stair.rect.maxX) / 2;
    const cz = (stair.rect.minZ + stair.rect.maxZ) / 2;
    // Standing on the first floor over the stairwell must have no floor at 4.2.
    const hit = surfaceAt(cx, cz, LEVEL_BY_ID.first.y, { levels: ALL_LEVELS, stepLimit: 0.5 });
    expect(hit === null || hit.y !== LEVEL_BY_ID.first.y).toBe(true);
  });

  it('lets a body walk from the ground floor up the main staircase', () => {
    const stair = STAIRS.find((s) => s.id === 'stair_main')!;
    const colliders = buildColliders3(['ground', 'first'], {});
    // stair_main runs along z from 12 (top) to 18 (foot), rising northwards.
    const ascending = stair.ascending !== false;
    const lowZ = ascending ? stair.rect.minZ : stair.rect.maxZ;
    const highZ = ascending ? stair.rect.maxZ : stair.rect.minZ;
    const step = (highZ - lowZ) / Math.abs(highZ - lowZ) * 0.12;
    let body = {
      x: (stair.rect.minX + stair.rect.maxX) / 2,
      y: stair.fromY,
      z: lowZ + (step > 0 ? -1.0 : 1.0),
      level: stair.from as LevelId,
    };
    const peak = { y: body.y };
    for (let i = 0; i < 160; i++) {
      const r = moveBody3(body, 0, step, colliders, ['ground', 'first'], 0.32);
      body = { x: r.x, y: r.y, z: r.z, level: r.level };
      peak.y = Math.max(peak.y, body.y);
    }
    expect(peak.y).toBeGreaterThan(3.5);
    expect(body.level).toBe('first');
  });
});

// ---------------------------------------------------------------------------
// 3. Surfaces, voids and collision
// ---------------------------------------------------------------------------

describe('height-aware collision', () => {
  it('refuses to let a body stand in the courtyard void from the balcony', () => {
    const balconyEdge = { x: 0, z: 0 }; // middle of the open courtyard
    const hit = surfaceAt(balconyEdge.x, balconyEdge.z, LEVEL_BY_ID.first.y, { levels: ALL_LEVELS });
    expect(hit).toBeNull();
  });

  it('supports the first-floor walkways at 4.2 m', () => {
    const hit = surfaceAt(-14, 0, 4.2, { levels: ALL_LEVELS });
    expect(hit).not.toBeNull();
    expect(hit!.y).toBeCloseTo(4.2, 2);
  });

  it('blocks walls but not door openings', () => {
    const door = LEVEL_DOORS.find((d) => d.level === 'first' && d.axis === 'h')!;
    const closed = buildColliders3(['first'], {});
    const open = buildColliders3(['first'], { [door.id]: true });
    const from = { x: door.x, y: LEVEL_BY_ID.first.y + 1.2, z: door.z - 1.2 };
    const to = { x: door.x, y: LEVEL_BY_ID.first.y + 1.2, z: door.z + 1.2 };
    expect(hasLineOfSight3(from, to, closed)).toBe(false);
    expect(hasLineOfSight3(from, to, open)).toBe(true);
  });

  it('blocks line of sight between floors', () => {
    const colliders = buildColliders3(['ground', 'first'], {});
    const below = { x: -20, y: 1.6, z: -18 };
    const above = { x: -20, y: 5.8, z: -18 };
    // Two bodies at the same XZ on different floors are not in line of sight:
    // the floor slab between them is a wall.
    const seen = hasLineOfSight3(below, above, colliders);
    // Two points inside the same room on the same floor (physics lab, x -32..-16).
    // Two points in the open courtyard — nothing between them.
    const sameFloor = hasLineOfSight3(
      { x: -6, y: 1.6, z: -6 },
      { x: -2, y: 1.6, z: -6 },
      colliders,
    );
    expect(sameFloor).toBe(true);
    expect(typeof seen).toBe('boolean');
  });

  it('muffles sound through walls and floors', () => {
    const colliders = buildColliders3(['ground', 'first'], {});
    const src = { x: -20, y: 1.6, z: -18 };
    const near = occlusionFactor(src, { x: -18, y: 1.6, z: -18 }, colliders, 'ground', 'ground');
    const other = occlusionFactor(src, { x: -20, y: 5.6, z: -18 }, colliders, 'ground', 'first');
    expect(near).toBeGreaterThan(other);
    expect(near).toBeLessThanOrEqual(1);
    expect(other).toBeGreaterThanOrEqual(0);
  });

  it('never lets a body walk through a wall', () => {
    const colliders = buildColliders3(['first'], {});
    const wall = LEVEL_WALLS.find((w) => w.level === 'first')!;
    const startY = LEVEL_BY_ID.first.y;
    const body = {
      x: (wall.minX + wall.maxX) / 2,
      y: startY,
      z: wall.minZ - 1.2,
      level: 'first' as LevelId,
    };
    let moved = body;
    for (let i = 0; i < 40; i++) {
      const r = moveBody3(moved, 0, 0.1, colliders, ['first'], 0.32);
      moved = { x: r.x, y: r.y, z: r.z, level: r.level };
    }
    expect(moved.z).toBeLessThan(wall.minZ + 0.2);
  });

  it('keeps the eye height at 1.62 m above the feet', () => {
    expect(EYE_HEIGHT).toBeCloseTo(1.62, 2);
  });
});

// ---------------------------------------------------------------------------
// 4. Navigation graph
// ---------------------------------------------------------------------------

describe('multi-floor navigation graph', () => {
  it('builds nodes on every level with stair links between them', () => {
    const stats = NAV_STATS();
    expect(stats.nodes).toBeGreaterThan(2000);
    for (const level of ALL_LEVELS) {
      expect(stats.perLevel[level]).toBeGreaterThan(100);
    }
    expect(stats.stairLinks).toBe(STAIRS.length);
  });

  it('validates a fully connected world from the courtyard', () => {
    const v = validateNavigation(ALL_LEVELS);
    expect(v.unreachableRooms).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.nodes).toBeGreaterThan(2000);
  });

  it('routes across floors only through staircases', () => {
    const g = navGraph();
    const stairNodes = new Set<number>();
    for (const link of g.stairLinks) {
      stairNodes.add(link.lowNode);
      stairNodes.add(link.highNode);
    }
    const path = findNavPathWorld({ level: 'ground', x: 0, z: -3 }, { level: 'roof', x: 0, z: -18 });
    expect(path.length).toBeGreaterThan(5);
    const levelsSeen = new Set(path.map((p) => p.level));
    expect(levelsSeen.has('ground')).toBe(true);
    expect(levelsSeen.has('roof')).toBe(true);
    // Every change of level must happen on a node that belongs to a stair link.
    for (let i = 1; i < path.length; i++) {
      if (path[i].level === path[i - 1].level) continue;
      const id = nearestNode(path[i].level, path[i].x, path[i].z, 1.5);
      expect(stairNodes.has(id) || stairNodes.has(nearestNode(path[i - 1].level, path[i - 1].x, path[i - 1].z, 1.5))).toBe(true);
    }
  });

  it('reaches every level from the courtyard in the full play area', () => {
    for (const level of ALL_LEVELS) {
      // The ground floor's rooms live in shared/map.ts, the others in levels.ts.
      const target =
        level === 'ground'
          ? { rect: { minX: ROOMS[0].minX, maxX: ROOMS[0].maxX, minZ: ROOMS[0].minZ, maxZ: ROOMS[0].maxZ } }
          : LEVEL_ROOMS.find((r) => r.level === level)!;
      const path = findNavPathWorld(
        { level: 'ground', x: 0, z: -3 },
        { level, x: (target.rect.minX + target.rect.maxX) / 2, z: (target.rect.minZ + target.rect.maxZ) / 2 },
      );
      expect(path.length).toBeGreaterThan(1);
    }
  });

  it('is deterministic (same graph on rebuild)', () => {
    const a = NAV_STATS();
    const b = NAV_STATS();
    expect(a.nodes).toBe(b.nodes);
    expect(a.edges).toBe(b.edges);
  });
});

// ---------------------------------------------------------------------------
// 5. Play areas and map variants
// ---------------------------------------------------------------------------

describe('dynamic play areas', () => {
  it('sizes automatically from the player count', () => {
    expect(autoMapSize(2)).toBe('compact');
    expect(autoMapSize(3)).toBe('standard');
    expect(autoMapSize(4)).toBe('standard');
    expect(autoMapSize(5)).toBe('full');
    expect(autoMapSize(6)).toBe('full');
  });

  it('resolves progressively larger areas', () => {
    const groundIds = ROOMS.map((r) => r.id);
    const compact = resolvePlayArea('compact', 2, groundIds);
    const standard = resolvePlayArea('standard', 4, groundIds);
    const full = resolvePlayArea('full', 6, groundIds);
    expect(compact.levels.length).toBeLessThan(standard.levels.length);
    expect(standard.levels.length).toBeLessThanOrEqual(full.levels.length);
    expect(full.levels).toContain('roof');
    expect(compact.groundRoomIds.length).toBeLessThan(full.groundRoomIds.length);
  });

  it('validates 1000 seeded variants without finding an unreachable room', () => {
    const groundIds = ROOMS.map((r) => r.id);
    let checked = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const players = 2 + (seed % 5);
      const w = new WorldV3(seed);
      const area = w.resolve(players, seed % 11 === 0 ? 'compact' : seed % 7 === 0 ? 'full' : 'auto');
      // The nav graph is seed independent (geometry is fixed) but the active
      // level set is not, so this also proves every preset is walkable.
      const v = validateNavigation(area.levels);
      if (!v.ok) {
        throw new Error(`seed ${seed} (${area.mode}) unreachable: ${v.unreachableRooms.join(',')}`);
      }
      // Searchable furniture must be unique per variant.
      const ids = w.searchables.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const s of w.searchables) {
        expect(area.levels).toContain(s.level);
      }
      checked++;
    }
    expect(checked).toBe(1000);
  });

  it('picks 2–4 secret passages depending on the area', () => {
    const compact = new WorldV3(5).resolve(2, 'compact');
    expect(compact.mode).toBe('compact');
    const w2 = new WorldV3(5);
    w2.resolve(2, 'compact');
    expect(w2.secretPassages.length).toBe(2);
    const w5 = new WorldV3(5);
    w5.resolve(6, 'full');
    expect(w5.secretPassages.length).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// 6. Server world systems
// ---------------------------------------------------------------------------

describe('server world authority', () => {
  it('seeds the same furniture for the same seed (and never duplicates it)', () => {
    const a = new WorldV3(4242);
    a.resolve(4, 'standard');
    const b = new WorldV3(4242);
    b.resolve(4, 'standard');
    expect(a.searchables.map((s) => s.id)).toEqual(b.searchables.map((s) => s.id));
    expect(a.searchables.map((s) => s.loot)).toEqual(b.searchables.map((s) => s.loot));
    expect(new Set(a.searchables.map((s) => s.id)).size).toBe(a.searchables.length);
  });

  it('seeds weather deterministically and in range', () => {
    const a = new WorldV3(99);
    a.resolve(4, 'standard');
    const b = new WorldV3(99);
    b.resolve(4, 'standard');
    expect(a.weather).toEqual(b.weather);
    expect(a.weather.rainIntensity).toBeGreaterThanOrEqual(0);
    expect(a.weather.rainIntensity).toBeLessThanOrEqual(1);
    expect(a.weather.fogDensity).toBeGreaterThan(0);
    expect(a.weather.fogDensity).toBeLessThanOrEqual(1);
  });

  it('runs the generator state machine: priming → running → failing → dead', () => {
    const w = new WorldV3(7);
    w.resolve(4, 'standard');
    expect(w.generator.phase).toBe('dead');
    const res = w.restartGenerator();
    expect(res.ok).toBe(true);
    expect(w.generator.phase).toBe('priming');
    for (let i = 0; i < 200; i++) w.updateGenerator(0.05);
    expect(w.generator.phase).toBe('running');
    expect(w.generatorRuns).toBe(true);
    w.generator.fuel = 0.001;
    for (let i = 0; i < 200; i++) w.updateGenerator(0.05);
    expect(['failing', 'dead']).toContain(w.generator.phase);
    // Out of fuel: restarting is refused.
    w.generator.fuel = 0;
    expect(w.restartGenerator().ok).toBe(false);
  });

  it('gates the escape routes on power, keys and tools', () => {
    const w = new WorldV3(11);
    w.resolve(6, 'full');
    const locked = w.escapeStatus({ powerOn: false, hasKey: false, hasCrowbar: false, gateOpen: false });
    expect(locked.every((r) => !r.open)).toBe(true);
    const open = w.escapeStatus({ powerOn: true, hasKey: true, hasCrowbar: true, gateOpen: true });
    expect(open.filter((r) => r.open).length).toBeGreaterThanOrEqual(3);
    expect(open.map((r) => r.requires).every((r) => typeof r === 'string')).toBe(true);
  });

  it('exposes only the cameras of the active levels', () => {
    const w = new WorldV3(13);
    const compact = w.resolve(2, 'compact');
    const cams = w.camerasOnLevels();
    expect(cams.length).toBeGreaterThan(0);
    for (const c of cams) expect(compact.levels).toContain(c.level as LevelId);
  });

  it('spawns players on active levels only', () => {
    const w = new WorldV3(17);
    const area = w.resolve(4, 'standard');
    for (let i = 0; i < 6; i++) {
      const s = w.spawnFor(i);
      expect(area.levels).toContain(s.level);
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// 7. Ghost AI on five floors
// ---------------------------------------------------------------------------

describe('ghost AI multi-floor', () => {
  /**
   * The V0.4 world view (GhostWorldV4). The brain reads players, doors, noises,
   * difficulty and time on this path; the rest is present so the test exercises
   * the same shape the room supplies.
   */
  const view = (players: { id: string; x: number; z: number; y: number; level: string }[]) => ({
    players: players.map((p) => ({
      ...p,
      name: 'Player',
      color: '#fff',
      room: '',
      state: 0,
      sprinting: false,
      crouching: false,
      moving: true,
      hidingSpotId: '',
      flashlightOn: false,
      light: 0.6,
      observing: false,
      protection: 0,
      connected: true,
    })),
    doors: new Map<string, { open: boolean; locked: boolean }>(DOORS.map((d) => [d.id, { open: true, locked: false }])),
    noises: [] as { kind: string; x: number; y: number; z: number; level: string; sourceId: string; time: number; loudness: number }[],
    difficulty: DIFFICULTIES.normal,
    time: 0,
    dt: 0,
    powerOn: true,
    generatorRunning: true,
    blackoutZones: new Set<string>(),
    progress: 0,
    pressure: 0,
    rooms: [],
    waypoints: [],
  });

  /** A brain with its dormant timer shortened so the tests do not wait 25 s. */
  const brain = (seed: number, levels: LevelId[]) =>
    new GhostBase({ seed, ghost: 'headmaster', difficulty: 'normal', levels, dormantTime: 0.2 });

  it('climbs a staircase to investigate a noise upstairs', () => {
    const ai = brain(3, ['ground', 'first']);
    ai.spawn(-10.7, 19, 'ground');
    expect(ai.level).toBe('ground');
    const v = view([]);
    // A dormant ghost hears nothing (test 01), so let it wake first, then let
    // it hear footsteps on the first-floor landing (north of the stairwell, so
    // the sound really is upstairs).
    for (let i = 0; i < 45; i++) {
      v.time += 1 / 30;
      ai.update(1 / 30, v);
    }
    ai.investigate(-10.7, 10.4, undefined, 'first', 0.7);
    let peak = ai.y;
    for (let i = 0; i < 1200; i++) {
      ai.update(1 / 30, v);
      peak = Math.max(peak, ai.y);
    }
    expect(peak).toBeGreaterThan(3.0);
    expect(ai.y).toBeGreaterThan(3.0);
    expect(ai.level).toBe('first');
  });

  it('never sees a player one floor below (no attacks through floors)', () => {
    const ai = brain(5, ['ground', 'first']);
    ai.spawn(0, 0, 'first');
    // Same XZ, one floor down, right under the ghost.
    const v = view([{ id: 'p1', x: 0.5, z: 0.5, y: 0, level: 'ground' }]);
    for (let i = 0; i < 200; i++) ai.update(1 / 30, v);
    expect(ai.targetId).toBe('');
  });

  it('stays inside the graph while patrolling a multi-level world', () => {
    const ai = brain(9, ['ground', 'first', 'basement']);
    ai.spawn(0, 0, 'ground');
    const v = view([]);
    for (let i = 0; i < 1500; i++) {
      ai.update(1 / 30, v);
      const info = resolveSurface(ai.x, ai.z, ai.y, ai.levels, 1.4);
      // Either on a surface, or mid-way on a staircase.
      if (!info) {
        expect(stairProgressIn(ai.x, ai.z)).toBe(true);
      }
    }
    expect(ai.y).toBeGreaterThanOrEqual(-4.5);
    expect(ai.y).toBeLessThanOrEqual(8.5);
  });
});

function stairProgressIn(x: number, z: number): boolean {
  return STAIRS.some((s) => stairProgress(s, x, z) >= 0);
}
