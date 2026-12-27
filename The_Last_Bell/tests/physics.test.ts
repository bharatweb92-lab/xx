import { describe, it, expect } from 'vitest';
import {
  makeAABB,
  pointInAABB,
  collideCircleAABB,
  moveCircle,
  hasLineOfSight,
  angleBetween,
  angleDelta,
  turnToward,
} from '../shared/physics.js';
import { PLAYER } from '../shared/constants.js';

describe('AABB helpers', () => {
  it('makeAABB centres a box correctly', () => {
    const b = makeAABB(5, 5, 2, 4);
    expect(b.minX).toBe(4);
    expect(b.maxX).toBe(6);
    expect(b.minZ).toBe(3);
    expect(b.maxZ).toBe(7);
  });

  it('pointInAABB detects containment with padding', () => {
    const b = makeAABB(0, 0, 2, 2);
    expect(pointInAABB(0, 0, b)).toBe(true);
    expect(pointInAABB(1.5, 0, b)).toBe(false);
    expect(pointInAABB(1.5, 0, b, 0.6)).toBe(true);
  });
});

describe('circle vs AABB collision', () => {
  const wall = makeAABB(0, 0, 4, 1); // wall spanning x∈[-2,2], z∈[-0.5,0.5]

  it('a circle far away is untouched', () => {
    const r = collideCircleAABB(10, 10, 0.35, wall);
    expect(r.hit).toBe(false);
    expect(r.x).toBe(10);
    expect(r.z).toBe(10);
  });

  it('a circle overlapping the box is pushed out along the normal', () => {
    const r = collideCircleAABB(0, 0.7, 0.35, wall);
    expect(r.hit).toBe(true);
    expect(r.z).toBeGreaterThanOrEqual(0.5 + 0.35 - 1e-9);
  });

  it('a circle whose centre is inside the box is pushed out the nearest side', () => {
    const r = collideCircleAABB(0, 0.1, 0.35, wall);
    expect(r.hit).toBe(true);
    // Pushed out through the smallest-penetration face (+z here).
    expect(r.z).toBeGreaterThan(0.5);
  });
});

describe('movement with sliding collision', () => {
  const wall = makeAABB(0, 0, 4, 1);
  const colliders = [wall];

  it('a player cannot walk through a wall', () => {
    let x = 0;
    let z = 3;
    // Walk straight at the wall for 3 seconds at walk speed.
    for (let i = 0; i < 60; i++) {
      const res = moveCircle(x, z, 0, -PLAYER.WALK_SPEED * 0.05, PLAYER.RADIUS, colliders);
      x = res.x;
      z = res.z;
    }
    // Stopped on the near side; never crossed to z < -0.5.
    expect(z).toBeGreaterThanOrEqual(0.5 + PLAYER.RADIUS - 1e-6);
  });

  it('movement slides along a wall face when pushed diagonally into it', () => {
    // Long wall face (like a corridor wall): sliding along it must work.
    const longWall = makeAABB(0, 0, 120, 1); // x in [-60, 60]
    let x = -8;
    let z = 1.4;
    for (let i = 0; i < 250; i++) {
      const res = moveCircle(x, z, 0.08, -0.05, PLAYER.RADIUS, [longWall]);
      x = res.x;
      z = res.z;
    }
    // Z is clamped against the wall face…
    expect(z).toBeGreaterThanOrEqual(0.5 + PLAYER.RADIUS - 1e-6);
    expect(z).toBeLessThanOrEqual(0.5 + PLAYER.RADIUS + 0.06);
    // …while X keeps sliding along the face the whole time.
    expect(x).toBeGreaterThan(8);
  });

  it('free movement is unimpeded', () => {
    const res = moveCircle(5, 5, 1, 1, 0.35, colliders);
    expect(res.x).toBeCloseTo(6, 6);
    expect(res.z).toBeCloseTo(6, 6);
  });
});

describe('line of sight', () => {
  const wall = makeAABB(0, 0, 4, 1);

  it('unobstructed LOS returns true', () => {
    expect(hasLineOfSight(-3, 3, 3, 3, [wall])).toBe(true);
  });

  it('a wall between the points blocks LOS', () => {
    expect(hasLineOfSight(0, 3, 0, -3, [wall])).toBe(false);
  });

  it('a wall to the side does not block LOS', () => {
    expect(hasLineOfSight(-1, 3, -1, -3, [wall])).toBe(false); // x=-1 crosses the wall
    expect(hasLineOfSight(-3, 3, -3, -3, [wall])).toBe(true); // x=-3 passes beside it
  });
});

describe('angle helpers', () => {
  it('angleBetween is symmetric and bounded', () => {
    expect(angleBetween(0, Math.PI)).toBeCloseTo(Math.PI, 6);
    expect(angleBetween(0.5, 0.5)).toBeCloseTo(0, 6);
    expect(angleBetween(0, Math.PI * 2)).toBeCloseTo(0, 5);
  });

  it('angleDelta takes the short way around', () => {
    expect(angleDelta(0.1, -0.1)).toBeCloseTo(-0.2, 6);
    // From -3.04 to +3.04 the short way is -0.2 (decreasing angle wraps).
    expect(angleDelta(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2, 6);
    // And the mirror image.
    expect(angleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 6);
  });

  it('turnToward clamps the turn rate', () => {
    expect(turnToward(0, 1, 0.2)).toBeCloseTo(0.2, 6);
    expect(turnToward(0, 0.1, 0.2)).toBeCloseTo(0.1, 6);
    expect(turnToward(0, -1, 0.2)).toBeCloseTo(-0.2, 6);
  });
});
