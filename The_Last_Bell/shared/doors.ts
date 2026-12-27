/**
 * V0.5.2 — the single door registry.
 *
 * V0.5.1 shipped two door collections: `DOORS` (19 ground-floor doors, known to
 * the server) and `LEVEL_DOORS` (25 doors on the new floors, known only to the
 * physics layer and the client's interaction loop). The server never created a
 * `DoorState` for a level door, so the client silently skipped every interaction
 * on them while `shared/physics3.ts` still built a blocking leaf: an invisible
 * wall that looked like a door.
 *
 * Everything now goes through `ALL_DOORS`. Nothing else may iterate `DOORS` or
 * `LEVEL_DOORS` directly.
 */
import { DOORS, type DoorDef } from './map.js';
import { LEVEL_DOORS, LEVEL_BY_ID, LEVELS, type LevelDoorDef, type LevelId, type SectionId } from './levels.js';

export type DoorKind = 'wooden' | 'metal' | 'sliding' | 'double' | 'cupboard' | 'cubicle' | 'hatch' | 'gate';

/** Normalised door: identical shape for ground and upper-floor doors. */
export interface UnifiedDoor {
  id: string;
  x: number;
  z: number;
  /** Floor the door sits on. */
  level: LevelId;
  /** Feet-height elevation of the door's own floor (metres). */
  y: number;
  /** 'h' = leaf spans along x (in a wall running along x), 'v' = along z. */
  axis: 'h' | 'v';
  width: number;
  kind: DoorKind;
  /** Open on a fresh match. */
  initiallyOpen: boolean;
  /** Locked on a fresh match (needs a key, a section, or power). */
  initiallyLocked: boolean;
  /** Locked until this map section is active. */
  section: SectionId | null;
  /** Needs generator power to operate. */
  needsPower: boolean;
  /** The main gate — key + power. */
  isGate: boolean;
  /** Exterior/roof doors are only interactive when their level is in play. */
  interaction: 'always' | 'power' | 'section';
  /** Decorative open arch: always traversable, never a blocking leaf. */
  arch: boolean;
  /** Default interaction radius (metres). */
  radius: number;
}

/** Radius used when a door is operated by hand. */
export const DOOR_INTERACT_RANGE = 1.9;
/** How far above/below a door's own floor a player may stand and still use it. */
export const DOOR_VERTICAL_TOLERANCE = 1.25;

function normaliseGround(d: DoorDef): UnifiedDoor {
  const level: LevelId = 'ground';
  return {
    id: d.id,
    x: d.x,
    z: d.z,
    level,
    y: LEVEL_BY_ID[level].y,
    axis: d.axis,
    width: d.width,
    kind: d.isGate ? 'gate' : 'wooden',
    initiallyOpen: false,
    initiallyLocked: d.isGate === true,
    section: null,
    needsPower: d.isGate === true,
    isGate: d.isGate === true,
    interaction: d.isGate ? 'power' : 'always',
    radius: d.isGate ? 3.4 : DOOR_INTERACT_RANGE,
    arch: false,
  };
}

function normaliseLevel(d: LevelDoorDef): UnifiedDoor {
  // Wide, ungated openings are arches: they are permanently traversable, so the
  // V0.5.1 habit of hanging an invisible leaf in them cannot come back.
  const arch = d.width >= 2.4 && d.sectionGate === undefined && d.needsPower !== true;
  return {
    id: d.id,
    x: d.x,
    z: d.z,
    level: d.level,
    y: LEVEL_BY_ID[d.level].y,
    axis: d.axis,
    width: d.width,
    kind: (d.kind ?? 'wooden') as DoorKind,
    initiallyOpen: arch,
    // Section-gated doors start shut until their wing is unlocked; a door that
    // needs power starts unlocked but refuses to move until the generator runs.
    initiallyLocked: d.sectionGate !== undefined,
    section: d.sectionGate ?? null,
    needsPower: d.needsPower === true,
    isGate: d.gate === true,
    interaction: d.sectionGate ? 'section' : d.needsPower ? 'power' : 'always',
    radius: DOOR_INTERACT_RANGE,
    arch,
  };
}

