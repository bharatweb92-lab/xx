/**
 * THE LAST BELL — V0.3 multi-floor navigation graph.
 *
 * One graph, five levels, real stair edges. This replaces the "ground floor
 * only" assumption everywhere without throwing away the proven V0.1 ground
 * waypoint grid: the ground nodes are the existing 588-point grid from
 * shared/map.ts, and the new levels get their own grids generated from the
 * walkable rectangles in shared/levels.ts.
 *
 * Rules enforced here (and covered by tests):
 *  - an edge never changes level except through a staircase ramp;
 *  - nodes are never placed inside a wall;
 *  - every active room on an active level is reachable from every other one;
 *  - path length is measured in 3D so the AI understands vertical distance.
 */
import { AABB, makeAABB, pointInAABB } from './physics.js';
import { ensureGroundWalls, groundWalls, setFallbackGroundWalls, setGroundBlockers } from './navStore.js';
import {
  LEVEL_ROOMS,
  LEVEL_WALLS,
  LEVEL_BY_ID,
  LEVELS,
  STAIRS,
  openingsFor,
  stairProgress,
  type LevelId,
  type Rect,
  type StairDef,
} from './levels.js';
import { DOORS, ROOMS, WAYPOINT_LIST, type RoomDef } from './map.js';

export const NAV_STEP = 2;
const NAV_CLEARANCE = 0.2;

export interface NavNode {
  id: number;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  room: string;
  /** True when the node sits inside geometry (legacy grid points) — never routed through. */
  blocked?: boolean;
  neighbors: { id: number; cost: number; stair?: string }[];
}

export interface NavGraph {
  nodes: NavNode[];
  /** level → node ids on that level. */
  byLevel: Record<LevelId, number[]>;
  /** level → grid lookup for nearest-node queries. */
  grid: Record<LevelId, Map<string, number>>;
  stairLinks: { stair: string; lowNode: number; highNode: number }[];
}

// ---------------------------------------------------------------------------
// Blocking geometry per level
// ---------------------------------------------------------------------------

// Ground-floor geometry is registered by shared/map.ts through this tiny
// dependency-free module (see shared/navStore.ts for why the cycle is broken).
function levelWallAABBs(level: LevelId): AABB[] {
  const out: AABB[] = [];
  for (const w of LEVEL_WALLS) {
    if (w.level !== level) continue;
    out.push({
      minX: w.minX - NAV_CLEARANCE,
      maxX: w.maxX + NAV_CLEARANCE,
      minZ: w.minZ - NAV_CLEARANCE,
      maxZ: w.maxZ + NAV_CLEARANCE,
    });
  }
  return out;
}

function blocked(level: LevelId, x: number, z: number, blockers: AABB[]): boolean {
  for (const b of blockers) {
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return true;
  }
  void level;
  return false;
}

function inRect(r: Rect, x: number, z: number): boolean {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

const area = (r: Rect): number => (r.maxX - r.minX) * (r.maxZ - r.minZ);

/** Smallest containing room — keeps cabins/utility rooms distinct from the campus. */
type RectLike = { id: string; rect?: Rect; minX?: number; maxX?: number; minZ?: number; maxZ?: number };
const rectOf = (r: RectLike): Rect =>
  r.rect ?? { minX: r.minX ?? 0, maxX: r.maxX ?? 0, minZ: r.minZ ?? 0, maxZ: r.maxZ ?? 0 };

function specificRoomAt(rooms: readonly RectLike[], x: number, z: number): string | undefined {
  let best: string | undefined;
  let bestArea = Infinity;
  for (const r of rooms) {
    const rr = rectOf(r);
    if (!inRect(rr, x, z)) continue;
    const a = area(rr);
    if (a < bestArea) {
      bestArea = a;
      best = r.id;
    }
  }
  return best;
}

/** Is (x,z) on a walkable rectangle of this level? */
export function isWalkableAt(level: LevelId, x: number, z: number): boolean {
  if (level === 'ground') {
    for (const r of ROOMS) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return true;
    }
    // Stairs, the gate apron and the approach belong to the ground level too.
    for (const stair of STAIRS) {
      if (stair.from === 'ground' || stair.to === 'ground') {
        if (inRect(stair.rect, x, z)) return true;
      }
    }
    return false;
  }
  for (const room of LEVEL_ROOMS) {
    if (room.level !== level) continue;
    if (inRect(room.rect, x, z)) return true;
  }
  for (const stair of STAIRS) {
    if ((stair.from === level || stair.to === level) && inRect(stair.rect, x, z)) return true;
  }
  return false;
}

