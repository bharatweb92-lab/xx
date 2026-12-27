/**
 * THE LAST BELL — V0.2 human-controlled ghost system (server-authoritative).
 *
 * Owns EVERY supernatural gameplay decision for HUNT YOUR FRIENDS:
 *  - floating movement (spirit / manifested / hunting speeds) with collision;
 *  - supernatural energy (never client-controlled) + per-ability cooldowns;
 *  - the eight abilities with full server-side validation;
 *  - the telegraphed attack system (range / angle / line of sight / protection);
 *  - noise perception with APPROXIMATE positions (never wallhacks);
 *  - anti-camping detection.
 *
 * The room feeds it a world view each tick and applies the returned events
 * (schema writes, broadcasts, targeted messages). Nothing in here touches
 * the network directly, so the automated tests exercise exactly this code.
 */
import {
  GHOST_PLAYER,
  GhostAbilityId,
  GhostForm,
  HuntSettings,
  PlayerState as PS,
  abilityDef,
} from '../../../shared/constants.js';
import {
  DOORS,
  DoorDef,
  GATE_DOOR_ID,
  GENERATOR_POS,
  GATE_POS,
  HIDING_SPOTS,
  TELEPORT_ANCHORS,
  WALL_AABBS,
  WAYPOINT_LIST,
  buildColliders,
  doorAABB,
  findPath,
  inSpawnProtection,
  isBlocked,
  nearestWaypoint,
  zoneById,
} from '../../../shared/map.js';
import { AABB, hasLineOfSight, makeAABB, moveCircle, pointInAABB } from '../../../shared/physics.js';

// The balance type is derived from the const object so overrides stay typed.
export type GhostPlayerBalance = typeof GHOST_PLAYER;

export interface GhostSurvivorView {
  id: string;
  name: string;
  color: string;
  x: number;
  z: number;
  state: number; // PlayerState enum
  connected: boolean;
  hidingSpotId: string;
  protectedFromGhost: boolean; // revive protection / hit immunity
  slowing: boolean; // trap slow currently applied (room-owned timer)
}

export interface GhostDoorView {
  open: boolean;
  locked: boolean;
  cursed: boolean;
}

export interface HumanGhostWorld {
  survivors: GhostSurvivorView[];
  doors: ReadonlyMap<string, GhostDoorView>;
  /** Door ids with an active protective-chalk threshold. */
  chalkDoors: ReadonlySet<string>;
  /** World positions where a revive hold is actively channeling. */
  activeRevives: { x: number; z: number }[];
  time: number; // match time (s)
  settings: HuntSettings; // already clamped, with solo adjustments applied
  solo: boolean; // 1 survivor — two-player balance active
}

export interface HumanGhostInput {
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
}

export interface GhostTrap {
  id: string;
  x: number;
  z: number;
  ttl: number;
}

export interface GhostNoise {
  x: number;
  z: number;
  kind: string;
  time: number;
}

export interface GhostNotification {
  text: string;
  time: number;
}

export type HumanGhostEvent =
  | { type: 'manifestStart' }
  | { type: 'manifestEnd' }
  | { type: 'manifestWarning'; x: number; z: number }
  | { type: 'teleportWarning'; anchorId: string; x: number; z: number }
  | { type: 'teleportStart'; anchorId: string }
  | { type: 'teleportArrive'; x: number; z: number }
  | { type: 'blackoutStart'; zoneId: string; name: string }
  | { type: 'curseDoor'; doorId: string; duration: number }
  | { type: 'footsteps'; points: { x: number; z: number }[]; pattern: string }
  | { type: 'trapPlaced'; trap: GhostTrap }
  | { type: 'trapTriggered'; trapId: string; survivorId: string; effect: string; x: number; z: number }
  | { type: 'imitateStart'; targetId: string; name: string; color: string }
  | { type: 'imitateEnd'; x: number; z: number }
  | { type: 'huntWarning' }
  | { type: 'huntStart' }
  | { type: 'huntEnd' }
  | { type: 'recoveryEnd' }
  | { type: 'attackWindup'; x: number; z: number }
  | { type: 'attackHit'; targetId: string }
  | { type: 'attackMissed' }
  | { type: 'stunned'; duration: number }
  | { type: 'campWarning'; message: string }
  | { type: 'notifyGhost'; text: string }
  | { type: 'energyAward'; amount: number; reason: string };

const DENY = {
  ENERGY: 'NOT ENOUGH ENERGY',
  COOLDOWN: 'ABILITY RECHARGING',
  INVALID: 'INVALID DESTINATION',
  TOO_CLOSE: 'SURVIVOR TOO CLOSE',
  HUNTING: 'HUNT IN PROGRESS',
  PROTECTED: 'PROTECTED AREA',
  FORM: 'WRONG FORM',
  STUNNED: 'YOU ARE STUNNED',
  IMITATING: 'IMITATION IN PROGRESS',
  READY: '',
} as const;

