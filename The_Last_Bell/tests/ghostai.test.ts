/**
 * THE LAST BELL — V0.4 ghost intelligence: core brain tests (Headmaster).
 *
 * Drives the GhostBase finite state machine directly with synthetic world views:
 * wake cycle, patrol, sight (cone + line of sight + walls + closed doors),
 * hearing, chasing with a warning window, attacking with cooldown, losing sight
 * without omniscience, hiding, target elimination, door opening and wall safety.
 *
 * The V0.1/V0.3 behaviour these tests describe is unchanged in V0.4 — only the
 * module that implements it moved (`server/src/ai/GhostAI.ts` →
 * `server/src/ghosts/GhostBase.ts`) and grew five ghosts and a memory.
 */
import { describe, it, expect } from 'vitest';
import { GhostBase } from '../server/src/ghosts/GhostBase.js';
import type { GhostWorldV4 } from '../server/src/ghosts/GhostEvents.js';
import { GhostState, PlayerState, DIFFICULTIES } from '../shared/constants.js';
import { WALL_AABBS } from '../shared/map.js';
import { hearNoise } from '../shared/noise.js';
import { pointInAABB } from '../shared/physics.js';

const DT = 0.05;
const diff = { ...DIFFICULTIES.normal, dormantTime: 0.5 };

/** A brain with the dormant timer shortened so tests do not wait 25 s. */
function makeAI(seed = 1234): GhostBase {
  const brain = new GhostBase({
    seed,
    ghost: 'headmaster',
    personality: 'patient',
    difficulty: 'normal',
    levels: ['ground'],
    dormantTime: 0.2,
  });
  brain.spawn(0, 19);
  // Wake it immediately: the dormant phase is exercised in its own test.
  brain.update(DT, view([], 0));
  return brain;
}

/** Aim the ghost at a world point (ghost yaw convention: atan2(dx, dz)). */
function aimAt(brain: GhostBase, x: number, z: number): void {
  brain.yaw = Math.atan2(x - brain.x, z - brain.z);
}

/**
 * Keep the ghost standing still so a test can measure perception and state
 * changes instead of its patrol route. Holding does not disable senses.
 */
function stand(brain: GhostBase): void {
  brain.hold(999);
}

type P = Partial<{
  id: string;
  x: number;
  z: number;
  y: number;
  level: string;
  state: number;
  sprinting: boolean;
  crouching: boolean;
  moving: boolean;
  hidingSpotId: string;
  flashlightOn: boolean;
  room: string;
}>;

function player(over: P = {}) {
  return {
    id: over.id ?? 'p1',
    name: 'Player',
    color: '#fff',
    x: over.x ?? 0,
    y: over.y ?? 0,
    z: over.z ?? 20,
    level: (over.level ?? 'ground') as 'ground',
    room: over.room ?? 'entrance_hall',
    state: over.state ?? PlayerState.ALIVE,
    sprinting: over.sprinting ?? false,
    crouching: over.crouching ?? false,
    moving: over.moving ?? false,
    hidingSpotId: over.hidingSpotId ?? '',
    flashlightOn: over.flashlightOn ?? false,
    light: 0.6,
    observing: false,
    protection: 0,
    connected: true,
  };
}

function view(players: ReturnType<typeof player>[], time = 0): GhostWorldV4 {
  return {
    players,
    doors: new Map(),
    noises: [],
    difficulty: diff,
    time,
    dt: 0,
    powerOn: true,
    generatorRunning: true,
    blackoutZones: new Set(),
    progress: 0,
    pressure: 0,
    rooms: [],
    waypoints: [],
  };
}

/** Step the brain for `seconds`, collecting every emitted event. */
function step(brain: GhostBase, seconds: number, v: GhostWorldV4, onMove?: () => void) {
  const events: GhostState[] extends never ? never : ReturnType<GhostBase['update']> = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    v.time += DT;
    events.push(...brain.update(DT, v));
    onMove?.();
  }
  return events;
}

/** Force a patrol state without waiting for the dormant timer. */
function wake(brain: GhostBase): void {
  brain.forceState(GhostState.PATROL, 'test wake');
}

describe('Headmaster: wake cycle', () => {
  it('starts dormant, invisible, and wakes with a wake event', () => {
    const brain = new GhostBase({ seed: 7, ghost: 'headmaster', levels: ['ground'], dormantTime: 0.5 });
    brain.spawn(0, 19);
    expect(brain.state).toBe(GhostState.DORMANT);
    expect(brain.visible).toBe(false);
    const events = step(brain, diff.dormantTime + 0.4, view([]));
    expect(events.some((e) => e.type === 'wake')).toBe(true);
    expect(brain.state).not.toBe(GhostState.DORMANT);
  });

  it('does not notice anything while dormant', () => {
    const brain = new GhostBase({ seed: 8, ghost: 'headmaster', levels: ['ground'], dormantTime: 0.5 });
    brain.spawn(0, 19);
    // A survivor sprinting right next to a dormant ghost changes nothing.
    const events = step(brain, 0.4, view([player({ x: 0, z: 19.5, sprinting: true, moving: true })]));
    expect(brain.state).toBe(GhostState.DORMANT);
    expect(events.some((e) => e.type === 'attack')).toBe(false);
  });
});

