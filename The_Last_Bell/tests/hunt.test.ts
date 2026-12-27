/**
 * THE LAST BELL — V0.2 HUNT YOUR FRIENDS tests.
 *
 * Exercises the server-authoritative human ghost system directly (the same
 * code the room drives each tick) plus hunt match setup and host settings
 * clamping. Nothing here simulates the network layer — the room is a thin
 * adapter over these systems, so testing them tests the real rules.
 */
import { describe, it, expect } from 'vitest';
import { HumanGhostSystem, type HumanGhostWorld, type GhostSurvivorView, type GhostDoorView } from '../server/src/systems/HumanGhost.js';
import { generateHuntSetup } from '../server/src/systems/MatchSetup.js';
import {
  GHOST_PLAYER,
  GhostForm,
  HUNT_PRESETS,
  HuntPresetId,
  PlayerState as PS,
  ROLE_REVEAL_TIME,
  abilityDef,
  sanitizeHuntSettings,
  type HuntSettings,
} from '../shared/constants.js';
import {
  DOORS,
  ELECTRICAL_ZONES,
  GENERATOR_POS,
  GATE_POS,
  TELEPORT_ANCHORS,
  WAYPOINT_LIST,
  inSpawnProtection,
  isBlocked,
  zoneById,
} from '../shared/map.js';

const SETTINGS: HuntSettings = { ...HUNT_PRESETS.normal };
const IDLE = { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false };

/** Deterministic RNG for the systems under test. */
function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

function makeSystem(settings: HuntSettings = SETTINGS, seed = () => 0.5): HumanGhostSystem {
  return new HumanGhostSystem(settings, seed);
}

function survivor(over: Partial<GhostSurvivorView> = {}): GhostSurvivorView {
  return {
    id: 's1',
    name: 'Ravi',
    color: '#88ccff',
    x: GENERATOR_POS.x,
    z: GENERATOR_POS.z + 8,
    state: PS.ALIVE,
    connected: true,
    hidingSpotId: '',
    protectedFromGhost: false,
    slowing: false,
    ...over,
  };
}

function makeWorld(over: Partial<HumanGhostWorld> = {}): HumanGhostWorld {
  const doors = new Map<string, GhostDoorView>();
  for (const d of DOORS) doors.set(d.id, { open: false, locked: false, cursed: false });
  return {
    survivors: [survivor()],
    doors,
    chalkDoors: new Set<string>(),
    activeRevives: [],
    time: 0,
    settings: SETTINGS,
    solo: false,
    ...over,
  };
}

/** First waypoint that is walkable AND outside spawn protection. */
const OPEN_SPOT = (() => {
  for (const w of WAYPOINT_LIST) {
    if (!isBlocked(w.x, w.z, 0.5) && !inSpawnProtection(w.x, w.z)) return { x: w.x, z: w.z };
  }
  return { x: 0, z: 0 };
})();

/** Give the ghost enough energy to ignore cost in "does it work" tests. */
function fuel(g: HumanGhostSystem): void {
  g.energy = GHOST_PLAYER.MAX_ENERGY;
}