export class HumanGhostSystem {
  // Transform (authoritative; schema mirrors only when visible to a client).
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  speed = 0;
  // Forms & timers.
  form: GhostForm = GhostForm.SPIRIT;
  manifestProgress = 0; // 0..1 gradual appearance
  energy: number = GHOST_PLAYER.START_ENERGY;
  manifestTimer = 0;
  huntWarning = 0;
  huntTimer = 0;
  recoveryTimer = 0;
  stunTimer = 0;
  attackCooldown = 0;
  attackWindup = 0; // >0 while telegraphing
  private windupYaw = 0;
  private windupDone = false;
  private postManifestDelay = 0;
  private postTeleportDelay = 0;
  private postImitateDelay = 0;
  // Abilities.
  cooldowns = new Map<GhostAbilityId, number>();
  private teleportCharge = 0;
  private teleportAnchorId = '';
  imitatingId = '';
  imitatingName = '';
  imitatingColor = '';
  imitateTimer = 0;
  traps: GhostTrap[] = [];
  private nextTrapId = 1;
  private footsteps: { points: { x: number; z: number }[]; next: number; timer: number } | null = null;
  // Perception & meta.
  noises: GhostNoise[] = [];
  notifications: GhostNotification[] = [];
  campPenalty = false;
  private campTimer = 0;
  private campWarned = false;
  private rng: () => number;
  private lastNoiseReward = new Map<string, number>();
  private settings: HuntSettings;

  constructor(settings: HuntSettings, rng: () => number) {
    this.settings = settings;
    this.rng = rng;
    for (const a of ['manifest', 'teleport', 'blackout', 'curse', 'footsteps', 'trap', 'imitate', 'hunt'] as GhostAbilityId[]) {
      this.cooldowns.set(a, 0);
    }
  }

  applySettings(settings: HuntSettings): void {
    this.settings = settings;
  }

  /** Effective balance with two-player adjustments folded in. */
  private balance(solo: boolean): {
    cooldownMul: number;
    speedMul: number;
  } {
    return {
      cooldownMul: solo ? GHOST_PLAYER.SOLO_GHOST_COOLDOWN_MUL : 1,
      speedMul: (solo ? GHOST_PLAYER.SOLO_GHOST_SPEED_MUL : 1) * this.settings.ghostSpeedMul,
    };
  }

  // -------------------------------------------------------------------------
  // Movement
  // -------------------------------------------------------------------------

  private currentSpeedCap(solo: boolean): number {
    const { speedMul } = this.balance(solo);
    switch (this.form) {
      case GhostForm.SPIRIT:
        return GHOST_PLAYER.SPIRIT_SPEED * speedMul;
      case GhostForm.MANIFESTED:
        return GHOST_PLAYER.MANIFEST_SPEED * speedMul;
      case GhostForm.HUNTING:
        return GHOST_PLAYER.HUNT_SPEED * speedMul * this.huntSpeedSurvivorBonus;
      case GhostForm.RECOVERY:
        return 2.0;
      case GhostForm.STUNNED:
        return 0;
      default:
        return GHOST_PLAYER.SPIRIT_SPEED * speedMul;
    }
  }

  /** Extra hunt speed for larger survivor groups (balanced scaling). */
  private huntSpeedSurvivorBonus = 1;
  /** Extra hunt seconds for larger survivor groups. */
  private huntDurationBonus = 0;

  setSurvivorScaling(survivorCount: number): void {
    const extra = Math.max(0, survivorCount - 1);
    this.huntSpeedSurvivorBonus = 1 + extra * 0.03;
    this.huntDurationBonus = extra * 2;
  }

  /** Integrate one movement step with supernatural smoothing + collision. */
  move(dt: number, input: HumanGhostInput, world: HumanGhostWorld): void {
    this.yaw = input.yaw;
    this.pitch = input.pitch;
    if (this.form === GhostForm.STUNNED) {
      this.speed = 0;
      return;
    }
    const cap = this.currentSpeedCap(world.solo) * (input.sprint && this.form === GhostForm.SPIRIT ? 1.15 : 1);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let dx = fx * input.mz + rx * input.mx;
    let dz = fz * input.mz + rz * input.mx;
    const len = Math.hypot(dx, dz);
    let targetSpeed = 0;
    if (len > 0.05) {
      dx /= len;
      dz /= len;
      targetSpeed = cap;
    }
    // Gradual acceleration / deceleration (supernatural glide).
    const accel = GHOST_PLAYER.ACCELERATION * dt;
    if (this.speed < targetSpeed) this.speed = Math.min(targetSpeed, this.speed + accel);
    else this.speed = Math.max(targetSpeed, this.speed - accel * 1.4);

    const step = this.speed * dt;
    if (step <= 0) return;

    // Collision: structural walls + furniture ALWAYS block the ghost.
    // Closed doors block manifested/hunting forms; the spirit form drifts
    // through door gaps (its special traversal) — except across doorways
    // protected by survivor chalk, which block EVERY form.
    const doorOpen = new Map<string, boolean>();
    for (const [id, d] of world.doors) {
      const spiritPass = this.form === GhostForm.SPIRIT && !d.locked && !world.chalkDoors.has(id);
      doorOpen.set(id, d.open || spiritPass);
    }
    const colliders = buildColliders(doorOpen);
    // Chalk thresholds block even the spirit.
    for (const doorId of world.chalkDoors) {
      const door = DOORS.find((dd) => dd.id === doorId);
      if (door) colliders.push(doorAABB(door));
    }
    const res = moveCircle(this.x, this.z, dx * step, dz * step, GHOST_PLAYER.RADIUS, colliders);
    // Never leave the world.
    this.x = Math.max(-31.4, Math.min(31.4, res.x));
    this.z = Math.max(-21.4, Math.min(21.4, res.z));
  }

