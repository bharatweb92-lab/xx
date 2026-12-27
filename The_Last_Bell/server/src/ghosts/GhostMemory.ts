/**
 * V0.4 — GHOST MEMORY.
 *
 * A bounded, decaying record of what the ghost has *observed* this match. It is
 * the difference between "an AI that knows where you are" and "an AI that
 * remembers where you were": nothing enters memory except through perception
 * (sight, hearing, environmental disturbance) or through investigation.
 *
 * Guarantees enforced here:
 *  - every entry has a timestamp, confidence, location, expiry and entity;
 *  - memory decays continuously and is pruned, so it cannot grow without bound;
 *  - hiding-spot suspicion is learned across the match but decays, so old spots
 *    become reusable after enough time has passed (test 09 / test 10);
 *  - `reset()` exists so a rematch starts from nothing (test 38 / 40);
 *  - `snapshot()` is the ONLY thing allowed to cross the network, and it is
 *    already blurred — the debug overlay is server-side only.
 */
import type { LevelId } from '../../../shared/levels.js';
import { GHOST_TYPES, type GhostId } from '../../../shared/ghosts/GhostTypes.js';

export type MemoryKind =
  | 'sight'
  | 'sound'
  | 'door'
  | 'hide'
  | 'route'
  | 'objective'
  | 'ability'
  | 'distraction'
  | 'encounter';

/** Base lifetime per kind, in seconds (brief §2.1). */
export const MEMORY_TTL: Record<MemoryKind, number> = {
  sound: 8,
  sight: 20,
  door: 25,
  hide: 90,
  route: 180,
  objective: 120,
  ability: 45,
  distraction: 30,
  encounter: 60,
};

export interface MemoryEntry {
  id: number;
  kind: MemoryKind;
  x: number;
  z: number;
  y: number;
  level: LevelId;
  room: string;
  /** 0..1 */
  confidence: number;
  /** Game time the entry was written. */
  born: number;
  /** Game time after which the entry is gone. */
  expires: number;
  /** Player id / spot id / zone id this entry is about, when known. */
  entity: string;
  /** How many times this same spot/room has been written (learning). */
  hits: number;
}

export interface MemoryOptions {
  /** Hard cap on live entries (bounded memory). */
  maxEntries?: number;
  ghost?: GhostId;
}

const MAX_ENTRIES = 96;

export class GhostMemory {
  private entries: MemoryEntry[] = [];
  private nextId = 1;
  private max: number;
  readonly ghost: GhostId;

  /** roomId -> decayed activity score (route heatmap, §2.3). */
  private roomHeat = new Map<string, number>();
  /** hidingSpotId -> decayed suspicion (0..1, §2.2). */
  private hideSuspicion = new Map<string, number>();
  /** hidingSpotId -> last time a survivor was seen going in. */
  private hideEvidence = new Map<string, number>();
  /** playerId -> how many times we have targeted them (target selection §5.3). */
  private targetHistory = new Map<string, number>();
  /** Counters for strategic adaptation (§2.4). */
  private stats = {
    sprints: 0,
    crouches: 0,
    hides: 0,
    distractions: 0,
    objectives: 0,
    groupTicks: 0,
    isolatedTicks: 0,
    searchesHit: 0,
    searchesMissed: 0,
  };
  /** Distraction keys already investigated — repeated identical bait decays. */
  private distractionConfidence = new Map<string, number>();

  constructor(opts: MemoryOptions = {}) {
    this.max = opts.maxEntries ?? MAX_ENTRIES;
    this.ghost = opts.ghost ?? 'headmaster';
  }

  reset(): void {
    this.entries = [];
    this.roomHeat.clear();
    this.hideSuspicion.clear();
    this.hideEvidence.clear();
    this.targetHistory.clear();
    this.distractionConfidence.clear();
    this.stats = {
      sprints: 0,
      crouches: 0,
      hides: 0,
      distractions: 0,
      objectives: 0,
      groupTicks: 0,
      isolatedTicks: 0,
      searchesHit: 0,
      searchesMissed: 0,
    };
    this.nextId = 1;
  }

  /** Write an observation. Confidence is clamped; identical spots accumulate. */
  remember(entry: Omit<MemoryEntry, 'id' | 'hits' | 'expires'> & { ttl?: number }): MemoryEntry {
    const ttl = entry.ttl ?? MEMORY_TTL[entry.kind];
    const existing = this.entries.find(
      (e) => e.kind === entry.kind && e.entity && e.entity === entry.entity && e.expires > entry.born,
    );
    if (existing) {
      existing.x = entry.x;
      existing.z = entry.z;
      existing.y = entry.y;
      existing.level = entry.level;
      existing.room = entry.room;
      existing.confidence = Math.min(1, Math.max(existing.confidence, entry.confidence) + 0.08);
      existing.born = entry.born;
      existing.expires = entry.born + ttl;
      existing.hits++;
      return existing;
    }
    const made: MemoryEntry = {
      ...entry,
      id: this.nextId++,
      hits: 1,
      expires: entry.born + ttl,
    };
    this.entries.push(made);
    if (this.entries.length > this.max) {
      // Drop the least useful entry: expired first, then lowest confidence.
      this.entries.sort((a, b) => a.expires - b.expires || a.confidence - b.confidence);
      this.entries.splice(0, this.entries.length - this.max);
    }
    return made;
  }

