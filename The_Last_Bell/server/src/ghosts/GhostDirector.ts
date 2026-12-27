/**
 * V0.4 — ENVIRONMENTAL HORROR DIRECTOR.
 *
 * The thing that decides what the building does when the ghost is not in the
 * room. It walks a tension cycle (quiet exploration → subtle disturbance →
 * suspicious activity → manifestation → hunt → recovery → renewed uncertainty),
 * scores every eligible hallucination against its own cooldowns and the match
 * state, and hands the winner to the room as a PRIVATE message for one player or
 * a team-wide sound.
 *
 * Rules encoded here (not in prose elsewhere):
 *  - repetition is punished: an event cannot fire twice inside `repeatLockout`,
 *    a per-player lockout spaces a player's own scares, and team events are rare;
 *  - intensity is capped: two concurrent scares, never a third;
 *  - recovery beats escalation: after a hunt nothing intense fires for a while;
 *  - nothing here touches gameplay state. `HallucinationEvent` is a picture, a
 *    sound and some fear — never a door, an item or an objective (tests 18–20).
 */
import {
  HALLUCINATIONS,
  DIRECTOR,
  weightForEvent,
  type HallucinationDef,
  type DirectorPhase,
} from '../../../shared/horror.js';
import type { GhostId } from '../../../shared/ghosts/GhostTypes.js';
import { clamp } from '../../../shared/ghosts/GhostConfiguration.js';

export interface HallucinationEvent {
  id: string;
  index: number;
  name: string;
  category: HallucinationDef['category'];
  render: HallucinationDef['render'];
  scope: HallucinationDef['scope'];
  intensity: 1 | 2 | 3;
  duration: number;
  /** Anchor position for world-space renders (already chosen server-side). */
  x: number;
  y: number;
  z: number;
  level: string;
  /** Room the event belongs to (for audio ambience and debug). */
  room: string;
  /** Player id for private events ('' for team events). */
  targetId: string;
  /** Optional displayed text (blackboard, attendance call, floor sign). */
  text: string;
  /** Rotation for object/silhouette renders. */
  yaw: number;
  fear: number;
}

export interface DirectorWorld {
  time: number;
  phase: DirectorPhase;
  ghost: GhostId;
  /** 0..100 */
  avgFear: number;
  aliveCount: number;
  /** Players with their fear, isolation and position (never used for AI). */
  players: {
    id: string;
    name: string;
    x: number;
    y: number;
    z: number;
    level: string;
    room: string;
    fear: number;
    isolated: boolean;
    hiding: boolean;
    connected: boolean;
    /** Room brightness 0..1 and whether the room is powered. */
    light: number;
  }[];
  /** Facility state. */
  powerOn: boolean;
  generatorRunning: boolean;
  blackout: boolean;
  huntActive: boolean;
  matchTime: number;
  /** 0..1 objective completion — drives escalation. */
  progress: number;
  /** Multiplier from difficulty + pressure (runtimeTuning.eventRate). */
  eventRate: number;
  /** 0..1 reduced-horror setting; scales intensity and cadence. */
  intensityMul: number;
  /** Rooms with a valid anchor for world-space renders. */
  rooms: { id: string; x: number; z: number; y: number; level: string; indoor: boolean }[];
}

interface ActiveScare {
  id: string;
  targetId: string;
  endsAt: number;
  intensity: number;
}

export class GhostDirector {
  private phase: DirectorPhase = 'calm';
  private phaseEndsAt = 0;
  private nextMinorAt = 0;
  private nextMajorAt = 0;
  private recoveryUntil = 0;
  private lastFiredAt = new Map<string, number>();
  private playerLockout = new Map<string, number>();
  private lastTeamAt = -Infinity;
  private active: ActiveScare[] = [];
  private rng: () => number;
  /** Debug/telemetry: what it has recently chosen. */
  private history: { id: string; at: number; phase: DirectorPhase }[] = [];

  constructor(rng: () => number) {
    this.rng = rng;
  }

  reset(time = 0): void {
    this.phase = 'calm';
    this.phaseEndsAt = time + DIRECTOR.phaseDurations.calm;
    this.nextMinorAt = time + 25;
    this.nextMajorAt = time + 95;
    this.recoveryUntil = 0;
    this.lastFiredAt.clear();
    this.playerLockout.clear();
    this.lastTeamAt = -Infinity;
    this.active = [];
    this.history = [];
  }