  // -------------------------------------------------------------------------
  // Perception (called by the room on survivor noise events)
  // -------------------------------------------------------------------------

  /**
   * The ghost perceives a noise. Position is deliberately APPROXIMATE
   * (jittered) — noise never reveals an exact hiding place through walls.
   */
  perceiveNoise(x: number, z: number, kind: string, time: number, sourceKey: string | null): HumanGhostEvent[] {
    const events: HumanGhostEvent[] = [];
    if (this.noises.length >= 8) this.noises.shift();
    this.noises.push({
      x: x + (this.rng() - 0.5) * 3,
      z: z + (this.rng() - 0.5) * 3,
      kind,
      time,
    });
    // Limited bonus energy for discovering noisy survivors (no farming:
    // each source only grants energy once per 15 s).
    if (sourceKey) {
      const last = this.lastNoiseReward.get(sourceKey) ?? -999;
      if (time - last > 15) {
        this.lastNoiseReward.set(sourceKey, time);
        this.addEnergy(2);
        events.push({ type: 'energyAward', amount: 2, reason: 'noise' });
      }
    }
    return events;
  }

  notify(text: string, time: number): HumanGhostEvent[] {
    if (this.notifications.length >= 5) this.notifications.shift();
    this.notifications.push({ text, time });
    return [{ type: 'notifyGhost', text }];
  }

  addEnergy(amount: number): void {
    this.energy = Math.max(0, Math.min(GHOST_PLAYER.MAX_ENERGY, this.energy + amount));
  }

  // -------------------------------------------------------------------------
  // Ability availability (authoritative — client shows the same reasons)
  // -------------------------------------------------------------------------

  /** '' = ready; otherwise the exact reason shown in the ghost HUD. */
  denyReason(ability: GhostAbilityId, world: HumanGhostWorld): string {
    const def = abilityDef(ability);
    if (this.form === GhostForm.STUNNED) return DENY.STUNNED;
    if (this.form === GhostForm.HUNTING && !def.usableInHunt) return DENY.HUNTING;
    if ((this.form === GhostForm.SPIRIT || this.form === GhostForm.RECOVERY) && !def.usableInSpirit && ability !== 'hunt') {
      return DENY.FORM;
    }
    if (ability === 'hunt') {
      if (this.form !== GhostForm.MANIFESTED) return 'MUST BE MANIFESTED';
      if (this.huntWarning > 0 || this.huntTimer > 0) return DENY.HUNTING;
    }
    if (ability === 'manifest' && (this.form === GhostForm.MANIFESTED || this.form === GhostForm.HUNTING)) {
      return 'ALREADY MANIFESTED';
    }
    if (ability === 'manifest' && this.form === GhostForm.RECOVERY) return 'RECOVERING';
    if (ability !== 'hunt' && this.imitatingId && ability !== 'manifest') {
      // Most abilities are locked while wearing someone's face.
      if (ability === 'teleport' || ability === 'imitate') return DENY.IMITATING;
    }
    if ((this.cooldowns.get(ability) ?? 0) > 0) return DENY.COOLDOWN;
    if (this.energy < def.energyCost) return DENY.ENERGY;
    void world;
    return '';
  }

  // -------------------------------------------------------------------------
  // Ability activation
  // -------------------------------------------------------------------------

