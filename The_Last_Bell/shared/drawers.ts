/**
 * V0.5.3 "FEEL THE FEAR" — physically opening drawers.
 *
 * A drawer is real furniture, not a search window: it slides out of the desk,
 * whatever is inside comes out with it, and you cannot take anything while it is
 * shut. The registry is derived from the desks, tables and cabinets the school is
 * already built from (`shared/map.ts` furniture + `shared/levels.ts` searchables),
 * so every drawer is somewhere a model actually exists.
 *
 * State is a plain object (`pull` 0..1) that the server owns and the client
 * animates, which keeps the two in step and lets the whole thing be unit-tested.
 */
import { FURNITURE_DEFS, WALL_AABBS } from './map.js';
import { LEVEL_SEARCHABLES, LEVEL_BY_ID, type LevelId } from './levels.js';
import { isWalkableAt } from './navigation.js';
import {hasLineOfSight} from './physics.js';
import type { LootItem } from './spawns.js';

export interface DrawerDef {
  id: string;
  level: LevelId;
  room: string;
  /** The face of the drawer (where the handle is). */
  x: number;
  z: number;
  /** Feet height of the drawer front's centre. */
  y: number;
  /** Which way the drawer slides out. */
  facing: 'n' | 's' | 'e' | 'w';
  /** How far it slides when fully open (metres). */
  travel: number;
  /** Room id used for hints. */
  label: string;
}

/** How far a desk drawer slides; enough to see and reach inside. */
export const DRAWER_TRAVEL = 0.45;
/** A drawer must be at least this far out before its contents can be taken. */
export const DRAWER_REACH_AT = 0.55;
/** Seconds for a full pull */
export const DRAWER_OPEN_SECONDS = 0.55;

export interface DrawerState {
  /** 0 = shut, 1 = fully out. */
  pull: number;
  /** What is inside ('' = nothing). */
  loot: LootItem | '';
  /** Has the loot been taken? */
  taken: boolean;
  /** Who last pulled it (diagnostics / animation only). */
  by: string;
}

export function defaultDrawerState(loot: LootItem | '' = ''): DrawerState {
  return { pull: 0, loot, taken: false, by: '' };
}

/** Ground-floor desk-like furniture gets a drawer; the wall cupboards do not. */
const DRAWER_KINDS = new Set(['desk', 'teacher_table', 'reception_desk', 'principal_desk', 'table', 'cabinet']);

function facingFromRot(rot: number | undefined): 'n' | 's' | 'e' | 'w' {
  const r = rot ?? 0;
  // Normalise to a quarter turn; the front faces the room, away from the wall.
  const q = ((Math.round(r / (Math.PI / 2)) % 4) + 4) % 4;
  return q === 0 ? 's' : q === 1 ? 'e' : q === 2 ? 'n' : 'w';
}

function offsetFor(facing: 'n' | 's' | 'e' | 'w', d: number): { dx: number; dz: number } {
  switch (facing) {
    case 'n':
      return { dx: 0, dz: -d };
    case 's':
      return { dx: 0, dz: d };
    case 'e':
      return { dx: d, dz: 0 };
    case 'w':
      return { dx: -d, dz: 0 };
  }
}

/** The first side of a piece of furniture a survivor can actually stand on. */
function bestFacing(x: number, z: number, level: LevelId, preferred: 'n' | 's' | 'e' | 'w'): 'n' | 's' | 'e' | 'w' {
  const order: ('n' | 's' | 'e' | 'w')[] = [preferred];
  for (const f of ['n', 's', 'e', 'w'] as const) if (f !== preferred) order.push(f);
  for (const f of order) {
    // The face adds up to 40 cm beyond the furniture centre. Never put the
    // interaction point on the far side of a wall.
    if(level==="ground"){
      const a=offsetFor(f,1.35);
      if(!hasLineOfSight(x,z,x+a.dx,z+a.dz,WALL_AABBS,.1))continue;
    }
    const p = offsetFor(f, 0.95);
    if (isWalkableAt(level, x + p.dx, z + p.dz)) return f;
  }
  return preferred;
}

