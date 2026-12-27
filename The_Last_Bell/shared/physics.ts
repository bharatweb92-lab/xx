/**
 * Lightweight 2D physics helpers shared by client prediction and the
 * authoritative server simulation. The world is top-down (x/z plane);
 * everything is an axis-aligned box (AABB).
 */

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function makeAABB(cx: number, cz: number, w: number, d: number): AABB {
  return { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
}

export function pointInAABB(x: number, z: number, b: AABB, pad = 0): boolean {
  return x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad;
}

/**
 * Push a circle (centre x/z, radius r) out of an AABB.
 * Returns the corrected position. Mutates nothing; returns a new object.
 */
export function collideCircleAABB(
  x: number,
  z: number,
  r: number,
  b: AABB,
): { x: number; z: number; hit: boolean } {
  const cx = Math.max(b.minX, Math.min(x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  const dx = x - cx;
  const dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return { x, z, hit: false };

  if (d2 > 1e-9) {
    // Centre is outside the box: push out along the closest-point normal.
    const d = Math.sqrt(d2);
    return { x: cx + (dx / d) * r, z: cz + (dz / d) * r, hit: true };
  }
  // Centre is inside the box: push out along the smallest penetration axis.
  const left = x - b.minX;
  const right = b.maxX - x;
  const top = z - b.minZ;
  const bottom = b.maxZ - z;
  const min = Math.min(left, right, top, bottom);
  if (min === left) return { x: b.minX - r, z, hit: true };
  if (min === right) return { x: b.maxX + r, z, hit: true };
  if (min === top) return { x, z: b.minZ - r, hit: true };
  return { x, z: b.maxZ + r, hit: true };
}

/**
 * Push a circle out of an AABB along the X axis only (used by the X pass
 * of axis-separated movement so sliding along walls never snags on the
 * 2D corner normal).
 */
function pushOutX(x: number, z: number, r: number, b: AABB, dirX: number): number {
  // Only collide when the circle's Z range overlaps the box.
  if (z + r <= b.minZ || z - r >= b.maxZ) return x;
  const minX = b.minX - r;
  const maxX = b.maxX + r;
  if (x <= minX || x >= maxX) return x;
  if (dirX > 0) return minX; // moving right into the box's left face
  if (dirX < 0) return maxX; // moving left into the box's right face
  // No direction: resolve to the nearest side.
  return x - minX < maxX - x ? minX : maxX;
}

/** Push a circle out of an AABB along the Z axis only. */
function pushOutZ(x: number, z: number, r: number, b: AABB, dirZ: number): number {
  if (x + r <= b.minX || x - r >= b.maxX) return z;
  const minZ = b.minZ - r;
  const maxZ = b.maxZ + r;
  if (z <= minZ || z >= maxZ) return z;
  if (dirZ > 0) return minZ;
  if (dirZ < 0) return maxZ;
  return z - minZ < maxZ - z ? minZ : maxZ;
}

/**
 * Move a circle through a list of AABBs with axis-separated sliding.
 * Each axis is resolved independently (pushing only along that axis) so
 * movement slides cleanly along wall faces and rounds corners without
 * snagging.
 */
export function moveCircle(
  x: number,
  z: number,
  dx: number,
  dz: number,
  r: number,
  colliders: readonly AABB[],
): { x: number; z: number } {
  // X axis first.
  let px = x + dx;
  for (const b of colliders) {
    px = pushOutX(px, z, r, b, dx);
  }
  // Then Z axis from the resolved X.
  let pz = z + dz;
  for (const b of colliders) {
    pz = pushOutZ(px, pz, r, b, dz);
  }
  return { x: px, z: pz };
}

/**
 * Line-of-sight test between two points against a list of AABBs.
 * Samples the segment; cheap and robust enough for ghost senses.
 */
export function hasLineOfSight(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  walls: readonly AABB[],
  step = 0.4,
): boolean {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  const steps = Math.max(1, Math.ceil(dist / step));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    for (const b of walls) {
      if (pointInAABB(x, z, b)) return false;
    }
  }
  return true;
}

/** Angle (radians) between two headings, in [0, PI]. */
export function angleBetween(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

/** Shortest signed angular difference from a to b, in (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Clamp a heading change to at most maxStep radians. */
export function turnToward(current: number, target: number, maxStep: number): number {
  const d = angleDelta(current, target);
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}