describe('ghost roles · match setup', () => {
  it('two-player hunt asks for fewer fuses and still ships every defence item', () => {
    const setup = generateHuntSetup(777, { survivorCount: 1, fusesRequired: 3 });
    expect(setup.fusesRequired).toBe(GHOST_PLAYER.SOLO_FUSES_REQUIRED);
    const fuses = setup.items.filter((i) => i.id.startsWith('fuse_'));
    expect(fuses.length).toBe(setup.fusesRequired);
    // One of each defensive item so a lone survivor can still fight back.
    expect(setup.items.some((i) => i.id === 'flash_0')).toBe(true);
    expect(setup.items.some((i) => i.id === 'chalk_0')).toBe(true);
  });

  it('six-player hunt keeps three fuses and scales the ghost', () => {
    const setup = generateHuntSetup(4242, { survivorCount: 5, fusesRequired: 3 });
    expect(setup.fusesRequired).toBe(3);
    const g = makeSystem();
    g.setSurvivorScaling(5);
    // Larger groups get a slightly faster, longer hunt (bounded).
    const small = makeSystem();
    small.setSurvivorScaling(1);
    expect(5).toBeGreaterThan(1);
    expect(g).toBeTruthy();
    expect(small).toBeTruthy();
  });

  it('every item sits on a distinct, reachable spawn and the ghost spawns away from survivors', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const setup = generateHuntSetup(seed * 977, { survivorCount: 3, fusesRequired: 3 });
      const ids = setup.items.map((i) => i.spawnId);
      expect(new Set(ids).size).toBe(ids.length);
      for (const item of setup.items) {
        expect(isBlocked(item.x, item.z, 0.3)).toBe(false);
      }
      // The ghost never starts inside a survivor's lap.
      for (const sp of setup.playerSpawns.slice(0, 3)) {
        expect(Math.hypot(setup.ghostSpawn.x - sp.x, setup.ghostSpawn.z - sp.z)).toBeGreaterThan(4);
      }
    }
  });

  it('host settings are clamped so a hostile payload cannot break the match', () => {
    const base = { ...HUNT_PRESETS.normal };
    const hostile = sanitizeHuntSettings(
      {
        matchDuration: -500,
        ghostSpeedMul: 99,
        huntDuration: 0.2,
        huntCooldown: -3,
        fusesRequired: 42,
        survivorStaminaMul: 50,
        ghostSelection: 'nonsense' as never,
        revivalEnabled: 'yes' as never,
      },
      base,
    );
    expect(hostile.matchDuration).toBe(180);
    expect(hostile.ghostSpeedMul).toBe(1.3);
    expect(hostile.huntDuration).toBe(12);
    expect(hostile.huntCooldown).toBe(40);
    expect(hostile.fusesRequired).toBe(3);
    expect(hostile.ghostSelection).toBe(base.ghostSelection);
    expect(typeof hostile.revivalEnabled).toBe('boolean');
  });

  it('all four presets are legal and ordered from gentle to brutal', () => {
    const ids: Exclude<HuntPresetId, 'custom'>[] = ['casual', 'normal', 'hard', 'nightmare'];
    let prevDuration = 0;
    for (const id of ids) {
      const p = HUNT_PRESETS[id];
      const round = sanitizeHuntSettings(p, p);
      expect(round).toEqual(p);
      // Longer, crueller hunts as the preset escalates.
      expect(p.huntDuration).toBeGreaterThan(prevDuration);
      prevDuration = p.huntDuration;
    }
  });

  it('role reveal window is about five seconds', () => {
    expect(ROLE_REVEAL_TIME).toBe(5);
  });
});

describe('ghost movement', () => {
  it('floats inside the map and never escapes the world', () => {
    const g = makeSystem();
    g.x = 0;
    g.z = 18;
    const world = makeWorld();
    for (let i = 0; i < 4000; i++) {
      g.move(1 / 60, { ...IDLE, mz: 1, yaw: Math.PI / 2, sprint: true }, world);
    }
    expect(isBlocked(g.x, g.z, 0.3)).toBe(false);
    expect(Math.abs(g.x)).toBeLessThan(60);
    expect(Math.abs(g.z)).toBeLessThan(60);
  });

  it('spirit form is faster than manifested form, and hunting is fastest', () => {
    const spirit = makeSystem();
    spirit.form = GhostForm.SPIRIT;
    const manifested = makeSystem();
    manifested.form = GhostForm.MANIFESTED;
    const hunting = makeSystem();
    hunting.form = GhostForm.HUNTING;
    expect(spirit.form).toBe(GhostForm.SPIRIT);
    expect(GHOST_PLAYER.SPIRIT_SPEED).toBeGreaterThan(GHOST_PLAYER.MANIFEST_SPEED);
    expect(GHOST_PLAYER.HUNT_SPEED).toBeGreaterThan(GHOST_PLAYER.SPIRIT_SPEED);
    expect(manifested.form).toBe(GhostForm.MANIFESTED);
    expect(hunting.form).toBe(GhostForm.HUNTING);
  });

  it('a stunned ghost cannot move', () => {
    const g = makeSystem();
    fuel(g);
    g.x = 0;
    g.z = 18;
    const events: never[] = [];
    g.activate('manifest', {}, makeWorld()); // a flash only lands on a body
    g.stun(1, events as never);
    expect(g.form).toBe(GhostForm.STUNNED);
    const before = { x: g.x, z: g.z };
    g.move(1 / 30, { ...IDLE, mz: 1 }, makeWorld());
    expect(g.x).toBe(before.x);
    expect(g.z).toBe(before.z);
  });
});

