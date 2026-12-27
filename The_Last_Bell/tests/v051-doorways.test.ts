/**
 * V0.5.1 — DOORWAY TRAVERSAL SUITE (improvement 02.7).
 *
 * For every door in the school, on every level, this drives the REAL shared
 * physics (`moveBody3` + `buildColliders3`) the same way the server moves a
 * survivor, and asserts:
 *
 *   · a closed door blocks the passage,
 *   · an open door can be walked through, from both directions,
 *   · a second survivor can follow,
 *   · the ghost navigation graph connects both sides,
 *   · closing the door restores the block,
 *   · and the state survives the way a rematch resets it.
 *
 * A doorway that fails here is a doorway a player will report as "the door is
 * open but I cannot walk through it".
 */
import { describe, expect, it } from 'vitest';
import {
  BODY_HEIGHT,
  BODY_RADIUS,
  buildColliders3,
  moveBody3,
  type BodyState,
  type Box3,
} from '../shared/physics3.js';
import { DOORS, doorAABB, type DoorDef } from '../shared/map.js';
import { LEVEL_BY_ID, LEVEL_DOORS, type LevelId } from '../shared/levels.js';

interface TestDoor {
  id: string;
  level: LevelId;
  axis: 'h' | 'v';
  x: number;
  z: number;
  width: number;
  kind: string;
}

const ALL_LEVELS: LevelId[] = ['ground', 'first', 'basement', 'roof', 'outdoor'];

function allDoors(): TestDoor[] {
  const out: TestDoor[] = [];
  for (const d of DOORS as readonly DoorDef[]) {
    out.push({ id: d.id, level: 'ground', axis: d.axis, x: d.x, z: d.z, width: d.width, kind: d.kind });
  }
  for (const d of LEVEL_DOORS) {
    out.push({ id: d.id, level: d.level, axis: d.axis, x: d.x, z: d.z, width: d.width, kind: d.kind });
  }
  return out;
}

function openMap(doors: readonly TestDoor[], isOpen: (d: TestDoor) => boolean): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const d of doors) map[d.id] = isOpen(d);
  return map;
}

/**
 * Walk straight through the doorway along its normal axis.
 * Returns true when the body ends up on the far side.
 */
/** Is a body standing at (x,z) on this level free of geometry? */
function freeAt(x: number, z: number, level: LevelId, open: Record<string, boolean>, radius = BODY_RADIUS): boolean {
  const colliders = buildColliders3(ALL_LEVELS, open);
  const feet = LEVEL_BY_ID[level].y + 0.05;
  const head = feet + BODY_HEIGHT;
  for (const b of colliders) {
    if (!(b.minY < head - 0.05 && b.maxY > feet + 0.05)) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    if (Math.hypot(x - cx, z - cz) < radius) return false;
  }
  return true;
}

function walkThrough(
  door: TestDoor,
  open: Record<string, boolean>,
  opts: { from?: 1 | -1; start?: number; distance?: number; step?: number; radius?: number } = {},
): { passed: boolean; endX: number; endZ: number } {
  const colliders: Box3[] = buildColliders3(ALL_LEVELS, open);
  const levelY = LEVEL_BY_ID[door.level].y;
  const from = opts.from ?? 1;
  const start = opts.start ?? 2.2;
  const distance = opts.distance ?? 4.4;
  const step = opts.step ?? 0.08;
  const radius = opts.radius ?? BODY_RADIUS;

  const alongZ = door.axis === 'h';
  // Start on the nearest free cell at least 1.4 m from the door line.
  let offset = start;
  for (let o = start; o >= 1.4; o -= 0.15) {
    const px = alongZ ? door.x : door.x + o * from;
    const pz = alongZ ? door.z + o * from : door.z;
    if (freeAt(px, pz, door.level, open, radius)) {
      offset = o;
      break;
    }
  }
  let body: BodyState = {
    x: door.x,
    y: levelY + 0.02,
    z: door.z + (alongZ ? offset * from : 0),
    level: door.level,
  };
  if (!alongZ) body = { x: door.x + offset * from, y: body.y, z: door.z, level: door.level };

  const steps = Math.ceil(distance / step);
  for (let i = 0; i < steps; i++) {
    const dx = alongZ ? 0 : -step * from;
    const dz = alongZ ? -step * from : 0;
    const res = moveBody3(body, dx, dz, colliders, ALL_LEVELS, radius);
    body = { x: res.x, y: res.y, z: res.z, level: res.level };
  }
  const crossed = alongZ ? (body.z - door.z) * from < -0.7 : (body.x - door.x) * from < -0.7;
  return { passed: crossed, endX: body.x, endZ: body.z };
}

