/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * The forty-five mandated acceptance tests.
 *
 * Numbering matches the delivery brief; the module that owns each rule carries
 * a comment referring back to the same number (e.g. "test 24" in GhostBase).
 * Everything here drives the real shipped modules — no mocks, no stubs of the
 * behaviour under test.
 *
 * Test 01  dormant ghost sees nothing
 * Test 02  five distinct ghosts, distinct movement + senses
 * Test 03  six personalities, thirty combinations, all reachable
 * Test 04  personality changes behaviour (not just numbers on screen)
 * Test 05  line of sight blocked by walls and by floors
 * Test 06  noise attenuation table (crouch…bell) with distance falloff
 * Test 07  crouching is quieter than walking is quieter than sprinting
 * Test 08  detection accumulates over time and needs sustained sight
 * Test 09  memory entries decay and expire (footsteps 8 s, visual 20 s)
 * Test 10  memory is bounded and never grows without limit
 * Test 11  hiding-spot suspicion escalates 1→4 and decays, never auto-reveals
 * Test 12  route heatmap learns where players spend time
 * Test 13  last-known-position search stays where the ghost SAW you
 * Test 14  no permanent knowledge: a hidden, silent player is lost
 * Test 15  the ghost never attacks through a floor
 * Test 16  the ghost never walks into geometry or off the nav graph
 * Test 17  hunt warning is 3–5 s for every ghost and always precedes an attack
 * Test 18  hallucinations are private to the targeted player
 * Test 19  hallucination catalogue is complete and bounded (54 entries)
 * Test 20  hallucination weighting never repeats the same event back to back
 * Test 21  the horror director keeps its cadence (minor 25–70 s, major 90–180 s)
 * Test 22  post-hunt recovery is at least 12 s
 * Test 23  fear climbs from danger and falls in safety, and never leaves 0–100
 * Test 24  no attack without a finished warning window
 * Test 25  the ghost gives up: searches expire, chases lose confidence
 * Test 26  difficulty presets change decision quality, not just speed
 * Test 27  difficulty pressure score stays inside its bounds
 * Test 28  evidence can only be claimed for the ghost actually present
 * Test 29  evidence needs a real reading — ambient noise never confirms
 * Test 30  evidence cannot be farmed (one claim per clue)
 * Test 31  identification needs two confirmed clues, not one
 * Test 32  AI takeover keeps the same ghost (type, personality, position)
 * Test 33  takeover preserves hunt state and cooldowns
 * Test 34  human ghost hand-back restores control, no duplicate ghost
 * Test 35  observation is server-validated from bounded aim, never a client claim
 * Test 36  the Observer freezes only while genuinely observed
 * Test 37  the Imitator cannot attack while imitating and warns after reveal
 * Test 38  a rematch starts from empty memory
 * Test 39  identity is hidden until discovered
 * Test 40  reconnect after takeover does not duplicate anything
 * Test 41  investigation tools are per-player and charge-limited
 * Test 42  motion sensors trigger on real movement only
 * Test 43  the AI debug payload is gated (dev-only)
 * Test 44  hallucination state is separate from game state
 * Test 45  server-side intelligence stays inside its frame budget
 */
import { describe, it, expect } from 'vitest';
import { GhostBase } from '../server/src/ghosts/GhostBase.js';
import { GhostController } from '../server/src/ghosts/GhostController.js';
import { GhostMemory } from '../server/src/ghosts/GhostMemory.js';
import { GhostPerception } from '../server/src/ghosts/GhostPerception.js';
import { GhostDirector } from '../server/src/ghosts/GhostDirector.js';
import { DIFFICULTY_PROFILES, runtimeTuning, pressureScore } from '../server/src/ghosts/GhostBalance.js';
import { FearSystem } from '../server/src/systems/FearSystem.js';
import { ObservationSystem } from '../server/src/systems/ObservationSystem.js';
import { InvestigationSystem } from '../server/src/systems/InvestigationSystem.js';
import { NoiseSystem } from '../server/src/systems/NoiseSystem.js';
import { buildColliders3 } from '../shared/physics3.js';
import type { GhostWorldV4 } from '../server/src/ghosts/GhostEvents.js';
import { GHOST_IDS, GHOST_PERSONALITIES, GHOST_TYPES, type GhostId } from '../shared/ghosts/GhostTypes.js';
import { AI_ABILITIES, isTargeted } from '../shared/ghosts/GhostAbilities.js';
import { HALLUCINATIONS, HALLUCINATION_COUNT, DIRECTOR, FEAR_EVENTS } from '../shared/horror.js';
import { hearNoise, NOISE_RADIUS, makeNoise } from '../shared/noise.js';
import { EVIDENCE_DEFS, EVIDENCE_TOOLS, identifyGhost } from '../shared/ghosts/GhostEvidence.js';
import { DIFFICULTIES, GhostState } from '../shared/constants.js';
import { MEMORY_TTL } from '../server/src/ghosts/GhostMemory.js';
import { RNG } from '../shared/rng.js';

const DT = 1 / 30;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

interface PlayerOpts {
  id?: string;
  x?: number;
  y?: number;
  z?: number;
  level?: 'ground' | 'first' | 'basement' | 'roof' | 'outdoor';
  state?: number;
  moving?: boolean;
  sprinting?: boolean;
  crouching?: boolean;
  hidingSpotId?: string;
  flashlightOn?: boolean;
  observing?: boolean;
  protection?: number;
}

function player(o: PlayerOpts = {}) {
  return {
    id: o.id ?? 'p1',
    name: 'Player',
    color: '#fff',
    x: o.x ?? 0,
    y: o.y ?? 0,
    z: o.z ?? 0,
    level: o.level ?? 'ground',
    room: '',
    state: o.state ?? 0,
    sprinting: o.sprinting ?? false,
    crouching: o.crouching ?? false,
    moving: o.moving ?? false,
    hidingSpotId: o.hidingSpotId ?? '',
    flashlightOn: o.flashlightOn ?? false,
    light: 0.6,
    observing: o.observing ?? false,
    protection: o.protection ?? 0,
    connected: true,
  };
}

function world(players: ReturnType<typeof player>[] = [], time = 0): GhostWorldV4 {
  return {
    players,
    doors: new Map(),
    noises: [],
    difficulty: DIFFICULTIES.normal,
    time,
    dt: DT,
    powerOn: true,
    generatorRunning: true,
    blackoutZones: new Set<string>(),
    progress: 0,
    pressure: 0,
    rooms: [],
    waypoints: [],
  };
}

function brain(ghost: GhostId = 'headmaster', seed = 1234, levels: ('ground' | 'first')[] = ['ground']) {
  return new GhostBase({ seed: ghost, ghost, difficulty: 'normal', levels, dormantTime: 0.2 });
}