function build(): DrawerDef[] {
  const out: DrawerDef[] = [];
  for (const f of FURNITURE_DEFS) {
    if (!DRAWER_KINDS.has(f.kind)) continue;
    const facing = bestFacing(f.x, f.z, 'ground', facingFromRot(f.rot));
    // The drawer face sits on the room side of the furniture's footprint.
    const half = Math.min(0.4, (facing === 'n' || facing === 's' ? f.d / 2 : f.w / 2) || 0.3);
    const p = offsetFor(facing, half);
    out.push({
      id: `dr_${f.room}_${out.length}`,
      level: 'ground',
      room: f.room,
      x: Math.round((f.x + p.dx) * 100) / 100,
      z: Math.round((f.z + p.dz) * 100) / 100,
      y: 0.62,
      facing,
      travel: DRAWER_TRAVEL,
      label: f.room,
    });
  }
  for (const s of LEVEL_SEARCHABLES) {
    if (s.kind !== 'drawer' && s.kind !== 'desk' && s.kind !== 'cabinet') continue;
    const facing = bestFacing(s.x, s.z, s.level, 's');
    const p = offsetFor(facing, 0.32);
    out.push({
      id: `dr_${s.id}`,
      level: s.level,
      room: s.room,
      x: Math.round((s.x + p.dx) * 100) / 100,
      z: Math.round((s.z + p.dz) * 100) / 100,
      y: (LEVEL_BY_ID[s.level]?.y ?? 0) + 0.62,
      facing,
      travel: DRAWER_TRAVEL,
      label: s.room,
    });
  }
  return out;
}

/** Every drawer in the school. Frozen: nothing mutates the registry. */
export const DRAWERS: readonly DrawerDef[] = Object.freeze(build());

export const DRAWER_COUNTS = (() => {
  const byRoom: Record<string, number> = {};
  for (const d of DRAWERS) byRoom[d.room] = (byRoom[d.room] ?? 0) + 1;
  return { total: DRAWERS.length, byRoom };
})();

export function drawerById(id: string): DrawerDef | undefined {
  return DRAWERS.find((d) => d.id === id);
}

/** Where the player stands to use a drawer. */
export function drawerStandPoint(d: DrawerDef): { x: number; z: number } {
  const p = offsetFor(d.facing, 0.95);
  return { x: d.x + p.dx, z: d.z + p.dz };
}

/** Registry sanity: ids unique, every drawer reachable, every drawer inside a level. */
export function validateDrawerRegistry(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const d of DRAWERS) {
    if (seen.has(d.id)) problems.push(`duplicate drawer id ${d.id}`);
    seen.add(d.id);
    if (!LEVEL_BY_ID[d.level]) problems.push(`${d.id}: unknown level ${d.level}`);
    const stand = drawerStandPoint(d);
    if (!isWalkableAt(d.level, stand.x, stand.z)) problems.push(`${d.id}: nowhere to stand`);
    if (!(d.travel > 0.2 && d.travel <= 0.6)) problems.push(`${d.id}: bad travel ${d.travel}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The state machine
// ---------------------------------------------------------------------------

/** Slide a drawer out or in. `dt` in seconds. */
export function pullDrawer(s: DrawerState, dt: number, direction: 1 | -1, by = ''): DrawerState {
  const delta = (dt / DRAWER_OPEN_SECONDS) * direction;
  const pull = Math.max(0, Math.min(1, s.pull + delta));
  return { ...s, pull, by: by || s.by };
}

/** Can this drawer's contents be picked up right now? */
export function canTakeFromDrawer(s: DrawerState): boolean {
  return !s.taken && s.loot !== '' && s.pull >= DRAWER_REACH_AT;
}

/** Take the loot — returns the new state and what was taken ('' = nothing). */
export function takeFromDrawer(s: DrawerState): { state: DrawerState; took: LootItem | '' } {
  if (!canTakeFromDrawer(s)) return { state: s, took: '' };
  return { state: { ...s, taken: true }, took: s.loot };
}

/** What a player sees when they look into the drawer. */
export function visibleContents(s: DrawerState): LootItem | '' {
  if (s.pull < 0.15) return '';
  return s.taken ? '' : s.loot;
}

/** World position of whatever is inside, so the item can ride out with the drawer. */
export function contentsPosition(d: DrawerDef, s: DrawerState): { x: number; y: number; z: number } {
  const p = offsetFor(d.facing, d.travel * s.pull * 0.85);
  return { x: d.x + p.dx, y: d.y + 0.02, z: d.z + p.dz };
}

/** Fresh drawers for a new match (every drawer shut, contents re-rolled by caller). */
export function resetDrawers(current: Record<string, DrawerState>): Record<string, DrawerState> {
  const next: Record<string, DrawerState> = {};
  for (const d of DRAWERS) {
    const loot = current[d.id]?.loot ?? '';
    next[d.id] = defaultDrawerState(loot);
  }
  return next;
}
