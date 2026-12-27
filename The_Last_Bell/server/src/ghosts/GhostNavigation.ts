/**
 * V0.4 — GHOST NAVIGATION.
 *
 * Wraps the shared navigation graph with everything the brain needs to avoid
 * looking stupid:
 *  - cached paths (recomputed only on demand or on a bounded interval);
 *  - stuck detection with a deterministic recovery ladder (test: no oscillation);
 *  - level-aware queries so a ghost never "walks to" a point it cannot reach;
 *  - a small anti-oscillation memory of recently visited nodes.
 *
 * This module contains no perception and no policy: it answers "how do I get
 * there", never "where should I go".
 */
import { findNavPathWorld, navGraph, nearestNode } from '../../../shared/navigation.js';
import { LEVEL_BY_ID, surfaceAt, type LevelId } from '../../../shared/levels.js';

export interface NavPoint {
  x: number;
  y: number;
  z: number;
  level: LevelId;
}

export interface NavStep extends NavPoint {}

export interface NavOptions {
  levels: readonly LevelId[];
  /** How far a path may deviate before a recompute is forced (metres). */
  deviatedTolerance?: number;
  /** Minimum seconds between automatic recomputes. */
  repathInterval?: number;
}

export class GhostNavigation {
  private levels: readonly LevelId[];
  private path: NavStep[] = [];
  private index = 0;
  private target: NavPoint | null = null;
  private repathTimer = 0;
  private repathInterval: number;
  private deviation: number;
  /** Recent positions, used for stuck detection. */
  private trail: { x: number; z: number; t: number }[] = [];
  private stuckTime = 0;
  private stuckChecks = 0;
  /** Bounded memory of the last few nodes popped, to break A↔B oscillation. */
  private recentNodes: string[] = [];

  constructor(opts: NavOptions) {
    this.levels = opts.levels;
    this.deviation = opts.deviatedTolerance ?? 4;
    this.repathInterval = opts.repathInterval ?? 4;
  }

  setLevels(levels: readonly LevelId[]): void {
    this.levels = levels;
    this.clear();
  }

  clear(): void {
    this.path = [];
    this.index = 0;
    this.target = null;
    this.trail = [];
    this.stuckTime = 0;
    this.recentNodes = [];
  }

  get hasPath(): boolean {
    return this.index < this.path.length;
  }

  get currentTarget(): NavPoint | null {
    return this.target;
  }

  /** The exact next node the ghost should walk toward. */
  get next(): NavStep | null {
    return this.hasPath ? this.path[this.index] : null;
  }

  /** Remaining path length for the debug overlay / arrival tests. */
  get remaining(): number {
    return Math.max(0, this.path.length - this.index);
  }