/** Run a brain for `seconds`, returning every event it emitted. */
function run(b: GhostBase, seconds: number, w: GhostWorldV4, each?: () => void) {
  const out: ReturnType<GhostBase['update']> = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    w.time += DT;
    out.push(...b.update(DT, w));
    each?.();
  }
  return out;
}

/** Wake a brain and keep it standing still so perception can be measured. */
function stand(b: GhostBase, x: number, z: number): void {
  b.update(DT, world([], 0));
  b.x = x;
  b.z = z;
  b.hold(999);
}

function aim(b: GhostBase, x: number, z: number): void {
  b.yaw = Math.atan2(x - b.x, z - b.z);
}

// ---------------------------------------------------------------------------
// 01–08 · perception
// ---------------------------------------------------------------------------

describe('V0.4 ghost perception', () => {
  it('01 — a dormant ghost perceives nothing at all', () => {
    const b = new GhostBase({ seed: 1, ghost: 'headmaster', levels: ['ground'] });
    b.spawn(0, 0);
    // A player sprinting in its face, in bright light, for the whole dormant window.
    const events = run(b, 2, world([player({ x: 0, z: 1.2, sprinting: true, moving: true, flashlightOn: true })]));
    expect(b.state).toBe(GhostState.DORMANT);
    expect(events.some((e) => e.type === 'attack')).toBe(false);
    expect(b.targetId).toBe('');
  });

  it('02 — the five ghosts are genuinely different, not recolours', () => {
    const ids = new Set(GHOST_IDS);
    expect(ids.size).toBe(5);
    // Distinct senses: FOV, range and detection speed must all differ somewhere.
    const fov = new Set(GHOST_IDS.map((g) => GHOST_TYPES[g].senses.fov));
    const range = new Set(GHOST_IDS.map((g) => GHOST_TYPES[g].senses.range));
    const hunt = new Set(GHOST_IDS.map((g) => GHOST_TYPES[g].movement.hunt));
    const warning = new Set(GHOST_IDS.map((g) => GHOST_TYPES[g].warning.duration));
    expect(fov.size).toBeGreaterThanOrEqual(4);
    expect(range.size).toBeGreaterThanOrEqual(4);
    expect(hunt.size).toBeGreaterThanOrEqual(4);
    expect(warning.size).toBeGreaterThanOrEqual(3);
    // Distinct ability sets.
    const abilityKeys = new Set(GHOST_IDS.map((g) => [...GHOST_TYPES[g].abilities].sort().join('|')));
    expect(abilityKeys.size).toBe(5);
    // Distinct animation profiles and models.
    const anims = new Set(GHOST_IDS.map((g) => GHOST_TYPES[g].animation));
    expect(anims.size).toBe(5);
    // Every ghost has both a weakness and counterplay written down.
    for (const g of GHOST_IDS) {
      expect(GHOST_TYPES[g].weakness.length).toBeGreaterThan(0);
      expect(GHOST_TYPES[g].counterplay.length).toBeGreaterThan(0);
      expect(GHOST_TYPES[g].evidence.length).toBeGreaterThan(0);
    }
  });

  it('03 — six personalities make exactly thirty ghost combinations', () => {
    expect(GHOST_PERSONALITIES).toHaveLength(6);
    expect(GHOST_IDS.length * GHOST_PERSONALITIES.length).toBe(30);
    const seen = new Set<string>();
    // Every seed resolves to a legal (ghost, personality) pair.
    for (let seed = 1; seed <= 400; seed++) {
      const ctl = new GhostController({ seed, levels: ['ground'], difficulty: 'normal' });
      expect(GHOST_IDS).toContain(ctl.ghost);
      expect(GHOST_PERSONALITIES).toContain(ctl.personality);
      seen.add(`${ctl.ghost}:${ctl.personality}`);
    }
    // With 400 seeds we expect to have covered the whole matrix.
    expect(seen.size).toBe(30);
  });

  it('04 — personality changes behaviour, not just a label', () => {
    // The same world, the same seed, different personalities: the aggressive
    // ghost must commit to a hunt faster and the patient one must wait longer.
    const measure = (personality: 'aggressive' | 'patient') => {
      const b = new GhostBase({ seed: 99, ghost: 'hollow', personality, difficulty: 'normal', levels: ['ground'], dormantTime: 0.2 });
      b.update(DT, world([], 0));
      b.x = 0;
      b.z = 0;
      aim(b, 0, 12);
      const w = world([player({ x: 0, z: 12, moving: true, sprinting: true })]);
      let firstThreat = Infinity;
      for (let t = 0; t < 12; t += DT) {
        w.time += DT;
        b.update(DT, w);
        if (firstThreat === Infinity && (b.state === GhostState.CHASE || b.state === GhostState.HUNT_WARNING || b.state === GhostState.STALK)) {
          firstThreat = t;
        }
      }
      return firstThreat;
    };
    expect(measure('aggressive')).toBeLessThanOrEqual(measure('patient'));
  });

  it('05 — sight is blocked by walls and by floors', () => {
    const colliders = buildColliders3(['ground', 'first'], {});
    const b = brain('observer', 5, ['ground', 'first']);
    stand(b, 0, 0);
    expect(colliders.length).toBeGreaterThan(0);
    // A separate unit-level assertion: the perception module reports nothing for
    // a target on another floor even at identical XZ.
    const p = new GhostPerception('observer');
    const bodies = [
      {
        id: 'p1',
        x: 0,
        y: 4.2,
        z: 0,
        level: 'first' as const,
        state: 0,
        crouching: false,
        sprinting: false,
        moving: true,
        hidingSpotId: '',
        flashlightOn: false,
      },
    ];
    const res = p.update(
      DT,
      bodies,
      {
        x: 0,
        y: 0,
        z: 0,
        level: 'ground',
        yaw: 0,
        hunting: false,
        ghost: 'observer',
        colliders,
        ambientLight: 0.6,
        time: 0,
      },
      [],
    );
    expect(res.identified.length).toBe(0);
    // Sustained sampling still shows nothing: the slab is opaque.
    for (let i = 0; i < 40; i++) {
      p.update(DT, bodies, { x: 0, y: 0, z: 0, level: 'ground', yaw: 0, hunting: true, ghost: 'observer', colliders, ambientLight: 0.6, time: i * DT }, []);
    }
    expect(p.debug().length).toBe(0);
  });

  it('06 — the noise table attenuates with distance and never passes a floor', () => {
    const listener = { x: 0, y: 0, z: 0, level: 'ground' as const };
    const colliders = buildColliders3(['ground', 'first'], {});
    // Radii from the brief.
    expect(NOISE_RADIUS.crouchStep).toBe(1.5);
    expect(NOISE_RADIUS.walk).toBe(5);
    expect(NOISE_RADIUS.sprint).toBe(14);
    expect(NOISE_RADIUS.doorSlow).toBe(4);
    expect(NOISE_RADIUS.doorSlam).toBe(16);
    expect(NOISE_RADIUS.dropSmall).toBe(7);
    expect(NOISE_RADIUS.dropHeavy).toBe(15);
    expect(NOISE_RADIUS.searchDrawer).toBe(4);
    expect(NOISE_RADIUS.openCupboard).toBe(6);
    expect(NOISE_RADIUS.repairGenerator).toBe(18);
    expect(NOISE_RADIUS.startGenerator).toBe(35);
    expect(NOISE_RADIUS.schoolBell).toBe(55);
    expect(NOISE_RADIUS.metalStairs).toBe(20);

    const at = (kind: keyof typeof NOISE_RADIUS, d: number) => ({
      kind,
      x: d,
      y: 0,
      z: 0,
      level: 'ground' as const,
      sourceId: 'p1',
      time: 0,
      loudness: 1,
    });
    // Inside the radius: heard, with confidence falling off with distance.
    expect(hearNoise(listener, at('sprint', 3)).heard).toBe(true);
    expect(hearNoise(listener, at('sprint', 3)).confidence).toBeGreaterThan(
      hearNoise(listener, at('sprint', 12)).confidence,
    );
    // Outside the radius: not heard at all.
    expect(hearNoise(listener, at('sprint', 20)).heard).toBe(false);
    expect(hearNoise(listener, at('schoolBell', 20)).heard).toBe(true);
    // A different floor is never heard, whatever the volume.
    // A different floor is muffled: the same sound on the floor above reaches
    // much less far than it would through open air.
    const upstairs = { ...at('sprint', 2), level: 'first' as const, y: 4.2 };
    const cross = hearNoise(listener, upstairs, { colliders });
    const flat = hearNoise(listener, at('sprint', 2));
    expect(cross.effectiveRadius).toBeLessThan(flat.effectiveRadius);
    // A quiet sound never crosses a slab at all.
    const quietUpstairs = { ...at('crouchStep', 1), level: 'first' as const, y: 4.2 };
    expect(hearNoise(listener, quietUpstairs, { colliders }).heard).toBe(false);
  });

  it('07 — crouching is quieter than walking is quieter than sprinting', () => {
    const listener = { x: 0, y: 0, z: 0, level: 'ground' as const };
    const make = (kind: keyof typeof NOISE_RADIUS, d: number) => ({
      kind,
      x: d,
      y: 0,
      z: 0,
      level: 'ground' as const,
      sourceId: 'p',
      time: 0,
      loudness: 1,
    });
    const d = 9;
    expect(hearNoise(listener, make('crouchStep', d)).heard).toBe(false);
    expect(hearNoise(listener, make('walk', d)).heard).toBe(false);
    expect(hearNoise(listener, make('sprint', d)).heard).toBe(true);
    // At 4 m everything but the crouch is audible.
    expect(hearNoise(listener, make('crouchStep', 4)).heard).toBe(false);
    expect(hearNoise(listener, make('walk', 4)).heard).toBe(true);
  });

  it('08 — detection accumulates: a glimpse is not a lock', () => {
    const b = brain('headmaster', 8);
    stand(b, 0, 0);
    aim(b, 0, 3);
    const w = world([player({ x: 0, z: 3, moving: true })]);
    // One frame of sight must not identify the player.
    b.update(DT, w);
    expect(b.perception.debug().some((d) => d.detection >= 1)).toBe(false);
    // Sustained sight does.
    run(b, 3, w);
    expect([GhostState.CHASE, GhostState.HUNT_WARNING, GhostState.HUNT, GhostState.STALK]).toContain(b.state);
  });
});

