/**
 * V0.5 — MISSION MANAGER.
 *
 * One object per match. It owns:
 *   · the generated plan (missions, puzzles, crates);
 *   · the ONLY legal lifecycle transitions (validated with `canTransition`, so a
 *     client message can never move a mission to `completed`);
 *   · holds on interaction points, puzzle actions, crate carrying;
 *   · the reward sink (the room decides what "power to a zone" or "+1 item"
 *     actually means);
 *   · the published views + per-player journal details.
 *
 * The room feeds it a `MissionWorldView` every tick and forwards player messages.
 * It never reads the network and never trusts a client.
 */
import { canTransition, type MissionCategory, type MissionDetail, type MissionInstance, type MissionStatus, type MissionView, type MissionWorldView } from '../../../shared/missions/MissionTypes.js';
import type { LevelId } from '../../../shared/levels.js';
import type { PuzzleView } from '../../../shared/puzzles/PuzzleTypes.js';
import { MISSION_BY_ID } from '../../../shared/missions/MissionDefinitions.js';
import { stepWhere, missionProgress } from '../../../shared/missions/MissionConditions.js';
import { categoryLabel } from '../../../shared/missions/MissionDependencies.js';
import { rewardLines, rewardSummary } from '../../../shared/missions/MissionRewards.js';
import { applyPuzzleAction } from '../../../shared/puzzles/PuzzleValidate.js';
import type { PuzzleAction } from '../../../shared/puzzles/PuzzleTypes.js';
import { MissionProgress, freshRuntime, type ProgressEvent } from './MissionProgress.js';
import { MissionRecovery } from './MissionRecovery.js';
import { MissionHistory } from './MissionHistory.js';
import type { MissionPlan } from './MissionGenerator.js';
import type { MissionReward } from '../../../shared/missions/MissionTypes.js';

export interface ManagerHooks {
  /** Apply one reward to the real game (items, power, routes, XP, fear …). */
  onReward: (reward: MissionReward, defId: string, playerId: string) => void;
  /** Human-readable log line for the room's event feed. */
  onEvent: (text: string, kind: 'mission' | 'step' | 'puzzle' | 'fail') => void;
  /** Whether a player is close enough to a world point to operate it. */
  atPoint: (playerId: string, x: number, z: number, level: string, radius: number) => boolean;
  /** Room time (seconds). */
  now: () => number;
}

export interface MissionStats {
  completed: number;
  failed: number;
  discovered: number;
  optionalCompleted: number;
  majorCompleted: number;
  majorTotal: number;
  optionalTotal: number;
  puzzlesSolved: number;
  puzzlesTotal: number;
}

export class MissionManager {
  readonly plan: MissionPlan;
  readonly history: MissionHistory;
  private progress: MissionProgress;
  private recovery = new MissionRecovery();
  private hooks: ManagerHooks;
  private crates: MissionPlan['crates'];
  /** Puzzle lockouts are stored on the puzzle instance itself (server time). */
  private stats: MissionStats = {
    completed: 0,
    failed: 0,
    discovered: 0,
    optionalCompleted: 0,
    majorCompleted: 0,
    majorTotal: 0,
    optionalTotal: 0,
    puzzlesSolved: 0,
    puzzlesTotal: 0,
  };
  /** Cache of the last world view (for distance checks on player messages). */
  private lastView: MissionWorldView | null = null;

  constructor(plan: MissionPlan, history: MissionHistory, hooks: ManagerHooks) {
    this.plan = plan;
    this.history = history;
    this.hooks = hooks;
    this.progress = new MissionProgress(plan);
    this.crates = plan.crates;
    this.stats.majorTotal = plan.missions.filter((m) => !m.optional).length;
    this.stats.optionalTotal = plan.missions.filter((m) => m.optional).length;
    this.stats.puzzlesTotal = Object.keys(plan.puzzles).length;
  }

  // ------------------------------------------------------------ lifecycle