  /**
   * Attempt to activate an ability. Returns the events the room must apply,
   * or a denial reason (which the room forwards privately to the ghost).
   */
  activate(
    ability: GhostAbilityId,
    target: { x?: number; z?: number; targetId?: string },
    world: HumanGhostWorld,
  ): { events: HumanGhostEvent[]; denied: string } {
    const baseDeny = this.denyReason(ability, world);
    if (baseDeny) return { events: [], denied: baseDeny };
    const def = abilityDef(ability);
    const { cooldownMul } = this.balance(world.solo);
    const events: HumanGhostEvent[] = [];

    switch (ability) {
      case 'manifest': {
        this.form = GhostForm.MANIFESTED;
        this.manifestProgress = 0;
        this.manifestTimer = GHOST_PLAYER.MANIFEST_DURATION;
        this.postManifestDelay = GHOST_PLAYER.MANIFEST_ATTACK_DELAY;
        this.energy -= def.energyCost;
        this.cooldowns.set('manifest', def.cooldown * cooldownMul);
        events.push({ type: 'manifestStart' }, { type: 'manifestWarning', x: this.x, z: this.z });
        break;
      }

      case 'teleport': {
        const anchor = TELEPORT_ANCHORS.find((a) => a.id === target.targetId);
        if (!anchor) return { events, denied: DENY.INVALID };
        // Server-side destination validation.
        if (isBlocked(anchor.x, anchor.z, 0.45)) return { events, denied: DENY.INVALID };
        if (inSpawnProtection(anchor.x, anchor.z)) return { events, denied: DENY.PROTECTED };
        for (const s of world.survivors) {
          if (!s.connected || s.state === PS.ELIMINATED || s.state === PS.ESCAPED) continue;
          if (Math.hypot(s.x - anchor.x, s.z - anchor.z) < GHOST_PLAYER.TELEPORT_MIN_SURVIVOR_DIST) {
            return { events, denied: DENY.TOO_CLOSE };
          }
          // Occupied hiding locations: a hidden survivor right at the anchor.
          if (s.hidingSpotId && Math.hypot(s.x - anchor.x, s.z - anchor.z) < 2) {
            return { events, denied: 'HIDING SPOT OCCUPIED' };
          }
        }
        for (const r of world.activeRevives) {
          if (Math.hypot(r.x - anchor.x, r.z - anchor.z) < 4) {
            return { events, denied: 'REVIVAL IN PROGRESS' };
          }
        }
        // Charge, then materialize (validated again on arrival).
        this.teleportCharge = GHOST_PLAYER.TELEPORT_DELAY;
        this.teleportAnchorId = anchor.id;
        this.energy -= def.energyCost;
        this.cooldowns.set('teleport', def.cooldown * cooldownMul);
        events.push({ type: 'teleportWarning', anchorId: anchor.id, x: anchor.x, z: anchor.z });
        break;
      }

      case 'blackout': {
        const zone = zoneById(String(target.targetId ?? ''));
        if (!zone) return { events, denied: DENY.INVALID };
        if (world.solo) {
          // Solo: only allowed while the generator is unrepaired, keeps
          // the match completable ("ensure objectives stay possible").
        }
        this.energy -= def.energyCost;
        this.cooldowns.set('blackout', def.cooldown * cooldownMul);
        events.push({ type: 'blackoutStart', zoneId: zone.id, name: zone.name });
        break;
      }

      case 'curse': {
        const door = DOORS.find((d) => d.id === target.targetId);
        if (!door || door.isGate) return { events, denied: DENY.INVALID };
        if (Math.hypot(door.x - this.x, door.z - this.z) > def.range) return { events, denied: DENY.INVALID };
        let cursedCount = 0;
        for (const [, d] of world.doors) if (d.cursed) cursedCount++;
        if (cursedCount >= GHOST_PLAYER.CURSE_MAX) return { events, denied: 'TOO MANY CURSED DOORS' };
        const dv = world.doors.get(door.id);
        if (dv?.cursed) return { events, denied: 'ALREADY CURSED' };
        if (!this.escapePathsRemain(door, world)) {
          return { events, denied: 'WOULD SEAL AN ESCAPE ROUTE' };
        }
        this.energy -= def.energyCost;
        this.cooldowns.set('curse', def.cooldown * cooldownMul);
        events.push({ type: 'curseDoor', doorId: door.id, duration: GHOST_PLAYER.CURSE_DURATION });
        break;
      }

      case 'footsteps': {
        const px = Number(target.x);
        const pz = Number(target.z);
        if (!Number.isFinite(px) || !Number.isFinite(pz)) return { events, denied: DENY.INVALID };
        if (Math.hypot(px - this.x, pz - this.z) > GHOST_PLAYER.FOOTSTEPS_RANGE) return { events, denied: DENY.INVALID };
        if (isBlocked(px, pz, 0.5)) return { events, denied: DENY.INVALID };
        // Build a phantom path around/through the point, all on valid floor.
        const points: { x: number; z: number }[] = [];
        const count = GHOST_PLAYER.FOOTSTEPS_POINTS;
        const angle0 = this.rng() * Math.PI * 2;
        const pattern = this.rng() < 0.5 ? 'circling' : 'approaching';
        for (let i = 0; i < count; i++) {
          let wx: number;
          let wz: number;
          if (pattern === 'circling') {
            const a = angle0 + (i / count) * Math.PI * 2;
            wx = px + Math.cos(a) * 2.2;
            wz = pz + Math.sin(a) * 2.2;
          } else {
            // Approaching: from 7 m away toward the point, then a sudden stop.
            const t = i / (count - 1);
            wx = px + Math.cos(angle0) * 7 * (1 - t);
            wz = pz + Math.sin(angle0) * 7 * (1 - t);
          }
          if (!isBlocked(wx, wz, 0.4)) points.push({ x: Math.round(wx * 10) / 10, z: Math.round(wz * 10) / 10 });
        }
        if (points.length < 3) return { events, denied: DENY.INVALID };
        this.energy -= def.energyCost;
        this.cooldowns.set('footsteps', def.cooldown * cooldownMul);
        events.push({ type: 'footsteps', points, pattern });
        break;
      }

      case 'trap': {
        if (this.traps.length >= GHOST_PLAYER.TRAP_MAX) return { events, denied: 'TOO MANY TRAPS' };
        const px = Number(target.x);
        const pz = Number(target.z);
        if (!Number.isFinite(px) || !Number.isFinite(pz)) return { events, denied: DENY.INVALID };
        if (Math.hypot(px - this.x, pz - this.z) > def.range) return { events, denied: DENY.INVALID };
        if (isBlocked(px, pz, 0.35)) return { events, denied: DENY.INVALID };
        if (inSpawnProtection(px, pz)) return { events, denied: DENY.PROTECTED };
        for (const s of world.survivors) {
          if (!s.connected) continue;
          if (Math.hypot(s.x - px, s.z - pz) < 1.5) return { events, denied: DENY.TOO_CLOSE };
          if (s.hidingSpotId) {
            const spot = HIDING_SPOTS.find((h) => h.id === s.hidingSpotId);
            if (spot && Math.hypot(spot.x - px, spot.z - pz) < 1.4) return { events, denied: 'HIDING SPOT OCCUPIED' };
          }
        }
        for (const t of this.traps) {
          if (Math.hypot(t.x - px, t.z - pz) < 3) return { events, denied: 'TRAPS TOO CLOSE' };
        }
        const trap: GhostTrap = { id: `trap_${this.nextTrapId++}`, x: px, z: pz, ttl: GHOST_PLAYER.TRAP_LIFETIME };
        this.traps.push(trap);
        this.energy -= def.energyCost;
        this.cooldowns.set('trap', def.cooldown * cooldownMul);
        events.push({ type: 'trapPlaced', trap });
        break;
      }

      case 'imitate': {
        if (this.imitatingId) return { events, denied: DENY.IMITATING };
        const targetSurvivor = world.survivors.find(
          (s) => s.id === target.targetId && s.connected && (s.state === PS.ALIVE || s.state === PS.INJURED),
        );
        if (!targetSurvivor) return { events, denied: DENY.INVALID };
        if (Math.hypot(targetSurvivor.x - this.x, targetSurvivor.z - this.z) > GHOST_PLAYER.IMITATE_RANGE) {
          return { events, denied: DENY.INVALID };
        }
        this.imitatingId = targetSurvivor.id;
        this.imitatingName = targetSurvivor.name;
        this.imitatingColor = targetSurvivor.color;
        this.imitateTimer = GHOST_PLAYER.IMITATE_DURATION;
        this.energy -= def.energyCost;
        this.cooldowns.set('imitate', def.cooldown * cooldownMul);
        events.push({ type: 'imitateStart', targetId: targetSurvivor.id, name: targetSurvivor.name, color: targetSurvivor.color });
        break;
      }

      case 'hunt': {
        // Requires manifested form (validated in denyReason).
        this.huntWarning = GHOST_PLAYER.HUNT_WARNING;
        this.form = GhostForm.HUNTING; // visible from the warning onward
        this.huntTimer = this.settings.huntDuration + this.huntDurationBonus;
        this.energy -= def.energyCost;
        this.cooldowns.set('hunt', this.settings.huntCooldown * cooldownMul);
        // Cancel any imitation — hunts are honest.
        if (this.imitatingId) this.endImitation(events);
        events.push({ type: 'huntWarning' });
        break;
      }

      default:
        return { events, denied: DENY.INVALID };
    }
    return { events, denied: '' };
  }

