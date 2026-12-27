/**
 * V0.5 — MISSION DEPENDENCIES + selection eligibility.
 *
 * Keeps the generated plan legal: prerequisites satisfied, incompatible pairs
 * separated, zones reachable in this play area, survivor counts in range, and no
 * more than two MAJOR missions from one category when a varied set exists.
 */
import { isRoomActive, type ActivePlayArea } from '../levels.js';
import { CATEGORY_LABELS, MAX_MAJOR_PER_CATEGORY, type MissionCategory, type MissionDefinition, type MissionId } from './MissionTypes.js';

export interface EligibilityContext {
  players: number;
  mode: 'classic' | 'hunt';
  area: ActivePlayArea;
  /** Room ids the play area actually contains. */
  activeRoomIds: ReadonlySet<string>;
  /** Level tokens that are active ('level:first' …). */
  activeLevels: ReadonlySet<string>;
  /** Mission ids already used in the previous match (history variety). */
  recent?: readonly MissionId[];
}

/** `level:first` style tokens and plain room ids are both accepted. */
export function zoneReachable(zone: string, ctx: EligibilityContext): boolean {
  if (zone.startsWith('level:')) return ctx.activeLevels.has(zone);
  if (zone === 'any') return true;
  return ctx.activeRoomIds.has(zone);
}

export function prerequisitesMet(def: MissionDefinition, completed: ReadonlySet<MissionId>): boolean {
  return def.prerequisites.every((id) => completed.has(id));
}

export function incompatible(a: MissionDefinition, b: MissionDefinition): boolean {
  return (a.excludes ?? []).includes(b.id) || (b.excludes ?? []).includes(a.id);
}

/** Can this mission be part of a plan at all in this match? */
export function isEligible(def: MissionDefinition, ctx: EligibilityContext): boolean {
  if (ctx.players < def.minSurvivors) return false;
  if (def.maxSurvivors > 0 && ctx.players > def.maxSurvivors) return false;
  if (def.ghostCompat === 'huntOnly' && ctx.mode !== 'hunt') return false;
  if (def.ghostCompat === 'classicOnly' && ctx.mode !== 'classic') return false;
  if (!def.requiredZones.every((z) => zoneReachable(z, ctx))) return false;
  return true;
}

/** Count majors per category in a candidate set. */
export function categoryCounts(defs: readonly MissionDefinition[]): Record<MissionCategory, number> {
  const out = { electrical: 0, investigation: 0, cooperative: 0, exploration: 0, supernatural: 0 } as Record<MissionCategory, number>;
  for (const def of defs) out[def.category]++;
  return out;
}

/** Would adding `def` break the category balance or an exclusion? */
export function fitsPlan(
  def: MissionDefinition,
  chosen: readonly MissionDefinition[],
  opts: { major: boolean; enforceCategory: boolean },
): boolean {
  if (chosen.some((c) => c.id === def.id)) return false;
  if (chosen.some((c) => incompatible(c, def))) return false;
  if (!opts.enforceCategory) return true;
  const majors = chosen.filter((c) => c.major);
  if (opts.major && majors.filter((c) => c.category === def.category).length >= MAX_MAJOR_PER_CATEGORY) return false;
  return true;
}

/** Category label for the HUD ("Electrical & Power"). */
export function categoryLabel(category: MissionCategory): string {
  return CATEGORY_LABELS[category];
}

/** Prerequisite chain depth, used to sort missions in the journal. */
export function dependencyDepth(def: MissionDefinition, all: readonly MissionDefinition[], seen = new Set<string>()): number {
  if (seen.has(def.id) || def.prerequisites.length === 0) return 0;
  seen.add(def.id);
  let depth = 0;
  for (const id of def.prerequisites) {
    const dep = all.find((m) => m.id === id);
    if (dep) depth = Math.max(depth, 1 + dependencyDepth(dep, all, seen));
  }
  return depth;
}

/** Rooms a mission wants, resolved against the play area (used for hints). */
export function wantedRooms(def: MissionDefinition, area: ActivePlayArea): string[] {
  const out: string[] = [];
  for (const step of def.steps) {
    for (const zone of step.zonePool ?? []) {
      if (zone.startsWith('level:')) continue;
      if (isRoomActive(area, zone)) out.push(zone);
    }
  }
  return [...new Set(out)];
}