export function groundRoomAt(x: number, z: number): RoomDef | null {
  for (const r of ROOMS) {
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return r;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Graph construction
// ---------------------------------------------------------------------------

function key(x: number, z: number): string {
  return `${Math.round(x * 10)}:${Math.round(z * 10)}`;
}

function nodeY(level: LevelId, x: number, z: number): number {
  // A node inside a stair footprint takes the ramp height.
  for (const stair of STAIRS) {
    if (stair.from !== level && stair.to !== level) continue;
    const t = stairProgress(stair, x, z);
    if (t >= 0) return stair.fromY + (stair.toY - stair.fromY) * t;
  }
  return LEVEL_BY_ID[level].y;
}

/**
 * V0.5.1 — does the straight segment between two nodes cross a wall?
 *
 * Grid neighbours used to be linked unconditionally, so two nodes either side of
 * a thin ground-floor partition were "connected" and the ghost would path
 * straight through it. Segments are now sampled against the level's blockers, so
 * an edge only exists where a body could actually walk.
 */
function segmentCrossesWall(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  blockers: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[],
): boolean {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  const steps = Math.max(2, Math.ceil(dist / 0.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    for (const b of blockers) {
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
    }
  }
  return false;
}

function buildGraph(): NavGraph {
  const nodes: NavNode[] = [];
  const byLevel = { basement: [], ground: [], first: [], roof: [], outdoor: [] } as Record<LevelId, number[]>;
  const grid = { basement: new Map(), ground: new Map(), first: new Map(), roof: new Map(), outdoor: new Map() } as Record<
    LevelId,
    Map<string, number>
  >;

  const addNode = (level: LevelId, x: number, z: number, room: string): number => {
    const id = nodes.length;
    nodes.push({ id, x, y: nodeY(level, x, z), z, level, room, neighbors: [] });
    byLevel[level].push(id);
    grid[level].set(key(x, z), id);
    return id;
  };

  // ---- Ground: reuse the V0.1 grid (already validated & connected) ----
  for (const wp of WAYPOINT_LIST) {
    const room = specificRoomAt(ROOMS, wp.x, wp.z);
    const id = addNode('ground', wp.x, wp.z, room ?? 'corridor');
    // A handful of legacy grid points land on thin wall lines; flag them so
    // the AI never routes through a wall it cannot actually pass.
    for (const w of groundWalls()) {
      if (wp.x > w.minX && wp.x < w.maxX && wp.z > w.minZ && wp.z < w.maxZ) {
        nodes[id].blocked = true;
        break;
      }
    }
  }
  const groundBaseCount = nodes.length;

  // ---- New levels: fresh grids from the shared walkable rectangles ----
  for (const level of LEVELS) {
    if (level.id === 'ground') continue;
    const blockers = levelWallAABBs(level.id);
    const rooms = LEVEL_ROOMS.filter((r) => r.level === level.id);
    const b = level.bounds;
    const cols = Math.floor((b.maxX - b.minX) / NAV_STEP);
    const rows = Math.floor((b.maxZ - b.minZ) / NAV_STEP);
    for (let c = 0; c <= cols; c++) {
      for (let r = 0; r <= rows; r++) {
        const x = b.minX + c * NAV_STEP;
        const z = b.minZ + r * NAV_STEP;
        const room = specificRoomAt(rooms, x, z);
        const onStair = STAIRS.some(
          (s) => (s.from === level.id || s.to === level.id) && inRect(s.rect, x, z),
        );
        if (!room && !onStair) continue;
        if (blocked(level.id, x, z, blockers)) continue;
        addNode(level.id, x, z, room ?? 'stair');
      }
    }
  }

  // ---- Neighbours: same-level grid adjacency (never cross levels here) ----
  const link = (a: number, bIdx: number, stair?: string): void => {
    if (a === bIdx) return;
    const A = nodes[a];
    const B = nodes[bIdx];
    if (!stair && A.level === B.level) {
      const blockers =
        A.level === 'ground' ? groundWalls() : levelWallAABBs(A.level as LevelId);
      if (segmentCrossesWall(A.x, A.z, B.x, B.z, blockers)) return;
    }
    const cost = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
    if (!A.neighbors.some((n) => n.id === bIdx)) A.neighbors.push({ id: bIdx, cost, stair });
    if (!B.neighbors.some((n) => n.id === a)) B.neighbors.push({ id: a, cost, stair });
  };

  for (const level of LEVELS) {
    const ids = byLevel[level.id];
    if (level.id === 'ground') {
      // The V0.1 grid already carries its own adjacency; mirror it into the
      // unified graph so both APIs keep working.
      for (const idx of ids) {
        if (nodes[idx].blocked) continue;
        const wp = WAYPOINT_LIST[idx];
        for (const n of wp.neighbors) {
          if (nodes[n]?.blocked) continue;
          link(idx, n);
        }
      }
    } else {
      for (const idx of ids) {
        const n = nodes[idx];
        const neighbours = [
          [n.x + NAV_STEP, n.z],
          [n.x - NAV_STEP, n.z],
          [n.x, n.z + NAV_STEP],
          [n.x, n.z - NAV_STEP],
        ];
        for (const [nx, nz] of neighbours) {
          const other = grid[level.id].get(key(nx, nz));
          if (other !== undefined) link(idx, other);
        }
      }
    }
  }

  // ---- Visibility pass: seam-proof same-level links through any open space ----
  // Grid adjacency alone can develop seams where a node is culled near a wall.
  // Any two nodes on one level within 2.6 m that can "see" each other are
  // connected, which is what keeps the gallery, labs and balconies joined.
  {
    const bucketSize = 2.6;
    const buckets = new Map<string, number[]>();
    const bkey = (x: number, z: number, lvl: string): string =>
      `${lvl}|${Math.floor(x / bucketSize)}|${Math.floor(z / bucketSize)}`;
    for (const level of LEVELS) {
      for (const id of byLevel[level.id]) {
        if (nodes[id].blocked) continue;
        const n = nodes[id];
        const k = bkey(n.x, n.z, level.id);
        const arr = buckets.get(k);
        if (arr) arr.push(id);
        else buckets.set(k, [id]);
      }
    }
    const segmentClear = (level: LevelId, a: NavNode, b: NavNode, blockers: AABB[]): boolean => {
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(2, Math.ceil(dist / 0.25));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        if (blocked(level, x, z, blockers)) return false;
      }
      return true;
    };
    for (const level of LEVELS) {
      const blockers = level.id === 'ground' ? groundWalls() : levelWallAABBs(level.id);
      for (const id of byLevel[level.id]) {
        if (nodes[id].blocked) continue;
        const a = nodes[id];
        const cx = Math.floor(a.x / bucketSize);
        const cz = Math.floor(a.z / bucketSize);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const arr = buckets.get(`${level.id}|${cx + dx}|${cz + dz}`);
            if (!arr) continue;
            for (const other of arr) {
              if (other <= id) continue;
              const b = nodes[other];
              if (Math.abs(b.y - a.y) > 0.6) continue;
              if (Math.hypot(b.x - a.x, b.z - a.z) > 2.6) continue;
              if (!segmentClear(level.id, a, b, blockers)) continue;
              link(id, other);
            }
          }
        }
      }
    }
  }

  // ---- Doorway portal nodes: every opening gets a node on its own level ----
  const groundOpenings: { axis: 'h' | 'v'; at: number; cross: number; width: number; reason: string }[] = DOORS.map((d) =>
    d.axis === 'h'
      ? { axis: 'h' as const, at: d.x, cross: d.z, width: d.width, reason: `door:${d.id}` }
      : { axis: 'v' as const, at: d.z, cross: d.x, width: d.width, reason: `door:${d.id}` },
  );
  for (const level of LEVELS) {
    const openings = level.id === 'ground' ? [...openingsFor('ground'), ...groundOpenings] : openingsFor(level.id);
    for (const op of openings) {
      // Convert the opening into a world position plus the two approach sides.
      const horizontal = op.axis === 'h';
      const x = horizontal ? op.at : op.cross;
      const z = horizontal ? op.cross : op.at;
      const existing = grid[level.id].get(key(x, z));
      const pid = existing !== undefined ? existing : addNode(level.id, x, z, 'portal');
      // Link both sides of the threshold so A* can always step through.
      const half = op.width / 2 + 0.9;
      const sideA = horizontal ? { x, z: z - half } : { x: x - half, z };
      const sideB = horizontal ? { x, z: z + half } : { x: x + half, z };
      for (const side of [sideA, sideB]) {
        let best = -1;
        let bestD = Infinity;
        for (const id of byLevel[level.id]) {
          if (nodes[id].blocked) continue;
          const n = nodes[id];
          const d = Math.hypot(n.x - side.x, n.z - side.z);
          if (d < bestD) {
            bestD = d;
            best = id;
          }
        }
        if (best >= 0 && bestD <= 4) link(pid, best);
      }
    }
  }

  // ---- Stair edges: the ONLY way an edge may change level ----
  const stairLinks: { stair: string; lowNode: number; highNode: number }[] = [];
  const nearestOnLevel = (level: LevelId, x: number, z: number, y: number, maxDist = 6): number => {
    let best = -1;
    let bestD = Infinity;
    for (const id of byLevel[level]) {
      const n = nodes[id];
      if (n.blocked) continue;
      const d = Math.hypot(n.x - x, n.z - z) + Math.abs(n.y - y);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return bestD <= maxDist ? best : -1;
  };

  const stairEndPoints = (stair: StairDef): { low: { x: number; z: number }; high: { x: number; z: number } } => {
    const axis = stair.axis ?? 'x';
    const r = stair.rect;
    // Must agree with stairProgress(): with ascending === false the ramp is
    // HIGH at the low-coordinate end, so the "high" end is minX/minZ.
    if (axis === 'z') {
      const ascendingNorth = stair.ascending !== false;
      const mid = (r.minX + r.maxX) / 2;
      return ascendingNorth
        ? { low: { x: mid, z: r.minZ }, high: { x: mid, z: r.maxZ } }
        : { low: { x: mid, z: r.maxZ }, high: { x: mid, z: r.minZ } };
    }
    const ascendingEast = stair.ascending !== false;
    const midZ = (r.minZ + r.maxZ) / 2;
    return ascendingEast
      ? { low: { x: r.minX, z: midZ }, high: { x: r.maxX, z: midZ } }
      : { low: { x: r.maxX, z: midZ }, high: { x: r.minX, z: midZ } };
  };

  for (const stair of STAIRS) {
    const ends = stairEndPoints(stair);
    const low = nearestOnLevel(stair.from, ends.low.x, ends.low.z, stair.fromY);
    const high = nearestOnLevel(stair.to, ends.high.x, ends.high.z, stair.toY);
    if (low >= 0 && high >= 0) {
      link(low, high, stair.id);
      stairLinks.push({ stair: stair.id, lowNode: low, highNode: high });
    }
  }

  // ---- Stair feet on the ground floor: connect existing grid to stair bases ----
  for (const stair of STAIRS) {
    if (stair.from !== 'ground' && stair.to !== 'ground') continue;
    const ends = stairEndPoints(stair);
    const groundEnd = stair.from === 'ground' ? ends.low : ends.high;
    const gy = stair.from === 'ground' ? stair.fromY : stair.toY;
    // A node exactly at the stair foot makes the transition reliable.
    let footId = grid.ground.get(key(groundEnd.x, groundEnd.z));
    if (footId === undefined) {
      // Never place the stair foot inside a wall: fall back to the closest
      // existing ground node that is actually standable.
      if (blocked('ground', groundEnd.x, groundEnd.z, groundWalls())) {
        let nearest = -1;
        let nearestD = Infinity;
        for (const id of byLevel.ground) {
          if (nodes[id].blocked) continue;
          const n = nodes[id];
          const d = Math.hypot(n.x - groundEnd.x, n.z - groundEnd.z);
          if (d < nearestD) {
            nearestD = d;
            nearest = id;
          }
        }
        footId = nearest >= 0 && nearestD <= 3.5 ? nearest : undefined;
      } else {
        footId = addNode('ground', groundEnd.x, groundEnd.z, 'stair');
      }
    }
    if (footId === undefined) continue;
    // Bridge to the nearest pre-existing ground node (within 4 m).
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < groundBaseCount; i++) {
      const n = nodes[i];
      const d = Math.hypot(n.x - groundEnd.x, n.z - groundEnd.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0 && bestD <= 4.5) link(footId, best);
    void gy;
  }

  // ---- Component merge: never leave a walkable room stranded ----
  // Bucketed (near-linear) version: repeatedly join the closest pair of nodes
  // that belong to different components across an unobstructed span.
  const mergeComponents = (level: LevelId): void => {
    const blockers = level === 'ground' ? groundWalls() : levelWallAABBs(level);
    const comp = new Map<number, number>();
    let compId = 0;
    for (const id of byLevel[level]) {
      if (nodes[id].blocked || comp.has(id)) continue;
      const queue = [id];
      comp.set(id, compId);
      while (queue.length) {
        const cur = queue.shift()!;
        for (const nb of nodes[cur].neighbors) {
          if (!comp.has(nb.id) && !nodes[nb.id].blocked) {
            comp.set(nb.id, compId);
            queue.push(nb.id);
          }
        }
      }
      compId++;
    }
    if (compId <= 1) return;

    const clear = (a: NavNode, b: NavNode): boolean => {
      const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        if (blocked(level, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, blockers)) return false;
      }
      return true;
    };

    const cell = 6;
    for (let pass = 0; pass < 6; pass++) {
      let merged = 0;
      const buckets = new Map<string, number[]>();
      for (const id of byLevel[level]) {
        if (nodes[id].blocked) continue;
        const n = nodes[id];
        const k = `${Math.floor(n.x / cell)}|${Math.floor(n.z / cell)}`;
        const arr = buckets.get(k);
        if (arr) arr.push(id);
        else buckets.set(k, [id]);
      }
      for (const id of byLevel[level]) {
        if (nodes[id].blocked) continue;
        const a = nodes[id];
        const cx = Math.floor(a.x / cell);
        const cz = Math.floor(a.z / cell);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const arr = buckets.get(`${cx + dx}|${cz + dz}`);
            if (!arr) continue;
            for (const other of arr) {
              if (other === id) continue;
              if (comp.get(other) === comp.get(id)) continue;
              const b = nodes[other];
              if (Math.abs(b.y - a.y) > 0.6) continue;
              if (Math.hypot(b.x - a.x, b.z - a.z) > 6) continue;
              if (!clear(a, b)) continue;
              link(id, other);
              const from = comp.get(other)!;
              const to = comp.get(id)!;
              for (const [nid, c] of comp) if (c === from) comp.set(nid, to);
              merged++;
            }
          }
        }
      }
      if (merged === 0) break;
    }
  };
  for (const level of LEVELS) mergeComponents(level.id);

  return { nodes, byLevel, grid, stairLinks };
}