/** Every door in the building, ground floor first, then each upper floor. */
export const ALL_DOORS: readonly UnifiedDoor[] = [
  ...DOORS.map(normaliseGround),
  ...LEVEL_DOORS.map(normaliseLevel),
];

export const DOOR_BY_ID: Record<string, UnifiedDoor> = Object.fromEntries(ALL_DOORS.map((d) => [d.id, d]));

export function getDoor(id: string): UnifiedDoor | undefined {
  return DOOR_BY_ID[id];
}

export function doorsOnLevel(level: LevelId): UnifiedDoor[] {
  return ALL_DOORS.filter((d) => d.level === level);
}

export function doorLevels(): LevelId[] {
  const seen = new Set<LevelId>();
  for (const d of ALL_DOORS) seen.add(d.level);
  return LEVELS.map((l) => l.id).filter((id) => seen.has(id));
}

/** Legacy shape (`DoorDef`) for code paths that only need x/z/axis/width. */
export function doorAABBOf(d: UnifiedDoor): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const half = d.width / 2;
  return d.axis === 'h'
    ? { minX: d.x - half, maxX: d.x + half, minZ: d.z - 0.12, maxZ: d.z + 0.12 }
    : { minX: d.x - 0.12, maxX: d.x + 0.12, minZ: d.z - half, maxZ: d.z + half };
}

/**
 * The one place that decides whether a player standing at (x, y, z) may operate
 * a door. Vertical position is checked first: a player on the ground floor must
 * never be able to open the door that is on the first floor directly above them.
 */
export function canOperateDoor(
  door: UnifiedDoor,
  player: { x: number; z: number; y: number },
  opts: { extraRadius?: number } = {},
): { ok: boolean; reason: '' | 'wrong-floor' | 'too-far' } {
  if (Math.abs(player.y - door.y) > DOOR_VERTICAL_TOLERANCE) return { ok: false, reason: 'wrong-floor' };
  const radius = door.radius + (opts.extraRadius ?? 0);
  if (Math.hypot(door.x - player.x, door.z - player.z) > radius) return { ok: false, reason: 'too-far' };
  return { ok: true, reason: '' };
}

/** Nearest operable door to a player, or null. Used by prompts and by the server. */
export function nearestDoor(
  player: { x: number; z: number; y: number },
  filter?: (d: UnifiedDoor) => boolean,
): UnifiedDoor | null {
  let best: UnifiedDoor | null = null;
  let bestD = Infinity;
  for (const d of ALL_DOORS) {
    if (filter && !filter(d)) continue;
    if (Math.abs(player.y - d.y) > DOOR_VERTICAL_TOLERANCE) continue;
    const dist = Math.hypot(d.x - player.x, d.z - player.z);
    if (dist < bestD && dist <= d.radius + 0.6) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

/** Registry sanity: unique ids, sane widths, in-bounds positions. */
export function validateDoorRegistry(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const d of ALL_DOORS) {
    if (seen.has(d.id)) problems.push(`duplicate door id ${d.id}`);
    seen.add(d.id);
    const maxW = d.isGate || d.arch ? 6 : 2.4;
    if (!(d.width >= 0.9 && d.width <= maxW)) problems.push(`${d.id}: width ${d.width}`);
    if (!Number.isFinite(d.x) || !Number.isFinite(d.z)) problems.push(`${d.id}: bad position`);
    if (!LEVEL_BY_ID[d.level]) problems.push(`${d.id}: unknown level ${d.level}`);
  }
  return problems;
}

export const DOOR_COUNTS = {
  ground: doorsOnLevel('ground').length,
  first: doorsOnLevel('first').length,
  basement: doorsOnLevel('basement').length,
  roof: doorsOnLevel('roof').length,
  outdoor: doorsOnLevel('outdoor').length,
  total: ALL_DOORS.length,
} as const;
