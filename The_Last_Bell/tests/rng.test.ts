import { describe, it, expect } from 'vitest';
import { RNG, randomSeed } from '../shared/rng.js';

describe('RNG (seeded, deterministic)', () => {
  it('produces identical sequences for the same seed', () => {
    const a = new RNG(123456789);
    const b = new RNG(123456789);
    for (let i = 0; i < 100; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('produces different sequences for different seeds', () => {
    const a = new RNG(1);
    const b = new RNG(2);
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('next() stays in [0, 1)', () => {
    const rng = new RNG(42);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int(min, max) is inclusive and in range', () => {
    const rng = new RNG(7);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = rng.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      seen.add(v);
    }
    // All values in the inclusive range should appear.
    expect(seen.size).toBe(5);
  });

  it('range(min, max) stays within bounds', () => {
    const rng = new RNG(99);
    for (let i = 0; i < 1000; i++) {
      const v = rng.range(2.5, 9.5);
      expect(v).toBeGreaterThanOrEqual(2.5);
      expect(v).toBeLessThan(9.5);
    }
  });

  it('pick() always returns an element of the array', () => {
    const rng = new RNG(5);
    const arr = ['a', 'b', 'c', 'd'];
    for (let i = 0; i < 200; i++) {
      expect(arr).toContain(rng.pick(arr));
    }
  });

  it('shuffle() preserves elements and is deterministic per seed', () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    const s1 = new RNG(77).shuffle([...arr]);
    const s2 = new RNG(77).shuffle([...arr]);
    expect(s1).toEqual(s2);
    expect([...s1].sort((a, b) => a - b)).toEqual(arr);
  });

  it('randomSeed() yields varied unsigned 32-bit integers', () => {
    const seeds = new Set<number>();
    for (let i = 0; i < 50; i++) {
      const s = randomSeed();
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(0xffffffff);
      seeds.add(s);
    }
    expect(seeds.size).toBeGreaterThan(40);
  });
});