  /** The only place a status changes. Returns false when illegal. */
  private setStatus(inst: MissionInstance, to: MissionStatus, reason = ''): boolean {
    if (!canTransition(inst.status, to)) {
      this.hooks.onEvent(`Rejected illegal transition ${inst.status} → ${to} for ${inst.defId}`, 'fail');
      return false;
    }
    const def = MISSION_BY_ID[inst.defId];
    inst.status = to;
    inst.statusAt = this.hooks.now();
    if (to === 'active' && inst.startedAt === 0) inst.startedAt = this.hooks.now();
    if (to === 'inProgress' && inst.startedAt === 0) inst.startedAt = this.hooks.now();
    if (to === 'interrupted') {
      inst.interruptions++;
      inst.note = 'Interrupted — nothing lost.';
    }
    if (to === 'failed') {
      inst.failedAt = this.hooks.now();
      this.stats.failed++;
      inst.note = def?.recovery.description ?? '';
      this.hooks.onEvent(`${def?.name ?? inst.defId} failed${reason ? ` (${reason})` : ''}`, 'fail');
    }
    if (to === 'recoverable') {
      inst.note = def?.recovery.description ?? '';
      this.hooks.onEvent(`${def?.name ?? inst.defId} can be recovered`, 'mission');
    }
    return true;
  }

  // ---------------------------------------------------------------- ticking

  /** Advance the whole plan by `dt` against the authoritative world. */
  tick(view: MissionWorldView, dt: number): void {
    this.lastView = view;
    const events = this.progress.tick(view, dt);
    const alive = view.players.filter((p) => p.alive && !p.downed).length;

    for (const inst of this.plan.missions) {
      const def = MISSION_BY_ID[inst.defId];
      if (!def) continue;

      // Discovery (walking into a mission room reveals it).
      if (inst.status === 'unavailable') {
        const rooms = this.progress.roomsOf(inst);
        const who = view.players.find((p) => p.alive && rooms.has(p.room));
        if (who) {
          this.setStatus(inst, 'available');
          inst.discoveredBy = who.id;
          this.stats.discovered++;
          this.hooks.onEvent(`Discovered: ${def.name}`, 'mission');
          this.hooks.onEvent(`${def.name} — ${def.short}`, 'step');
        }
      }

      for (const event of events) {
        if (event.uid !== inst.uid) continue;
        if (event.type === 'discovered') {
          if (inst.status === 'available') {
            this.setStatus(inst, 'discovered');
            inst.discoveredBy = event.by ?? '';
            this.stats.discovered++;
            this.hooks.onEvent(`Discovered: ${def.name} — ${def.short}`, 'mission');
          }
        }
        if (event.type === 'step') {
          if (inst.status === 'discovered') this.setStatus(inst, 'active');
          if (inst.status === 'active') this.setStatus(inst, 'inProgress');
          if (inst.status === 'recoverable') this.setStatus(inst, 'inProgress');
          const step = def.steps.find((s) => s.id === event.stepId);
          if (step) this.hooks.onEvent(`${def.name}: ${step.label} ✓`, 'step');
        }
        if (event.type === 'mission') {
          this.complete(inst, event.by ?? '');
        }
      }

      // Time-based interruption / failure / recovery.
      if (inst.status === 'active' || inst.status === 'inProgress' || inst.status === 'interrupted' || inst.status === 'failed' || inst.status === 'recoverable') {
        const present = this.anyoneEngaged(inst, view);
        const decision = this.recovery.evaluateTime(inst, view.time, present);
        if (decision) this.setStatus(inst, decision.to, decision.reason);
        const downed = this.recovery.allDowned(inst, alive);
        if (downed) this.setStatus(inst, 'failed', downed.reason);
      }

      // Alternate recovery for steps the match cannot satisfy.
      if (inst.status === 'inProgress') {
        const credit = this.recovery.alternateCredit(inst, view.time, 0);
        if (credit && inst.steps[credit.stepId]) {
          inst.steps[credit.stepId].done = true;
          inst.steps[credit.stepId].progress = 1;
          inst.note = credit.note;
          this.hooks.onEvent(`${def.name}: ${credit.note}`, 'step');
        }
      }

      inst.progress = missionProgress(def, inst);
    }
  }