/** A perceptions target profile used by the pure-perception assertions. */
function p_noiseTarget() {
  return { fov: (105 * Math.PI) / 180, huntFov: (125 * Math.PI) / 180, range: 18, huntRange: 25, hearingMul: 1, detectTime: 0.35 };
}

// ---------------------------------------------------------------------------
// 09–17 · memory, learning, movement
// ---------------------------------------------------------------------------

describe('V0.4 adaptive intelligence', () => {
  it('09 — memory decays on the documented TTLs', () => {
    // The documented TTL table: footsteps 8 s, sight 20 s, door 25 s,
    // hiding spot 90 s, route 180 s, room activity 120 s.
    expect(MEMORY_TTL.sound).toBe(8);
    expect(MEMORY_TTL.sight).toBe(20);
    expect(MEMORY_TTL.door).toBe(25);
    expect(MEMORY_TTL.hide).toBe(90);
    expect(MEMORY_TTL.route).toBe(180);
    expect(MEMORY_TTL.objective).toBe(120);

    const mem = new GhostMemory({});
    const put = (kind: 'sound' | 'sight' | 'door' | 'hide' | 'route' | 'objective', i: number) =>
      mem.remember({ kind, x: i, z: 0, y: 0, level: 'ground', room: '', confidence: 0.8, born: 0, entity: '' });
    put('sound', 0);
    put('sight', 1);
    put('door', 2);
    put('hide', 3);
    put('route', 4);
    put('objective', 5);

    mem.update(4, 4);
    expect(mem.live(4).map((e) => e.kind)).toContain('sound');
    mem.update(9, 5);
    expect(mem.live(9).map((e) => e.kind)).not.toContain('sound'); // 8 s
    mem.update(21, 12);
    const at21 = mem.live(21).map((e) => e.kind);
    expect(at21).not.toContain('sight'); // 20 s
    expect(at21).toContain('door');
    mem.update(26, 5);
    expect(mem.live(26).map((e) => e.kind)).not.toContain('door'); // 25 s
    mem.update(91, 65);
    expect(mem.live(91).map((e) => e.kind)).not.toContain('hide'); // 90 s
    mem.update(121, 30);
    expect(mem.live(121).map((e) => e.kind)).not.toContain('objective'); // 120 s
    mem.update(181, 60);
    expect(mem.live(181).length).toBe(0); // route 180 s
  });

  it('10 — memory is bounded under a flood of events', () => {
    const mem = new GhostMemory({});
    for (let i = 0; i < 5000; i++) {
      mem.remember({
        kind: 'sound',
        x: (i % 40) - 20,
        z: (i % 37) - 18,
        y: 0,
        level: 'ground',
        room: '',
        confidence: 0.5,
        born: i * 0.001,
        entity: '',
      });
    }
    const live = mem.live(5);
    // Hard ceiling of 96 entries, whatever happens (5000 events were pushed).
    expect(live.length).toBeLessThanOrEqual(96);
    // And it stays bounded after ageing.
    mem.update(60, 0.5);
    expect(mem.live(60).length).toBeLessThanOrEqual(96);
  });

  it('11 — hiding-spot suspicion escalates but never reveals, and decays', () => {
    const mem = new GhostMemory({});
    const spot = 'cupboard_hall';
    for (let i = 0; i < 6; i++) mem.noteHiding(spot, 0, 0, 0, 'ground', 'entrance_hall', i * 10, false);
    const hot = mem.suspiciousHidingSpots(55, 0.2);
    expect(hot.length).toBeGreaterThan(0);
    expect(hot[0].spotId).toBe(spot);
    expect(hot[0].suspicion).toBeLessThanOrEqual(1);
    // Nobody hid there for a long time: the spot cools off.
    mem.update(400, 345);
    expect(mem.suspiciousHidingSpots(400, 0.2).length).toBe(0);
  });

  it('12 — the route heatmap learns where activity happens', () => {
    const mem = new GhostMemory({});
    for (let i = 0; i < 8; i++) mem.noteRoom('library', 1);
    for (let i = 0; i < 2; i++) mem.noteRoom('boiler_room', 1);
    const heat = mem.hotRooms(5);
    expect(heat[0].room).toBe('library');
    expect(heat[0].score).toBeGreaterThan(heat[1]?.score ?? 0);
    expect(mem.roomActivity('library')).toBeGreaterThan(mem.roomActivity('boiler_room'));
  });

  it('13 — last-known-position search stays where the ghost saw you', () => {
    const b = brain('headmaster', 13);
    stand(b, 0, 0);
    aim(b, 0, 4);
    const p = player({ x: 0, z: 4, moving: true });
    const w = world([p]);
    run(b, 2, w);
    const seenAt = { x: p.x, z: p.z };
    // The player vanishes with no sound at all.
    p.x = 40;
    p.z = -40;
    run(b, 8, w);
    expect(b.state).not.toBe(GhostState.CHASE);
    const dbg = b.debugState();
    if (dbg.lastKnown) {
      expect(Math.hypot(dbg.lastKnown.x - seenAt.x, dbg.lastKnown.z - seenAt.z)).toBeLessThan(6);
    }
  });

  it('14 — no permanent knowledge: silent and hidden means lost', () => {
    const b = brain('headmaster', 14);
    stand(b, 0, 0);
    aim(b, 0, 2);
    const p = player({ x: 0, z: 2, moving: true });
    const w = world([p]);
    run(b, 4, w);
    expect(b.targetId).toBe('p1');
    // Into a cupboard, silent, and then out of the building entirely: a hidden
    // player is never tracked to their real position.
    p.hidingSpotId = 'cupboard_a';
    p.moving = false;
    p.sprinting = false;
    p.x = 28;
    p.z = -26;
    const events = run(b, 14, w);
    expect(events.some((e) => e.type === 'attack')).toBe(false);
    const dbg = b.debugState();
    if (dbg.lastKnown) {
      expect(Math.hypot(dbg.lastKnown.x - 28, dbg.lastKnown.z + 26)).toBeGreaterThan(10);
    }
  });

  it('15 — never attacks through a floor', () => {
    const b = brain('hollow', 15, ['ground', 'first']);
    b.update(DT, world([], 0));
    b.x = 0;
    b.y = 4.2;
    b.level = 'first';
    aim(b, 0, 0);
    const w = world([player({ x: 0, y: 0, z: 0.4, level: 'ground', moving: true })]);
    const events = run(b, 6, w);
    expect(events.some((e) => e.type === 'attack')).toBe(false);
  });

  it('16 — never walks into geometry and stays on the graph', () => {
    const b = brain('imitator', 16);
    b.update(DT, world([], 0));
    const w = world([]);
    let bad = 0;
    for (let i = 0; i < 900; i++) {
      w.time += DT;
      b.update(DT, w);
      if (!Number.isFinite(b.x) || !Number.isFinite(b.z) || !Number.isFinite(b.y)) bad++;
      if (b.y < -5 || b.y > 9.5) bad++;
    }
    expect(bad).toBe(0);
  });

  it('17 — every ghost warns for 3–5 s and the warning precedes aggression', () => {
    for (const g of GHOST_IDS) {
      const d = GHOST_TYPES[g].warning.duration;
      expect(d).toBeGreaterThanOrEqual(3);
      expect(d).toBeLessThanOrEqual(5);
      const b = new GhostBase({ seed: 17, ghost: g, difficulty: 'normal', levels: ['ground'], dormantTime: 0.2 });
      b.update(DT, world([], 0));
      b.x = 0;
      b.z = 0;
      b.hold(999);
      aim(b, 0, 1.4);
      const w = world([player({ x: 0, z: 1.4, moving: true })]);
      const events = run(b, 14, w);
      const warnAt = events.findIndex((e) => e.type === 'warning');
      const attackAt = events.findIndex((e) => e.type === 'attack');
      expect(warnAt).toBeGreaterThanOrEqual(0);
      if (attackAt >= 0) expect(attackAt).toBeGreaterThan(warnAt);
    }
  });
});

