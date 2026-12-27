/**
 * THE LAST BELL — V0.3 height-aware collision.
 *
 * V0.1/V0.2 treated the world as one flat floor: a circle moving in XZ against
 * 2D boxes. V0.3 has five levels, so collision now has a vertical extent and a
 * floor-aware step model:
 *
 *  - a collider is a 3D box (walls carry their level's height);
 *  - a body only collides with boxes its own vertical span overlaps, which is
 *    what stops a ghost on the first floor from attacking through the ceiling;
 *  - line of sight is a real 3D segment test (floors block it, open stairwells
 *    do not);
 *  - stepping up is limited to STEP_LIMIT so stairs work and walls do not.
 */
import { AABB } from './physics.js';
import {
  EYE_HEIGHT,
  STEP_LIMIT,
  LEVEL_BY_ID,
  LEVEL_WALLS,
  LEVEL_DOORS,
  LEVEL_ROOMS,
  STAIRS,
  stairHeightAt,
  stairProgress,
  surfaceAt,
  isWalkableLevel,
  levelAtHeight,
  type LevelId,
  type SurfaceHit,
} from './levels.js';
import { DOORS, ROOMS, STATIC_COLLIDERS, doorAABB, WALL_HEIGHT } from './map.js';

export interface Box3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export type Box2 = AABB;

export interface BodyState {
  x: number;
  y: number;
  z: number;
  level: LevelId;
}

/** V0.5.1 — smaller body so a 1.2 m doorway is comfortably passable. */
export const BODY_RADIUS = 0.30;
export const BODY_HEIGHT = 1.75;