  private anyoneEngaged(inst: MissionInstance, view: MissionWorldView): boolean {
    const alive = view.players.filter((p) => p.alive && !p.downed);
    const rooms = new Set<string>();
    for (const binding of Object.values(inst.binding.steps)) for (const id of binding.roomIds) rooms.add(id);
    return alive.some((p) => rooms.has(p.room));
  }

  private complete(inst: MissionInstance, by: string): void {
    const def = MISSION_BY_ID[inst.defId];
    if (!def) return;
    if (inst.status === 'completed') return;
    const from = inst.status;
    inst.status = 'completed';
    inst.completedAt = this.hooks.now();
    inst.completedBy = by;
    inst.progress = 1;
    void from;
    this.stats.completed++;
    if (def.optional) this.stats.optionalCompleted++;
    else this.stats.majorCompleted++;
    this.history.record({
      uid: inst.uid,
      defId: inst.defId,
      status: 'completed',
      completedBy: by,
      at: this.hooks.now(),
      optional: def.optional,
    });
    for (const reward of def.rewards) this.hooks.onReward(reward, def.id, by);
    this.hooks.onEvent(`Objective complete: ${def.name} — ${rewardSummary(def)}`, 'mission');
  }

  /**
   * Brief the team on the night's headline objectives. Survivors know what they
   * came here to do; optional and hidden missions still have to be found. Walks
   * the legal lifecycle (unavailable → available → discovered) so nothing here
   * can jump straight to a state the client could have faked.
   */
  briefHeadline(uids: readonly string[]): void {
    for (const uid of uids) {
      const inst = this.plan.missions.find((m) => m.uid === uid);
      if (!inst) continue;
      if (inst.status === 'unavailable') this.setStatus(inst, 'available');
      if (inst.status === 'available') this.setStatus(inst, 'discovered');
      if (inst.status === 'discovered' && inst.activeSteps.length === 0) {
        const def = MISSION_BY_ID[inst.defId];
        const first = def?.steps[0];
        if (first) inst.activeSteps = [first.id];
      }
    }
  }

  // ---------------------------------------------------------------- actions

  /** Start/stop holding an `interact` control. Only the point's occupant counts. */
  hold(playerId: string, uid: string, stepId: string, holding: boolean): boolean {
    const inst = this.plan.missions.find((m) => m.uid === uid);
    if (!inst) return false;
    const def = MISSION_BY_ID[inst.defId];
    const step = def?.steps.find((s) => s.id === stepId);
    const binding = inst.binding.steps[stepId];
    if (!def || !step || !binding) return false;
    if (step.kind !== 'interact' && step.kind !== 'carry' && step.kind !== 'deliver') return false;
    const rt = (inst.steps[stepId] ??= freshRuntime(stepId));
    if (holding) {
      const point = binding.points[0];
      if (!point || !this.hooks.atPoint(playerId, point.x, point.z, point.level, step.radius ?? 3.2)) return false;
      // Anybody can take over a hold, but only one at a time.
      if (rt.heldBy && rt.heldBy !== playerId) return false;
      rt.heldBy = playerId;
      if (inst.status === 'available' || inst.status === 'discovered') {
        this.setStatus(inst, inst.status === 'available' ? 'active' : 'active');
      } else if (inst.status === 'recoverable') {
        this.setStatus(inst, 'inProgress');
      }
    } else if (rt.heldBy === playerId) {
      rt.heldBy = '';
    }
    return true;
  }

  /** Current hold on a step ('' when nobody). */
  holderOf(uid: string, stepId: string): string {
    const inst = this.plan.missions.find((m) => m.uid === uid);
    return inst?.steps[stepId]?.heldBy ?? '';
  }

  /** Would this player be allowed to work this step right now? */
  canWork(playerId: string, uid: string, stepId: string): boolean {
    const inst = this.plan.missions.find((m) => m.uid === uid);
    const def = MISSION_BY_ID[inst?.defId ?? ''];
    const binding = inst?.binding.steps[stepId];
    if (!inst || !def || !binding) return false;
    if (inst.status === 'completed' || inst.status === 'failed') return false;
    const step = def.steps.find((s) => s.id === stepId);
    if (!step) return false;
    const point = binding.points[0];
    if (!point) return true;
    return this.hooks.atPoint(playerId, point.x, point.z, point.level, (step.radius ?? 3.2) + 1.2);
  }