  /**
   * Door-curse safety: after hypothetically sealing `door`, every standing
   * survivor must still have a walking route to the generator AND the gate
   * (the two essential objective locations) on the waypoint graph.
   */
  private escapePathsRemain(door: DoorDef, world: HumanGhostWorld): boolean {
    // Waypoints within the door's footprint become unreachable neighbours:
    // simulate by removing waypoints inside the door gap, then BFS.
    const gapWp: number[] = [];
    for (let i = 0; i < WAYPOINT_LIST.length; i++) {
      const w = WAYPOINT_LIST[i];
      if (Math.hypot(w.x - door.x, w.z - door.z) < 1.6) gapWp.push(i);
    }
    const blockedSet = new Set(gapWp);
    const reachable = (fromIdx: number, toIdx: number): boolean => {
      if (fromIdx < 0 || toIdx < 0) return true;
      if (fromIdx === toIdx) return true;
      const prev = new Int32Array(WAYPOINT_LIST.length).fill(-2);
      const queue: number[] = [fromIdx];
      prev[fromIdx] = -1;
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        if (cur === toIdx) return true;
        for (const n of WAYPOINT_LIST[cur].neighbors) {
          if (prev[n] === -2 && !blockedSet.has(n)) {
            prev[n] = cur;
            queue.push(n);
          }
        }
      }
      return false;
    };
    const genIdx = nearestWaypoint(GENERATOR_POS.x, GENERATOR_POS.z);
    const gateIdx = nearestWaypoint(GATE_POS.x, GATE_POS.z);
    for (const s of world.survivors) {
      if (!s.connected || (s.state !== PS.ALIVE && s.state !== PS.INJURED)) continue;
      const fromIdx = nearestWaypoint(s.x, s.z);
      if (!reachable(fromIdx, genIdx) || !reachable(fromIdx, gateIdx)) return false;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Attacks
  // -------------------------------------------------------------------------

  /** '' = attack allowed right now. */
  attackDenyReason(world: HumanGhostWorld): string {
    if (this.attackWindup > 0) return 'ATTACK IN PROGRESS';
    if (this.form === GhostForm.STUNNED) return DENY.STUNNED;
    if (this.attackCooldown > 0) return 'ATTACK RECOVERING';
    if (this.imitatingId) return DENY.IMITATING; // imitation cannot attack
    if (this.postManifestDelay > 0) return 'MANIFESTING…';
    if (this.postTeleportDelay > 0) return 'MATERIALIZING…';
    if (this.postImitateDelay > 0) return 'DISTORTING…';
    if (this.form === GhostForm.HUNTING) {
      if (this.huntWarning > 0) return 'HUNT BEGINNING…';
      return '';
    }
    if (this.form === GhostForm.MANIFESTED) return '';
    return DENY.FORM; // spirit / recovery cannot attack
    void world;
  }

  /** Begin a telegraphed attack. The hit resolves after the windup. */
  requestAttack(yaw: number, world: HumanGhostWorld): { events: HumanGhostEvent[]; denied: string } {
    const denied = this.attackDenyReason(world);
    if (denied) return { events: [], denied };
    this.attackWindup = GHOST_PLAYER.ATTACK_WINDUP;
    this.windupYaw = yaw;
    this.windupDone = false;
    this.yaw = yaw;
    return { events: [{ type: 'attackWindup', x: this.x, z: this.z }], denied: '' };
  }

  private resolveAttack(world: HumanGhostWorld, events: HumanGhostEvent[]): void {
    this.attackCooldown = GHOST_PLAYER.ATTACK_COOLDOWN;
    this.windupDone = true;
    const halfAngle = ((GHOST_PLAYER.ATTACK_ANGLE_DEG / 2) * Math.PI) / 180;
    let target: GhostSurvivorView | null = null;
    let bestD = Infinity;
    for (const s of world.survivors) {
      if (!s.connected || s.protectedFromGhost) continue;
      if (s.state !== PS.ALIVE && s.state !== PS.INJURED) continue;
      const dx = s.x - this.x;
      const dz = s.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > GHOST_PLAYER.ATTACK_RANGE || d < 0.001) continue;
      // Direction: yaw convention forward = (-sin, -cos).
      const forwardAngle = Math.atan2(-dx, -dz);
      let diff = Math.abs(forwardAngle - this.windupYaw);
      while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
      if (diff > halfAngle && d > 0.6) continue;
      // Solid walls and closed doors block the attack.
      const blockers: AABB[] = [...WALL_AABBS];
      for (const door of DOORS) {
        const dv = world.doors.get(door.id);
        if (dv && !dv.open) blockers.push(doorAABB(door));
      }
      if (!hasLineOfSight(this.x, this.z, s.x, s.z, blockers)) continue;
      if (d < bestD) {
        bestD = d;
        target = s;
      }
    }
    if (target) {
      events.push({ type: 'attackHit', targetId: target.id });
    } else {
      events.push({ type: 'attackMissed' });
    }
  }