  /** Age everything: prune expired entries and decay heat/suspicion (§2.1–2.3). */
  update(time: number, dt: number): void {
    if (this.entries.length > 0) {
      this.entries = this.entries.filter((e) => e.expires > time);
      for (const e of this.entries) {
        // Linear decay from birth to expiry.
        const span = Math.max(0.001, e.expires - e.born);
        const left = Math.max(0, e.expires - time);
        e.confidence = Math.min(e.confidence, left / span);
      }
    }
    const heatDecay = Math.exp(-dt / 120);
    for (const [room, v] of this.roomHeat) {
      const next = v * heatDecay;
      if (next < 0.02) this.roomHeat.delete(room);
      else this.roomHeat.set(room, next);
    }
    const hideDecay = Math.exp(-dt / 150);
    for (const [spot, v] of this.hideSuspicion) {
      const next = v * hideDecay;
      if (next < 0.03) this.hideSuspicion.delete(spot);
      else this.hideSuspicion.set(spot, next);
    }
    for (const [key, v] of this.distractionConfidence) {
      const next = v * Math.exp(-dt / 90);
      if (next < 0.03) this.distractionConfidence.delete(key);
      else this.distractionConfidence.set(key, next);
    }
  }

  // ---------------------------------------------------------------- queries

  /** All live entries, freshest first. */
  live(time: number): MemoryEntry[] {
    return this.entries.filter((e) => e.expires > time).sort((a, b) => b.born - a.born);
  }

  /** Most recent entry of a kind, optionally for an entity. */
  latest(kind: MemoryKind, time: number, entity?: string): MemoryEntry | null {
    let best: MemoryEntry | null = null;
    for (const e of this.entries) {
      if (e.kind !== kind || e.expires <= time) continue;
      if (entity !== undefined && e.entity !== entity) continue;
      if (!best || e.born > best.born) best = e;
    }
    return best;
  }