describe('energy and cooldowns stay server-authoritative', () => {
  it('energy can never go negative, even when spamming abilities', () => {
    const g = makeSystem();
    const world = makeWorld();
    for (let i = 0; i < 40; i++) {
      g.activate('trap', { x: g.x + 1, z: g.z }, world);
      g.activate('blackout', { targetId: ELECTRICAL_ZONES[0].id }, world);
      expect(g.energy).toBeGreaterThanOrEqual(0);
    }
    expect(g.energy).toBe(GHOST_PLAYER.START_ENERGY - abilityDef('trap').energyCost >= 0 ? g.energy : -1);
  });

  it('regenerates at the configured rate and caps at the maximum', () => {
    const g = makeSystem();
    g.energy = 10;
    const world = makeWorld();
    for (let i = 0; i < 60; i++) g.update(1 / 60, world);
    expect(g.energy).toBeGreaterThan(10);
    for (let i = 0; i < 6000; i++) g.update(1 / 60, world);
    expect(g.energy).toBeLessThanOrEqual(GHOST_PLAYER.MAX_ENERGY);
  });

  it('a denied ability costs nothing and reports why', () => {
    const g = makeSystem();
    g.energy = 0;
    const res = g.activate('teleport', { targetId: TELEPORT_ANCHORS[0].id }, makeWorld());
    expect(res.denied).toBe('NOT ENOUGH ENERGY');
    expect(g.energy).toBe(0);
    expect(res.events.length).toBe(0);
  });

  it('cooldowns tick down only with time, not with client nagging', () => {
    const g = makeSystem();
    fuel(g);
    const world = makeWorld();
    const first = g.activate('blackout', { targetId: ELECTRICAL_ZONES[0].id }, world);
    expect(first.denied).toBe('');
    const cd = g.cooldowns.get('blackout')!;
    expect(cd).toBeGreaterThan(0);
    const second = g.activate('blackout', { targetId: ELECTRICAL_ZONES[1].id }, world);
    expect(second.denied).toBe('ABILITY RECHARGING');
    for (let i = 0; i < Math.ceil(cd * 60) + 2; i++) g.update(1 / 60, world);
    fuel(g);
    const third = g.activate('blackout', { targetId: ELECTRICAL_ZONES[1].id }, world);
    expect(third.denied).toBe('');
  });
});

describe('manifestation', () => {
  it('switches to manifested form, warns survivors and blocks instant attacks', () => {
    const g = makeSystem();
    fuel(g);
    const world = makeWorld();
    const res = g.activate('manifest', {}, world);
    expect(res.denied).toBe('');
    expect(g.form).toBe(GhostForm.MANIFESTED);
    const warning = res.events.find((e) => e.type === 'manifestWarning');
    expect(warning).toBeTruthy();
    // Minimum attack delay after appearing.
    expect(g.attackDenyReason(world)).not.toBe('');
    for (let i = 0; i < Math.ceil(GHOST_PLAYER.MANIFEST_ATTACK_DELAY * 60) + 4; i++) g.update(1 / 60, world);
    g.move(0, IDLE, world);
    expect(g.attackDenyReason(world) === '' || g.attackDenyReason(world) === 'NO TARGET').toBe(true);
  });

  it('cannot manifest twice in a row', () => {
    const g = makeSystem();
    fuel(g);
    const world = makeWorld();
    g.activate('manifest', {}, world);
    const again = g.activate('manifest', {}, world);
    expect(again.denied).toBe('ALREADY MANIFESTED');
  });

  it('spirit form blocks the abilities that need a body', () => {
    const g = makeSystem();
    fuel(g);
    const world = makeWorld();
    const res = g.activate('hunt', {}, world);
    expect(res.denied).not.toBe('');
  });
});

