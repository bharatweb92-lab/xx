/**
 * V0.5.3 "FEEL THE FEAR" — the six-stage horror curve.
 *
 * The night gets worse as the escape advances, but the escape can be worked in any
 * order (the chain can come off before the power is on), so the stage is computed
 * from *what is actually done*, never from how long the match has run or from an
 * assumed sequence.
 */
import type { ProgressionState } from './progression.js';
import { generatorRunning } from './progression.js';

export type TensionStage = 1 | 2 | 3 | 4 | 5 | 6;

export interface TensionView {
  stage: TensionStage;
  /** 0..1 intensity the ghost director and the ambience scale by. */
  intensity: number;
  name: 'ARRIVAL' | 'SEARCHING' | 'REPAIR' | 'POWER' | 'CHAIN' | 'ESCAPE';
  /** Which facts produced this stage (for the debug overlay and the tests). */
  because: string[];
}

/**
 * Order-independent stage:
 *   6 — the gate is open or opening (final escape)
 *   5 — the chain is off but the gate is not open
 *   4 — the school has power
 *   3 — the generator is running, or is being repaired
 *   2 — any fuse has been found/installed
 *   1 — nothing yet
 */
export function tensionStage(s: ProgressionState): TensionView {
  const because: string[] = [];
  if (s.gateOpen || s.gateOpening) {
    because.push(s.gateOpen ? 'gate open' : 'gate opening');
    return { stage: 6, intensity: 1, name: 'ESCAPE', because };
  }
  if (s.chainRemoved) {
    because.push('chain removed');
    return { stage: 5, intensity: 0.85, name: 'CHAIN', because };
  }
  if (s.mainPowerRestored) {
    because.push('power restored');
    return { stage: 4, intensity: 0.7, name: 'POWER', because };
  }
  if (generatorRunning(s)) {
    because.push('generator running');
    return { stage: 3, intensity: 0.6, name: 'REPAIR', because };
  }
  if (
    s.generatorPhase === 'REPAIRING' ||
    s.generatorPhase === 'READY_TO_REPAIR' ||
    s.generatorPhase === 'REPAIRED' ||
    s.generatorPhase === 'STARTING'
  ) {
    because.push(s.generatorPhase === 'REPAIRED' ? 'generator repaired' : 'generator repair underway');
    return { stage: 3, intensity: 0.55, name: 'REPAIR', because };
  }
  if (s.fusesInstalled > 0 || s.fusesHeld > 0) {
    because.push(`${s.fusesInstalled + s.fusesHeld} fuse(s) found`);
    return { stage: 2, intensity: 0.4, name: 'SEARCHING', because };
  }
  return { stage: 1, intensity: 0.2, name: 'ARRIVAL', because };
}

/** How much more the ghost is allowed to react at this stage (1 = baseline). */
export function stageAggression(view: TensionView): number {
  // Deliberately modest: difficulty is intelligence and pressure, not speed.
  return 0.85 + view.intensity * 0.45;
}

/** Seconds between ambient paranormal events at this stage. */
export function stageEventInterval(view: TensionView, base = 32): number {
  return Math.max(9, base * (1.25 - view.intensity * 0.6));
}

/**
 * The hint ladder from design 6.3: nothing for five minutes, a vague clue, an
 * area hint, then a room hint. Returns '' when there is nothing to say.
 */
export function hintFor(elapsedSeconds: number, missing: { fuse: boolean; crowbar: boolean; area?: string; room?: string }): string {
  const wants = missing.fuse || missing.crowbar;
  if (!wants) return '';
  if (elapsedSeconds >= 720 && missing.room) return missing.room;
  if (elapsedSeconds >= 480) return missing.area ? `Check ${missing.area}.` : 'Check the other floors.';
  if (elapsedSeconds >= 300) return missing.crowbar && !missing.fuse ? 'Look for a toolbox.' : 'Listen for humming.';
  return '';
}
