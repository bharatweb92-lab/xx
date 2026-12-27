/**
 * V0.4 — FEAR (server-controlled, per player).
 *
 * Fear is a 0–100 number that rises from isolation, darkness, hunts and
 * supernatural activity, and falls from company, light, progress and surviving a
 * hunt. It drives presentation only: the client changes how the world *looks and
 * sounds*, never what the player is allowed to do. Nothing here can kill anyone.
 */
import { FEAR_EVENTS, fearStage, fearEffects, type FearStage } from '../../../shared/horror.js';

export type FearEventKey =
  | 'ghostVisible'
  | 'hunted'
  | 'manifestation'
  | 'hallucinationMinor'
  | 'hallucinationMajor'
  | 'teammateDowned'
  | 'doorSlam'
  | 'objectiveDone'
  | 'escapedHunt'
  | 'revived';

export interface FearPlayerState {
  id: string;
  fear: number;
  /** Timers used for the gradual effects. */
  darknessTime: number;
  isolationTime: number;
  huntedTime: number;
  safeTime: number;
}

export interface FearTickContext {
  dt: number;
  ghostVisible: boolean;
  ghostDistance: number;
  huntOnMe: boolean;
  lit: boolean;
  isolated: boolean;
  nearTeammate: boolean;
  safeWindow: boolean;
  /** Multiplier from the difficulty preset. */
  fearMul: number;
  /** 0..1 reduced-horror setting. */
  intensityMul: number;
}

export class FearSystem {
  private states = new Map<string, FearPlayerState>();

  reset(ids: readonly string[] = []): void {
    this.states.clear();
    for (const id of ids) this.ensure(id);
  }

  ensure(id: string): FearPlayerState {
    let s = this.states.get(id);
    if (!s) {
      s = { id, fear: 8, darknessTime: 0, isolationTime: 0, huntedTime: 0, safeTime: 0 };
      this.states.set(id, s);
    }
    return s;
  }

  remove(id: string): void {
    this.states.delete(id);
  }

  fear(id: string): number {
    return this.states.get(id)?.fear ?? 0;
  }

  stage(id: string): FearStage {
    return fearStage(this.fear(id));
  }

  effects(id: string): ReturnType<typeof fearEffects> {
    return fearEffects(this.fear(id));
  }

  avgFear(ids?: readonly string[]): number {
    const list = ids ? ids.map((id) => this.states.get(id)?.fear ?? 0) : [...this.states.values()].map((s) => s.fear);
    if (list.length === 0) return 0;
    return list.reduce((a, b) => a + b, 0) / list.length;
  }

  /** Apply a discrete gameplay event to one player. */
  applyEvent(id: string, ev: FearEventKey, opts: { fearMul?: number; intensityMul?: number } = {}): number {
    const s = this.ensure(id);
    const mul = (opts.fearMul ?? 1) * (opts.intensityMul ?? 1);
    const table: Record<FearEventKey, number> = {
      ghostVisible: FEAR_EVENTS.ghostVisible,
      hunted: FEAR_EVENTS.hunted,
      manifestation: FEAR_EVENTS.manifestation,
      hallucinationMinor: FEAR_EVENTS.hallucinationMinor,
      hallucinationMajor: FEAR_EVENTS.hallucinationMajor,
      teammateDowned: FEAR_EVENTS.teammateDowned,
      doorSlam: FEAR_EVENTS.doorSlam,
      objectiveDone: FEAR_EVENTS.objectiveDone,
      escapedHunt: FEAR_EVENTS.escapedHunt,
      revived: FEAR_EVENTS.revived,
    };
    s.fear = clamp(s.fear + table[ev] * mul, 0, 100);
    return s.fear;
  }

  /** Continuous part: call once per player per tick (rate-limited internally). */
  update(ctx: FearTickContext & { id: string }): number {
    const s = this.ensure(ctx.id);
    const dt = ctx.dt;
    const mul = ctx.fearMul * (0.6 + ctx.intensityMul * 0.4);
    let delta = 0;

    if (ctx.ghostVisible) delta += FEAR_EVENTS.ghostVisible * 0.25 * dt;
    if (ctx.ghostDistance < 18) delta += FEAR_EVENTS.ghostNearby * (1 - ctx.ghostDistance / 18) * dt;
    if (ctx.huntOnMe) {
      s.huntedTime += dt;
      delta += FEAR_EVENTS.chaseTick * dt;
    } else {
      s.huntedTime = Math.max(0, s.huntedTime - dt);
    }
    if (!ctx.lit) {
      s.darknessTime += dt;
      delta += FEAR_EVENTS.darkness * dt;
    } else {
      s.darknessTime = Math.max(0, s.darknessTime - dt * 2);
      delta += FEAR_EVENTS.litRoom * dt;
    }
    if (ctx.isolated) {
      s.isolationTime += dt;
      // Isolation only becomes frightening after a while — not instantly.
      if (s.isolationTime > 12) delta += FEAR_EVENTS.isolation * dt;
    } else {
      s.isolationTime = Math.max(0, s.isolationTime - dt * 3);
    }
    if (ctx.nearTeammate) delta += FEAR_EVENTS.nearTeammate * dt;
    if (ctx.safeWindow) {
      s.safeTime += dt;
      delta += FEAR_EVENTS.safePeriod * dt;
    } else {
      s.safeTime = 0;
    }

    s.fear = clamp(s.fear + delta * mul, 0, 100);
    return s.fear;
  }

  /** Everything the client and the debug panel need. */
  snapshot(ids?: readonly string[]): { id: string; fear: number; stage: FearStage }[] {
    const list = ids ? ids.map((id) => this.ensure(id)) : [...this.states.values()];
    return list.map((s) => ({ id: s.id, fear: Math.round(s.fear), stage: fearStage(s.fear) }));
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