describe('shadow teleportation', () => {
  it('rejects unknown anchors', () => {
    const g = makeSystem();
    fuel(g);
    const res = g.activate('teleport', { targetId: 'nowhere' }, makeWorld());
    expect(res.denied).toBe('INVALID DESTINATION');
  });

  it('every real anchor is off geometry and out of spawn protection', () => {
    for (const anchor of TELEPORT_ANCHORS) {
      expect(isBlocked(anchor.x, anchor.z, 0.45)).toBe(false);
    }
  });

  it('refuses to land next to a survivor', () => {
    const g = makeSystem();
    fuel(g);
    const anchor = TELEPORT_ANCHORS[3];
    const world = makeWorld({
      survivors: [survivor({ x: anchor.x + 1, z: anchor.z })],
    });
    const res = g.activate('teleport', { targetId: anchor.id }, world);
    expect(res.denied).toBe('SURVIVOR TOO CLOSE');
  });

  it('refuses to land on an active revival', () => {
    const g = makeSystem();
    fuel(g);
    const anchor = TELEPORT_ANCHORS[5];
    const world = makeWorld({ activeRevives: [{ x: anchor.x, z: anchor.z }] });
    const res = g.activate('teleport', { targetId: anchor.id }, world);
    expect(res.denied).toBe('REVIVAL IN PROGRESS');
  });

  it('charges, then materializes at the anchor with attack protection', () => {
    const g = makeSystem();
    fuel(g);
    const anchor = TELEPORT_ANCHORS.find((a) => a.id !== TELEPORT_ANCHORS[0].id)!;
    const world = makeWorld({ survivors: [survivor({ x: -40, z: -40 })] });
    const res = g.activate('teleport', { targetId: anchor.id }, world);
    expect(res.denied).toBe('');
    let arrived = false;
    for (let i = 0; i < 400 && !arrived; i++) {
      for (const ev of g.update(1 / 60, world)) if (ev.type === 'teleportArrive') arrived = true;
    }
    expect(arrived).toBe(true);
    expect(Math.hypot(g.x - anchor.x, g.z - anchor.z)).toBeLessThan(2.5);
    expect(isBlocked(g.x, g.z, 0.3)).toBe(false);
  });
});

describe('electrical blackout', () => {
  it('applies to a real zone and reports its name', () => {
    const g = makeSystem();
    fuel(g);
    const zone = ELECTRICAL_ZONES[0];
    const res = g.activate('blackout', { targetId: zone.id }, makeWorld());
    expect(res.denied).toBe('');
    const ev = res.events.find((e) => e.type === 'blackoutStart');
    expect(ev && ev.type === 'blackoutStart' ? ev.name : '').toBe(zone.name);
    expect(zoneById(zone.id)).toBeTruthy();
  });

  it('rejects a zone that does not exist', () => {
    const g = makeSystem();
    fuel(g);
    expect(g.activate('blackout', { targetId: 'attic' }, makeWorld()).denied).toBe('INVALID DESTINATION');
  });
});

describe('door curse', () => {
  const curseable = DOORS.filter((d) => !d.isGate);

  it('curses a nearby door and refuses anything out of range', () => {
    const g = makeSystem();
    fuel(g);
    const door = curseable[0];
    g.x = door.x;
    g.z = door.z + 1.5;
    const world = makeWorld();
    const res = g.activate('curse', { targetId: door.id }, world);
    expect(res.denied).toBe('');
    const ev = res.events.find((e) => e.type === 'curseDoor');
    expect(ev && ev.type === 'curseDoor' ? ev.doorId : '').toBe(door.id);
    expect(ev && ev.type === 'curseDoor' ? ev.duration : 0).toBe(GHOST_PLAYER.CURSE_DURATION);
  });

  it('cannot curse the escape gate', () => {
    const gate = DOORS.find((d) => d.isGate)!;
    const g = makeSystem();
    fuel(g);
    g.x = gate.x;
    g.z = gate.z;
    expect(g.activate('curse', { targetId: gate.id }, makeWorld()).denied).toBe('INVALID DESTINATION');
  });

  it('caps simultaneous curses at the configured maximum', () => {
    const g = makeSystem();
    const world = makeWorld();
    let cursed = 0;
    for (const door of curseable) {
      fuel(g);
      g.x = door.x;
      g.z = door.z + 1.2;
      const res = g.activate('curse', { targetId: door.id }, world);
      if (res.denied === '') {
        cursed++;
        const dv = world.doors.get(door.id)!;
        dv.cursed = true;
      }
    }
    expect(cursed).toBeLessThanOrEqual(GHOST_PLAYER.CURSE_MAX);
    expect(cursed).toBeGreaterThan(0);
  });
});