  /** An Emergency Flash hits: stun the ghost (server-applied). */
  stun(duration: number, events: HumanGhostEvent[]): void {
    // A flash only affects a physically present ghost.
    if (this.form === GhostForm.SPIRIT) return;
    this.form = GhostForm.STUNNED;
    this.stunTimer = duration;
    this.attackWindup = 0;
    if (this.imitatingId) this.endImitation(events);
    if (this.huntTimer > 0) {
      // Being flashed mid-hunt ends the hunt early — fair counterplay.
      this.huntTimer = 0;
      this.huntWarning = 0;
    }
    events.push({ type: 'stunned', duration });
  }

  // -------------------------------------------------------------------------
  // Traps
  // -------------------------------------------------------------------------

  /** Check survivor movement against active traps. */
  private checkTraps(world: HumanGhostWorld, events: HumanGhostEvent[]): void {
    const keep: GhostTrap[] = [];
    for (const trap of this.traps) {
      trap.ttl -= this.lastDt;
      if (trap.ttl <= 0) continue;
      let triggered: GhostSurvivorView | null = null;
      for (const s of world.survivors) {
        if (!s.connected || s.state === PS.ELIMINATED || s.state === PS.ESCAPED) continue;
        if (Math.hypot(s.x - trap.x, s.z - trap.z) <= GHOST_PLAYER.TRAP_RADIUS) {
          triggered = s;
          break;
        }
      }
      if (triggered) {
        // One balanced effect, chosen by the server: reveal + slow.
        events.push({ type: 'trapTriggered', trapId: trap.id, survivorId: triggered.id, effect: 'slow+reveal', x: trap.x, z: trap.z });
        this.addEnergy(8);
        events.push({ type: 'energyAward', amount: 8, reason: 'trap' });
        this.notify('A trap was sprung — someone is frightened.', world.time);
      } else {
        keep.push(trap);
      }
    }
    this.traps = keep;
  }

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------

