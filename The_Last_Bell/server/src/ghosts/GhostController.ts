/**
 * V0.4 — GHOST CONTROLLER.
 *
 * Owns one ghost for one match: its brain, its identity (type + personality),
 * and the hand-off between a human player and the AI pilot.
 *
 *  - Classic Escape: the controller's brain runs the ghost from the first tick.
 *  - Hunt Your Friends: the human drives the body; if they disconnect the brain
 *    takes over THE SAME ghost (same type, personality, position, energy,
 *    cooldowns, hunt) and gives it back on reconnect. No second ghost is ever
 *    created (tests 32 / 33).
 */
import type { GhostId, GhostPersonality } from '../../../shared/ghosts/GhostTypes.js';
import type { LevelId } from '../../../shared/levels.js';
import { GhostState } from '../../../shared/constants.js';
import { GhostBase, type GhostBaseOptions } from './GhostBase.js';
import type { GhostEventV4, GhostWorldV4 } from './GhostEvents.js';
import { resolveGhostConfiguration, type GhostMatchConfiguration } from '../../../shared/ghosts/GhostConfiguration.js';
import type { V04Difficulty } from './GhostBalance.js';

export interface GhostControllerOptions {
  seed: number;
  levels: LevelId[];
  difficulty: V04Difficulty;
  /** Requested lobby configuration (may be 'random'). */
  config?: Partial<GhostMatchConfiguration>;
  adaptive?: boolean;
}

export class GhostController {
  readonly config: GhostMatchConfiguration;
  readonly brain: GhostBase;
  /** True while the AI is flying the ghost (classic, or takeover). */
  aiActive = true;
  private seed: number;

  constructor(opts: GhostControllerOptions) {
    this.seed = opts.seed;
    this.config = resolveGhostConfiguration(opts.seed, { ...opts.config, adaptive: opts.adaptive ?? opts.config?.adaptive });
    const brainOpts: GhostBaseOptions = {
      seed: opts.seed,
      ghost: this.config.ghost,
      personality: this.config.personality,
      difficulty: opts.difficulty,
      levels: opts.levels,
      adaptive: this.config.adaptive,
    };
    this.brain = new GhostBase(brainOpts);
  }

  get ghost(): GhostId {
    return this.config.ghost;
  }

  get personality(): GhostPersonality {
    return this.config.personality;
  }

  spawn(x: number, z: number, level: LevelId = 'ground'): void {
    this.brain.spawn(x, z, level);
  }

  /** Human ghost disconnected: the AI takes over the same body, in place. */
  takeOver(state: {
    x: number;
    z: number;
    y: number;
    level: LevelId;
    yaw: number;
    huntActive: boolean;
    targetId?: string;
  }): void {
    this.aiActive = true;
    this.brain.x = state.x;
    this.brain.z = state.z;
    this.brain.y = state.y;
    this.brain.level = state.level;
    this.brain.yaw = state.yaw;
    this.brain.targetId = state.targetId ?? '';
    // Preserve the hunt: a takeover mid-hunt continues as a hunt, never restarts
    // — and a hunt that was already running is already armed.
    this.brain.forceState(state.huntActive ? GhostState.HUNT : GhostState.PATROL, 'AI takeover');
    if (state.huntActive) this.brain.armForHunt();
  }

  /** Human ghost reconnected: the brain stops moving and yields control. */
  handBack(): void {
    this.aiActive = false;
  }

  update(dt: number, view: GhostWorldV4): GhostEventV4[] {
    if (!this.aiActive) return [];
    return this.brain.update(dt, view);
  }

  /** Rematch: new seed, same controller, clean memory (tests 38–40). */
  reset(seed: number, config?: Partial<GhostMatchConfiguration>): void {
    this.seed = seed;
    const next = resolveGhostConfiguration(seed, { ...this.config, ...config });
    Object.assign(this.config, next);
    this.brain.reset(seed);
  }

  debug(): ReturnType<GhostBase['debugState']> & { aiActive: boolean; config: GhostMatchConfiguration } {
    return { ...this.brain.debugState(), aiActive: this.aiActive, config: this.config };
  }
}