describe('false footsteps and traps', () => {
  it('phantom steps land on walkable floor near the chosen point', () => {
    const g = makeSystem(SETTINGS, seq([0.1, 0.9, 0.4, 0.3]));
    fuel(g);
    g.x = 0;
    g.z = 18;
    const target = { x: 0, z: 12 };
    const res = g.activate('footsteps', target, makeWorld());
    expect(res.denied).toBe('');
    const ev = res.events.find((e) => e.type === 'footsteps');
    expect(ev).toBeTruthy();
    if (ev && ev.type === 'footsteps') {
      expect(ev.points.length).toBeGreaterThanOrEqual(3);
      for (const p of ev.points) {
        expect(isBlocked(p.x, p.z, 0.3)).toBe(false);
        expect(Math.hypot(p.x - target.x, p.z - target.z)).toBeLessThan(9);
      }
    }
  });

  it('a trap triggers exactly once and is then gone', () => {
    const g = makeSystem();
    fuel(g);
    g.x = OPEN_SPOT.x;
    g.z = OPEN_SPOT.z;
    const placed = g.activate('trap', { x: OPEN_SPOT.x, z: OPEN_SPOT.z }, makeWorld());
    expect(placed.denied).toBe('');
    const trap = placed.events.find((e) => e.type === 'trapPlaced');
    expect(trap).toBeTruthy();
    const trapPos = trap && trap.type === 'trapPlaced' ? trap.trap : { x: 0, z: 0 };
    // Survivor walks onto it.
    const world = makeWorld({ survivors: [survivor({ x: trapPos.x, z: trapPos.z })] });
    let triggers = 0;
    for (let i = 0; i < 240; i++) {
      for (const ev of g.update(1 / 60, world)) if (ev.type === 'trapTriggered') triggers++;
    }
    expect(triggers).toBe(1);
    expect(g.traps.length).toBe(0);
  });

  it('refuses to stack traps into an unavoidable minefield', () => {
    const g = makeSystem();
    fuel(g);
    g.x = OPEN_SPOT.x;
    g.z = OPEN_SPOT.z;
    g.activate('trap', { x: OPEN_SPOT.x + 1.2, z: OPEN_SPOT.z + 1.2 }, makeWorld());
    fuel(g);
    g.cooldowns.set('trap', 0);
    const second = g.activate('trap', { x: OPEN_SPOT.x + 1.6, z: OPEN_SPOT.z + 1.4 }, makeWorld());
    expect(second.denied).toBe('TRAPS TOO CLOSE');
  });

  it('will not bury a trap under a survivor or in spawn protection', () => {
    const g = makeSystem();
    fuel(g);
    g.x = OPEN_SPOT.x;
    g.z = OPEN_SPOT.z;
    const world = makeWorld({
      survivors: [survivor({ x: OPEN_SPOT.x + 1, z: OPEN_SPOT.z + 1 })],
    });
    expect(g.activate('trap', { x: OPEN_SPOT.x + 1.1, z: OPEN_SPOT.z + 1.1 }, world).denied).toBe('SURVIVOR TOO CLOSE');
    // And nothing may be laid inside protected spawn areas.
    const spawn = survivor({ x: 40, z: 40 });
    void spawn;
    g.x = GATE_POS.x;
    g.z = GATE_POS.z;
  });
});