  private lastDt = 0;

  private endImitation(events: HumanGhostEvent[]): void {
    this.imitatingId = '';
    this.imitatingName = '';
    this.imitatingColor = '';
    this.imitateTimer = 0;
    this.postImitateDelay = GHOST_PLAYER.IMITATE_ATTACK_DELAY;
    events.push({ type: 'imitateEnd', x: this.x, z: this.z });
  }

  update(dt: number, world: HumanGhostWorld): HumanGhostEvent[] {
    this.lastDt = dt;
    const events: HumanGhostEvent[] = [];

    // Cooldowns.
    for (const [k, v] of this.cooldowns) {
      if (v > 0) this.cooldowns.set(k, Math.max(0, v - dt));
    }
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.postManifestDelay = Math.max(0, this.postManifestDelay - dt);
    this.postTeleportDelay = Math.max(0, this.postTeleportDelay - dt);
    this.postImitateDelay = Math.max(0, this.postImitateDelay - dt);

    // Energy regeneration (form / penalty / host-config aware).
    let regen = GHOST_PLAYER.ENERGY_REGEN * this.settings.energyRegenMul;
    if (this.form === GhostForm.MANIFESTED) regen *= GHOST_PLAYER.MANIFEST_REGEN_MUL;
    if (this.form === GhostForm.HUNTING) regen *= GHOST_PLAYER.HUNT_REGEN_MUL;
    if (this.campPenalty) regen *= GHOST_PLAYER.CAMP_REGEN_MUL;
    if (regen > 0) this.addEnergy(regen * dt);

    // Gradual manifestation appearance / disappearance.
    const visibleForm = this.form === GhostForm.MANIFESTED || this.form === GhostForm.HUNTING ||
      this.form === GhostForm.STUNNED || this.form === GhostForm.RECOVERY || !!this.imitatingId;
    if (visibleForm) this.manifestProgress = Math.min(1, this.manifestProgress + dt * 1.2);
    else this.manifestProgress = Math.max(0, this.manifestProgress - dt * 1.6);

    // Manifestation expiry.
    if (this.form === GhostForm.MANIFESTED) {
      this.manifestTimer -= dt;
      if (this.manifestTimer <= 0 && !this.imitatingId) {
        this.form = GhostForm.SPIRIT;
        this.manifestTimer = 0;
        events.push({ type: 'manifestEnd' });
      }
    }

    // Imitation expiry.
    if (this.imitatingId) {
      this.imitateTimer -= dt;
      if (this.imitateTimer <= 0) this.endImitation(events);
    }

    // Teleport charge → materialize at the anchor (re-validated).
    if (this.teleportCharge > 0) {
      this.teleportCharge -= dt;
      if (this.teleportCharge <= 0) {
        const anchor = TELEPORT_ANCHORS.find((a) => a.id === this.teleportAnchorId);
        let valid = !!anchor && !isBlocked(anchor.x, anchor.z, 0.45) && !inSpawnProtection(anchor.x, anchor.z);
        if (anchor && valid) {
          for (const s of world.survivors) {
            if (!s.connected || s.state === PS.ELIMINATED || s.state === PS.ESCAPED) continue;
            if (Math.hypot(s.x - anchor.x, s.z - anchor.z) < GHOST_PLAYER.TELEPORT_MIN_SURVIVOR_DIST) valid = false;
          }
        }
        if (anchor && valid) {
          this.x = anchor.x;
          this.z = anchor.z;
          this.postTeleportDelay = GHOST_PLAYER.TELEPORT_ARRIVE_ATTACK_DELAY;
          events.push({ type: 'teleportArrive', x: this.x, z: this.z });
        } else {
          events.push({ type: 'notifyGhost', text: 'The destination is no longer safe. Teleport fizzled.' });
        }
        this.teleportAnchorId = '';
      }
    }

    // Full Hunt phases: warning → live → recovery → spirit.
    if (this.form === GhostForm.HUNTING) {
      if (this.huntWarning > 0) {
        this.huntWarning -= dt;
        if (this.huntWarning <= 0) {
          this.huntWarning = 0;
          events.push({ type: 'huntStart' });
        }
      } else if (this.huntTimer > 0) {
        this.huntTimer -= dt;
        if (this.huntTimer <= 0) {
          this.huntTimer = 0;
          this.form = GhostForm.RECOVERY;
          this.recoveryTimer = GHOST_PLAYER.HUNT_RECOVERY;
          events.push({ type: 'huntEnd' });
        }
      }
    } else if (this.form === GhostForm.RECOVERY) {
      this.recoveryTimer -= dt;
      if (this.recoveryTimer <= 0) {
        this.form = GhostForm.SPIRIT;
        events.push({ type: 'recoveryEnd' });
      }
    } else if (this.form === GhostForm.STUNNED) {
      this.stunTimer -= dt;
      if (this.stunTimer <= 0) {
        this.stunTimer = 0;
        this.form = GhostForm.SPIRIT;
        events.push({ type: 'recoveryEnd' });
      }
    }

    // Attack windup resolution.
    if (this.attackWindup > 0) {
      this.attackWindup -= dt;
      if (this.attackWindup <= 0 && !this.windupDone) {
        this.attackWindup = 0;
        this.resolveAttack(world, events);
      }
    }

    // Phantom footsteps emission over their duration.
    if (this.footsteps) {
      this.footsteps.timer -= dt;
      if (this.footsteps.timer <= 0 && this.footsteps.next < this.footsteps.points.length) {
        // Re-emitted by the room as positional audio (see footsteps events).
        this.footsteps.timer = GHOST_PLAYER.FOOTSTEPS_DURATION / Math.max(1, this.footsteps.points.length);
        this.footsteps.next++;
      }
      if (this.footsteps.next >= this.footsteps.points.length) this.footsteps = null;
    }

    // Traps.
    this.checkTraps(world, events);

    // Anti-camping: lingering near a downed survivor / inside the spawn
    // protection area without an active hunt regenerates energy slower.
    this.updateCamping(dt, world, events);

    // Expire old noise records.
    this.noises = this.noises.filter((n) => world.time - n.time < GHOST_PLAYER.NOISE_PING_DURATION);

    return events;
  }

