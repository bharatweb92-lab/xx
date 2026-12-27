/**
 * Registry mapping human-friendly 6-digit room codes to Colyseus roomIds.
 * Single-process (Render free tier) so a module-level map is sufficient.
 * Codes are generated on the server, checked for collisions, and removed
 * when a room is disposed.
 */
import { RNG } from '../../../shared/rng.js';

const codeToRoom = new Map<string, string>();
const roomToCode = new Map<string, string>();

/** Generate a unique 6-digit code that is not used by any active room. */
export function generateCode(rng: RNG = new RNG((Math.random() * 0xffffffff) >>> 0)): string {
  for (let tries = 0; tries < 1000; tries++) {
    const code = String(rng.int(100000, 999999));
    if (!codeToRoom.has(code)) return code;
  }
  // Extremely unlikely fallback.
  let code = String(Math.floor(100000 + Math.random() * 900000));
  while (codeToRoom.has(code)) {
    code = String(Math.floor(100000 + Math.random() * 900000));
  }
  return code;
}

export function registerCode(code: string, roomId: string): void {
  codeToRoom.set(code, roomId);
  roomToCode.set(roomId, code);
}

export function roomIdForCode(code: string): string | undefined {
  return codeToRoom.get(code);
}

export function codeForRoom(roomId: string): string | undefined {
  return roomToCode.get(roomId);
}

export function unregisterRoom(roomId: string): void {
  const code = roomToCode.get(roomId);
  if (code) codeToRoom.delete(code);
  roomToCode.delete(roomId);
}

export function isValidCodeFormat(code: unknown): code is string {
  return typeof code === 'string' && /^\d{6}$/.test(code);
}

// ---------------------------------------------------------------------------
// Simple per-IP rate limiting for room-code lookups / creation.
// ---------------------------------------------------------------------------

const attempts = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 12;

/** Returns true if the IP is allowed (and records the attempt). */
export function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const list = (attempts.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_ATTEMPTS) {
    attempts.set(ip, list);
    return false;
  }
  list.push(now);
  attempts.set(ip, list);
  return true;
}

/** Test helper: clear all codes and rate-limit buckets. */
export function resetRegistryForTests(): void {
  codeToRoom.clear();
  roomToCode.clear();
  attempts.clear();
}