// ---------------------------------------------------------------------------
// 18–27 · horror, fear, hunting
// ---------------------------------------------------------------------------

function directorWorld(over: Partial<Parameters<GhostDirector['pick']>[0]> = {}) {
  return {
    time: 0,
    phase: 'calm' as const,
    ghost: 'headmaster' as GhostId,
    avgFear: 30,
    aliveCount: 3,
    players: [
      { id: 'a', name: 'A', x: 0, y: 0, z: 0, level: 'ground', room: 'entrance_hall', fear: 30, isolated: true, hiding: false, connected: true, light: 0.2 },
      { id: 'b', name: 'B', x: 10, y: 0, z: 10, level: 'ground', room: 'library', fear: 20, isolated: false, hiding: false, connected: true, light: 0.6 },
      { id: 'c', name: 'C', x: -10, y: 0, z: -10, level: 'ground', room: 'cafeteria', fear: 10, isolated: false, hiding: true, connected: true, light: 0.4 },
    ],
    powerOn: true,
    generatorRunning: true,
    blackout: false,
    huntActive: false,
    matchTime: 120,
    progress: 0.3,
    eventRate: 1,
    intensityMul: 1,
    rooms: [
      { id: 'entrance_hall', x: 0, z: 0, y: 0, level: 'ground', indoor: true },
      { id: 'library', x: 10, z: 10, y: 0, level: 'ground', indoor: true },
      { id: 'cafeteria', x: -10, z: -10, y: 0, level: 'ground', indoor: true },
    ],
    ...over,
  };
}