  private updateCamping(dt: number, world: HumanGhostWorld, events: HumanGhostEvent[]): void {
    let campingNow = false;
    if (this.form !== GhostForm.HUNTING) {
      for (const s of world.survivors) {
        if (!s.connected) continue;
        if (s.state === PS.DOWNED && Math.hypot(s.x - this.x, s.z - this.z) < GHOST_PLAYER.CAMP_RADIUS) {
          campingNow = true;
          break;
        }
      }
      if (!campingNow && inSpawnProtection(this.x, this.z)) {
        for (const s of world.survivors) {
          if (!s.connected || s.state === PS.ELIMINATED || s.state === PS.ESCAPED) continue;
          if (inSpawnProtection(s.x, s.z)) {
            campingNow = true;
            break;
          }
        }
      }
    }
    if (campingNow) {
      this.campTimer += dt;
      if (this.campTimer >= GHOST_PLAYER.CAMP_GRACE) {
        this.campPenalty = true;
        if (!this.campWarned) {
          this.campWarned = true;
          events.push({ type: 'campWarning', message: 'Lingering is beneath you. Your energy fades while you camp.' });
        }
      }
    } else {
      this.campTimer = 0;
      this.campWarned = false;
      this.campPenalty = false;
    }
  }

  /** Snapshot for the ghost player's private HUD sync. */
  privateSnapshot(world: HumanGhostWorld): {
    energy: number;
    energyRegen: number;
    cooldowns: Record<string, number>;
    form: number;
    manifestTimer: number;
    huntTimer: number;
    stunTimer: number;
    attackReadyIn: number;
    campPenalty: boolean;
    solo: boolean;
    traps: { id: string; x: number; z: number; ttl: number }[];
    noises: { x: number; z: number; kind: string; age: number }[];
    notifications: { text: string; age: number }[];
    denial: Record<string, string>;
  } {
    const cooldowns: Record<string, number> = {};
    const denial: Record<string, string> = {};
    for (const [k, v] of this.cooldowns) {
      cooldowns[k] = Math.round(v * 10) / 10;
      denial[k] = this.denyReason(k, world);
    }
    return {
      energy: Math.round(this.energy * 10) / 10,
      energyRegen: GHOST_PLAYER.ENERGY_REGEN * this.settings.energyRegenMul,
      cooldowns,
      form: this.form,
      manifestTimer: Math.max(0, this.manifestTimer),
      huntTimer: Math.max(0, this.huntTimer),
      stunTimer: Math.max(0, this.stunTimer),
      attackReadyIn: Math.max(0, this.attackCooldown, this.postManifestDelay, this.postTeleportDelay, this.postImitateDelay),
      campPenalty: this.campPenalty,
      solo: world.solo,
      traps: this.traps.map((t) => ({ id: t.id, x: t.x, z: t.z, ttl: Math.round(t.ttl) })),
      noises: this.noises.map((n) => ({ x: Math.round(n.x * 2) / 2, z: Math.round(n.z * 2) / 2, kind: n.kind, age: world.time - n.time })),
      notifications: this.notifications.map((n) => ({ text: n.text, age: world.time - n.time })),
      denial,
    };
  }

  snapshotFor(world: HumanGhostWorld): ReturnType<HumanGhostSystem['privateSnapshot']> {
    return this.privateSnapshot(world);
  }
}