let GRAPH: NavGraph | null = null;

export function navGraph(): NavGraph {
  if (!GRAPH) {
    ensureGroundWalls();
    GRAPH = buildGraph();
  }
  return GRAPH;
}

/** Rebuild after dynamic geometry changed (doors out of scope: AI opens doors). */
export function rebuildNavigation(): NavGraph {
  GRAPH = null;
  return navGraph();
}



// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function nearestNode(level: LevelId, x: number, z: number, maxDist = 12): number {
  const g = navGraph();
  const ids = g.byLevel[level];
  let best = -1;
  let bestD = Infinity;
  for (const id of ids) {
    const n = g.nodes[id];
    if (n.blocked) continue;
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  // Fall back to any level if the point is not on this one (e.g. a player
  // standing exactly in a doorway between levels).
  if (best < 0 || bestD > maxDist) {
    for (const other of LEVELS) {
      if (other.id === level) continue;
      for (const id of g.byLevel[other.id]) {
        const n = g.nodes[id];
        if (n.blocked) continue;
        const d = Math.hypot(n.x - x, n.z - z) + Math.abs(n.y - LEVEL_BY_ID[level].y) * 2;
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
    }
  }
  return best;
}

/** A* over the unified graph, 3D costs. Returns node ids (inclusive). */
export function findNavPath(fromId: number, toId: number): number[] {
  const g = navGraph();
  if (fromId < 0 || toId < 0) return [];
  if (fromId === toId) return [fromId];
  const n = g.nodes.length;
  const gScore = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const open: number[] = [fromId];
  const inOpen = new Uint8Array(n);
  inOpen[fromId] = 1;
  gScore[fromId] = 0;
  const goal = g.nodes[toId];
  const heuristic = (id: number): number => {
    const a = g.nodes[id];
    return Math.hypot(goal.x - a.x, goal.z - a.z, goal.y - a.y);
  };

  while (open.length > 0) {
    // Small maps → linear scan is fine and keeps the code dependency-free.
    let bestIdx = 0;
    let bestF = Infinity;
    for (let i = 0; i < open.length; i++) {
      const f = gScore[open[i]] + heuristic(open[i]);
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }
    const current = open.splice(bestIdx, 1)[0];
    inOpen[current] = 0;
    if (current === toId) {
      const path: number[] = [];
      let c = current;
      while (c !== -1) {
        path.push(c);
        c = prev[c];
      }
      return path.reverse();
    }
    for (const nb of g.nodes[current].neighbors) {
      const tentative = gScore[current] + nb.cost;
      if (tentative < gScore[nb.id]) {
        gScore[nb.id] = tentative;
        prev[nb.id] = current;
        if (!inOpen[nb.id]) {
          open.push(nb.id);
          inOpen[nb.id] = 1;
        }
      }
    }
  }
  return [];
}

/** World-space path between two positions on (possibly different) levels. */
export function findNavPathWorld(
  from: { level: LevelId; x: number; z: number },
  to: { level: LevelId; x: number; z: number },
): { x: number; y: number; z: number; level: LevelId }[] {
  const g = navGraph();
  const a = nearestNode(from.level, from.x, from.z);
  const b = nearestNode(to.level, to.x, to.z);
  const ids = findNavPath(a, b);
  return ids.map((id) => ({ x: g.nodes[id].x, y: g.nodes[id].y, z: g.nodes[id].z, level: g.nodes[id].level }));
}

// ---------------------------------------------------------------------------
// Validation (used by the server seed validator and the tests)
// ---------------------------------------------------------------------------

export interface NavValidation {
  ok: boolean;
  errors: string[];
  nodes: number;
  perLevel: Record<LevelId, number>;
  stairLinks: number;
  unreachableRooms: string[];
}

/**
 * Every room on `levels` must be reachable from the ground courtyard
 * (or from the entry room on its own level when the match starts up there).
 */
export function validateNavigation(levels: readonly LevelId[], rootRoom = 'courtyard'): NavValidation {
  const g = navGraph();
  const errors: string[] = [];
  const perLevel = { basement: 0, ground: 0, first: 0, roof: 0, outdoor: 0 } as Record<LevelId, number>;
  for (const l of LEVELS) perLevel[l.id] = g.byLevel[l.id].length;

  // Breadth-first flood from the courtyard node.
  const rootRoomDef = ROOMS.find((r) => r.id === rootRoom);
  let start = -1;
  if (rootRoomDef) {
    start = nearestNode('ground', (rootRoomDef.minX + rootRoomDef.maxX) / 2, (rootRoomDef.minZ + rootRoomDef.maxZ) / 2, 8);
  }
  const seen = new Set<number>();
  if (start >= 0) {
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const cur = queue.shift()!;
      for (const nb of g.nodes[cur].neighbors) {
        if (!seen.has(nb.id)) {
          seen.add(nb.id);
          queue.push(nb.id);
        }
      }
    }
  }

  const unreachableRooms: string[] = [];
  const activeLevels = new Set(levels);
  const roomHasNode = new Set<string>();
  for (const id of seen) roomHasNode.add(g.nodes[id].room);

  for (const room of LEVEL_ROOMS) {
    if (!activeLevels.has(room.level)) continue;
    // The gate apron is only walkable once the main gate is open, so it is not
    // part of the always-reachable graph (V0.5.1).
    if (room.id === 'gate_apron') continue;
    if (!roomHasNode.has(room.id)) unreachableRooms.push(room.id);
  }
  for (const room of ROOMS) {
    if (!activeLevels.has('ground')) break;
    if (!roomHasNode.has(room.id)) unreachableRooms.push(room.id);
  }
  if (unreachableRooms.length > 0) errors.push(`unreachable rooms: ${unreachableRooms.join(', ')}`);

  // Every stair must have a usable link in both directions.
  for (const stair of STAIRS) {
    if (!activeLevels.has(stair.from) || !activeLevels.has(stair.to)) continue;
    if (!g.stairLinks.some((s) => s.stair === stair.id)) {
      errors.push(`stair ${stair.id} has no navigation link`);
    }
  }

  // No node may sit inside a wall.
  for (const level of LEVELS) {
    if (!activeLevels.has(level.id)) continue;
    const blockers = level.id === 'ground' ? groundWalls() : levelWallAABBs(level.id);
    for (const id of g.byLevel[level.id]) {
      const n = g.nodes[id];
      if (n.blocked) continue;
      for (const b of blockers) {
        if (pointInAABB(n.x, n.z, b, -0.05)) {
          errors.push(`node ${id} (${level.id}) inside a wall`);
          break;
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    nodes: g.nodes.length,
    perLevel,
    stairLinks: g.stairLinks.length,
    unreachableRooms,
  };
}

export const NAV_STATS = () => {
  const g = navGraph();
  const edges = g.nodes.reduce((acc, n) => acc + n.neighbors.length, 0) / 2;
  return {
    nodes: g.nodes.length,
    edges: Math.round(edges),
    stairLinks: g.stairLinks.length,
    perLevel: {
      basement: g.byLevel.basement.length,
      ground: g.byLevel.ground.length,
      first: g.byLevel.first.length,
      roof: g.byLevel.roof.length,
      outdoor: g.byLevel.outdoor.length,
    },
  };
};

export { makeAABB, setGroundBlockers, setFallbackGroundWalls };
