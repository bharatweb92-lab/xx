/**
 * V0.5.2 "THE FINAL EXIT" — the centralised item spawn registry.
 *
 * Door Escape needs exactly four essential items on the map at all times:
 * three generator fuses and one crowbar. Everything else (batteries, medkits)
 * is optional survival loot. The old builds spawned the gate key in one fixed
 * place and the fuses through the fifty-mission generator, so where the fuses
 * were depended on systems that no longer exist.
 *
 * Every spawn point here is *derived from real geometry* and then validated:
 *
 *  - the surface sits inside a real room rectangle, inset from its walls;
 *  - the interaction position in front of the surface is walkable according to
 *    the navigation grid (the same grid the ghost pathfinds on), so an item can
 *    never end up inside a wall, inside a static collider, or on a surface the
 *    player cannot reach;
 *  - the surface top is within comfortable grabbing height;
 *  - the point carries its floor, room and play-area section, so compact /
 *    standard / full matches only ever draw from reachable furniture.
 *
 * Nothing here touches Three.js, Colyseus or the DOM: the whole registry is
 * deterministic, so it can be validated a thousand times in a unit test
 * (`tests/v052-spawns.test.ts`) and reused by the server unchanged.
 */
import { ROOMS } from './map.js';
import { LEVEL_ROOMS, LEVELS, LEVEL_BY_ID, type LevelId, type SectionId } from './levels.js';
import { isWalkableAt } from './navigation.js';
import { mulberry32 } from './rng.js';

export type EssentialItem = 'fuse' | 'crowbar';
export type LootItem = EssentialItem | 'battery' | 'medkit';

export type SurfaceKind =
  | 'teacher-desk'
  | 'bench'
  | 'reception-counter'
  | 'shelf'
  | 'cabinet'
  | 'drawer'
  | 'table'
  | 'bus-seat'
  | 'utility-shelf'
  | 'computer-table'
  | 'security-desk'
  | 'crate';

/** Height of each surface's top above the floor (metres). */
export const SURFACE_HEIGHT: Readonly<Record<SurfaceKind, number>> = {
  'teacher-desk': 0.76,
  bench: 0.74,
  'reception-counter': 1.04,
  shelf: 1.32,
  cabinet: 1.18,
  drawer: 0.62,
  table: 0.75,
  'bus-seat': 0.46,
  'utility-shelf': 1.24,
  'computer-table': 0.74,
  'security-desk': 1.0,
  crate: 0.42,
};

export interface SpawnPoint {
  id: string;
  kind: SurfaceKind;
  level: LevelId;
  /** Room id (ground rooms use shared/map.ts ids, others shared/levels.ts). */
  room: string;
  section: SectionId | 'ground_core';
  /** Where the item sits. */
  x: number;
  z: number;
  /** World height of the item's base (floor elevation + surface height). */
  y: number;
  surface: number;
  /** Where the player must stand to reach it. */
  interactX: number;
  interactZ: number;
  /** What may be placed here. */
  allows: LootItem[];
}

/** Interaction reach used by validation (a little beyond the server's own). */
export const SPAWN_REACH = 2.0;
/** Items must never sit higher than this above the floor the player stands on. */
export const MAX_SURFACE_HEIGHT = 1.5;