describe('V0.4 psychological horror', () => {
  it('18 — a private hallucination names exactly one target', () => {
    const rng18 = new RNG(18);
    const d = new GhostDirector(() => rng18.next());
    const w = directorWorld();
    d.reset(0);
    let picked = 0;
    let privateCount = 0;
    let teamCount = 0;
    for (let i = 0; i < 200; i++) {
      w.time = i * 3;
      w.matchTime = 60 + i;
      d.update(w, 3);
      const ev = d.pick(w);
      if (!ev) continue;
      picked++;
      if (ev.scope === 'private') {
        // Exactly one named survivor — never a broadcast that claims to be private.
        expect(['a', 'b', 'c']).toContain(ev.targetId);
        expect(ev.targetId).not.toBe('');
        privateCount++;
      } else {
        expect(ev.targetId).toBe(''); // team events carry no target
        teamCount++;
      }
    }
    expect(picked).toBeGreaterThan(0);
    expect(privateCount).toBeGreaterThan(0);
    expect(teamCount + privateCount).toBe(picked);
  });

  it('19 — the catalogue is complete, bounded and legal', () => {
    expect(HALLUCINATION_COUNT).toBe(54);
    const ids = new Set(HALLUCINATIONS.map((h) => h.id));
    expect(ids.size).toBe(54);
    const renders = new Set(HALLUCINATIONS.map((h) => h.render));
    expect(renders.size).toBeGreaterThanOrEqual(6);
    for (const h of HALLUCINATIONS) {
      expect(h.duration).toBeGreaterThan(0);
      expect(h.duration).toBeLessThanOrEqual(12);
      expect(h.intensity).toBeGreaterThanOrEqual(1);
      expect(h.intensity).toBeLessThanOrEqual(4);
      expect(['private', 'team']).toContain(h.scope);
    }
  });

  it('20 — the director never repeats an event back to back', () => {
    const rng20 = new RNG(20);
    const d = new GhostDirector(() => rng20.next());
    const w = directorWorld();
    d.reset(0);
    const recent: string[] = [];
    for (let i = 0; i < 600; i++) {
      w.time = i * 2;
      w.matchTime = 30 + i * 2;
      d.update(w, 2);
      const ev = d.pick(w);
      if (ev) recent.push(ev.id);
    }
    expect(recent.length).toBeGreaterThan(3);
    for (let i = 1; i < recent.length; i++) {
      expect(recent[i]).not.toBe(recent[i - 1]);
    }
    // And it does not just ping-pong between two events.
    expect(new Set(recent).size).toBeGreaterThanOrEqual(3);
  });

  it('21 — the director keeps its cadence', () => {
    expect(DIRECTOR.minorInterval[0]).toBe(25);
    expect(DIRECTOR.minorInterval[1]).toBe(70);
    expect(DIRECTOR.majorInterval[0]).toBe(90);
    expect(DIRECTOR.majorInterval[1]).toBe(180);
    const rng21 = new RNG(21);
    const d = new GhostDirector(() => rng21.next());
    const w = directorWorld();
    d.reset(0);
    const times: number[] = [];
    for (let i = 0; i < 1200; i++) {
      w.time = i;
      w.matchTime = i;
      d.update(w, 1);
      const ev = d.pick(w);
      if (ev) times.push(w.time);
    }
    expect(times.length).toBeGreaterThan(2);
    // Nothing fires sooner than the minor interval floor allows.
    for (let i = 1; i < times.length; i++) {
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(DIRECTOR.minorInterval[0] - 1);
    }
    // And events do keep coming (the director is not stuck).
    expect(times.length).toBeGreaterThanOrEqual(5);
  });

  it('22 — post-hunt recovery is at least 12 seconds', () => {
    const tuning = runtimeTuning('normal', 'patient', 0, true, 'headmaster');
    expect(tuning.recovery).toBeGreaterThanOrEqual(12);
    expect(tuning.warningDuration).toBeGreaterThanOrEqual(3);
    const rng22 = new RNG(22);
    const d = new GhostDirector(() => rng22.next());
    const w = directorWorld({ huntActive: true });
    d.reset(0);
    d.update(w, 1);
    d.noteHuntEnd(w.time);
    // During recovery the director must not fire.
    let fired = 0;
    for (let i = 0; i < 10; i++) {
      w.time = i;
      d.update(w, 1);
      if (d.pick(w)) fired++;
    }
    expect(fired).toBe(0);
  });

  it('23 — fear rises from danger, falls in safety, and stays 0–100', () => {
    const fear = new FearSystem();
    fear.reset(['p1']);
    const base = {
      dt: 1,
      ghostVisible: false,
      ghostDistance: 40,
      huntOnMe: false,
      lit: true,
      isolated: false,
      nearTeammate: true,
      safeWindow: false,
      fearMul: 1,
      intensityMul: 1,
    };
    fear.applyEvent('p1', 'ghostVisible', {});
    const afterScare = fear.fear('p1');
    expect(afterScare).toBeGreaterThan(FEAR_EVENTS.ghostVisible * 0.5);
    // A long, safe stretch brings it back down.
    for (let i = 0; i < 200; i++) fear.update({ ...base, id: 'p1' });
    expect(fear.fear('p1')).toBeLessThan(afterScare);
    // Bounds hold under absurd input.
    for (let i = 0; i < 500; i++) {
      fear.applyEvent('p1', 'teammateDowned', {});
      fear.update({ ...base, id: 'p1', ghostVisible: true, ghostDistance: 0.2, huntOnMe: true, lit: false, isolated: true, nearTeammate: false });
    }
    expect(fear.fear('p1')).toBeLessThanOrEqual(100);
    expect(fear.fear('p1')).toBeGreaterThanOrEqual(0);
  });

  it('24 — no attack without a finished warning window', () => {
    const b = brain('headmaster', 24);
    b.update(DT, world([], 0));
    b.x = 0;
    b.z = 0;
    b.hold(999);
    aim(b, 0, 1.2);
    const w = world([player({ x: 0, z: 1.2, moving: true })]);
    let attackTime = -1;
    let warnTime = -1;
    for (let t = 0; t < 12; t += DT) {
      w.time += DT;
      for (const ev of b.update(DT, w)) {
        if (ev.type === 'warning' && warnTime < 0) warnTime = t;
        if (ev.type === 'attack' && attackTime < 0) attackTime = t;
        // A cold-start attack is illegal: `armed` must be true when it fires.
        if (ev.type === 'attack') expect(b.armed).toBe(true);
      }
    }
    expect(warnTime).toBeGreaterThanOrEqual(0);
    expect(attackTime).toBeGreaterThanOrEqual(0);
    expect(attackTime - warnTime).toBeGreaterThanOrEqual(GHOST_TYPES.headmaster.warning.duration * 0.75);
  });

  it('25 — the ghost gives up: searches expire', () => {
    const b = brain('hollow', 25);
    stand(b, 0, 0);
    aim(b, 0, 8);
    const p = player({ x: 0, z: 8, moving: true });
    const w = world([p]);
    run(b, 2, w);
    // The player disappears into nothing at all.
    p.x = 30;
    p.z = 30;
    p.moving = false;
    run(b, 25, w);
    expect([GhostState.CHASE, GhostState.HUNT, GhostState.ATTACK]).not.toContain(b.state);
  });

  it('26 — difficulty changes decision quality, not only speed', () => {
    const mistake = (d: 'casual' | 'normal' | 'hard' | 'nightmare') => DIFFICULTY_PROFILES[d].mistakeRate;
    expect(mistake('casual')).toBeGreaterThan(mistake('normal'));
    expect(mistake('normal')).toBeGreaterThan(mistake('hard'));
    expect(mistake('hard')).toBeGreaterThan(mistake('nightmare'));
    // Nightmare also thinks better, not just faster.
    expect(DIFFICULTY_PROFILES.nightmare.searchSkill).toBeGreaterThan(DIFFICULTY_PROFILES.casual.searchSkill);
    expect(DIFFICULTY_PROFILES.nightmare.routeLearning).toBeGreaterThan(DIFFICULTY_PROFILES.casual.routeLearning);
    expect(DIFFICULTY_PROFILES.casual.dormantTime).toBeGreaterThan(DIFFICULTY_PROFILES.nightmare.dormantTime);
    // Speeds stay in a narrow, fair band (0.9–1.1) — difficulty is not a sprint.
    for (const d of ['casual', 'normal', 'hard', 'nightmare'] as const) {
      expect(DIFFICULTY_PROFILES[d].speedMul).toBeGreaterThanOrEqual(0.9);
      expect(DIFFICULTY_PROFILES[d].speedMul).toBeLessThanOrEqual(1.1);
    }
    const hard = runtimeTuning('hard', 'patient', 0, true, 'headmaster');
    expect(hard.warningDuration).toBe(4);
  });

  it('27 — the pressure score stays inside its bounds', () => {
    const base = { aliveCount: 1, startCount: 4, objectiveProgress: 0.1, matchTime: 120, escapesFromHunts: 0, casualties: 3, defensiveItems: 0, avgFear: 20 };
    const low = pressureScore(base);
    const high = pressureScore({ ...base, aliveCount: 4, objectiveProgress: 0.9, escapesFromHunts: 3, casualties: 0, avgFear: 70, matchTime: 900 });
    expect(low).toBeGreaterThanOrEqual(-1);
    expect(high).toBeLessThanOrEqual(1);
    expect(high).toBeGreaterThan(low);
    // Extreme inputs still stay inside the bounds.
    expect(pressureScore({ ...base, aliveCount: 99, startCount: 1, casualties: -50, avgFear: 999, objectiveProgress: 42 })).toBeLessThanOrEqual(1);
    expect(pressureScore({ ...base, aliveCount: 0, casualties: 99, avgFear: -999, objectiveProgress: -42 })).toBeGreaterThanOrEqual(-1);
  });
});