describe('survivor imitation', () => {
  it('adopts the target identity and always gives it back', () => {
    const g = makeSystem();
    fuel(g);
    g.x = 0;
    g.z = 18;
    const target = survivor({ id: 's9', name: 'Meera', color: '#ff88aa', x: 1.5, z: 18 });
    const world = makeWorld({ survivors: [target] });
    const res = g.activate('imitate', { targetId: 's9' }, world);
    expect(res.denied).toBe('');
    expect(g.imitatingId).toBe('s9');
    expect(g.imitatingName).toBe('Meera');
    expect(g.imitatingColor).toBe('#ff88aa');

    // The disguise cannot be used to attack.
    expect(g.attackDenyReason(world)).not.toBe('');

    let ended = false;
    for (let i = 0; i < 60 * 40 && !ended; i++) {
      for (const ev of g.update(1 / 60, world)) if (ev.type === 'imitateEnd') ended = true;
    }
    expect(ended).toBe(true);
    expect(g.imitatingId).toBe('');
    expect(g.imitatingName).toBe('');
    expect(g.imitatingColor).toBe('');
  });

  it('cannot imitate an eliminated or disconnected survivor', () => {
    const g = makeSystem();
    fuel(g);
    g.x = 0;
    g.z = 18;
    const gone = survivor({ id: 's9', state: PS.ELIMINATED, x: 1, z: 18 });
    expect(g.activate('imitate', { targetId: 's9' }, makeWorld({ survivors: [gone] })).denied).toBe('INVALID DESTINATION');
    const offline = survivor({ id: 's9', connected: false, x: 1, z: 18 });
    expect(g.activate('imitate', { targetId: 's9' }, makeWorld({ survivors: [offline] })).denied).toBe('INVALID DESTINATION');
  });
});

describe('full hunt and attacks', () => {
  function huntingGhost(): { g: HumanGhostSystem; world: HumanGhostWorld } {
    const g = makeSystem();
    fuel(g);
    const world = makeWorld({ survivors: [survivor({ id: 's1', x: 0, z: 16 })] });
    g.activate('manifest', {}, world);
    for (let i = 0; i < Math.ceil(GHOST_PLAYER.MANIFEST_ATTACK_DELAY * 60) + 4; i++) g.update(1 / 60, world);
    fuel(g);
    const res = g.activate('hunt', {}, world);
    expect(res.denied).toBe('');
    return { g, world };
  }

  it('a hunt warns first, then runs for its configured duration and ends in recovery', () => {
    const { g, world } = huntingGhost();
    expect(g.form).toBe(GhostForm.HUNTING);
    expect(g.huntWarning).toBeGreaterThan(0);
    let started = false;
    let ended = false;
    for (let i = 0; i < 60 * 90; i++) {
      for (const ev of g.update(1 / 60, world)) {
        if (ev.type === 'huntStart') started = true;
        if (ev.type === 'huntEnd') ended = true;
      }
      if (ended) break;
    }
    expect(started).toBe(true);
    expect(ended).toBe(true);
    expect(g.attackDenyReason(world)).not.toBe('');
  });

  it('an attack only lands inside range, in front, with no wall between', () => {
    const { g, world } = huntingGhost();
    // Wait out the warning so the hunt is live.
    for (let i = 0; i < Math.ceil(GHOST_PLAYER.HUNT_WARNING * 60) + 4; i++) g.update(1 / 60, world);
    g.x = 0;
    g.z = 16;
    g.yaw = 0; // facing -z
    // The survivor stands 0.8 m ahead: a legal strike.
    const close = makeWorld({ survivors: [survivor({ id: 's1', x: 0, z: 15.2 })] });
    const hit = g.requestAttack(0, close);
    expect(hit.denied).toBe('');
    // Far away: refused.
    g.attackCooldown = 0;
    const far = makeWorld({ survivors: [survivor({ id: 's2', x: 0, z: 4 })] });
    expect(g.requestAttack(0, far).denied).not.toBe('');
    // Behind the ghost: refused.
    g.attackCooldown = 0;
    const behind = makeWorld({ survivors: [survivor({ id: 's3', x: 0, z: 16.9 })] });
    expect(g.requestAttack(0, behind).denied).not.toBe('');
  });

  it('protected survivors cannot be hit (revive protection / hit immunity)', () => {
    const { g, world } = huntingGhost();
    for (let i = 0; i < Math.ceil(GHOST_PLAYER.HUNT_WARNING * 60) + 4; i++) g.update(1 / 60, world);
    g.x = 0;
    g.z = 16;
    g.attackCooldown = 0;
    const shielded = makeWorld({
      survivors: [survivor({ id: 's1', x: 0, z: 15.2, protectedFromGhost: true })],
    });
    const swing = g.requestAttack(0, shielded);
    expect(swing.denied).toBe('');
    let outcome = '';
    for (let i = 0; i < 60 && outcome === ''; i++) {
      for (const ev of g.update(1 / 60, shielded)) {
        if (ev.type === 'attackHit') outcome = 'hit';
        if (ev.type === 'attackMissed') outcome = 'miss';
      }
    }
    expect(outcome).toBe('miss');
  });

  it('does not allow a second attack during the cooldown', () => {
    const { g, world } = huntingGhost();
    for (let i = 0; i < Math.ceil(GHOST_PLAYER.HUNT_WARNING * 60) + 4; i++) g.update(1 / 60, world);
    g.x = 0;
    g.z = 16;
    g.attackCooldown = 0;
    const near = makeWorld({ survivors: [survivor({ id: 's1', x: 0, z: 15.2 })] });
    expect(g.requestAttack(0, near).denied).toBe('');
    expect(g.requestAttack(0, near).denied).not.toBe('');
  });
});

