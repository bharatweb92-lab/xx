/**
 * V0.4 — GHOST PERCEPTION.
 *
 * Sight and hearing, server-side and cheap:
 *  - vision uses a cone + distance + real line of sight against height-banded
 *    colliders, three body samples (head / chest / feet), posture and light
 *    modifiers, and DETECTION ACCUMULATION — a glimpse raises suspicion, it does
 *    not hand over a perfect lock (test 05, test 08);
 *  - hearing consumes game noise events with attenuation through walls, doors
 *    and floors (shared/noise.ts) and returns an uncertain position (test 06);
 *  - nothing here reads client-supplied truth: the caller passes the room's
 *    authoritative player rows.
 *
 * Staggering: the caller decides how often to sample. `sampleRate` (default
 * 0.2 s) is enforced internally so the brain cannot accidentally raycast at
 * 60 Hz.
 */
import { hasLineOfSight3, type Box3 } from '../../../shared/physics3.js';
import type { LevelId } from '../../../shared/levels.js';
import { LEVEL_BY_ID } from '../../../shared/levels.js';
import { GHOST_TYPES, type GhostId } from '../../../shared/ghosts/GhostTypes.js';
import { hearNoise, type NoiseEvent, type HearingResult } from '../../../shared/noise.js';

export interface PerceivedBody {
  id: string;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  state: number;
  crouching: boolean;
  sprinting: boolean;
  moving: boolean;
  hidingSpotId: string;
  flashlightOn: boolean;
  light?:number;
}

export interface VisionContext {
  x: number;
  y: number;
  z: number;
  level: LevelId;
  yaw: number;
  /** 0 = patrolling, 1 = hunting — widens the cone and range. */
  hunting: boolean;
  ghost: GhostId;
  colliders: readonly Box3[];
  /** Room brightness at the ghost (0 dark .. 1 lit). */
  ambientLight?: number;
  /** True while the ghost is emitting a hunt warning (survivors expect it). */
  stunned?: boolean;
  /** Game time of this sample (seconds since match start). */
  time: number;
}

export interface VisionSample {
  id: string;
  /** 0..1, accumulated */
  detection: number;
  /** Best instantaneous visibility this sample (0..1) */
  visibility: number;
  distance: number;
  /** Which sample points were visible ('head' | 'chest' | 'feet') */
  parts: string[];
  inCone: boolean;
  losBlocked: boolean;
}

export interface PerceptionResult {
  seen: VisionSample[];
  /** Fully detected targets (detection ≥ 1) */
  identified: VisionSample[];
  heard: (HearingResult & { noise: NoiseEvent })[];
  /** Anything at all that raised suspicion this sample. */
  sus: number;
}

const SAMPLE_POINTS: { key: string; y: number }[] = [
  { key: 'head', y: 1.62 },
  { key: 'chest', y: 1.15 },
  { key: 'feet', y: 0.35 },
];

export class GhostPerception {
  readonly ghost: GhostId;
  /** id -> accumulated detection 0..1 */
  private detection = new Map<string, number>();
  /** id -> last time this body could be seen at all */
  private lastSeenAt = new Map<string, number>();
  private accumulator = 0;
  private sampleRate = 0.2;

  constructor(ghost: GhostId, sampleRate = 0.2) {
    this.ghost = ghost;
    this.sampleRate = sampleRate;
  }

  reset(): void {
    this.detection.clear();
    this.lastSeenAt.clear();
    this.accumulator = 0;
  }

  /** True when this body can still be recalled as "definitely seen recently". */
  lastSeen(id: string): number {
    return this.lastSeenAt.get(id) ?? -Infinity;
  }

  /** Force-forget (used when a survivor goes down, hides, or leaves the area). */
  forget(id: string): void {
    this.detection.delete(id);
  }

