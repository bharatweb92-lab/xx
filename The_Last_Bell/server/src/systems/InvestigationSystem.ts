/**
 * V0.4 — INVESTIGATION SYSTEM (server-authoritative).
 *
 * Eight tools, one shared journal, and a hard rule: EVIDENCE ONLY EXISTS IF THE
 * GHOST ACTUALLY PRODUCED IT. Readings are computed from the live ghost (its
 * type, distance, current state, whether it is manifested, whether it is
 * imitating), never from a client claim, and never invented to look spooky.
 *
 * The system is also the game's answer to "which ghost is hunting us?": the
 * journal ranks candidates from confirmed evidence and only names a ghost when a
 * full fingerprint is in hand (`identifyGhost`).
 */
import {
  AMBIENT,
  EVIDENCE_DEFS,
  EVIDENCE_TOOLS,
  TOOL_ORDER,
  identifyGhost,
  type EvidenceId,
  type EvidenceTool,
} from '../../../shared/ghosts/GhostEvidence.js';
import type { GhostId } from '../../../shared/ghosts/GhostTypes.js';
import { GHOST_TYPES } from '../../../shared/ghosts/GhostTypes.js';
import { INVESTIGATION_XP } from '../../../shared/ghosts/GhostEvidence.js';
import type { LevelId } from '../../../shared/levels.js';

export interface GhostSnapshotForEvidence {
  type: GhostId;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  state: number;
  visible: boolean;
  imitating: boolean;
  /** Distance the ghost has moved this match (motion sensors care). */
  movedDistance: number;
}

export interface InvestigatorContext {
  time: number;
  ghost: GhostSnapshotForEvidence;
  powerOn: boolean;
  /** Room brightness under the player (0..1). */
  light: number;
  /** Recent loud noises around the player, from NoiseSystem. */
  loudestNoise?: { kind: string; x: number; z: number; level: LevelId } | null;
}

export interface ToolReading {
  ok: boolean;
  tool: EvidenceTool;
  /** Numeric read-out (EMF level, temperature, direction, battery…). */
  value: number;
  /** Unit or scale label for the UI. */
  unit: string;
  text: string;
  /** Evidence recorded by this reading, if any. */
  evidence?: EvidenceId;
  /** True when the evidence was already known (no double XP). */
  duplicate?: boolean;
  charge: number;
}

export interface JournalEntry {
  evidence: EvidenceId;
  ghost: GhostId;
  name: string;
  clue: string;
  tool: EvidenceTool;
  strength: 'weak' | 'confirmed';
  room: string;
  level: LevelId;
  byId: string;
  byName: string;
  time: number;
}

export interface Photo {
  id: string;
  tool: 'camera';
  room: string;
  level: LevelId;
  time: number;
  /** What it caught: a ghost, a duplicate, or nothing but a corridor. */
  subject: 'ghost' | 'duplicate' | 'residue' | 'empty';
  evidence?: EvidenceId;
  /** Small fingerprint so two photos of the same moment are recognisably equal. */
  hash: string;
}

export interface PlacedSensor {
  id: string;
  x: number;
  y: number;
  z: number;
  level: LevelId;
  room: string;
  battery: number;
  triggers: { time: number; x: number; z: number }[];
  byId: string;
}

export class InvestigationSystem {
  /** Team journal — everyone shares confirmed findings. */
  private journal: JournalEntry[] = [];
  private collected = new Map<EvidenceId, JournalEntry>();
  /** playerId -> tool charges. */
  private charges = new Map<string, Map<EvidenceTool, number>>();
  private photos = new Map<string, Photo[]>();
  private sensors: PlacedSensor[] = [];
  private nextSensorId = 1;
  private votes = new Map<string, GhostId>();
  private identifiedBy = new Map<string, GhostId>();
  private awarded = new Set<string>();
  /** Per-player: evidence they personally found first (for "helping" XP). */
  private foundBy = new Map<string, EvidenceId[]>();

  constructor(private readonly enabled = true) {}