  /** Best (highest confidence × recency) entry of any of the kinds. */
  bestOf(kinds: readonly MemoryKind[], time: number): MemoryEntry | null {
    let best: MemoryEntry | null = null;
    let bestScore = 0;
    for (const e of this.entries) {
      if (!kinds.includes(e.kind) || e.expires <= time) continue;
      const span = Math.max(0.001, e.expires - e.born);
      const freshness = Math.max(0, (e.expires - time) / span);
      const score = e.confidence * freshness;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /** Entries near a point (used when a lost trail needs nearby checks). */
  near(x: number, z: number, radius: number, time: number, kinds?: readonly MemoryKind[]): MemoryEntry[] {
    return this.entries.filter(
      (e) =>
        e.expires > time &&
        (!kinds || kinds.includes(e.kind)) &&
        Math.hypot(e.x - x, e.z - z) <= radius,
    );
  }

  // -------------------------------------------------------- hiding learning

  /**
   * Record that a survivor used a hiding spot.
   * `observed` = the ghost actually saw or heard it happen; without evidence the
   * ghost only learns the location weakly (a cupboard door is not a confession).
   */
  noteHiding(spotId: string, x: number, z: number, y: number, level: LevelId, room: string, time: number, observed: boolean): void {
    const gain = observed ? 0.42 : 0.12;
    const prev = this.hideSuspicion.get(spotId) ?? 0;
    this.hideSuspicion.set(spotId, Math.min(1, prev + gain));
    if (observed) this.hideEvidence.set(spotId, time);
    this.stats.hides++;
    this.remember({
      kind: 'hide',
      x,
      z,
      y,
      level,
      room,
      confidence: observed ? 0.85 : 0.35,
      born: time,
      entity: spotId,
    });
  }

  /**
   * How suspicious a hiding spot is right now (0..1).
   * The ghost's inherent bias matters: the Hollow distrusts cupboards less than
   * the Headmaster does; the Imitator less still.
   */
  hidingSuspicion(spotId: string, time: number): number {
    const base = this.hideSuspicion.get(spotId) ?? 0;
    const lastEvidence = this.hideEvidence.get(spotId);
    // Long-dormant spots become usable again (§2.2 "confidence decay").
    const staleness = lastEvidence === undefined ? 1 : Math.max(0, 1 - (time - lastEvidence) / 240);
    const bias = this.ghost === 'imitator' ? 0.6 : this.ghost === 'hollow' ? 0.8 : this.ghost === 'observer' ? 0.9 : 1;
    return Math.min(1, base * staleness * bias);
  }

  /** Hiding spots worth walking to, best first. */
  suspiciousHidingSpots(time: number, min = 0.25): { spotId: string; suspicion: number }[] {
    const out: { spotId: string; suspicion: number }[] = [];
    for (const [spotId] of this.hideSuspicion) {
      const s = this.hidingSuspicion(spotId, time);
      if (s >= min) out.push({ spotId, suspicion: s });
    }
    return out.sort((a, b) => b.suspicion - a.suspicion);
  }

  // ------------------------------------------------------------ route learning

  noteRoom(room: string, amount = 1): void {
    if (!room) return;
    this.roomHeat.set(room, (this.roomHeat.get(room) ?? 0) + amount);
  }

  /** 0..~n activity score for a room. */
  roomActivity(room: string): number {
    return this.roomHeat.get(room) ?? 0;
  }

  /** Rooms ranked by observed activity (route heatmap for patrol weighting). */
  hotRooms(limit = 6): { room: string; score: number }[] {
    return [...this.roomHeat.entries()]
      .map(([room, score]) => ({ room, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  // ------------------------------------------------------- strategic counters

  noteSprint(): void {
    this.stats.sprints++;
  }

  noteCrouch(): void {
    this.stats.crouches++;
  }

  noteDistraction(key: string): void {
    this.stats.distractions++;
    const prev = this.distractionConfidence.get(key) ?? 1;
    // Repeated identical bait becomes steadily less convincing (§2.4).
    this.distractionConfidence.set(key, Math.max(0.15, prev * 0.72));
  }

  /** How convincing the next instance of this bait will be (1 = fully). */
  distractionTrust(key: string): number {
    return this.distractionConfidence.get(key) ?? 1;
  }

  noteObjective(): void {
    this.stats.objectives++;
  }

  noteSearchResult(hit: boolean): void {
    if (hit) this.stats.searchesHit++;
    else this.stats.searchesMissed++;
  }

  noteGrouping(grouped: boolean): void {
    if (grouped) this.stats.groupTicks++;
    else this.stats.isolatedTicks++;
  }

  noteTarget(playerId: string): void {
    this.targetHistory.set(playerId, (this.targetHistory.get(playerId) ?? 0) + 1);
  }

  targetCount(playerId: string): number {
    return this.targetHistory.get(playerId) ?? 0;
  }

  get counters(): Readonly<typeof this.stats> {
    return this.stats;
  }

  /**
   * Strategic profile derived from the counters (§2.4). The brain reads this
   * and nudges weights; it never sees anything the ghost could not observe.
   */
  profile(): {
    sprinty: number;
    hiders: number;
    grouped: number;
    baited: number;
    fastProgress: number;
    struggling: number;
    searchAccuracy: number;
  } {
    const moves = this.stats.sprints + this.stats.crouches;
    const groupTicks = this.stats.groupTicks + this.stats.isolatedTicks;
    const searches = this.stats.searchesHit + this.stats.searchesMissed;
    return {
      sprinty: moves === 0 ? 0.3 : Math.min(1, this.stats.sprints / moves),
      hiders: Math.min(1, this.stats.hides / 6),
      grouped: groupTicks === 0 ? 0.5 : this.stats.groupTicks / groupTicks,
      baited: Math.min(1, this.stats.distractions / 5),
      fastProgress: Math.min(1, this.stats.objectives / 3),
      struggling: 0,
      searchAccuracy: searches === 0 ? 0.5 : this.stats.searchesHit / searches,
    };
  }

  /** Bounded, already-blurred summary — the only thing safe to send anywhere. */
  snapshot(time: number): { kind: MemoryKind; x: number; z: number; confidence: number }[] {
    return this.live(time).map((e) => ({ kind: e.kind, x: e.x, z: e.z, confidence: Math.round(e.confidence * 100) / 100 }));
  }
}

/** Ghost-specific memory bias — the Imitator keeps faces, not floorboards. */
export function memoryBias(ghost: GhostId): { hideWeight: number; routeWeight: number; soundWeight: number } {
  const base = { hideWeight: 1, routeWeight: 1, soundWeight: 1 };
  switch (ghost) {
    case 'imitator':
      return { hideWeight: 0.6, routeWeight: 1.2, soundWeight: 1 };
    case 'hollow':
      return { hideWeight: 0.8, routeWeight: 1.0, soundWeight: 0.9 };
    case 'echo':
      return { hideWeight: 0.9, routeWeight: 1.0, soundWeight: 1.6 };
    case 'observer':
      return { hideWeight: 0.9, routeWeight: 1.3, soundWeight: 0.85 };
    default:
      return { ...base, hideWeight: GHOST_TYPES.headmaster.id === 'headmaster' ? 1.15 : 1 };
  }
}