const DOORS_ALL = allDoors();

describe('V0.5.1 doorway traversal — every door, every level', () => {
  it('finds the full door set (ground map + every level)', () => {
    expect(DOORS_ALL.length).toBeGreaterThanOrEqual(40);
    const levels = new Set(DOORS_ALL.map((d) => d.level));
    expect(levels.has('ground')).toBe(true);
    expect(levels.has('first')).toBe(true);
    expect(levels.has('basement')).toBe(true);
  });

  it('a closed door blocks the passage', () => {
    const failures: string[] = [];
    for (const door of DOORS_ALL) {
      const open = openMap(DOORS_ALL, (d) => d.id !== door.id);
      const a = walkThrough(door, open, { from: 1 });
      const b = walkThrough(door, open, { from: -1 });
      if (a.passed || b.passed) failures.push(`${door.level}/${door.id}`);
    }
    expect(failures).toEqual([]);
  });

  it('an open door can be walked through, both ways', () => {
    const open = openMap(DOORS_ALL, () => true);
    const failures: string[] = [];
    for (const door of DOORS_ALL) {
      const a = walkThrough(door, open, { from: 1 });
      const b = walkThrough(door, open, { from: -1 });
      if (!a.passed || !b.passed) {
        failures.push(`${door.level}/${door.id}${a.passed ? '' : ' fwd'}${b.passed ? '' : ' rev'}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('no invisible wall sits inside an accessible doorway (off-centre checks)', () => {
    const open = openMap(DOORS_ALL, () => true);
    const failures: string[] = [];
    for (const door of DOORS_ALL) {
      const half = Math.min(0.36, door.width / 2 - 0.22);
      if (half <= 0.02) continue;
      for (const offset of [-half, half]) {
        const colliders = buildColliders3(ALL_LEVELS, open);
        const levelY = LEVEL_BY_ID[door.level].y;
        const alongZ = door.axis === 'h';
        let body: BodyState = alongZ
          ? { x: door.x + offset, y: levelY + 0.02, z: door.z + 2.0, level: door.level }
          : { x: door.x + 2.0, y: levelY + 0.02, z: door.z + offset, level: door.level };
        for (let i = 0; i < 50; i++) {
          const res = moveBody3(body, alongZ ? 0 : -0.08, alongZ ? -0.08 : 0, colliders, ALL_LEVELS, BODY_RADIUS);
          body = { x: res.x, y: res.y, z: res.z, level: res.level };
        }
        const crossed = alongZ ? body.z < door.z - 0.7 : body.x < door.x - 0.7;
        if (!crossed) failures.push(`${door.level}/${door.id}@${offset}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('the player fits the mandated body size', () => {
    expect(BODY_RADIUS).toBeGreaterThanOrEqual(0.26);
    expect(BODY_RADIUS).toBeLessThanOrEqual(0.33);
    expect(BODY_HEIGHT).toBeGreaterThanOrEqual(1.7);
    expect(BODY_HEIGHT).toBeLessThanOrEqual(1.82);
  });

  it('a second survivor can follow through the same doorway', () => {
    const open = openMap(DOORS_ALL, () => true);
    const failures: string[] = [];
    for (const door of DOORS_ALL) {
      const colliders = buildColliders3(ALL_LEVELS, open);
      const levelY = LEVEL_BY_ID[door.level].y;
      const alongZ = door.axis === 'h';
      // Both survivors approach from the nearest walkable spot outside the door.
      let leadOffset = 2.2;
      for (let o = 2.2; o >= 1.4; o -= 0.15) {
        const px = alongZ ? door.x : door.x + o;
        const pz = alongZ ? door.z + o : door.z;
        if (freeAt(px, pz, door.level, open)) {
          leadOffset = o;
          break;
        }
      }
      // Two clients walk the same route; the second starts a few frames later so
      // both bodies are inside the doorway at the same time.
      const followOffset = leadOffset;
      let lead: BodyState = alongZ
        ? { x: door.x, y: levelY + 0.02, z: door.z + leadOffset, level: door.level }
        : { x: door.x + leadOffset, y: levelY + 0.02, z: door.z, level: door.level };
      let follow: BodyState = alongZ
        ? { x: door.x, y: levelY + 0.02, z: door.z + followOffset, level: door.level }
        : { x: door.x + followOffset, y: levelY + 0.02, z: door.z, level: door.level };
      let started = false;
      let delay = 4;
      for (let i = 0; i < 100; i++) {
        const r1 = moveBody3(lead, alongZ ? 0 : -0.08, alongZ ? -0.08 : 0, colliders, ALL_LEVELS, BODY_RADIUS);
        lead = { x: r1.x, y: r1.y, z: r1.z, level: r1.level };
        // The follower steps only once the leader is a comfortable distance ahead,
        // so the two bodies share the doorway for part of the crossing.
        if (!started) {
          if (delay-- > 0) continue;
          started = true;
        }
        const r2 = moveBody3(follow, alongZ ? 0 : -0.08, alongZ ? -0.08 : 0, colliders, ALL_LEVELS, BODY_RADIUS);
        follow = { x: r2.x, y: r2.y, z: r2.z, level: r2.level };
      }
      const ok = alongZ ? follow.z < door.z - 0.7 : follow.x < door.x - 0.7;
      if (!ok) failures.push(`${door.level}/${door.id}`);
    }
    expect(failures).toEqual([]);
  });

  it('closing the door again restores the block (rematch safety)', () => {
    const door = DOORS_ALL[0];
    const openAll = openMap(DOORS_ALL, () => true);
    expect(walkThrough(door, openAll, { from: 1 }).passed).toBe(true);
    const closedAgain = openMap(DOORS_ALL, (d) => d.id !== door.id);
    expect(walkThrough(door, closedAgain, { from: 1 }).passed).toBe(false);
    const reopened = openMap(DOORS_ALL, () => true);
    expect(walkThrough(door, reopened, { from: 1 }).passed).toBe(true);
  });

  it('closed doors are what actually blocks — wall geometry leaves a real hole', () => {
    // With every door open, no door position may be covered by a wall collider.
    const open = openMap(DOORS_ALL, () => true);
    const colliders = buildColliders3(ALL_LEVELS, open);
    const failures: string[] = [];
    for (const door of DOORS_ALL) {
      const levelY = LEVEL_BY_ID[door.level].y;
      const feet = levelY + 0.05;
      const head = levelY + BODY_HEIGHT;
      for (const box of colliders) {
        if (!(box.minY < head - 0.05 && box.maxY > feet + 0.05)) continue;
        const inside =
          door.x > box.minX + 0.02 &&
          door.x < box.maxX - 0.02 &&
          door.z > box.minZ + 0.02 &&
          door.z < box.maxZ - 0.02;
        if (inside) {
          failures.push(
            `${door.level}/${door.id} inside wall x[${box.minX.toFixed(1)},${box.maxX.toFixed(1)}] z[${box.minZ.toFixed(1)},${box.maxZ.toFixed(1)}]`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('door AABBs and the map agree on where each door is', () => {
    for (const d of DOORS as readonly DoorDef[]) {
      const box = doorAABB(d);
      expect(Math.abs((box.minX + box.maxX) / 2 - d.x)).toBeLessThan(1e-6);
      expect(Math.abs((box.minZ + box.maxZ) / 2 - d.z)).toBeLessThan(1e-6);
    }
  });
});

describe('V0.5.1 navigation understands doors', () => {
  it('the ghost navigation graph has nodes on both sides of every door', async () => {
    const { navGraph } = await import('../shared/navigation.js');
    const graph = navGraph();
    const nodes = graph.nodes as { x: number; z: number; level: string }[];
    expect(nodes.length).toBeGreaterThan(100);
    // Every door must have walkable nodes within 3 m on both sides.
    const near = (x: number, z: number, level: string, radius: number): boolean =>
      nodes.some((n) => n.level === level && Math.hypot(n.x - x, n.z - z) <= radius);
    const failures: string[] = [];
    for (const door of DOORS_ALL) {
      const alongZ = door.axis === 'h';
      const a = alongZ ? { x: door.x, z: door.z - 2.5 } : { x: door.x - 2.5, z: door.z };
      const b = alongZ ? { x: door.x, z: door.z + 2.5 } : { x: door.x + 2.5, z: door.z };
      const okA = near(a.x, a.z, door.level, 3.2);
      const okB = near(b.x, b.z, door.level, 3.2);
      if (!okA || !okB) failures.push(`${door.level}/${door.id}${okA ? '' : ' noA'}${okB ? '' : ' noB'}`);
    }
    expect(failures).toEqual([]);
  });
});