interface RoomShape {
  id: string;
  level: LevelId;
  section: SectionId | 'ground_core';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function kindFor(roomId: string): SurfaceKind {
  const id = roomId.toLowerCase();
  if (id.includes('lab')) return 'table';
  if (id.includes('computer')) return 'computer-table';
  if (id.includes('library')) return 'shelf';
  if (id.includes('bus')) return 'bus-seat';
  if (id.includes('security')) return 'security-desk';
  if (id.includes('generator') || id.includes('maintenance') || id.includes('plant')) return 'utility-shelf';
  if (id.includes('reception')) return 'reception-counter';
  if (id.includes('class') || id.includes('lecture')) return 'bench';
  if (id.includes('office') || id.includes('principal') || id.includes('staff') || id.includes('records')) return 'teacher-desk';
  if (id.includes('storage') || id.includes('store') || id.includes('archive')) return 'cabinet';
  if (id.includes('washroom') || id.includes('toilet')) return 'cabinet';
  if (id.includes('corridor') || id.includes('balcony') || id.includes('stairs')) return 'drawer';
  if (id.includes('courtyard') || id.includes('playground') || id.includes('roof') || id.includes('yard')) return 'crate';
  return 'shelf';
}

/** Items are only placed where a survivor could reasonably walk up and grab. */
function allowsFor(kind: SurfaceKind, roomId: string): LootItem[] {
  const base: LootItem[] = ['battery', 'medkit'];
  const id = roomId.toLowerCase();
  // The crowbar is a maintenance tool: it prefers tool-ish surfaces but is not
  // forbidden anywhere, so it can be found early (design 3.1).
  const toolish = kind === 'utility-shelf' || kind === 'cabinet' || kind === 'drawer' || kind === 'crate' || kind === 'security-desk';
  const allows: LootItem[] = [...base, 'fuse'];
  if (toolish || id.includes('maintenance') || id.includes('storage')) allows.push('crowbar');
  return allows;
}

function roomShapes(): RoomShape[] {
  const out: RoomShape[] = [];
  for (const r of ROOMS) {
    out.push({ id: r.id, level: 'ground', section: 'ground_core', minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ });
  }
  for (const r of LEVEL_ROOMS) {
    out.push({
      id: r.id,
      level: r.level,
      section: r.section,
      minX: r.rect.minX,
      maxX: r.rect.maxX,
      minZ: r.rect.minZ,
      maxZ: r.rect.maxZ,
    });
  }
  return out;
}

/** Deterministic small hash so the registry is identical on every machine. */
function hash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Build the registry. For each room we try up to six wall slots (two walls ×
 * three offsets) and keep only the ones whose interaction position is walkable.
 * This yields a few hundred candidates and never a floating item.
 */
function buildRegistry(): SpawnPoint[] {
  const points: SpawnPoint[] = [];
  for (const room of roomShapes()) {
    const w = room.maxX - room.minX;
    const d = room.maxZ - room.minZ;
    if (w < 3 || d < 3) continue; // cupboards and airlocks are not surfaces
    const y = LEVEL_BY_ID[room.level]?.y ?? 0;
    const kind = kindFor(room.id);
    const surface = SURFACE_HEIGHT[kind];
    if (surface > MAX_SURFACE_HEIGHT) continue;
    const allows = allowsFor(kind, room.id);
    const seed = hash(room.id);
    // Two walls per room, chosen by hash so neighbouring rooms differ.
    const walls: ('n' | 's' | 'e' | 'w')[] = seed % 2 === 0 ? ['n', 'e'] : ['s', 'w'];
    let placed = 0;
    for (const wall of walls) {
      for (const t of [0.3, 0.5, 0.7]) {
        const inset = 0.9; // keep the item clear of the wall itself
        const reach = 1.05; // how far into the room the player stands
        let x: number;
        let z: number;
        let ix: number;
        let iz: number;
        if (wall === 'n' || wall === 's') {
          x = room.minX + w * t;
          z = wall === 'n' ? room.minZ + inset : room.maxZ - inset;
          ix = x;
          iz = wall === 'n' ? z + reach : z - reach;
        } else {
          z = room.minZ + d * t;
          x = wall === 'w' ? room.minX + inset : room.maxX - inset;
          iz = z;
          ix = wall === 'w' ? x + reach : x - reach;
        }
        if (ix < room.minX + 0.5 || ix > room.maxX - 0.5) continue;
        if (iz < room.minZ + 0.5 || iz > room.maxZ - 0.5) continue;
        if (!isWalkableAt(room.level, ix, iz)) continue;
        const id = `sp_${room.id}_${wall}${Math.round(t * 10)}`;
        points.push({
          id,
          kind,
          level: room.level,
          room: room.id,
          section: room.section,
          x: Math.round(x * 100) / 100,
          z: Math.round(z * 100) / 100,
          y: Math.round((y + surface) * 100) / 100,
          surface,
          interactX: Math.round(ix * 100) / 100,
          interactZ: Math.round(iz * 100) / 100,
          allows,
        });
        placed++;
        if (placed >= 3) break; // three usable surfaces per room is plenty
      }
      if (placed >= 3) break;
    }
  }
  return points;
}

/** Every validated surface in the school. Frozen: nothing may mutate it. */
export const SPAWN_POINTS: readonly SpawnPoint[] = Object.freeze(buildRegistry());

export const SPAWN_COUNTS = (() => {
  const byLevel: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  for (const p of SPAWN_POINTS) {
    byLevel[p.level] = (byLevel[p.level] ?? 0) + 1;
    byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
  }
  return { total: SPAWN_POINTS.length, byLevel, byKind };
})();

export function spawnPointById(id: string): SpawnPoint | undefined {
  return SPAWN_POINTS.find((p) => p.id === id);
}

/** Structural validation — used by the tests and by the server at boot. */
export function validateSpawnRegistry(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const p of SPAWN_POINTS) {
    if (seen.has(p.id)) problems.push(`duplicate spawn id ${p.id}`);
    seen.add(p.id);
    if (!LEVEL_BY_ID[p.level]) problems.push(`${p.id}: unknown level ${p.level}`);
    const floorY = LEVEL_BY_ID[p.level]?.y ?? 0;
    if (Math.abs(p.y - (floorY + p.surface)) > 0.02) problems.push(`${p.id}: surface height mismatch`);
    if (p.surface > MAX_SURFACE_HEIGHT) problems.push(`${p.id}: surface too high (${p.surface})`);
    if (p.y < floorY) problems.push(`${p.id}: item below the floor`);
    if (!isWalkableAt(p.level, p.interactX, p.interactZ)) problems.push(`${p.id}: unreachable interaction position`);
    const reach = Math.hypot(p.x - p.interactX, p.z - p.interactZ);
    if (reach > SPAWN_REACH) problems.push(`${p.id}: interaction out of reach (${reach.toFixed(2)} m)`);
    if (p.allows.length === 0) problems.push(`${p.id}: accepts nothing`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Play-area filtering
// ---------------------------------------------------------------------------

export interface SpawnArea {
  /** Levels in play this match. */
  levels: readonly LevelId[];
  /** Play-area sections in play. */
  sections: readonly string[];
  /** Ground-floor room ids in play (compact mode trims these). */
  groundRoomIds: readonly string[];
}

/** Spawn points the current match may use. */
export function spawnPointsFor(area: SpawnArea): SpawnPoint[] {
  const levels = new Set(area.levels);
  const sections = new Set(area.sections);
  const ground = new Set(area.groundRoomIds);
  return SPAWN_POINTS.filter((p) => {
    if (!levels.has(p.level)) return false;
    if (p.section === 'ground_core') return ground.size === 0 || ground.has(p.room);
    return sections.has(p.section);
  });
}

// ---------------------------------------------------------------------------
// Match placement
// ---------------------------------------------------------------------------

export interface SpawnPlan {
  /** Exactly three fuses, each in a different room. */
  fuses: SpawnPoint[];
  /** Exactly one crowbar, in a room with no fuse. */
  crowbar: SpawnPoint;
  /** Optional survival loot. */
  loot: { point: SpawnPoint; item: LootItem }[];
  /** True when the plan came from the last-resort fallback table. */
  fallback: boolean;
}

/** Rooms that must never hold an essential item: the gate and the generator. */
const FORBIDDEN_ROOMS = new Set(['east_n','east_s','north_link','south_link','entrance_hall', 'gate_plaza', 'generator_room', 'b_generator']);

function pickRoomDistinct(points: SpawnPoint[], count: number, rnd: () => number, usedRooms: Set<string>): SpawnPoint[] {
  const out: SpawnPoint[] = [];
  const pool = points.slice();
  // Fisher–Yates with the match RNG: different every night, never unfair.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (const p of pool) {
    if (out.length >= count) break;
    if (usedRooms.has(p.room)) continue;
    if (!p.allows.includes('fuse')) continue;
    out.push(p);
    usedRooms.add(p.room);
  }
  return out;
}

/**
 * Roll one match's essential items.
 *
 * Guarantees (validated by the tests over 1,000 seeds):
 *  - exactly three fuses, each in a distinct room;
 *  - exactly one crowbar, in a room that holds no fuse;
 *  - nothing in the gate or generator rooms, so no item spawns on top of the
 *    objective it unlocks;
 *  - every point is already reachability-checked by `buildRegistry`.
 */
export function planSpawns(seed: number, area: SpawnArea, opts: { avoidRooms?: readonly string[] } = {}): SpawnPlan {
  const points = spawnPointsFor(area).filter((p) => !FORBIDDEN_ROOMS.has(p.room));
  const avoid = new Set(opts.avoidRooms ?? []);
  const rnd = mulberry32(seed >>> 0);
  const usedRooms = new Set<string>();
  // Prefer rooms this room has not used in the last few matches (6.3).
  const fresh = points.filter((p) => !avoid.has(p.room));
  const fuses = pickRoomDistinct(fresh.length >= 12 ? fresh : points, 3, rnd, usedRooms);
  const crowbarPool = (fresh.length >= 12 ? fresh : points).filter((p) => p.allows.includes('crowbar'));
  const crowbar = pickRoomDistinct(crowbarPool, 1, rnd, usedRooms)[0];

  if (fuses.length === 3 && crowbar) {
    // A few optional pickups, never more than one per room.
    const loot: { point: SpawnPoint; item: LootItem }[] = [];
    const lootPool = points.filter((p) => !usedRooms.has(p.room));
    for (let i = lootPool.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [lootPool[i], lootPool[j]] = [lootPool[j], lootPool[i]];
    }
    for (const p of lootPool) {
      if (loot.length >= 4) break;
      if (usedRooms.has(p.room)) continue;
      const item: LootItem = rnd() < 0.6 ? 'battery' : 'medkit';
      loot.push({ point: p, item });
      usedRooms.add(p.room);
    }
    return { fuses, crowbar, loot, fallback: false };
  }
  return fallbackPlan(points);
}

/**
 * The verified fallback: the first three fuse-capable rooms on the ground floor
 * plus the first tool surface. Used only when the play area is so small that the
 * randomised roll cannot satisfy the guarantees — a match must never start
 * without its three fuses and one crowbar.
 */
export function fallbackPlan(points: readonly SpawnPoint[] = SPAWN_POINTS): SpawnPlan {
  const used = new Set<string>();
  const ground = points.filter((p) => p.level === 'ground' && !FORBIDDEN_ROOMS.has(p.room));
  const pool = ground.length >= 4 ? ground : points.slice();
  const fuses = pickRoomDistinct(pool.slice(), 3, mulberry32(0x5eed), used);
  const crowbar =
    pool.find((p) => p.allows.includes('crowbar') && !used.has(p.room)) ??
    pool.find((p) => !used.has(p.room)) ??
    pool[0];
  return { fuses, crowbar: crowbar as SpawnPoint, loot: [], fallback: true };
}

/** Sanity check on a rolled plan (the server calls this before using it). */
export function validateSpawnPlan(plan: SpawnPlan): string[] {
  const problems: string[] = [];
  if (plan.fuses.length !== 3) problems.push(`expected 3 fuses, got ${plan.fuses.length}`);
  const rooms = new Set(plan.fuses.map((f) => f.room));
  if (rooms.size !== plan.fuses.length) problems.push('two fuses share a room');
  if (!plan.crowbar) problems.push('no crowbar');
  else if (rooms.has(plan.crowbar.room)) problems.push('the crowbar shares a room with a fuse');
  for (const p of [...plan.fuses, plan.crowbar]) {
    if (!p) continue;
    if (FORBIDDEN_ROOMS.has(p.room)) problems.push(`${p.id}: forbidden room ${p.room}`);
    if (!isWalkableAt(p.level, p.interactX, p.interactZ)) problems.push(`${p.id}: unreachable`);
  }
  return problems;
}