  /** Advance the tension cycle. Called at 1–2 Hz. */
  update(world: DirectorWorld, dt: number): void {
    if (this.phaseEndsAt === 0) this.reset(world.time);

    // Prune finished scares.
    this.active = this.active.filter((s) => s.endsAt > world.time);

    // --- phase machine -----------------------------------------------------
    const inRecovery = world.time < this.recoveryUntil;
    if (inRecovery && this.phase !== 'recovery') {
      this.phase = 'recovery';
      this.phaseEndsAt = this.recoveryUntil;
    } else if (world.huntActive && this.phase !== 'hunt') {
      this.phase = 'hunt';
      this.phaseEndsAt = world.time + 20;
    } else if (world.time >= this.phaseEndsAt) {
      this.phase = this.nextPhase(world);
      this.phaseEndsAt = world.time + DIRECTOR.phaseDurations[this.phase];
    }

    // --- cadence -----------------------------------------------------------
    // NOTE: the schedule is advanced by pick(), never here. The room calls
    // update() and then pick() on the same timestamp, so re-rolling the
    // deadline in update() would push it past `time` every tick and the
    // director would never fire at all (the V0.4 cadence bug).
    const rate = Math.max(0.3, world.eventRate * world.intensityMul);
    if (this.nextMinorAt < world.time - 120) this.nextMinorAt = world.time; // recover from long gaps
    if (this.nextMajorAt < world.time - 240) this.nextMajorAt = world.time;
    void rate;
    void dt;
  }

  /** Marks the start of a hunt; nothing intense fires during recovery. */
  noteHuntStart(time: number): void {
    this.phase = 'hunt';
    this.phaseEndsAt = time + 20;
  }

  /** Marks the end of a hunt and opens the recovery window (test 22). */
  noteHuntEnd(time: number): void {
    const len = pick(this.rng, DIRECTOR.postHuntRecovery);
    this.recoveryUntil = time + len;
    this.phase = 'recovery';
    this.phaseEndsAt = this.recoveryUntil;
  }

  notePlayerEvent(id: string, time: number): void {
    this.lastFiredAt.set(id, time);
  }

  /**
   * Choose at most one hallucination for this tick, or null.
   * Eligibility = phase gate, per-event and per-player lockouts, team lockout,
   * concurrency cap, recovery gate and intensity cap.
   */
  pick(world: DirectorWorld): HallucinationEvent | null {
    if (world.time < this.recoveryUntil) return null;
    if (this.active.length >= DIRECTOR.maxConcurrent) return null;
    if (world.time < this.nextMinorAt) return null;

    const wantMajor = world.time >= this.nextMajorAt;
    const intensityCap = 1 + Math.round(clamp(world.intensityMul, 0.4, 1.6));
    const candidates: { def: HallucinationDef; weight: number }[] = [];

    for (const def of HALLUCINATIONS) {
      if (def.scope === 'team' && world.time - this.lastTeamAt < DIRECTOR.teamLockout) continue;
      if (def.scope === 'team' && !wantMajor) continue;
      if (wantMajor && def.intensity < 2) continue;
      if (def.intensity > intensityCap) continue;
      const last = this.lastFiredAt.get(def.id);
      if (last !== undefined && world.time - last < Math.max(def.minInterval, DIRECTOR.repeatLockout)) continue;
      const w = weightForEvent(def, { phase: this.phase, avgFear: world.avgFear, ghost: world.ghost });
      if (w <= 0) continue;
      // A hallucination needs at least one eligible target or a valid room.
      if (!this.hasTargetFor(def, world) && !this.hasRoomFor(def, world)) continue;
      candidates.push({ def, weight: w });
    }
    if (candidates.length === 0) return null;

    const chosen = weightedPick(this.rng, candidates);
    const def = chosen ? chosen.def : null;
    if (!def) return null;

    const target = this.chooseTarget(def, world);
    if (!target) return null;

    const anchor = this.chooseAnchor(def, world, target);
    if (!anchor) return null;

    this.lastFiredAt.set(def.id, world.time);
    if (def.scope === 'team') this.lastTeamAt = world.time;
    else if (target.id) this.playerLockout.set(target.id, world.time + DIRECTOR.playerLockout);
    this.active.push({ id: def.id, targetId: target.id, endsAt: world.time + def.duration, intensity: def.intensity });
    this.history.push({ id: def.id, at: world.time, phase: this.phase });
    if (this.history.length > 24) this.history.shift();
    if (def.intensity >= 2) this.nextMajorAt = world.time + pick(this.rng, DIRECTOR.majorInterval) / Math.max(0.3, world.eventRate);
    this.nextMinorAt = world.time + pick(this.rng, DIRECTOR.minorInterval) / Math.max(0.3, world.eventRate);

    const text = (def.text ?? '').replace('{name}', target.name || 'SURVIVOR');
    return {
      id: def.id,
      index: def.index + 1,
      name: def.name,
      category: def.category,
      render: def.render,
      scope: def.scope,
      intensity: def.intensity,
      duration: def.duration,
      x: anchor.x,
      y: anchor.y,
      z: anchor.z,
      level: anchor.level,
      room: anchor.room,
      targetId: def.scope === 'team' ? '' : target.id,
      text,
      yaw: this.rng() * Math.PI * 2,
      fear: (def.intensity === 1 ? 3 : def.intensity === 2 ? 6 : 9) * clamp(world.intensityMul, 0.5, 1.5),
    };
  }