  /** Plan a route to a world point. Returns false when unreachable. */
  plan(from: NavPoint, to: NavPoint, opts: { force?: boolean } = {}): boolean {
    if (!opts.force && this.target && near(this.target, to, this.deviation) && this.hasPath) return true;
    const nodes = findNavPathWorld(
      { level: from.level, x: from.x, z: from.z },
      { level: to.level, x: to.x, z: to.z },
    );
    if (!nodes || nodes.length === 0) {
      // Fall back to a straight line: the movement layer still respects walls,
      // and stuck detection will escalate if the fallback cannot make progress.
      this.path = [{ x: to.x, y: to.y, z: to.z, level: to.level }];
      this.index = 0;
      this.target = to;
      return false;
    }
    this.path = nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, level: n.level as LevelId }));
    // A path that starts with the node we are basically already standing on is
    // skipped so the ghost does not shuffle in place at the start of every route.
    this.index = this.path.length > 1 && near(this.path[0], from, 0.9) ? 1 : 0;
    this.target = to;
    this.repathTimer = this.repathInterval;
    return true;
  }

  /** Drop the first node once reached. Returns true when the path is finished. */
  advance(pos: NavPoint, arriveRadius = 0.65): boolean {
    while (this.index < this.path.length) {
      const node = this.path[this.index];
      const d = Math.hypot(node.x - pos.x, node.z - pos.z);
      const levelOk = node.level === pos.level || Math.abs(LEVEL_BY_ID[node.level].y - pos.y) < 1.6;
      if (d <= arriveRadius && levelOk) {
        this.noteNode(node);
        this.index++;
        continue;
      }
      break;
    }
    return this.index >= this.path.length;
  }

  /** Called by the movement layer each tick to feed stuck detection. */
  tick(dt: number, pos: NavPoint): { stuck: boolean; recovery: 'none' | 'repath' | 'sidestep' | 'reposition' } {
    this.repathTimer = Math.max(0, this.repathTimer - dt);
    this.trail.push({ x: pos.x, z: pos.z, t: 0 });
    // Keep a ~1 s window.
    while (this.trail.length > 24) this.trail.shift();
    if (this.trail.length < 12) return { stuck: false, recovery: 'none' };
    const first = this.trail[0];
    const travel = Math.hypot(pos.x - first.x, pos.z - first.z);
    if (travel < 0.25) {
      this.stuckTime += dt;
      this.trail = [];
      if (this.stuckTime > 2.5) {
        this.stuckChecks++;
        this.stuckTime = 0;
        // Ladder: recompute → sidestep → reposition (outside observation).
        if (this.stuckChecks === 1) {
          if (this.target) this.plan(pos, this.target, { force: true });
          return { stuck: true, recovery: 'repath' };
        }
        if (this.stuckChecks === 2) return { stuck: true, recovery: 'sidestep' };
        this.stuckChecks = 0;
        return { stuck: true, recovery: 'reposition' };
      }
    } else {
      this.stuckTime = 0;
    }
    if (this.repathTimer <= 0 && this.target && this.hasPath) {
      this.plan(pos, this.target, { force: true });
    }
    return { stuck: false, recovery: 'none' };
  }

  /**
   * A nearby standable point the ghost can step to when it is jammed. Uses the
   * nav graph so the answer is always somewhere a body can actually stand.
   */
  sidestep(pos: NavPoint, rng: () => number): NavPoint | null {
    const graph = navGraph();
    const id = nearestNode(pos.level, pos.x, pos.z);
    const node = id >= 0 ? graph.nodes[id] : null;
    if (!node) return null;
    const angles = [0.9, -0.9, 1.9, -1.9, Math.PI];
    const start = Math.floor(rng() * angles.length);
    for (let i = 0; i < angles.length; i++) {
      const a = angles[(start + i) % angles.length];
      const x = node.x + Math.cos(a) * 2.2;
      const z = node.z + Math.sin(a) * 2.2;
      const hit = surfaceAt(x, z, pos.y, { levels: this.levels, stepLimit: 1.2 });
      if (hit && hit.level === pos.level) {
        return { x, y: hit.y, z, level: hit.level };
      }
    }
    return null;
  }

  private noteNode(node: NavStep): void {
    const key = `${node.level}:${node.x.toFixed(1)}:${node.z.toFixed(1)}`;
    if (this.recentNodes[this.recentNodes.length - 1] === key) return;
    this.recentNodes.push(key);
    if (this.recentNodes.length > 8) this.recentNodes.shift();
  }

  /** True when the ghost keeps flipping between the same two nodes. */
  get oscillating(): boolean {
    if (this.recentNodes.length < 4) return false;
    const n = this.recentNodes;
    return n[n.length - 1] === n[n.length - 3] && n[n.length - 2] === n[n.length - 4];
  }

  debug(): { remaining: number; target: NavPoint | null; oscillating: boolean } {
    return { remaining: this.remaining, target: this.target, oscillating: this.oscillating };
  }
}

function near(a: { x: number; z: number }, b: { x: number; z: number }, r: number): boolean {
  return Math.hypot(a.x - b.x, a.z - b.z) <= r;
}

/** Neighbouring points for "look around" search behaviour. */
export function searchRing(center: NavPoint, radius: number, count: number): NavPoint[] {
  const out: NavPoint[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push({ x: center.x + Math.cos(a) * radius, y: center.y, z: center.z + Math.sin(a) * radius, level: center.level });
  }
  return out;
}