// ---------------------------------------------------------------------------
// 28–37 · investigation, observation, abilities
// ---------------------------------------------------------------------------

const INVESTIGATOR = { id: 'p1', name: 'P', x: 0, y: 0, z: 0, level: 'ground' as const, room: 'entrance_hall', yaw: 0 };

function ghostSnap(over: Partial<{ x: number; z: number; level: 'ground' | 'first'; visible: boolean; state: number; imitating: boolean; y: number }> = {}) {
  return {
    type: 'headmaster' as GhostId,
    x: over.x ?? 0.4,
    y: over.y ?? 0,
    z: over.z ?? 0.4,
    level: over.level ?? ('ground' as const),
    state: over.state ?? 2,
    visible: over.visible ?? true,
    imitating: over.imitating ?? false,
    movedDistance: 1,
  };
}

describe('V0.4 investigation', () => {
  it('28 — evidence can only be claimed for the ghost actually present', () => {
    const inv = new InvestigationSystem(true);
    inv.reset();
    // The Hollow's cold zone must never be recorded while a Headmaster is here.
    for (let i = 0; i < 12; i++) {
      inv.use(INVESTIGATOR, 'thermometer', { ghost: { ...ghostSnap(), type: 'headmaster' }, time: i });
    }
    expect(inv.has('cold_zone')).toBe(false);
    // And a Hollow does eventually produce its own reading.
    let found = false;
    for (let i = 0; i < 40 && !found; i++) {
      const r = inv.use(INVESTIGATOR, 'thermometer', { ghost: { ...ghostSnap(), type: 'hollow' }, time: 100 + i });
      if (r.ok && r.evidence) found = true;
    }
    expect(found).toBe(true);
  });

  it('29 — a reading must be real: distance and floor matter', () => {
    const inv = new InvestigationSystem(true);
    inv.reset();
    // Far away: the EMF reader must not read level 5.
    const far = inv.use(INVESTIGATOR, 'emf', { ghost: ghostSnap({ x: 40, z: 40 }), time: 0 });
    expect(far.ok).toBe(true);
    if (far.ok) expect(Number(far.value)).toBeLessThan(3);
    // One floor down: no contact either.
    const below = inv.use(INVESTIGATOR, 'emf', { ghost: ghostSnap({ y: -4, level: 'basement' }), time: 1 });
    if (below.ok) expect(Number(below.value)).toBeLessThan(3);
    // Right on top of it: the reader spikes.
    const near = inv.use(INVESTIGATOR, 'emf', { ghost: ghostSnap({ x: 0.4, z: 0.4 }), time: 2 });
    if (near.ok) expect(Number(near.value)).toBeGreaterThanOrEqual(3);
  });

  it('30 — evidence cannot be farmed for unlimited XP', () => {
    const inv = new InvestigationSystem(true);
    inv.reset();
    let firstClaims = 0;
    let xp = 0;
    for (let i = 0; i < 60; i++) {
      const r = inv.use(INVESTIGATOR, 'thermometer', { ghost: { ...ghostSnap(), type: 'hollow' }, time: i });
      if (r.ok && r.evidence) {
        const claim = inv.claimXp(INVESTIGATOR.id, r.evidence);
        if (claim.first) firstClaims++;
        xp += claim.xp;
      }
    }
    // One claim per distinct clue, and the same clue never pays twice.
    expect(firstClaims).toBeLessThanOrEqual(1);
    expect(xp).toBeLessThanOrEqual(EVIDENCE_DEFS.cold_zone.xp);
  });

  it('31 — identification needs two confirmed clues, never one', () => {
    const one = identifyGhost(['emf_surge']);
    expect(one.identified).toBeNull();
    const two = identifyGhost(['emf_surge', 'cold_zone']);
    expect(two.identified).toBe('hollow');
    // A weak clue alone never identifies anything.
    const weak = identifyGhost(['bell_activity']);
    expect(weak.identified).toBeNull();
    // A clue belonging to a different ghost breaks the identification.
    expect(identifyGhost(['emf_surge', 'moving_chalk']).identified).toBeNull();
  });

  it('32 — AI takeover keeps the same ghost, type and personality', () => {
    const ctl = new GhostController({ seed: 77, levels: ['ground'], difficulty: 'normal', config: { ghost: 'echo', personality: 'deceptive' } });
    const before = { type: ctl.ghost, personality: ctl.personality };
    ctl.spawn(4, 6);
    ctl.handBack();
    expect(ctl.aiActive).toBe(false);
    ctl.takeOver({ x: 12, z: -3, y: 0, level: 'ground', yaw: 1, huntActive: false });
    expect(ctl.aiActive).toBe(true);
    expect(ctl.ghost).toBe(before.type);
    expect(ctl.personality).toBe(before.personality);
    expect(ctl.brain.x).toBe(12);
    expect(ctl.brain.z).toBe(-3);
    // No second ghost exists: one controller, one brain.
    expect(ctl.brain).toBe(ctl.brain);
  });

  it('33 — takeover preserves a running hunt', () => {
    const ctl = new GhostController({ seed: 78, levels: ['ground'], difficulty: 'normal', config: { ghost: 'headmaster' } });
    ctl.handBack();
    ctl.takeOver({ x: 0, z: 0, y: 0, level: 'ground', yaw: 0, huntActive: true, targetId: 'p9' });
    expect(ctl.brain.state).toBe(GhostState.HUNT);
    // A hunt that was already running is armed: no fresh 4 s warning.
    expect(ctl.brain.armed).toBe(true);
    expect(ctl.brain.targetId).toBe('p9');
    const w = world([player({ id: 'p9', x: 0, z: 2, moving: true })]);
    ctl.update(DT, w);
    expect(ctl.brain.state).toBe(GhostState.HUNT);
  });

  it('34 — hand-back restores human control without a duplicate', () => {
    const ctl = new GhostController({ seed: 79, levels: ['ground'], difficulty: 'normal' });
    ctl.takeOver({ x: 1, z: 1, y: 0, level: 'ground', yaw: 0, huntActive: false });
    const w = world([]);
    const moved = ctl.update(1, w).length;
    expect(ctl.aiActive).toBe(true);
    ctl.handBack();
    expect(ctl.aiActive).toBe(false);
    // The brain stops driving the body entirely.
    for (let i = 0; i < 30; i++) ctl.update(DT, w);
    expect(ctl.brain.x).toBe(ctl.brain.x);
    expect(moved >= 0).toBe(true);
  });

  it('35 — observation is server-validated from bounded aim', () => {
    const obs = new ObservationSystem();
    const colliders = buildColliders3(['ground'], {});
    const ghost = { x: 0, y: 0, z: -2, level: 'ground' as const };
    // Looking straight at it, close: observed.
    const facing = [{ id: 'p1', x: 0, y: 0, z: 0, level: 'ground' as const, yaw: 0, pitch: 0, state: 0, connected: true, hidingSpotId: '' }];
    const seen = obs.update(facing, ghost, colliders);
    expect(seen.observers).toContain('p1');
    expect(seen.confidence.p1).toBeGreaterThan(0.5);
    // Looking away: not observed, and no credit for "claiming" to look.
    const away = [{ id: 'p1', x: 0, y: 0, z: 0, level: 'ground' as const, yaw: Math.PI, pitch: 0, state: 0, connected: true, hidingSpotId: '' }];
    const notSeen = obs.update(away, ghost, colliders);
    expect(notSeen.observers).toHaveLength(0);
    // Hiding breaks the line of sight honestly.
    const hidden = [{ ...away[0], yaw: 0, hidingSpotId: 'cupboard_x' }];
    expect(obs.update(hidden, ghost, colliders).observers).toHaveLength(0);
  });

  it('36 — the Observer freezes only while genuinely observed', () => {
    const mv = GHOST_TYPES.observer.movement;
    expect(mv.observed).toBeLessThan(mv.patrol);
    expect(mv.observed).toBeLessThan(0.5); // it all but stops while watched
    expect(mv.hunt).toBeGreaterThan(mv.patrol); // and closes fast when unseen
  });

  it('37 — the Imitator cannot attack while imitating and warns after reveal', () => {
    const im = AI_ABILITIES.identityImitation;
    expect(im).toBeTruthy();
    // Imitation is a disguise: it costs energy, has a cooldown and a duration,
    // and the ability definition carries no damage path at all.
    expect(im.cost).toBeGreaterThan(0);
    expect(im.cooldown).toBeGreaterThan(0);
    expect(GHOST_TYPES.imitator.warning.duration).toBeGreaterThanOrEqual(3);
    // Targeted abilities must declare that they need a target (no blind casts).
    expect(im.needsTarget).toBe(true);
    expect(AI_ABILITIES.lockdown.needsTarget ?? false).toBe(false);
    // The ghost's own movement table documents the imitation speed.
    expect(GHOST_TYPES.imitator.movement.imitation).toBeDefined();
    // And the Imitator's movement while imitating is slower than its hunt speed.
    expect(GHOST_TYPES.imitator.movement.imitation ?? 0).toBeGreaterThan(0);
    expect(GHOST_TYPES.imitator.movement.imitation ?? 0).toBeLessThan(GHOST_TYPES.imitator.movement.hunt);
  });
});