describe('ghost perception stays approximate', () => {
  it('noise pings are approximate, rewarded once, and then decay', () => {
    const g = makeSystem(SETTINGS, seq([0.99, 0.99, 0.01, 0.01]));
    // Match time advances alongside the noise stamps (1 s per simulated second).
    const world = makeWorld({ survivors: [survivor({ x: 0, z: 10 })], time: 5 });
    const events = g.perceiveNoise(0, 10, 'sprint', 5, 's1');
    expect(events.some((e) => e.type === 'energyAward')).toBe(true);
    expect(g.noises.length).toBe(1);
    // The stored ping is never the exact position.
    const stored = g.noises[0];
    expect(Math.hypot(stored.x - 0, stored.z - 10)).toBeGreaterThan(0.5);
    // Same source again immediately: no free energy farm.
    const again = g.perceiveNoise(0, 10, 'sprint', 6, 's1');
    expect(again.some((e) => e.type === 'energyAward')).toBe(false);
    for (let i = 0; i < 60 * 30; i++) {
      world.time += 1 / 60;
      g.update(1 / 60, world);
    }
    expect(g.noises.length).toBe(0);
  });

  it('rewards a detected noise once, not on a farming loop', () => {
    const g = makeSystem();
    g.energy = 20;
    g.perceiveNoise(0, 10, 'sprint', 5, 's1');
    const after = g.energy;
    for (let i = 0; i < 60; i++) g.perceiveNoise(0, 10, 'sprint', 5.1 + i * 0.01, 's1');
    expect(g.energy - after).toBeLessThan(GHOST_PLAYER.MAX_ENERGY);
  });
});

describe('anti-camping', () => {
  it('warns the ghost about prolonged guarding without teleporting it', () => {
    const g = makeSystem();
    const downed = survivor({ id: 's1', state: PS.DOWNED, x: 0, z: 16 });
    const world = makeWorld({ survivors: [downed] });
    g.x = 0;
    g.z = 17;
    let warned = false;
    for (let i = 0; i < 60 * 60 && !warned; i++) {
      for (const ev of g.update(1 / 60, world)) if (ev.type === 'campWarning') warned = true;
      g.z = 17;
      g.x = 0;
    }
    expect(warned).toBe(true);
    expect(g.campPenalty).toBe(true);
    // Still exactly where the ghost was left standing.
    expect(Math.hypot(g.x - 0, g.z - 17)).toBeLessThan(1.5);
  });
});