  /**
   * Sample vision + hearing. Only performs the expensive work every
   * `sampleRate` seconds; between samples it returns the previous state so the
   * brain can keep chasing smoothly.
   */
  update(dt: number, bodies: readonly PerceivedBody[], ctx: VisionContext, noises: readonly NoiseEvent[]): PerceptionResult {
    const def = GHOST_TYPES[ctx.ghost];
    const range = (ctx.hunting ? def.senses.huntRange : def.senses.range);
    const fov = ctx.hunting ? def.senses.huntFov : def.senses.fov;
    const halfFov = fov / 2;

    this.accumulator += dt;
    const doVision = this.accumulator >= this.sampleRate;
    if (doVision) {
      dt=Math.min(.2,this.accumulator);
      this.accumulator = 0;
    }

    const seen: VisionSample[] = [];

    if (doVision) {
      for (const body of bodies) {
        const ambient=body.light??ctx.ambientLight??.45;
        if (body.state !== 0 && body.state !== 4 && body.state !== 1) continue; // alive/injured/downed
        const prev = this.detection.get(body.id) ?? 0;

        // Vertical separation: bodies on another floor are never visible, even
        // through an open stairwell at this eye height (test 05).
        if (body.level !== ctx.level) {
          this.decay(body.id, dt, 1.6);
          seen.push({ id: body.id, detection: this.detection.get(body.id) ?? 0, visibility: 0, distance: 0, parts: [], inCone: false, losBlocked: true });
          continue;
        }

        const dx = body.x - ctx.x;
        const dz = body.z - ctx.z;
        const distance = Math.hypot(dx, dz);
        if (distance > range) {
          this.decay(body.id, dt, 1.2);
          continue;
        }

        if (body.hidingSpotId) {
          this.decay(body.id, dt, 1.4);
          continue;
        }

        const toBody = Math.atan2(dx, dz);
        let angle = Math.abs(((toBody - ctx.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        const inCone = angle <= halfFov || distance < 2.5;

        // Light, posture and torch modify *how visible*, not whether the wall
        // is there. A crouching survivor in a dark room is much harder to lock.
        let visibility = 1;
        if (body.crouching) visibility *= 0.55;
        if (body.sprinting) visibility *= 1.15;
        if (body.moving) visibility *= 1.05;
        if (body.flashlightOn) visibility *= 1.35;
        visibility *= 0.35 + ambient * 0.9;
        if (def.senses.seesInDark && ambient < 0.35) visibility *= 1.5;
        // Distance falloff: past 70 % of range detection crawls.
        const near = Math.min(1, distance / range);
        visibility *= near > 0.7 ? 1 - (near - 0.7) * 2.2 : 1;
        visibility = Math.max(0, Math.min(1.6, visibility));

        if (!inCone) {
          this.decay(body.id, dt, 1.5);
          seen.push({ id: body.id, detection: this.detection.get(body.id) ?? 0, visibility: 0, distance, parts: [], inCone: false, losBlocked: false });
          continue;
        }

        // Three-sample line of sight — cheap and forgiving of furniture edges.
        const from = { x: ctx.x, y: ctx.y + 1.6, z: ctx.z };
        const parts: string[] = [];
        for (const sp of SAMPLE_POINTS) {
          const to = { x: body.x, y: body.y + sp.y*(body.crouching?.64:1), z: body.z };
          if (hasLineOfSight3(from, to, ctx.colliders)) parts.push(sp.key);
        }
        const losBlocked = parts.length === 0;
        if (losBlocked) {
          this.decay(body.id, dt, 1.8);
          seen.push({ id: body.id, detection: this.detection.get(body.id) ?? 0, visibility: 0, distance, parts, inCone: true, losBlocked: true });
          continue;
        }

        // Partial visibility (a sliver through a door) yields partial detection.
        const coverage = parts.length / SAMPLE_POINTS.length;
        const rate = (1 / Math.max(0.05, def.senses.detectTime)) * visibility * coverage;
        const next = Math.min(1, prev + rate * dt);
        this.detection.set(body.id, next);
        if (next >= 0.55) this.lastSeenAt.set(body.id, ctx.time);
        seen.push({ id: body.id, detection: next, visibility, distance, parts, inCone: true, losBlocked: false });
      }
    } else {
      // Between vision samples: report the accumulated state without raycasts.
      for (const body of bodies) {
        if(body.hidingSpotId||body.level!==ctx.level||body.state===2||body.state===3) continue;
        const d = this.detection.get(body.id);
        if(d!==undefined&&d>=1&&!hasLineOfSight3({x:ctx.x,y:ctx.y+1.5,z:ctx.z},{x:body.x,y:body.y+(body.crouching?.8:1.2),z:body.z},ctx.colliders))continue;
        if (d === undefined) continue;
        seen.push({ id: body.id, detection: d, visibility: 0, distance: Math.hypot(body.x - ctx.x, body.z - ctx.z), parts: [], inCone: true, losBlocked: false });
      }
    }

    // --- Hearing (cheap; runs every tick the caller provides new noises) ---
    const heard: (HearingResult & { noise: NoiseEvent })[] = [];
    for (const noise of noises) {
      const res = hearNoise(
        { x: ctx.x, y: ctx.y, z: ctx.z, level: ctx.level, hearingMul: def.senses.hearingMul },
        noise,
        { colliders: ctx.colliders as Box3[] },
      );
      if (res.heard) heard.push({ ...res, noise });
    }

    const identified = seen.filter((s) => s.detection >= 1);
    const sus = seen.reduce((m, s) => Math.max(m, s.detection), 0);
    return { seen, identified, heard, sus };
  }

  /** Detection decays when a body is not visible (faster than it builds). */
  private decay(id: string, dt: number, mul: number): void {
    const cur = this.detection.get(id);
    if (cur === undefined) return;
    const next = cur - dt * mul;
    if (next <= 0.02) this.detection.delete(id);
    else this.detection.set(id, next);
  }

  /** Read-only view for the debug overlay. */
  debug(): { id: string; detection: number }[] {
    return [...this.detection.entries()].map(([id, detection]) => ({ id, detection: Math.round(detection * 100) / 100 }));
  }
}

/** Room brightness model — cheap, deterministic, and shared with the client. */
export function ambientLightAt(
  opts: { powerOn: boolean; blackout: boolean; drainUntil?: number; time: number; outdoor?: boolean },
): number {
  if (opts.outdoor) return opts.powerOn ? 0.55 : 0.4;
  let light = opts.powerOn ? 0.75 : 0.3;
  if (opts.blackout) light *= 0.35;
  if (opts.drainUntil !== undefined && opts.time < opts.drainUntil) light *= 0.5;
  return Math.max(0.05, Math.min(1, light));
}

/** Convenience for the brain: does a level difference make the target invisible? */
export function sameFloor(a: { y: number; level: LevelId }, b: { y: number; level: LevelId }, tol = 2): boolean {
  if (a.level === b.level) return true;
  return Math.abs(LEVEL_BY_ID[a.level].y - LEVEL_BY_ID[b.level].y) <= tol;
}
