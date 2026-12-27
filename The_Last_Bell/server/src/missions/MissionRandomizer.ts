/**
 * V0.5 — MISSION RANDOMIZER.
 *
 * All the "what will this night be" decisions in one deterministic place: which
 * missions, which rooms they use, which puzzle difficulty, which variants. Same
 * seed in, same match out — which is what makes the whole system testable and
 * what lets the server validate a plan before anyone sees it.
 */
import { RNG } from '../../../shared/rng.js';
import type { MissionDefinition, MissionPlanMode } from '../../../shared/missions/MissionTypes.js';
import { MISSION_COUNT_BOUNDS, MISSION_PLAN_RULES } from '../../../shared/missions/MissionTypes.js';

export interface RandomizerOptions {
  seed: number;
  mode: MissionPlanMode;
  customMajor?: number;
  customOptional?: number;
}

export class MissionRandomizer {
  readonly rng: RNG;
  readonly counts: { major: number; optional: number };

  constructor(opts: RandomizerOptions) {
    this.rng = new RNG(opts.seed >>> 0);
    const bounds = MISSION_COUNT_BOUNDS[opts.mode];
    const defaults = MISSION_PLAN_RULES[opts.mode];
    const clamp = (v: number, [lo, hi]: [number, number]) => Math.max(lo, Math.min(hi, Math.round(v)));
    this.counts = {
      major:
        opts.customMajor !== undefined
          ? clamp(opts.customMajor, bounds.major)
          : clamp(defaults.major + this.rng.int(-1, 1), bounds.major),
      optional:
        opts.customOptional !== undefined
          ? clamp(opts.customOptional, bounds.optional)
          : clamp(defaults.optional + this.rng.int(-1, 1), bounds.optional),
    };
  }

  /** Weighted pick without replacement; used for mission selection. */
  weightedPick<T>(items: readonly T[], weight: (item: T) => number): T | null {
    const total = items.reduce((sum, i) => sum + Math.max(0, weight(i)), 0);
    if (total <= 0 || items.length === 0) return null;
    let roll = this.rng.next() * total;
    for (const item of items) {
      roll -= Math.max(0, weight(item));
      if (roll <= 0) return item;
    }
    return items[items.length - 1] ?? null;
  }

  /** Secret variant parameters for a mission definition. */
  variantFor(def: MissionDefinition): { symbols: number; clues: number; comboLength: number; variant: number } {
    const r = def.random ?? {};
    return {
      symbols: r.symbols ?? this.rng.int(3, 5),
      clues: r.clues ?? this.rng.int(2, 4),
      comboLength: r.comboLength ?? this.rng.int(3, 4),
      variant: this.rng.int(0, Math.max(0, (r.variants ?? 1) - 1)),
    };
  }

  /** Pick N rooms from a pool, preferring distinct rooms. */
  pickRooms(pool: readonly string[], n: number): string[] {
    const unique = [...new Set(pool)];
    if (unique.length === 0) return [];
    const out: string[] = [];
    const shuffled = this.rng.shuffle([...unique]);
    for (let i = 0; i < n; i++) {
      const room = shuffled[i % shuffled.length];
      if (room) out.push(room);
    }
    return out;
  }

  /** Seed salt for one step's puzzle so two missions never share a board. */
  puzzleSeed(base: number, uid: string, stepId: string): number {
    let hash = base >>> 0;
    for (const ch of `${uid}:${stepId}`) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
    return hash ^ this.rng.int(0, 0xffffffff);
  }

  /** The Last Bell is a rare appearance, not a guarantee. */
  finaleAllowed(): boolean {
    return this.rng.next() < 0.18;
  }
}