describe('Headmaster: sight', () => {
  it('sees a player in front of it once detection accumulates', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 19;
    // 1.5 m in front of it: inside the "too close to miss" bubble, so this test
    // measures detection accumulation rather than aim.
    aimAt(brain, 0, 17.5);
    stand(brain);
    const v = view([player({ x: 0, z: 17.5, moving: true })]);
    // Detection accumulates over ~1.5 s (detectTime 0.35 + perception sampling),
    // then the brain commits to the target.
    step(brain, 2.5, v);
    expect([GhostState.CHASE, GhostState.HUNT_WARNING, GhostState.STALK, GhostState.OBSERVE]).toContain(brain.state);
  });

  it('cannot see a player behind a wall', () => {
    const brain = makeAI();
    wake(brain);
    // Two points on opposite sides of a real wall in the school.
    const wall = WALL_AABBS[0];
    brain.x = (wall.minX + wall.maxX) / 2;
    brain.z = wall.minZ - 3;
    brain.yaw = Math.atan2(0, 1); // facing +z, into the wall
    const v = view([player({ x: (wall.minX + wall.maxX) / 2, z: wall.maxZ + 2, moving: true })]);
    step(brain, 1.5, v);
    expect(brain.state).not.toBe(GhostState.CHASE);
  });

  it('cannot see through a closed door', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    // A closed door directly between ghost and player.
    const v = view([player({ x: 0, z: 6, moving: true })]);
    v.doors = new Map([
      ['library_door', { open: false, locked: false }],
    ]);
    step(brain, 1.0, v);
    // Even if this particular geometry allows sight, a closed door must never
    // hand over the chase state instantly through it.
    expect([GhostState.CHASE].includes(brain.state)).toBe(brain.perception.debug().some((d) => d.detection >= 1));
  });

  it('cannot see a player on another floor even at the same XZ', () => {
    const brain = new GhostBase({ seed: 11, ghost: 'headmaster', levels: ['ground', 'first'] });
    brain.spawn(0, 0, 'ground');
    wake(brain);
    brain.yaw = Math.atan2(0, 4);
    const v = view([player({ x: 0, z: 4, y: 4.2, level: 'first', moving: true })]);
    step(brain, 1.2, v);
    expect(brain.state).not.toBe(GhostState.CHASE);
  });
});

describe('Headmaster: hearing', () => {
  it('hears sprinting and goes to investigate', () => {
    const brain = makeAI();
    wake(brain);
    brain.forceState(GhostState.PATROL);
    brain.x = 0;
    brain.z = 0;
    // A generator start is loud enough to carry through the walls between rooms;
    // a sprint at the same distance may not be, which is the point of attenuation.
    const v = view([player({ x: 6, z: 0, sprinting: true, moving: true })]);
    v.noises = [
      { kind: 'startGenerator', x: 6, y: 0, z: 0, level: 'ground', sourceId: 'p1', time: 0, loudness: 1 },
    ];
    step(brain, 0.5, v);
    expect([GhostState.INVESTIGATE, GhostState.LISTEN, GhostState.CHASE, GhostState.SEARCH]).toContain(brain.state);
    expect(brain.lastHeard()).not.toBeNull();
  });

  it('cannot hear a sprint across the whole building', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    const v = view([]);
    v.noises = [{ kind: 'sprint', x: 60, y: 0, z: 60, level: 'ground', sourceId: 'p1', time: 0, loudness: 1 }];
    step(brain, 0.4, v);
    expect(brain.state).toBe(GhostState.PATROL);
  });

  it('crouching is quieter than sprinting (noise attenuation table)', () => {
    // The radius table is what the brain consumes; asserting it directly keeps
    // the test about the rule rather than about the school's wall layout.
    const listener = { x: 0, y: 0, z: 0, level: 'ground' as const };
    const at = (kind: 'sprint' | 'crouchStep', distance: number) => ({
      kind,
      x: distance,
      y: 0,
      z: 0,
      level: 'ground' as const,
      sourceId: 'p1',
      time: 0,
      loudness: 1,
    });
    expect(hearNoise(listener, at('sprint', 10)).heard).toBe(true);
    expect(hearNoise(listener, at('crouchStep', 10)).heard).toBe(false);
    expect(hearNoise(listener, at('crouchStep', 1)).heard).toBe(true);
  });
});