  /** Open a puzzle panel for a player (returns the public view). */
  openPuzzle(playerId: string, puzzleId: string, survivorCount: number, requiresTwoAllowed = true): PuzzleView | null {
    const inst = this.plan.puzzles[puzzleId];
    if (!inst) return null;
    const now = this.hooks.now();
    if (!inst.seats.includes(playerId)) inst.seats.push(playerId);
    // Solo fallback: a split console reveals both halves to one seat after a wait.
    const solo = survivorCount <= 1 || !requiresTwoAllowed;
    const revealed = solo && now - inst.createdAt >= inst.revealAfter;
    const view = this.puzzleView(inst, now, revealed);
    // Co-op seats see their own half.
    if (inst.base.kind === 'cooperative' && !revealed) {
      const seatIndex = inst.seats.indexOf(playerId);
      if (seatIndex === 1) {
        view.payload = { ...view.payload, symbols: [], slots: 0 };
        view.actorId = playerId;
        view.feedback = 'You have the buttons. Ask your partner for the pattern.';
      } else {
        view.payload = { ...view.payload, viewerSees: 'sequence' };
        view.feedback = 'Read the pattern to your partner.';
      }
    }
    return view;
  }

  /** Validate and apply a puzzle action. */
  actOnPuzzle(
    playerId: string,
    puzzleId: string,
    action: PuzzleAction,
    survivorCount: number,
  ): { ok: boolean; message: string; solved: boolean; view: PuzzleView | null } {
    const inst = this.plan.puzzles[puzzleId];
    if (!inst) return { ok: false, message: 'No such mechanism.', solved: false, view: null };
    const now = this.hooks.now();
    // The player must be at the panel: find the mission step that owns it.
    const point = this.puzzlePoint(puzzleId);
    const atPanel = point ? this.hooks.atPoint(playerId, point.x, point.z, point.level, 4.5) : false;
    const result = applyPuzzleAction(inst, action, {
      playerId,
      time: now,
      survivors: survivorCount,
      atPanel,
    });
    if (inst.solved) {
      this.stats.puzzlesSolved = Object.values(this.plan.puzzles).filter((p) => p.solved).length;
      this.hooks.onEvent(`Mechanism solved: ${inst.base.title}`, 'puzzle');
    }
    const revealed = survivorCount <= 1 && now - inst.createdAt >= inst.revealAfter;
    return { ok: result.ok, message: result.message, solved: result.solved, view: this.puzzleView(inst, now, revealed) };
  }

  private puzzlePoint(puzzleId: string): { x: number; z: number; level: string } | null {
    for (const inst of this.plan.missions) {
      for (const binding of Object.values(inst.binding.steps)) {
        if (binding.puzzleId !== puzzleId) continue;
        const point = binding.points[0];
        if (point) return { x: point.x, z: point.z, level: point.level };
      }
    }
    return null;
  }

  private puzzleView(inst: NonNullable<MissionPlan['puzzles'][string]>, now: number, revealed: boolean): PuzzleView {
    const view: PuzzleView = {
      id: inst.base.id,
      kind: inst.base.kind,
      difficulty: inst.base.difficulty,
      title: inst.base.title,
      prompt: inst.base.prompt,
      clues: inst.base.clues,
      lockoutSeconds: inst.base.lockoutSeconds,
      payload: structuredClone(inst.payload),
      lockedFor: Math.max(0, inst.lockedUntil - now),
      solved: inst.solved,
      feedback: inst.feedback,
    };
    if (inst.feedbackState) view.payload = { ...view.payload };
    if (inst.base.kind === 'signal' && inst.feedbackState) {
      view.feedback = `${inst.feedback || 'A steady hiss.'} Azimuth ${inst.feedbackState.azimuth}°, elevation ${inst.feedbackState.elevation}°.`;
    }
    if (inst.base.kind === 'assembly' && inst.placement) {
      // Echo the live placement so the panel reflects the server's state.
      view.payload = { ...view.payload, placed: inst.placement } as PuzzleView['payload'];
    }
    if (revealed) view.feedback = `${view.feedback} (Single-seat override: both halves shown.)`.trim();
    return view;
  }

