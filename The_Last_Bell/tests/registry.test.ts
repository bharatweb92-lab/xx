import { describe, it, expect, beforeEach } from 'vitest';
import {
  generateCode,
  registerCode,
  roomIdForCode,
  unregisterRoom,
  isValidCodeFormat,
  checkRateLimit,
  resetRegistryForTests,
} from '../server/src/networking/RoomRegistry.js';
import { RNG } from '../shared/rng.js';

describe('room code registry', () => {
  beforeEach(() => resetRegistryForTests());

  it('generates 6-digit numeric codes', () => {
    const code = generateCode(new RNG(1));
    expect(code).toMatch(/^\d{6}$/);
  });

  it('never collides with an active code', () => {
    // Pre-register every code a deterministic RNG would produce first.
    const rng = new RNG(42);
    const first = generateCode(rng);
    registerCode(first, 'room-a');
    const second = generateCode(rng);
    expect(second).not.toBe(first);
  });

  it('register + resolve round-trips', () => {
    registerCode('123456', 'room-xyz');
    expect(roomIdForCode('123456')).toBe('room-xyz');
  });

  it('codes are removed when rooms are disposed', () => {
    registerCode('654321', 'room-1');
    unregisterRoom('room-1');
    expect(roomIdForCode('654321')).toBeUndefined();
  });

  it('validates code format strictly', () => {
    expect(isValidCodeFormat('123456')).toBe(true);
    expect(isValidCodeFormat('12345')).toBe(false);
    expect(isValidCodeFormat('1234567')).toBe(false);
    expect(isValidCodeFormat('12345a')).toBe(false);
    expect(isValidCodeFormat('')).toBe(false);
    expect(isValidCodeFormat(undefined)).toBe(false);
    expect(isValidCodeFormat(123456)).toBe(false);
    expect(isValidCodeFormat('<script>')).toBe(false);
  });

  it('rate-limits repeated attempts from one IP', () => {
    const ip = '203.0.113.9';
    let allowed = 0;
    for (let i = 0; i < 100; i++) {
      if (checkRateLimit(ip)) allowed++;
    }
    // The limiter must allow a burst but eventually block.
    expect(allowed).toBeGreaterThan(0);
    expect(allowed).toBeLessThan(100);
    // A different IP is unaffected.
    expect(checkRateLimit('198.51.100.7')).toBe(true);
  });
});