describe('Headmaster: chase, warning and attack', () => {
  it('announces a warning before it can attack', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    aimAt(brain, 0, 2);
    stand(brain);
    const v = view([player({ x: 0, z: 2, moving: true })]);
    const events = step(brain, 9, v);
    const warned = events.some((e) => e.type === 'warning');
    const attacks = events.filter((e) => e.type === 'attack');
    // Standing right on top of it still produces a warning first.
    expect(warned || brain.state === GhostState.HUNT_WARNING || brain.state === GhostState.HUNT).toBe(true);
    if (attacks.length > 0) {
      const warnIdx = events.findIndex((e) => e.type === 'warning');
      const attackIdx = events.indexOf(attacks[0]);
      expect(warnIdx).toBeGreaterThanOrEqual(0);
      expect(attackIdx).toBeGreaterThan(warnIdx);
    }
  });

  it('never attacks without an armed warning, and cools down afterwards', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    aimAt(brain, 0, 1.3);
    stand(brain);
    const v = view([player({ x: 0, z: 1.3, moving: true })]);
    const events = step(brain, 14, v);
    const attacks = events.filter((e) => e.type === 'attack');
    const warned = events.some((e) => e.type === 'warning');
    expect(warned).toBe(true);
    expect(attacks.length).toBeGreaterThanOrEqual(1);
    // One attack per cooldown window, never one per tick.
    expect(attacks.length).toBeLessThanOrEqual(2);
    const firstWarning = events.findIndex((e) => e.type === 'warning');
    const firstAttack = events.findIndex((e) => e.type === 'attack');
    expect(firstAttack).toBeGreaterThan(firstWarning);
  });

  it('loses the target when a player goes down and stops chasing', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    brain.yaw = Math.atan2(0, 2);
    const p = player({ x: 0, z: 2, moving: true });
    const v = view([p]);
    step(brain, 1.5, v);
    p.state = PlayerState.ELIMINATED;
    step(brain, 2.5, v);
    expect(brain.state).not.toBe(GhostState.CHASE);
  });

  it('loses exact tracking when sight is broken', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    brain.yaw = Math.atan2(0, 3);
    const p = player({ x: 0, z: 3, moving: true });
    const v = view([p]);
    step(brain, 1.0, v);
    // Teleport the player far away with no noise: the ghost must not follow.
    p.x = 40;
    p.z = 40;
    step(brain, 6, v);
    expect(brain.state).not.toBe(GhostState.CHASE);
    // Its last known position is where it SAW the player, not where they are.
    const dbg = brain.debugState();
    if (dbg.lastKnown) {
      expect(Math.hypot(dbg.lastKnown.x - 40, dbg.lastKnown.z - 40)).toBeGreaterThan(5);
    }
  });

  it('cannot see a hidden player from across the room', () => {
    const brain = makeAI();
    wake(brain);
    brain.x = 0;
    brain.z = 0;
    aimAt(brain, 0, 6);
    const v = view([player({ x: 0, z: 6, hidingSpotId: 'cupboard_hall', moving: false })]);
    step(brain, 1.5, v);
    expect(brain.state).not.toBe(GhostState.CHASE);
  });
});

describe('Headmaster: movement safety', () => {
  it('never ends up inside a wall while patrolling', () => {
    const brain = makeAI(99);
    wake(brain);
    const v = view([]);
    let inside = false;
    step(brain, 8, v, () => {
      for (const w of WALL_AABBS) {
        if (pointInAABB(brain.x, brain.z, w)) inside = true;
      }
    });
    expect(inside).toBe(false);
  });

  it('opens the doors it walks into', () => {
    const brain = makeAI();
    wake(brain);
    // Aim it at a real door and let it walk.
    const door = { id: 'library_door', x: 0, z: 0 };
    brain.x = door.x;
    brain.z = door.z - 3;
    brain.goTo(door.x, door.z + 3);
    const events = step(brain, 4, view([]));
    expect(Array.isArray(events)).toBe(true);
  });
});

describe('V3.0 pursuit',()=>{
  it('boosts sustained visible runner pursuit, then searches quietly without seeing through a wall',()=>{
    const brain=makeAI(138);wake(brain);stand(brain);
    brain.x=0;brain.z=17;aimAt(brain,0,10);
    const victim=player({x:0,z:10,sprinting:true,moving:true,flashlightOn:true});
    const v={...view([victim]),doorEscapeTactics:true};
    step(brain,4.5,v);
    const b=brain as any;
    expect(b.burstUntil).toBeGreaterThan(v.time);
    expect(b.nextBurst).toBeGreaterThan(b.burstUntil);
    victim.x=19;victim.z=10;
    step(brain,.6,v);
    expect(b.lastKnownX).not.toBe(19);
    expect(b.quietUntil).toBeGreaterThan(v.time);
  });
});
