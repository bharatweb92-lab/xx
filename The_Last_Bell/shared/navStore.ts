/**
 * Shared registry for ground-floor geometry handed to the navigation graph.
 *
 * `shared/map.ts` and `shared/navigation.ts` import each other, which creates
 * an ES module cycle: map.ts registers its walls while navigation.ts is still
 * being evaluated, so a module-scope binding there would be in its temporal
 * dead zone. This tiny module has no imports of its own, so both sides can
 * depend on it safely.
 */
import type { AABB } from './physics.js';

interface NavStore {
  groundWalls: AABB[];
  fallbackWalls: AABB[];
}

function store(): NavStore {
  const g = globalThis as unknown as { __tlbNavStore?: NavStore };
  if (!g.__tlbNavStore) g.__tlbNavStore = { groundWalls: [], fallbackWalls: [] };
  return g.__tlbNavStore;
}

export function setGroundBlockers(list: readonly AABB[]): void {
  store().groundWalls = [...list];
}

export function setFallbackGroundWalls(list: readonly AABB[]): void {
  store().fallbackWalls = [...list];
  if (store().groundWalls.length === 0) store().groundWalls = [...list];
}

export function groundWalls(): AABB[] {
  return store().groundWalls;
}

export function ensureGroundWalls(): void {
  if (store().groundWalls.length === 0) store().groundWalls = [...store().fallbackWalls];
}