export function makeBox3(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): Box3 {
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

export function box2To3(b: AABB, minY: number, maxY: number): Box3 {
  return { minX: b.minX, maxX: b.maxX, minY, maxY, minZ: b.minZ, maxZ: b.maxZ };
}

export function boxToAABB(b: Box3): AABB {
  return { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
}

/** Default door leaf thickness for the height-aware collider. */
export function doorLeaves(open: Record<string, boolean> = {}, active?: ReadonlySet<LevelId>): Box3[] {
  const out: Box3[] = [];
  for (const d of DOORS) {
    if (open[d.id] || (active && !active.has('ground'))) continue;
    const y = LEVEL_BY_ID.ground.y;
    out.push(box2To3(doorAABB(d), y, y + 2.2));
  }
  for (const d of LEVEL_DOORS) {
    if (open[d.id] || (active && !active.has(d.level))) continue;
    const y = LEVEL_BY_ID[d.level].y;
    out.push(box2To3(doorAABB(d as never), y, y + 2.2));
  }
  return out;
}

/**
 * The full static collider set for the levels that are actually in play.
 * `levels` comes from the room's resolved play area.
 */
export function buildColliders3(levels: readonly LevelId[], open: Record<string, boolean> = {}): Box3[] {
  const out: Box3[] = [];
  const active = new Set(levels);

  if (active.has('ground')) {
    // V0.5.1 — these used to start at y = -4, so every ground-floor wall also
    // blocked the basement directly below it (invisible barriers in the tunnels
    // and the generator room). Ground geometry now lives on the ground floor only.
    const groundY = LEVEL_BY_ID.ground.y;
    const groundTop = groundY + (LEVEL_BY_ID.ground.height ?? WALL_HEIGHT);
    for (const c of STATIC_COLLIDERS) out.push(box2To3(c, groundY, groundTop + 0.1));
    for (const r of ROOMS) {
      // Room shells are not colliders; the wall list already covers them.
      void r;
    }
  }
  for (const w of LEVEL_WALLS) {
    if (!active.has(w.level)) continue;
    const y = LEVEL_BY_ID[w.level].y;
    const h = LEVEL_BY_ID[w.level].height ?? 3.5;
    out.push(makeBox3(w.minX, w.maxX, y, y + h, w.minZ, w.maxZ));
  }
  // Ceiling slabs: keep bodies inside their own level (stairs are the only
  // openings, and their footprint is excluded).
  for (const level of levels) {
    const def = LEVEL_BY_ID[level];
    const b = def.bounds;
    // Four thin slabs around the stair holes would be needed for full
    // fidelity; instead we rely on `resolveSurface` (below) which never lets a
    // body end up between floors.
    void b;
  }
  out.push(...doorLeaves(open,active));
  return out;
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

function overlapsY(box: Box3, feet: number, head: number): boolean {
  return box.minY < head - 0.05 && box.maxY > feet + 0.05;
}

/** Push a circle out of a 3D box, in XZ only. */
function resolveCircleBox(
  x: number,
  z: number,
  radius: number,
  box: Box3,
  feet: number,
  head: number,
): { x: number; z: number } | null {
  if (!overlapsY(box, feet, head)) return null;
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  let dx = x - closestX;
  let dz = z - closestZ;
  let dist = Math.hypot(dx, dz);
  if (dist >= radius) return null;
  if (dist === 0) {
    // A closing leaf can surround a player's centre. Resolve to the nearest edge.
    const edge = Math.min(x-box.minX,box.maxX-x,z-box.minZ,box.maxZ-z);
    if (edge===x-box.minX) return {x:box.minX-radius,z};
    if (edge===box.maxX-x) return {x:box.maxX+radius,z};
    if (edge===z-box.minZ) return {x,z:box.minZ-radius};
    return {x,z:box.maxZ+radius};
  }
  const push = radius - dist;
  return { x: x + (dx / dist) * push, z: z + (dz / dist) * push };
}

/** Walkable surfaces the body may stand on, evaluated at (x,z). */
export function groundAreas(): { level: LevelId; rect: { minX: number; maxX: number; minZ: number; maxZ: number } }[] {
  return ROOMS.map((r) => ({
    level: 'ground' as LevelId,
    rect: { minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ },
  }));
}

// Floor footprints are static. surfaceAt filters inactive levels.
const footprints = [...LEVEL_ROOMS.map(r=>({level:r.level,rect:r.rect})), ...groundAreas()];
export function resolveSurface(
  x: number,
  z: number,
  currentY: number,
  levels: readonly LevelId[],
  allowStep = STEP_LIMIT,
): SurfaceHit | null {
  // The ground floor's rooms live in shared/map.ts, so the area list has to
  // include them explicitly — otherwise the ground level has no floor at all.
  return surfaceAt(x, z, currentY, { levels, areas:footprints, stepLimit: allowStep });
}

export interface MoveResult3 {
  x: number;
  y: number;
  z: number;
  level: LevelId;
  blockedX: boolean;
  blockedZ: boolean;
  fell: boolean;
}

/**
 * Move a body horizontally and drop it onto the nearest valid surface.
 * This is the single movement primitive the server uses for every player.
 */
export function moveBody3(
  body: BodyState,
  dx: number,
  dz: number,
  colliders: readonly Box3[],
  levels: readonly LevelId[],
  radius = BODY_RADIUS,
): MoveResult3 {
  // Small sweeps keep low frame rates and large deltas from skipping thin walls.
  const steps = Math.ceil(Math.max(Math.abs(dx),Math.abs(dz))/Math.max(.12,radius*.86));
  if (steps>1 && Number.isFinite(steps)) {
    let next = body, blockedX=false,blockedZ=false,fell=false;
    for (let i=0;i<Math.min(steps,96);i++) {
      const hit=moveBody3(next,dx/steps,dz/steps,colliders,levels,radius);
      blockedX ||= hit.blockedX; blockedZ ||= hit.blockedZ; fell ||= hit.fell;
      next=hit;
    }
    return {...next,blockedX,blockedZ,fell};
  }
  let x = body.x;
  let z = body.z;
  const feet = body.y;
  const head = body.y + BODY_HEIGHT;

  // Axis-separated sweep keeps corridor sliding predictable.
  let nx = x + dx;
  for (const box of colliders) {
    const r = resolveCircleBox(nx, z, radius, box, feet, head);
    if (r) {
      nx = r.x;
      z = r.z;
    }
  }
  let blockedX = Math.abs(nx - (x + dx)) > 1e-6;
  let nz = z + dz;
  for (const box of colliders) {
    const r = resolveCircleBox(nx, nz, radius, box, feet, head);
    if (r) {
      nx = r.x;
      nz = r.z;
    }
  }
  let blockedZ = Math.abs(nz - (z + dz)) > 1e-6;

  // Re-resolve horizontally (a diagonal move can re-enter a box).
  for (const box of colliders) {
    const r = resolveCircleBox(nx, nz, radius, box, feet, head);
    if (r) {
      nx = r.x;
      nz = r.z;
    }
  }

  const surface = resolveSurface(nx, nz, body.y, levels);
  if (!surface) {
    // No floor here (stairwell void, balcony edge): do not move — no falling
    // through geometry, no walking on air.
    return { x: body.x, y: body.y, z: body.z, level: body.level, blockedX: true, blockedZ: true, fell: false };
  }
  const dy = surface.y - body.y;
  if (dy > STEP_LIMIT) {
    return { x: body.x, y: body.y, z: body.z, level: body.level, blockedX, blockedZ, fell: false };
  }
  return {
    x: nx,
    y: surface.y,
    z: nz,
    level: surface.level,
    blockedX,
    blockedZ,
    fell: dy < -STEP_LIMIT * 2,
  };
}

/** Eye position for a body (camera height, 1.62 m). */
export function eyeOf(body: BodyState): { x: number; y: number; z: number } {
  return { x: body.x, y: body.y + EYE_HEIGHT, z: body.z };
}

// ---------------------------------------------------------------------------
// Line of sight
// ---------------------------------------------------------------------------

function segmentHitsBox(ax: number, ay: number, az: number, bx: number, by: number, bz: number, box: Box3): boolean {
  let tmin = 0;
  let tmax = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const clip = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
    const t1 = (lo - p) / d;
    const t2 = (hi - p) / d;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
    return tmin <= tmax;
  };
  if (!clip(ax, dx, box.minX, box.maxX)) return false;
  if (!clip(ay, dy, box.minY, box.maxY)) return false;
  if (!clip(az, dz, box.minZ, box.maxZ)) return false;
  return tmin <= tmax;
}

/** True when nothing solid sits between two points in 3D. */
export function hasLineOfSight3(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  colliders: readonly Box3[],
): boolean {
  for (const box of colliders) {
    if (segmentHitsBox(from.x, from.y, from.z, to.x, to.y, to.z, box)) return false;
  }
  return true;
}

/**
 * Sound occlusion factor 0..1 for a straight path: a wall between the source
 * and the listener costs 55 % of the loudness, and a different floor costs
 * another big slice. Used by the audio system on both sides.
 */
export function occlusionFactor(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  colliders: readonly Box3[],
  fromLevel: LevelId,
  toLevel: LevelId,
): number {
  let walls = 0;
  for (const box of colliders) {
    if (segmentHitsBox(from.x, from.y, from.z, to.x, to.y, to.z, box)) walls++;
    if (walls >= 3) break;
  }
  let factor = Math.pow(0.55, walls);
  if (fromLevel !== toLevel) {
    // A floor slab between listener and source: muffled but audible.
    factor *= 0.45;
  }
  const distance = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  factor *= 1 / (1 + distance / 18);
  return Math.max(0, Math.min(1, factor));
}

// ---------------------------------------------------------------------------
// Floors and stairs
// ---------------------------------------------------------------------------

/** Which level is a body standing on, and how far is the nearest other floor? */
export function floorInfo(x: number, z: number, y: number, levels: readonly LevelId[]) {
  const hit = resolveSurface(x,z,y,levels);
  const level = hit?.level ?? levelAtHeight(y);
  const onStair = !!hit?.stairId;
  return {
    level,
    y: hit?.y ?? LEVEL_BY_ID[level].y,
    onStair,
    stairId: hit?.stairId,
  };
}

/** Height of a staircase at a point, or null when the point is not on it. */
export function stairHeight(x: number, z: number): number | null {
  for (const s of STAIRS) {
    const h = stairHeightAt(s, x, z);
    if (h !== null) return h;
  }
  return null;
}

export function isOnStair(x: number, z: number): boolean {
  return stairHeight(x, z) !== null;
}

/** Convenience for the tests: is the point a legal standing position? */
export function canStandAt(level: LevelId, x: number, z: number): boolean {
  if (level === 'ground') {
    for (const r of ROOMS) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return true;
    }
    return STAIRS.some((s) => (s.from === 'ground' || s.to === 'ground') && x >= s.rect.minX && x <= s.rect.maxX && z >= s.rect.minZ && z <= s.rect.maxZ);
  }
  if (!isWalkableLevel(level, x, z)) {
    return STAIRS.some(
      (s) => (s.from === level || s.to === level) && x >= s.rect.minX && x <= s.rect.maxX && z >= s.rect.minZ && z <= s.rect.maxZ,
    );
  }
  return true;
}

export { LEVEL_ROOMS };