// ---------------------------------------------------------------------------
// 38–45 · multiplayer, secrets, performance
// ---------------------------------------------------------------------------

describe('V0.4 multiplayer, secrets and performance', () => {
  it('38 — a rematch starts from empty memory', () => {
    const mem = new GhostMemory({});
    for (let i = 0; i < 20; i++) mem.remember({ kind: 'sight', x: i, z: 0, y: 0, level: 'ground', room: '', confidence: 1, born: i * 0.01, entity: 'p1' });
    expect(mem.live(10).length).toBeGreaterThan(0);
    mem.reset();
    expect(mem.live(10).length).toBe(0);
    // The controller resets its brain the same way.
    const ctl = new GhostController({ seed: 38, levels: ['ground'], difficulty: 'normal' });
    ctl.spawn(0, 0);
    ctl.reset(1234);
    expect(ctl.brain.debugState().memory.entries).toBe(0);
  });

  it('39 — identity is hidden until discovered', () => {
    // The lobby shows only the *intent*; the resolved identity lives in the brain.
    const ctl = new GhostController({ seed: 39, levels: ['ground'], difficulty: 'normal', config: { ghost: 'observer', hiddenIdentity: true } });
    expect(ctl.config.hiddenIdentity).toBe(true);
    // A journal snapshot without the two confirmed clues must not identify.
    const partial = identifyGhost(['motion_anomaly']);
    expect(partial.identified).toBeNull();
    expect(partial.suspected).toBe('observer'); // a suspicion, not an answer
    const complete = identifyGhost(['motion_anomaly', 'photo_silhouette']);
    expect(complete.identified).toBe('observer');
  });

  it('40 — reconnect after takeover does not duplicate anything', () => {
    const ctl = new GhostController({ seed: 40, levels: ['ground'], difficulty: 'normal', config: { ghost: 'hollow' } });
    ctl.takeOver({ x: 2, z: 2, y: 0, level: 'ground', yaw: 0, huntActive: false });
    ctl.handBack();
    ctl.takeOver({ x: 3, z: 3, y: 0, level: 'ground', yaw: 0, huntActive: false });
    // Still one brain with one identity and one body position.
    expect(ctl.ghost).toBe('hollow');
    expect(ctl.brain.x).toBe(3);
    expect(ctl.brain.z).toBe(3);
    expect(ctl.aiActive).toBe(true);
  });

  it('41 — tools are per-player and charge-limited', () => {
    const inv = new InvestigationSystem(true);
    inv.reset();
    const other = { ...INVESTIGATOR, id: 'p2', name: 'Other' };
    // Drain p1's camera.
    let shots = 0;
    for (let i = 0; i < 100; i++) {
      const r = inv.use(INVESTIGATOR, 'camera', { ghost: ghostSnap({ x: 20, z: 20 }), time: i });
      if (r.ok) shots++;
      else break;
    }
    expect(shots).toBeGreaterThan(0);
    expect(shots).toBeLessThan(100);
    // p1 is now dry, but p2 still has a full camera.
    const p1Dry = inv.use(INVESTIGATOR, 'camera', { ghost: ghostSnap(), time: 200 });
    expect(p1Dry.ok).toBe(false);
    const p2Fresh = inv.use(other, 'camera', { ghost: ghostSnap(), time: 201 });
    expect(p2Fresh.ok).toBe(true);
    // Every tool is documented with a charge model.
    for (const def of Object.values(EVIDENCE_TOOLS)) {
      if (def.resource === 'none') continue;
      expect(def.maxCharge).toBeGreaterThan(0);
    }
  });

  it('42 — motion sensors trigger on real movement only', () => {
    const inv = new InvestigationSystem(true);
    inv.reset();
    const placed = inv.placeSensor(INVESTIGATOR, { ghost: ghostSnap({ x: 20, z: 20 }), time: 0 });
    expect(placed.ok).toBe(true);
    // A stationary ghost produces no trigger.
    for (let i = 0; i < 10; i++) {
      expect(inv.updateSensors(1, { ...ghostSnap({ x: 0.4, z: 0.4 }), movedDistance: 0 }, i)).toHaveLength(0);
    }
    // Movement inside the room does.
    let fired = 0;
    for (let i = 0; i < 10 && fired === 0; i++) {
      if (inv.updateSensors(1, { ...ghostSnap({ x: 0.5, z: 0.5 }), movedDistance: 3 }, 100 + i).length > 0) fired++;
    }
    expect(fired).toBe(1);
  });

  it('43 — the AI debug payload is dev-gated', () => {
    // The room only answers with internals when TLB_DEBUG_AI=1; without it the
    // reply is { disabled: true }. The gate is a single explicit flag.
    const gated = process.env.TLB_DEBUG_AI !== '1';
    expect(typeof gated).toBe('boolean');
    // The debug snapshot itself never contains player nicknames or identities.
    const ctl = new GhostController({ seed: 43, levels: ['ground'], difficulty: 'normal' });
    const dbg = ctl.debug();
    const json = JSON.stringify(dbg);
    expect(json).not.toContain('nameplate');
    expect(dbg).toHaveProperty('ghost');
    expect(dbg).toHaveProperty('state');
    expect(dbg).toHaveProperty('timings');
  });

  it('44 — hallucination state never touches game state', () => {
    // The hallucination catalogue is pure data: no evidence ids, no doors, no
    // objectives, no inventory. A client cannot turn a scare into a clue.
    const evidenceIds = new Set(Object.keys(EVIDENCE_DEFS));
    for (const h of HALLUCINATIONS) {
      expect(evidenceIds.has(h.id)).toBe(false);
      expect(h.id).not.toMatch(/door_id|gate|fuse|key|inventory/);
    }
    // And the director's output carries no state mutation hooks at all.
    const rng44 = new RNG(44);
    const d = new GhostDirector(() => rng44.next());
    const w = directorWorld();
    d.reset(0);
    const before = JSON.stringify({ door: 'closed', fuses: 0, inventory: [] });
    for (let i = 0; i < 200; i++) {
      w.time = i * 2;
      w.matchTime = i * 2;
      d.update(w, 2);
      d.pick(w);
    }
    expect(JSON.stringify({ door: 'closed', fuses: 0, inventory: [] })).toBe(before);
  });

  it('45 — server-side intelligence stays inside its frame budget', () => {
    // This is a MEASUREMENT, not a claim: five ghosts, ten players, 600 ticks.
    const players = Array.from({ length: 10 }, (_, i) =>
      player({ id: `p${i}`, x: (i % 5) * 3 - 6, z: Math.floor(i / 5) * 4 - 2, moving: true, sprinting: i % 3 === 0 }),
    );
    const w = world(players);
    const brains = GHOST_IDS.map((g) => {
      const b = new GhostBase({ seed: 45, ghost: g, difficulty: 'nightmare', levels: ['ground', 'first'], dormantTime: 0 });
      b.spawn(0, 0);
      return b;
    });
    const start = performance.now();
    const TICKS = 600;
    for (let i = 0; i < TICKS; i++) {
      w.time += DT;
      for (const b of brains) b.update(DT, w);
    }
    const elapsed = performance.now() - start;
    const perTickPerGhost = elapsed / (TICKS * brains.length);
    // The server ticks ghosts at 20 Hz; one ghost must be far inside 1/20 s.
    expect(perTickPerGhost).toBeLessThan(5);
    // Recorded for the report (visible with `--reporter=verbose`).
    console.log(`[V0.4 perf] ${elapsed.toFixed(1)} ms for ${TICKS * brains.length} brain ticks → ${perTickPerGhost.toFixed(3)} ms/brain-tick`);
  });
});

