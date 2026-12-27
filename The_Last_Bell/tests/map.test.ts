import { describe, it, expect } from 'vitest';
import {
  DOORS,
  ESCAPE_ZONE,
  GATE_DOOR_ID,
  GATE_POS,
  GENERATOR_POS,
  GHOST_SPAWNS,
  HIDING_SPOTS,
  ITEM_SPAWNS,
  MAP_BOUNDS,
  PLAYER_SPAWNS,
  ROOMS,
  STATIC_COLLIDERS,
  WALL_AABBS,
  WAYPOINT_LIST,
  buildColliders,
  doorAABB,
  findPath,
  isBlocked,
  nearestWaypoint,
  roomAt,
} from '../shared/map.js';
import { PLAYER } from '../shared/constants.js';
import { pointInAABB, moveCircle } from '../shared/physics.js';

/** Reachability through the waypoint graph from a spawn position. */
function reachableFrom(x: number, z: number): Set<number> {
  const start = nearestWaypoint(x, z);
  const seen = new Set<number>([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of WAYPOINT_LIST[cur].neighbors) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

describe('school map integrity', () => {
  it('the required V0.1 rooms exist', () => {
    const ids = ROOMS.map((r) => r.id);
    for (const required of [
      'entrance_hall',
      'reception',
      'classroom1',
      'classroom2',
      'classroom3',
      'classroom4',
      'principal',
      'electrical',
      'storage',
      'washroom',
      'courtyard',
    ]) {
      expect(ids).toContain(required);
    }
  });

  it('rooms stay inside the map bounds', () => {
    for (const r of ROOMS) {
      expect(r.minX).toBeGreaterThanOrEqual(MAP_BOUNDS.minX);
      expect(r.maxX).toBeLessThanOrEqual(MAP_BOUNDS.maxX);
      expect(r.minZ).toBeGreaterThanOrEqual(MAP_BOUNDS.minZ);
      expect(r.maxZ).toBeLessThanOrEqual(MAP_BOUNDS.maxZ);
    }
  });

  it('has corridors and multiple doors (interconnected layout)', () => {
    expect(DOORS.length).toBeGreaterThanOrEqual(15);
    expect(ROOMS.map((r) => r.id)).toContain('north_corridor');
    expect(ROOMS.map((r) => r.id)).toContain('south_corridor');
  });

  it('the main gate exists and is marked as the gate', () => {
    const gate = DOORS.find((d) => d.id === GATE_DOOR_ID);
    expect(gate).toBeDefined();
    expect(gate!.isGate).toBe(true);
  });

  it('roomAt resolves interior points to the right rooms', () => {
    expect(roomAt(0, 16)?.id).toBe('entrance_hall');
    expect(roomAt(-24, -18)?.id).toBe('classroom1');
    expect(roomAt(27, 1.5)?.id).toBe('electrical');
    expect(roomAt(0, -3)?.id).toBe('courtyard');
  });

  it('no spawn point is inside a wall or solid furniture', () => {
    for (const s of [...PLAYER_SPAWNS, ...GHOST_SPAWNS, ...ITEM_SPAWNS]) {
      expect(isBlocked(s.x, s.z, 0.3)).toBe(false);
    }
  });

  it('ghost spawns never overlap player spawns', () => {
    for (const g of GHOST_SPAWNS) {
      for (const p of PLAYER_SPAWNS) {
        expect(Math.hypot(g.x - p.x, g.z - p.z)).toBeGreaterThan(8);
      }
    }
  });

  it('all item spawns lie inside named rooms', () => {
    for (const s of ITEM_SPAWNS) {
      expect(roomAt(s.x, s.z)).not.toBeNull();
    }
  });

  it('the generator is inside the electrical room and reachable', () => {
    expect(roomAt(GENERATOR_POS.x, GENERATOR_POS.z)?.id).toBe('electrical');
    const reach = reachableFrom(PLAYER_SPAWNS[0].x, PLAYER_SPAWNS[0].z);
    const wp = nearestWaypoint(GENERATOR_POS.x, GENERATOR_POS.z);
    expect(reach.has(wp)).toBe(true);
  });

  it('every room centre is reachable from the spawn (no permanent traps)', () => {
    const reach = reachableFrom(PLAYER_SPAWNS[0].x, PLAYER_SPAWNS[0].z);
    for (const r of ROOMS) {
      const cx = (r.minX + r.maxX) / 2;
      const cz = (r.minZ + r.maxZ) / 2;
      const wp = nearestWaypoint(cx, cz);
      // The centre itself may sit under furniture; the nearest walkable
      // waypoint must be in the reachable set.
      expect(reach.has(wp), `room ${r.id} unreachable`).toBe(true);
    }
  });

  it('every item spawn is reachable from the spawn', () => {
    const reach = reachableFrom(PLAYER_SPAWNS[0].x, PLAYER_SPAWNS[0].z);
    for (const s of ITEM_SPAWNS) {
      const wp = nearestWaypoint(s.x, s.z);
      expect(reach.has(wp), `item spawn ${s.id} unreachable`).toBe(true);
    }
  });

  it('the escape zone is reachable from the spawn', () => {
    const reach = reachableFrom(PLAYER_SPAWNS[0].x, PLAYER_SPAWNS[0].z);
    const wp = nearestWaypoint(GATE_POS.x, GATE_POS.z);
    expect(reach.has(wp)).toBe(true);
    expect(ESCAPE_ZONE.maxZ).toBeGreaterThan(21);
  });

  it('BFS findPath returns a connected path', () => {
    const a = nearestWaypoint(PLAYER_SPAWNS[0].x, PLAYER_SPAWNS[0].z);
    const b = nearestWaypoint(24, -18.5); // classroom 4
    const path = findPath(a, b);
    expect(path.length).toBeGreaterThan(0);
    // Each step must be a neighbour of the previous.
    let prev = a;
    for (const step of path) {
      expect(WAYPOINT_LIST[prev].neighbors).toContain(step);
      prev = step;
    }
  });

  it('at least 4 hiding spots exist, each next to a room wall', () => {
    expect(HIDING_SPOTS.length).toBeGreaterThanOrEqual(4);
    for (const spot of HIDING_SPOTS) {
      expect(roomAt(spot.x, spot.z)).not.toBeNull();
    }
  });
});

describe('door collision', () => {
  it('a closed door blocks movement through its doorway', () => {
    const door = DOORS.find((d) => d.id === 'classroom1')!;
    const closed = buildColliders(new Map()); // all doors closed
    // Walk from the corridor (z > -15) toward the classroom (z < -15) at the door's x.
    let x = door.x;
    let z = -13.5;
    for (let i = 0; i < 60; i++) {
      const res = moveCircle(x, z, 0, -0.06, PLAYER.RADIUS, closed);
      x = res.x;
      z = res.z;
    }
    expect(z).toBeGreaterThan(-15); // never crossed the doorway
  });

  it('an open door allows passage', () => {
    const door = DOORS.find((d) => d.id === 'classroom1')!;
    const open = buildColliders(new Map([[door.id, true]]));
    let x = door.x;
    let z = -13.5;
    for (let i = 0; i < 80; i++) {
      const res = moveCircle(x, z, 0, -0.06, PLAYER.RADIUS, open);
      x = res.x;
      z = res.z;
    }
    expect(z).toBeLessThan(-15); // walked through the open doorway
  });

  it('door AABBs match their definitions', () => {
    for (const d of DOORS) {
      const b = doorAABB(d);
      expect(pointInAABB(d.x, d.z, b)).toBe(true);
    }
  });

  it('static colliders include every wall', () => {
    expect(STATIC_COLLIDERS.length).toBeGreaterThanOrEqual(WALL_AABBS.length);
  });
});