  /** Crate carrying: two hands for full speed, one for a drag. */
  grabCrate(playerId: string, crateId: string): boolean {
    const crate = this.crates.find((c) => c.id === crateId);
    if (!crate || crate.delivered) return false;
    if (crate.carriers.includes(playerId)) return true;
    if (crate.carriers.length >= 2) return false;
    const view = this.lastView;
    const player = view?.players.find((p) => p.id === playerId);
    if (!player || !player.alive || player.downed) return false;
    const near = Math.hypot(player.x - crate.x, player.z - crate.z) <= 3.4 && player.level === crate.level;
    if (!near) return false;
    crate.carriers.push(playerId);
    return true;
  }

  dropCrate(playerId: string, crateId: string): boolean {
    const crate = this.crates.find((c) => c.id === crateId);
    if (!crate) return false;
    const before = crate.carriers.length;
    crate.carriers = crate.carriers.filter((id) => id !== playerId);
    return crate.carriers.length !== before;
  }

  /** Move carried crates toward the carriers' average position (server-authoritative). */
  updateCrates(view: MissionWorldView, dt: number): void {
    for (const crate of this.crates) {
      if (crate.delivered) continue;
      const carriers = crate.carriers
        .map((id) => view.players.find((p) => p.id === id))
        .filter((p): p is MissionWorldView['players'][number] => !!p && p.alive && !p.downed);
      if (carriers.length === 0) continue;
      crate.carriers = carriers.map((c) => c.id);
      const avgX = carriers.reduce((s, c) => s + c.x, 0) / carriers.length;
      const avgZ = carriers.reduce((s, c) => s + c.z, 0) / carriers.length;
      const avgY = carriers.reduce((s, c) => s + (c.y ?? 0), 0) / carriers.length;
      // Two carriers move at full speed; one drags at half.
      const speed = carriers.length >= 2 ? 8.0 : 3.2;
      const dx = avgX - crate.x;
      const dz = avgZ - crate.z;
      const dist = Math.hypot(dx, dz);
      const step = Math.min(dist, speed * dt);
      if (dist > 1.6) {
        crate.x += (dx / dist) * step;
        crate.z += (dz / dist) * step;
        crate.y = avgY;
        crate.level = carriers[0].level as LevelId;
      } else {
        crate.x = avgX;
        crate.z = avgZ;
        crate.y = avgY;
        crate.level = carriers[0].level as LevelId;
      }
      crate.spins += dt;
      if (Math.hypot(crate.x - crate.targetX, crate.z - crate.targetZ) <= 2.4 && crate.level === crate.targetLevel) {
        crate.delivered = true;
        crate.carriers = [];
        this.hooks.onEvent('The equipment crate is in position.', 'step');
      }
    }
  }

  // ----------------------------------------------------------------- views

  views(): MissionView[] {
    return this.plan.missions.map((inst) => this.viewOf(inst));
  }

  viewOf(inst: MissionInstance): MissionView {
    const def = MISSION_BY_ID[inst.defId];
    const label = def && inst.activeSteps.length > 0
      ? def.steps.find((s) => s.id === inst.activeSteps[0])?.label ?? ''
      : 'Ready';
    const hintBinding = def?.steps.find((s) => s.id === inst.activeSteps[0])?.id
      ? inst.binding.steps[inst.activeSteps[0]]
      : undefined;
    return {
      uid: inst.uid,
      defId: inst.defId,
      name: def?.name ?? inst.defId,
      category: (def?.category ?? 'electrical') as MissionCategory,
      status: inst.status,
      optional: inst.optional,
      progress: inst.progress,
      stepLabel: label,
      hint: stepWhere(hintBinding).slice(0, 90),
      discovered: inst.status !== 'available' && inst.status !== 'unavailable',
      reward: def ? rewardSummary(def) : '',
      difficulty: def?.difficulty ?? 3,
      estSeconds: def?.estSeconds ?? 90,
      failed: inst.status === 'failed',
    };
  }

