/**
 * V0.5 — MISSION RECOVERY.
 *
 * Nothing in a generated plan may dead-end a match. This module owns the three
 * recovery paths the definitions declare:
 *   · retry       — the world state is untouched, so walking back resumes it;
 *   · alternate   — a stalled step (no sensor activity, no manifestation) is
 *                   accepted after a documented wait;
 *   · autoProgress — an interrupted step keeps credit and resumes on return.
 * It also decides when an interruption becomes a failure and when a failure
 * becomes recoverable again.
 */
import { MISSION_BY_ID } from '../../../shared/missions/MissionDefinitions.js';
import type { MissionInstance } from '../../../shared/missions/MissionTypes.js';

export const INTERRUPT_GRACE = 20;
export const RECOVER_DELAY = 8;

export interface RecoveryDecision {
  to: 'inProgress' | 'recoverable' | 'failed' | 'active';
  reason: string;
  note?: string;
  stepId?: string;
}

export class MissionRecovery {
  /**
   * Should this mission change state because of time?
   * Called every tick for live missions.
   */
  evaluateTime(inst: MissionInstance, now: number, anyInteractorPresent: boolean): RecoveryDecision | null {
    const def = MISSION_BY_ID[inst.defId];
    if (!def) return null;

    // Timeout-based failure (untimed missions never fail on time).
    if (def.failure.timeout && def.failure.timeout > 0 && inst.startedAt > 0) {
      if (now - inst.startedAt > def.failure.timeout && inst.status !== 'failed') {
        return { to: 'failed', reason: 'timeout' };
      }
    }

    // An interrupted mission resumes as soon as somebody comes back to it.
    if (inst.status === 'interrupted') {
      if (anyInteractorPresent) {
        return { to: 'inProgress', reason: 'resumed', note: 'Somebody is working on it again.' };
      }
      if (now - inst.statusAt > INTERRUPT_GRACE * 3) {
        return { to: 'recoverable', reason: 'abandoned', note: def.recovery.description };
      }
      return null;
    }

    // A failure is recoverable after the declared delay.
    if (inst.status === 'failed') {
      if (now - inst.statusAt >= Math.max(RECOVER_DELAY, def.recovery.seconds)) {
        return { to: 'recoverable', reason: 'recovery-window', note: def.recovery.description };
      }
      return null;
    }

    if (inst.status === 'recoverable' && anyInteractorPresent) {
      return { to: 'inProgress', reason: 'retry', note: 'Back to work.' };
    }

    return null;
  }

  /**
   * Alternate recovery: a step that cannot progress in this match (a sensor that
   * never trips, a ghost that never manifests) is credited after the declared
   * wait, with an honest note in the journal.
   */
  alternateCredit(inst: MissionInstance, now: number, stalledFor: number): { stepId: string; note: string } | null {
    const def = MISSION_BY_ID[inst.defId];
    if (!def || (def.recovery.kind !== 'alternate' && def.recovery.kind !== 'autoProgress')) return null;
    const wait = Math.max(30, def.recovery.seconds);
    for (const [stepId, rt] of Object.entries(inst.steps)) {
      if (rt.done) continue;
      if (now - Math.max(rt.updatedAt, inst.startedAt) < wait) continue;
      void stalledFor;
      return {
        stepId,
        note: `${def.recovery.description} (accepted after ${Math.round(wait)}s of no change)`,
      };
    }
    return null;
  }

  /** All-downed failure rule. */
  allDowned(inst: MissionInstance, aliveCount: number): RecoveryDecision | null {
    const def = MISSION_BY_ID[inst.defId];
    if (!def?.failure.onAllDowned) return null;
    if (aliveCount > 0) return null;
    if (inst.status !== 'inProgress' && inst.status !== 'active') return null;
    return { to: 'failed', reason: 'team-downed' };
  }
}