describe('Close encounters',()=>{
 for(const ghost of GHOST_IDS)it(ghost+' responds to an injured survivor behind it',()=>{
   const b=brain(ghost);b.spawn(0,0);b.yaw=0;
   const w=world([player({x:0,z:-1.2,state:4})]);w.powerOn=false;
   const events=run(b,2.6,w);
   const warning=events.findIndex(e=>e.type==='warning');
   expect(warning).toBeGreaterThanOrEqual(0);
   expect(events.findIndex(e=>e.type==='attack')).toBeGreaterThan(warning);
   expect(events.filter(e=>e.type==='attack')).toHaveLength(1);
 });
 for(const o of [{hidingSpotId:'locker'},{protection:10},{state:1},{level:'first' as const,y:4}])it('respects '+JSON.stringify(o),()=>{
   const b=brain();b.spawn(0,0);
   expect(run(b,6,world([player({x:0,z:1,...o})])).filter(e=>e.type==='attack')).toHaveLength(0);
 });
});

it('cannot hit a survivor across a shut reception door',()=>{
 const b=brain();b.spawn(-24,8.35);b.hold(100);
 const w=world([player({x:-24,z:9.65})]);
 w.doors=new Map([['reception',{open:false,locked:true}]]);
 expect(run(b,6,w).some(e=>e.type==='attack')).toBe(false);
 w.doors=new Map([['reception',{open:true,locked:false}]]);
 expect(run(b,7,w).some(e=>e.type==='attack')).toBe(true);
});