  /** Full journal entry for one mission. */
  detail(uid: string): MissionDetail | null {
    const inst = this.plan.missions.find((m) => m.uid === uid);
    const def = MISSION_BY_ID[inst?.defId ?? ''];
    if (!inst || !def) return null;
    const clues: MissionDetail['clues'] = [];
    for (const binding of Object.values(inst.binding.steps)) {
      if (!binding.puzzleId) continue;
      const puzzle = this.plan.puzzles[binding.puzzleId];
      if (!puzzle) continue;
      // Clues are earned: one per completed step of this mission, minimum one.
      const done = Object.values(inst.steps).filter((s) => s.done).length;
      const revealed = Math.max(1, done + 1);
      clues.push(...puzzle.base.clues.slice(0, revealed).map((c) => ({ id: c.id, text: c.text, roomId: c.roomId })));
    }
    return {
      uid: inst.uid,
      defId: inst.defId,
      name: def.name,
      category: categoryLabel(def.category) as unknown as MissionCategory,
      status: inst.status,
      brief: def.brief,
      instructions: def.instructions,
      steps: def.steps.map((step) => ({
        id: step.id,
        label: step.label,
        detail: step.detail,
        done: inst.steps[step.id]?.done ?? false,
        progress: inst.steps[step.id]?.progress ?? 0,
        where: stepWhere(inst.binding.steps[step.id]),
      })),
      alternative: def.alternativeText,
      recovery: def.recovery.description,
      rewards: rewardLines(def),
      clues,
      noise: def.noise,
      optional: def.optional,
    };
  }

  /** Serialised plan for the client (no secrets: puzzle answers never leave). */
  snapshot(): {
    mode: string;
    counts: { major: number; optional: number };
    views: MissionView[];
    crates: { id: string; x: number; y: number; z: number; level: string; targetX: number; targetZ: number; targetLevel: string; carriers: string[]; delivered: boolean }[];
    stats: MissionStats;
    attempts: number;
  } {
    return {
      mode: this.plan.mode,
      counts: this.plan.counts,
      views: this.views(),
      crates: this.crates.map((c) => ({
        id: c.id,
        x: c.x,
        y: c.y,
        z: c.z,
        level: c.level as LevelId,
        targetX: c.targetX,
        targetZ: c.targetZ,
        targetLevel: c.targetLevel as LevelId,
        carriers: [...c.carriers],
        delivered: c.delivered,
      })),
      stats: this.stats,
      attempts: this.plan.attempts,
    };
  }

  statsSnapshot(): MissionStats {
    return { ...this.stats };
  }

  /** Interaction points for the client's world markers (nearest-first is done client-side). */
  points(playerId: string): { uid: string; stepId: string; kind: string; label: string; x: number; y: number; z: number; level: string; ready: boolean }[] {
    const out: { uid: string; stepId: string; kind: string; label: string; x: number; y: number; z: number; level: string; ready: boolean }[] = [];
    const view = this.lastView;
    const player = view?.players.find((p) => p.id === playerId);
    for (const inst of this.plan.missions) {
      const def = MISSION_BY_ID[inst.defId];
      if (!def) continue;
      if (inst.status === 'completed' || inst.status === 'failed') continue;
      for (const step of def.steps) {
        const binding = inst.binding.steps[step.id];
        if (!binding) continue;
        const rt = inst.steps[step.id];
        if (rt?.done) continue;
        for (const point of binding.points) {
          const dist = player ? Math.hypot(player.x - point.x, player.z - point.z) : 999;
          out.push({
            uid: inst.uid,
            stepId: step.id,
            kind: step.kind,
            label: step.label,
            x: point.x,
            y: point.y,
            z: point.z,
            level: point.level,
            ready: dist < 40 && player?.level === point.level,
          });
        }
      }
    }
    return out;
  }

  /** Puzzle view for a specific mission step (journal shortcut). */
  puzzleForStep(uid: string, stepId: string): string | null {
    const inst = this.plan.missions.find((m) => m.uid === uid);
    return inst?.binding.steps[stepId]?.puzzleId ?? null;
  }
}