  reset(): void {
    this.journal = [];
    this.collected.clear();
    this.charges.clear();
    this.photos.clear();
    this.sensors = [];
    this.votes.clear();
    this.identifiedBy.clear();
    this.awarded.clear();
    this.foundBy.clear();
    this.nextSensorId = 1;
  }

  get active(): boolean {
    return this.enabled;
  }

  /** Tool charges for a player (created on first use). */
  charge(playerId: string, tool: EvidenceTool): number {
    let map = this.charges.get(playerId);
    if (!map) {
      map = new Map();
      this.charges.set(playerId, map);
    }
    const def = EVIDENCE_TOOLS[tool];
    if (!map.has(tool)) map.set(tool, def.maxCharge);
    return map.get(tool)!;
  }

  private spend(playerId: string, tool: EvidenceTool, amount = 1): number {
    const map = this.charges.get(playerId) ?? new Map<EvidenceTool, number>();
    this.charges.set(playerId, map);
    const left = Math.max(0, (map.get(tool) ?? EVIDENCE_TOOLS[tool].maxCharge) - amount);
    map.set(tool, left);
    return left;
  }

  /** All tools a player owns with their current charge. */
  inventory(playerId: string): { tool: EvidenceTool; name: string; charge: number; max: number }[] {
    return TOOL_ORDER.map((tool) => ({
      tool,
      name: EVIDENCE_TOOLS[tool].name,
      charge: this.charge(playerId, tool),
      max: EVIDENCE_TOOLS[tool].maxCharge,
    }));
  }

  // ------------------------------------------------------------------ readings

