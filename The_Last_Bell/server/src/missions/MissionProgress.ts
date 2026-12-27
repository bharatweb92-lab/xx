/**
 * V0.5 — MISSION PROGRESS.
 *
 * The tick. For every live mission it evaluates each step against the real world
 * and reports what changed. It never decides lifecycle or rewards itself — the
 * manager does that — so the evaluation stays pure and testable.
 */
import { MISSION_BY_ID } from '../../../shared/missions/MissionDefinitions.js';
import {
  evaluateStep,
  missionComplete,
  missionProgress,
  nextStep,
  requiredSteps,
} from '../../../shared/missions/MissionConditions.js';
import { LIVE_STATUSES, type MissionDefinition, type MissionInstance, type MissionWorldView, type StepRuntime } from '../../../shared/missions/MissionTypes.js';
import type { MissionPlan } from './MissionGenerator.js';

export interface ProgressEvent {
  type: 'step' | 'mission' | 'discovered';
  uid: string;
  defId: string;
  stepId?: string;
  by?: string;
}

export class MissionProgress {
  constructor(private plan: MissionPlan) {}

  /** Rooms a mission cares about (for discovery). */
  roomsOf(inst: MissionInstance): Set<string> {
    const rooms = new Set<string>();
    for (const binding of Object.values(inst.binding.steps)) {
      for (const id of binding.roomIds) rooms.add(id);
      for (const point of binding.points) rooms.add(point.roomId);
    }
    return rooms;
  }

  /**
   * Advance every live mission by `dt`. Returns the events the manager must act
   * on (step completed, mission completed, mission discovered).
   */
  tick(view: MissionWorldView, dt: number): ProgressEvent[] {
    const events: ProgressEvent[] = [];
    for (const inst of this.plan.missions) {
      const def = MISSION_BY_ID[inst.defId];
      if (!def) continue;

      // Discovery: walking into a room the mission uses reveals it.
      if (inst.status === 'available') {
        const rooms = this.roomsOf(inst);
        const who = view.players.find((p) => p.alive && rooms.has(p.room));
        if (who) {
          events.push({ type: 'discovered', uid: inst.uid, defId: inst.defId, by: who.id });
        }
      }

      if (!LIVE_STATUSES.includes(inst.status) && inst.status !== 'discovered') continue;

      const live = inst.status !== 'available' && inst.status !== 'discovered';
      for (const stepId of requiredSteps(def)) {
        const step = def.steps.find((s) => s.id === stepId);
        const binding = inst.binding.steps[stepId];
        if (!step || !binding) continue;
        const rt = inst.steps[stepId] ?? freshRuntime(stepId);
        inst.steps[stepId] = rt;
        if (rt.done) continue;
        // Steps only tick while the mission is genuinely being worked on.
        const evalResult = evaluateStep(step, binding, rt, view, live ? dt : 0);
        const wasDone = rt.done;
        rt.progress = evalResult.progress;
        rt.count = evalResult.count;
        rt.heldBy = evalResult.heldBy;
        rt.contributors = evalResult.contributors;
        if (evalResult.pointProgress) rt.pointProgress = evalResult.pointProgress;
        rt.updatedAt = view.time;
        if (evalResult.done && !wasDone) {
          rt.done = true;
          rt.progress = 1;
          events.push({
            type: 'step',
            uid: inst.uid,
            defId: inst.defId,
            stepId,
            by: evalResult.contributors[evalResult.contributors.length - 1],
          });
        }
      }

      if (live && missionComplete(def, inst)) {
        events.push({ type: 'mission', uid: inst.uid, defId: inst.defId, by: inst.discoveredBy });
      }
      inst.progress = missionProgress(def, inst);
      const next = nextStep(def, inst);
      inst.activeSteps = next ? [next.id] : [];
    }
    return events;
  }

  /** Is this player standing at the interaction point of a mission step? */
  stepPointFor(inst: MissionInstance, stepId: string): { x: number; z: number; level: string } | null {
    const binding = inst.binding.steps[stepId];
    const point = binding?.points[0];
    return point ? { x: point.x, z: point.z, level: point.level } : null;
  }

  def(inst: MissionInstance): MissionDefinition | null {
    return MISSION_BY_ID[inst.defId] ?? null;
  }
}

export function freshRuntime(stepId: string): StepRuntime {
  return { stepId, done: false, progress: 0, heldBy: '', count: 0, contributors: [], updatedAt: 0 };
}