  /** Director intensity 0..1, used by the debug panel and the client mix. */
  get intensity(): number {
    switch (this.phase) {
      case 'calm':
        return 0.15;
      case 'subtle':
        return 0.35;
      case 'suspicious':
        return 0.6;
      case 'manifest':
        return 0.85;
      case 'hunt':
        return 1;
      default:
        return 0.1;
    }
  }

  get currentPhase(): DirectorPhase {
    return this.phase;
  }

  get recent(): { id: string; at: number; phase: DirectorPhase }[] {
    return this.history;
  }

  get activeScares(): readonly ActiveScare[] {
    return this.active;
  }

  // ------------------------------------------------------------------ helpers

  private nextPhase(world: DirectorWorld): DirectorPhase {
    // Progress and fear pull the building upward; a struggling team gets calm.
    const push = clamp(world.progress * 0.6 + world.avgFear / 200 + (world.huntActive ? 0.3 : 0), 0, 1);
    const roll = this.rng();
    if (this.phase === 'recovery') return roll < 0.6 ? 'calm' : 'subtle';
    if (this.phase === 'hunt') return 'recovery';
    if (roll < 0.25 - push * 0.15) return 'calm';
    if (roll < 0.65 - push * 0.2) return 'subtle';
    if (roll < 0.9 - push * 0.2) return 'suspicious';
    return push > 0.55 ? 'manifest' : 'suspicious';
  }

  private hasTargetFor(def: HallucinationDef, world: DirectorWorld): boolean {
    return world.players.some((p) => p.connected && !p.hiding && this.playerEligible(p.id, world.time));
  }

  private hasRoomFor(def: HallucinationDef, world: DirectorWorld): boolean {
    if (!def.rooms) return world.rooms.length > 0;
    return world.rooms.some((r) => def.rooms!.includes(r.id));
  }

  private playerEligible(id: string, time: number): boolean {
    const until = this.playerLockout.get(id) ?? 0;
    return time >= until;
  }

  private chooseTarget(def: HallucinationDef, world: DirectorWorld): DirectorWorld['players'][number] | null {
    const eligible = world.players.filter((p) => p.connected && !p.hiding && (def.scope === 'team' || this.playerEligible(p.id, world.time)));
    if (eligible.length === 0) return null;
    if (def.scope === 'team') {
      // Team events target the loudest room: the player most worth unsettling.
      return eligible.slice().sort((a, b) => b.fear - a.fear)[0];
    }
    // Prefer the most isolated, most frightened player — that is where a
    // private hallucination actually lands.
    const scored = eligible.map((p) => ({ p, score: (p.isolated ? 0.5 : 0) + p.fear / 120 + this.rng() * 0.5 }));
    scored.sort((a, b) => b.score - a.score);
    return scored[0].p;
  }

  private chooseAnchor(
    def: HallucinationDef,
    world: DirectorWorld,
    target: DirectorWorld['players'][number],
  ): { x: number; y: number; z: number; level: string; room: string } | null {
    if (def.rooms && def.rooms.length > 0) {
      const options = world.rooms.filter((r) => def.rooms!.includes(r.id));
      if (options.length > 0) {
        const r = options[Math.min(options.length - 1, Math.floor(this.rng() * options.length))];
        return { x: r.x, y: r.y, z: r.z, level: r.level, room: r.id };
      }
      return null;
    }
    // World-space events anchor a few metres from the target, in the room they
    // are already in, so they are visible without being dangerous.
    const local = world.rooms.filter((r) => r.level === target.level && Math.hypot(r.x - target.x, r.z - target.z) < 22);
    const pickRoom = local.length > 0 ? local[Math.floor(this.rng() * local.length)] : null;
    if (pickRoom) return { x: pickRoom.x, y: pickRoom.y, z: pickRoom.z, level: pickRoom.level, room: pickRoom.id };
    const a = this.rng() * Math.PI * 2;
    return { x: target.x + Math.cos(a) * 6, y: target.y, z: target.z + Math.sin(a) * 6, level: target.level, room: target.room };
  }

  debug(): { phase: DirectorPhase; intensity: number; active: number; recent: { id: string; at: number }[]; nextMinor: number; nextMajor: number } {
    return {
      phase: this.phase,
      intensity: this.intensity,
      active: this.active.length,
      recent: this.history.slice(-5).map((h) => ({ id: h.id, at: Math.round(h.at) })),
      nextMinor: Math.round(this.nextMinorAt),
      nextMajor: Math.round(this.nextMajorAt),
    };
  }
}

function pick(rng: () => number, range: readonly [number, number]): number {
  return range[0] + rng() * (range[1] - range[0]);
}

function weightedPick<T extends { weight: number }>(rng: () => number, list: readonly T[]): T | null {
  let total = 0;
  for (const item of list) total += item.weight;
  if (total <= 0) return null;
  let roll = rng() * total;
  for (const item of list) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return list[list.length - 1] ?? null;
}
