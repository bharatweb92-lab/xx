/**
 * V0.4 — GAMEPLAY NOISE SYSTEM (server).
 *
 * Turns survivor movement and interactions into discrete noise events the ghost
 * can actually hear. Nothing from a microphone is involved, and a noise is only
 * as loud as the table in `shared/noise.ts` says it is.
 *
 * Footsteps are generated on a cadence (not per frame), so a sprinting player
 * emits roughly six sounds per second at 14 m — audible, locatable, and cheap.
 */
import { makeNoise, type NoiseEvent, type NoiseKind } from '../../../shared/noise.js';
import type { LevelId } from '../../../shared/levels.js';
import { LEVELS_METAL } from './noiseTuning.js';

export interface NoisePlayer {
  id: string;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  room: string;
  speed: number;
  moving: boolean;
  sprinting: boolean;
  crouching: boolean;
  onStair: boolean;
  hiding: boolean;
  downed: boolean;
  connected: boolean;
}

export class NoiseSystem {
  /** id -> seconds until that player's next footstep. */
  private cadence = new Map<string, number>();
  private queue: NoiseEvent[] = [];
  /** Bounded ring of recent noises for the sound detector and the debug overlay. */
  private recent: NoiseEvent[] = [];

  reset(): void {
    this.cadence.clear();
    this.queue = [];
    this.recent = [];
  }

  emit(noise: NoiseEvent): void {
    this.queue.push(noise);
    this.recent.push(noise);
    if (this.recent.length > 40) this.recent.shift();
  }

  /** Convenience for interactions (doors, searchables, generator, bell…). */
  at(kind: NoiseKind, pos: { x: number; y: number; z: number; level: LevelId }, sourceId = '', time = 0, loudness = 1): void {
    this.emit(makeNoise(kind, pos, sourceId, time, loudness));
  }

  /** Advance footstep cadence and fold new noise into the queue. */
  update(dt: number, players: readonly NoisePlayer[], time: number): void {
    for (const p of players) {
      if (!p.connected) continue;
      let timer = this.cadence.get(p.id) ?? 0;
      timer -= dt;
      const audible = p.moving && !p.hiding && p.speed > 0.25;
      if (!audible) {
        this.cadence.set(p.id, 0.2);
        continue;
      }
      if (timer > 0) {
        this.cadence.set(p.id, timer);
        continue;
      }
      const metal = p.onStair && LEVELS_METAL.has(p.level);
      let kind: NoiseKind;
      let interval: number;
      if (p.crouching) {
        kind = 'crouchStep';
        interval = 0.85;
      } else if (p.sprinting) {
        kind = metal ? 'sprintStairs' : p.onStair ? 'metalStairs' : 'sprint';
        interval = metal || p.onStair ? 0.34 : 0.32;
      } else if (p.downed) {
        kind = 'walk';
        interval = 1.1;
      } else {
        kind = p.onStair ? 'metalStairs' : 'walk';
        interval = 0.5;
      }
      // Loudness rides the actual speed so a half-speed walk is quieter.
      const loudness = Math.max(0.35, Math.min(1.4, p.speed / 3.4));
      this.emit(makeNoise(kind, { x: p.x, y: p.y, z: p.z, level: p.level }, p.id, time, loudness));
      this.cadence.set(p.id, interval);
    }
  }

  /** Drain the queue (the ghost consumes it once per tick). */
  drain(): NoiseEvent[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** Recent noises for the sound detector (newest last). */
  history(): readonly NoiseEvent[] {
    return this.recent;
  }

  /** The loudest noise within `radius` of a point (sound detector read-out). */
  loudestNear(x: number, z: number, radius: number): NoiseEvent | null {
    let best: NoiseEvent | null = null;
    let bestScore = 0;
    for (const n of this.recent) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d > radius) continue;
      const score = (radius - d) * 0.5 + (n.loudness ?? 1);
      if (score > bestScore) {
        bestScore = score;
        best = n;
      }
    }
    return best;
  }
}