  /**
   * Use a tool. `aim` is the player's validated look direction for the tools
   * that need one (camera, UV). All readings are derived from the live ghost.
   */
  use(
    player: { id: string; name: string; x: number; y: number; z: number; level: LevelId; room: string; yaw: number },
    tool: EvidenceTool,
    ctx: InvestigatorContext,
    aim?: { x: number; z: number },
  ): ToolReading | { ok: false; reason: string } {
    if (!this.enabled) return { ok: false, reason: 'Investigation is disabled in this room.' };
    const def = EVIDENCE_TOOLS[tool];
    if (def.resource === 'none') {
      return { ok: false, reason: 'The journal is opened from the HUD, not used.' };
    }
    const left = this.charge(player.id, tool);
    if (left <= 0) return { ok: false, reason: `No charge left in the ${def.short}.` };
    const g = ctx.ghost;
    const dist = Math.hypot(g.x - player.x, g.z - player.z);
    const sameLevel = g.level === player.level || Math.abs(g.y - player.y) < 1.9;

    switch (tool) {
      case 'emf': {
        // Level 1 is just electricity. The ghost has to be close to push it.
        let level: number = AMBIENT.emfBase;
        if (sameLevel && dist < 22) level += (1 - dist / 22) * 4.2;
        if (g.visible) level += 0.6;
        if (g.imitating) level -= 1.2; // a face hides the signal
        level = Math.max(1, Math.min(5, Math.round(level)));
        const charge = this.spend(player.id, tool, 2);
        const evidence = this.maybeEvidence('emf_surge', level / 5, 'emf', g, player);
        return {
          ok: true,
          tool,
          value: level,
          unit: 'level',
          text: level >= 5 ? 'Confirmed supernatural field' : level >= 3 ? 'Unusual activity' : 'Normal activity',
          evidence,
          duplicate: evidence ? this.collected.has(evidence) && this.foundBy.get(player.id)?.includes(evidence) !== true : false,
          charge,
        };
      }
      case 'thermometer': {
        let temp = AMBIENT.temperatureBase + (Math.random() - 0.5) * AMBIENT.temperatureJitter;
        if (sameLevel && dist < 14) temp -= (1 - dist / 14) * 11;
        if (!ctx.powerOn) temp -= 1.5;
        temp = Math.round(temp * 10) / 10;
        const charge = this.spend(player.id, tool, 2);
        const severity = Math.max(0, Math.min(1, (AMBIENT.temperatureBase - 4 - temp) / 10));
        const evidence = this.maybeEvidence('cold_zone', severity, 'thermometer', g, player);
        return { ok: true, tool, value: temp, unit: '°C', text: temp < 16 ? 'Supernatural cold' : 'Room temperature', evidence, charge };
      }
      case 'radio': {
        const charge = this.spend(player.id, tool, 2);
        const close = sameLevel && dist < 16;
        const answers = ['…', 'STILL HERE', 'ABSENT', 'BELL', 'LOOK BEHIND', 'SEVEN', 'SIT DOWN'];
        const idx = close ? 1 + Math.floor(Math.random() * (answers.length - 1)) : 0;
        const strength = close ? Math.max(0.2, 1 - dist / 16) : 0;
        const evidence = this.maybeEvidence('radio_interference', strength, 'radio', g, player);
        return {
          ok: true,
          tool,
          value: Math.round(strength * 100),
          unit: '%',
          text: strength > 0.15 ? `Response: "${answers[idx]}"` : 'Static.',
          evidence,
          charge,
        };
      }
      case 'uv': {
        const charge = this.spend(player.id, tool, 3);
        const near = sameLevel && dist < 12;
        const strength = near ? Math.max(0.2, 1 - dist / 12) : 0;
        const perGhost: Record<GhostId, EvidenceId> = {
          headmaster: 'attendance_register',
          hollow: 'shadow_residue',
          echo: 'phantom_door',
          observer: 'observation_shift',
          imitator: 'inconsistent_reflection',
        };
        const evidence = strength > 0.3 ? this.maybeEvidence(perGhost[g.type], strength, 'uv', g, player) : undefined;
        return {
          ok: true,
          tool,
          value: Math.round(strength * 100),
          unit: '%',
          text: strength > 0.45 ? 'Residue visible under UV' : strength > 0.15 ? 'Faint traces' : 'Nothing',
          evidence,
          charge,
        };
      }
      case 'sound': {
        const n = ctx.loudestNoise;
        const charge = this.spend(player.id, tool, 2);
        if (!n) return { ok: true, tool, value: 0, unit: 'm', text: 'Quiet.', charge };
        const dx = n.x - player.x;
        const dz = n.z - player.z;
        // Deliberately approximate: a bearing, not a coordinate.
        const bearing = Math.atan2(dx, dz);
        const rel = ((bearing - player.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        const dir = Math.abs(rel) < 0.5 ? 'ahead' : rel > 0 ? 'right' : 'left';
        const range = Math.round(Math.hypot(dx, dz));
        const evidence = this.maybeEvidence('direction_anomaly', n.kind === 'walk' || n.kind === 'sprint' ? 0.4 : 0.7, 'sound', g, player);
        return { ok: true, tool, value: range, unit: 'm', text: `${n.kind} ${range} m ${dir}`, evidence, charge };
      }
      case 'camera':
        return this.photograph(player, ctx, aim);
      case 'motion':
        return this.placeSensor(player, ctx);
      default:
        return { ok: false, reason: 'That tool is not implemented yet.' };
    }
  }

  /** Take a photograph (one of twelve exposures). */
  photograph(
    player: { id: string; name: string; x: number; y: number; z: number; level: LevelId; room: string; yaw: number },
    ctx: InvestigatorContext,
    aim?: { x: number; z: number },
  ): ToolReading | { ok: false; reason: string } {
    const left = this.charge(player.id, 'camera');
    if (left <= 0) return { ok: false, reason: 'Out of film.' };
    const g = ctx.ghost;
    const dist = Math.hypot(g.x - player.x, g.z - player.z);
    const sameLevel = g.level === player.level || Math.abs(g.y - player.y) < 1.9;
    // Aim validation: the shot must actually point at where the ghost is.
    let aimed = true;
    if (aim) {
      const want = Math.atan2(g.x - player.x, g.z - player.z);
      const have = Math.atan2(aim.x - player.x, aim.z - player.z);
      const delta = Math.abs(((want - have + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      aimed = delta < Math.PI / 4;
    }
    const subject: Photo['subject'] =
      sameLevel && dist < 14 && aimed ? (g.imitating ? 'duplicate' : 'ghost') : sameLevel && dist < 26 ? 'residue' : 'empty';
    const perGhost: Record<GhostId, EvidenceId> = {
      headmaster: 'moving_chalk',
      hollow: 'shadow_residue',
      echo: 'phantom_door',
      observer: 'photo_silhouette',
      imitator: 'distorted_photo',
    };
    const evidence =
      subject === 'ghost' ? this.maybeEvidence(perGhost[g.type], 0.9, 'camera', g, player)
      : subject === 'duplicate' ? this.maybeEvidence('duplicate_silhouette', 0.9, 'camera', g, player)
      : undefined;
    const charge = this.spend(player.id, 'camera', 1);
    const list = this.photos.get(player.id) ?? [];
    const photo: Photo = {
      id: `shot${list.length + 1}`,
      tool: 'camera',
      room: player.room,
      level: player.level,
      time: ctx.time,
      subject,
      evidence,
      hash: `${Math.round(g.x * 10)}:${Math.round(g.z * 10)}:${Math.round(ctx.time)}`,
    };
    list.push(photo);
    this.photos.set(player.id, list);
    return {
      ok: true,
      tool: 'camera',
      value: subject === 'ghost' ? 100 : subject === 'duplicate' ? 80 : subject === 'residue' ? 40 : 0,
      unit: '%',
      text:
        subject === 'ghost' ? `Photographed: ${GHOST_TYPES[g.type].name}`
        : subject === 'duplicate' ? 'Photographed: a duplicate'
        : subject === 'residue' ? 'Photographed: residue'
        : 'Photographed: nothing unusual',
      evidence,
      charge,
    };
  }

  /** Place a motion sensor (three per match). */
  placeSensor(
    player: { id: string; name: string; x: number; y: number; z: number; level: LevelId; room: string },
    ctx: InvestigatorContext,
  ): ToolReading | { ok: false; reason: string } {
    const mine = this.sensors.filter((s) => s.byId === player.id);
    const left = this.charge(player.id, 'motion');
    if (mine.length >= EVIDENCE_TOOLS.motion.maxCharge) return { ok: false, reason: 'All three sensors are already deployed.' };
    if (left <= 0) return { ok: false, reason: 'No sensors left.' };
    this.sensors.push({
      id: `sensor${this.nextSensorId++}`,
      x: player.x,
      y: player.y,
      z: player.z,
      level: player.level,
      room: player.room,
      battery: 100,
      triggers: [],
      byId: player.id,
    });
    const charge = this.spend(player.id, 'motion', 1);
    return { ok: true, tool: 'motion', value: mine.length + 1, unit: 'placed', text: 'Sensor placed.', charge };
  }

  /** Fold the ghost's movement into the sensor network (called every tick). */
  updateSensors(dt: number, ghost: GhostSnapshotForEvidence, time: number): { sensorId: string; evidence?: EvidenceId }[] {
    const fired: { sensorId: string; evidence?: EvidenceId }[] = [];
    for (const s of this.sensors) {
      s.battery = Math.max(0, s.battery - dt * 0.25);
      if (s.battery <= 0) continue;
      const d = Math.hypot(ghost.x - s.x, ghost.z - s.z);
      const sameLevel = ghost.level === s.level || Math.abs(ghost.y - s.y) < 1.9;
      if (d > 9 || !sameLevel || ghost.movedDistance <= 0) continue;
      const last = s.triggers[s.triggers.length - 1];
      if (last && time - last.time < 4) continue;
      s.triggers.push({ time, x: ghost.x, z: ghost.z });
      if (s.triggers.length > 12) s.triggers.shift();
      fired.push({ sensorId: s.id });
    }
    return fired;
  }

  sensorsList(): readonly PlacedSensor[] {
    return this.sensors;
  }

  /** Pick a sensor back up (refunds one placement). */
  pickUp(sensorId: string): boolean {
    const idx = this.sensors.findIndex((s) => s.id === sensorId);
    if (idx < 0) return false;
    const [sensor] = this.sensors.splice(idx, 1);
    const map = this.charges.get(sensor.byId);
    if (map) {
      const max = EVIDENCE_TOOLS.motion.maxCharge;
      map.set('motion', Math.min(max, (map.get('motion') ?? 0) + 1));
    }
    return true;
  }

  // ------------------------------------------------------------------ journal

  /** Record evidence if the reading is strong enough — once, forever. */
  private maybeEvidence(
    evidence: EvidenceId,
    strength: number,
    tool: EvidenceTool,
    ghost: GhostSnapshotForEvidence,
    player: { id: string; name: string; room: string; level: LevelId },
  ): EvidenceId | undefined {
    if (!this.enabled) return undefined;
    const def = EVIDENCE_DEFS[evidence];
    if (!def) return undefined;
    // The evidence must belong to the ghost that is actually here (test 28).
    if (def.ghost !== ghost.type) return undefined;
    if (def.tool !== tool && tool !== 'camera') return undefined;
    if (strength < def.threshold) return undefined;
    if (this.collected.has(evidence)) return evidence;
    const entry: JournalEntry = {
      evidence,
      ghost: def.ghost,
      name: def.name,
      clue: def.clue,
      tool,
      strength: def.strength,
      room: player.room,
      level: player.level,
      byId: player.id,
      byName: player.name,
      time: 0,
    };
    this.collected.set(evidence, entry);
    this.journal.push(entry);
    const list = this.foundBy.get(player.id) ?? [];
    list.push(evidence);
    this.foundBy.set(player.id, list);
    return evidence;
  }

  /** XP for a discovery, awarded at most once per evidence per match. */
  claimXp(playerId: string, evidence: EvidenceId): { xp: number; first: boolean } {
    const key = `${playerId}:${evidence}`;
    if (this.awarded.has(key)) return { xp: 0, first: false };
    this.awarded.add(key);
    const def = EVIDENCE_DEFS[evidence];
    const xp = def.strength === 'confirmed' ? INVESTIGATION_XP.confirmedEvidence : INVESTIGATION_XP.minorClue;
    return { xp, first: true };
  }

  journalEntries(): readonly JournalEntry[] {
    return this.journal;
  }

  has(evidence: EvidenceId): boolean {
    return this.collected.has(evidence);
  }

  collectedIds(): EvidenceId[] {
    return [...this.collected.keys()];
  }

  /** Ranked candidates + "is it identified" (never guesses from one clue). */
  analysis(): ReturnType<typeof identifyGhost> {
    return identifyGhost(this.collectedIds());
  }

  /** A player says "I think it is X". */
  vote(playerId: string, ghost: GhostId): { correct: boolean; xp: number; identified: GhostId | null } {
    this.votes.set(playerId, ghost);
    const truth = this.journal[0]?.ghost ?? null;
    const analysis = this.analysis();
    const correct = analysis.identified !== null && analysis.identified === ghost;
    if (correct && truth && !this.identifiedBy.has(playerId)) {
      this.identifiedBy.set(playerId, ghost);
      return { correct, xp: INVESTIGATION_XP.correctIdentification, identified: ghost };
    }
    return { correct, xp: 0, identified: analysis.identified };
  }

  votes_(): ReadonlyMap<string, GhostId> {
    return this.votes;
  }

  photosOf(playerId: string): readonly Photo[] {
    return this.photos.get(playerId) ?? [];
  }

  /** Serialisable journal payload for the client. */
  snapshot(): {
    entries: JournalEntry[];
    analysis: ReturnType<typeof identifyGhost>;
    sensors: { id: string; room: string; level: LevelId; battery: number; triggers: number }[];
  } {
    return {
      entries: this.journal,
      analysis: this.analysis(),
      sensors: this.sensors.map((s) => ({ id: s.id, room: s.room, level: s.level, battery: Math.round(s.battery), triggers: s.triggers.length })),
    };
  }

  /** Teammate contribution count for the "most helpful" award. */
  contribution(playerId: string): number {
    return (this.foundBy.get(playerId) ?? []).length;
  }
}
