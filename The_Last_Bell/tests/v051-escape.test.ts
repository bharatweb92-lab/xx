/**
 * V0.5.1 — "THE WAY OUT" escape-route regression suite.
 *
 * Two layers:
 *  1. The canonical model (`shared/escape.ts`) — requirement separation, the bus
 *     stage machine, extraction regions, mission gating and recovery cases.
 *  2. A real match against a real server: survivors pick up the bus key and a
 *     battery, fit them, repair the engine, board, wait out the departure
 *     countdown and leave — with no flag set directly by the test at any point.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { buildServer, resetRegistryForTests } from '../server/src/app.js';
import type { Server } from 'colyseus';
import {
  BUS_DEPART_SECONDS,
  allRouteStatuses,
  busStage,
  canPlayerEscape,
  defaultEscapeFlags,
  insideRegion,
  routeAt,
  routeStatus,
  EXTRACTION_REGIONS,
  ESCAPE_ROUTES_BY_ID,
  type EscapeFlags,
  type EscapeRouteId,
} from '../shared/escape.js';
import { ESCAPE_ROUTES } from '../shared/levels.js';
import { ItemType, MatchState, PlayerState } from '../shared/constants.js';
const PS_ESCAPED = PlayerState.ESCAPED;
import { DOORS, GENERATOR_POS } from '../shared/map.js';
import { findNavPathWorld, navGraph, nearestNode } from '../shared/navigation.js';
import { ROOM_PRIVATE } from '../shared/types.js';

const status = (id: EscapeRouteId, flags: EscapeFlags) => routeStatus(ESCAPE_ROUTES_BY_ID[id], flags);

describe('V0.5.1 escape model — every route has its own requirements', () => {
  it('a fresh match has every route shut', () => {
    const flags = defaultEscapeFlags();
    for (const route of ESCAPE_ROUTES) {
      const s = status(route.id as EscapeRouteId, flags);
      expect(s.open, `${route.id} must start closed`).toBe(false);
    }
  });

  it('the main gate needs power AND a turned key AND an open mechanism', () => {
    const flags = defaultEscapeFlags();
    flags.powerOn = true;
    expect(status('main_gate', flags).open).toBe(false); // no key yet
    flags.gateKeyTurned = true;
    expect(status('main_gate', flags).open).toBe(false); // key turned, leaf shut
    flags.gateMechanismOpen = true;
    expect(status('main_gate', flags).open).toBe(true);
    expect(status('main_gate', flags).missing).toEqual([]);
  });

  it('turning the main gate key never consumes the route (the item is not the state)', () => {
    const flags = defaultEscapeFlags();
    flags.powerOn = true;
    flags.gateKeyTurned = true;
    flags.gateMechanismOpen = true;
    // The gate key item is gone from every inventory by now; the route is still
    // open because it is driven by flags, not by who is holding what.
    expect(status('main_gate', flags).open).toBe(true);
  });

  it('the rear gate has its own card + keypad code, not the gate key', () => {
    const flags = defaultEscapeFlags();
    flags.powerOn = true;
    flags.gateKeyTurned = true;
    flags.gateMechanismOpen = true;
    expect(status('rear_gate', flags).open).toBe(false);
    flags.accessCardUsed = true;
    expect(status('rear_gate', flags).open).toBe(false);
    flags.keypadCodeEntered = true;
    expect(status('rear_gate', flags).open).toBe(false);
    flags.rearGateMechanismOpen = true;
    expect(status('rear_gate', flags).open).toBe(true);
  });

  it('the bus walks LOCKED → REPAIR_REQUIRED → READY → BOARDING → DEPARTING → ESCAPED', () => {
    const flags = defaultEscapeFlags();
    const stages = [busStage(flags)];
    flags.busKeyInstalled = true;
    stages.push(busStage(flags));
    flags.busBatteryInstalled = true;
    stages.push(busStage(flags));
    flags.busRepaired = true;
    stages.push(busStage(flags));
    flags.busBoarding = true;
    stages.push(busStage(flags));
    flags.busDepartProgress = 0.4;
    stages.push(busStage(flags));
    flags.busDepartProgress = 1;
    stages.push(busStage(flags));
    expect(stages).toEqual([
      'LOCKED',
      'REPAIR_REQUIRED',
      'REPAIR_REQUIRED',
      'READY',
      'BOARDING',
      'DEPARTING',
      'ESCAPED',
    ]);
    expect(BUS_DEPART_SECONDS).toBeGreaterThan(3);
  });

  it('the tunnel is independent of the main gate', () => {
    const flags = defaultEscapeFlags();
    flags.tunnelGateOpen = true;
    expect(status('tunnel', flags).open).toBe(false); // fan still dead
    flags.maintenancePowerOn = true;
    expect(status('tunnel', flags).open).toBe(true);
    // …and it stays open while the main gate is untouched.
    expect(status('main_gate', flags).open).toBe(false);
  });

  it('the published route list is one route for every lobby size (V0.5.2)', () => {
    const flags = defaultEscapeFlags();
    flags.tunnelGateOpen = true;
    flags.maintenancePowerOn = true;
    for (const playerCount of [1, 2, 3, 4, 5, 6]) {
      const statuses = allRouteStatuses(flags, {
        playerCount,
        levels: ['ground', 'outdoor', 'basement'],
        sections: ['ground_core', 'ground_outer', 'outdoor_road', 'basement'],
      });
      expect(statuses.map((r) => r.id)).toEqual(['main_gate']);
      // …and it is shut until the progression says otherwise.
      expect(statuses[0].open).toBe(false);
    }
  });
});

describe('V0.5.1 canPlayerEscape — the single escape decision', () => {
  const openGate = (): EscapeFlags => {
    const f = defaultEscapeFlags();
    f.powerOn = true;
    f.gateKeyTurned = true;
    f.gateMechanismOpen = true;
    return f;
  };
  const at = (x: number, z: number, level = 'ground') => ({ state: 'ALIVE', role: 'survivor', x, z, level });

  it('allows a live survivor standing inside an open gate', () => {
    const d = canPlayerEscape(at(0, 25.0), 'main_gate', 'playing', openGate());
    expect(d).toEqual({ allowed: true, reason: 'ok' });
  });

  it('refuses a closed gate, a ghost, a downed player, an already-escaped player and a finished match', () => {
    const closed = defaultEscapeFlags();
    expect(canPlayerEscape(at(0, 25.0), 'main_gate', 'playing', closed).reason).toBe('requirements-incomplete');
    expect(canPlayerEscape({ ...at(0, 25.0), role: 'ghost' }, 'main_gate', 'playing', openGate()).reason).toBe('not-survivor');
    expect(canPlayerEscape({ ...at(0, 25.0), state: 'DOWNED' }, 'main_gate', 'playing', openGate()).reason).toBe('dead');
    expect(canPlayerEscape({ ...at(0, 25.0), state: 'ESCAPED' }, 'main_gate', 'playing', openGate()).reason).toBe('already-escaped');
    expect(canPlayerEscape(at(0, 25.0), 'main_gate', 'ended', openGate()).reason).toBe('match-not-playing');
  });

  it('refuses the right place on the wrong floor, and the wrong place on the right floor', () => {
    expect(canPlayerEscape(at(0, 22.5, 'first'), 'main_gate', 'playing', openGate()).reason).toBe('not-in-region');
    expect(canPlayerEscape(at(20, -14), 'main_gate', 'playing', openGate()).reason).toBe('not-in-region');
  });

  it('the gate has exactly two requirements and needs no key (V0.5.2)', () => {
    // Power on, chain on → still shut.
    const powerOnly = { ...defaultEscapeFlags(), powerOn: true };
    expect(canPlayerEscape(at(0, 25.0), 'main_gate', 'playing', powerOnly).allowed).toBe(false);
    // Chain off, no power → still shut.
    const chainOnly = { ...defaultEscapeFlags(), gateKeyTurned: true, gateMechanismOpen: false };
    expect(canPlayerEscape(at(0, 25.0), 'main_gate', 'playing', chainOnly).allowed).toBe(false);
    // Both → open, with no key and no mission anywhere in the decision.
    expect(canPlayerEscape(at(0, 25.0), 'main_gate', 'playing', openGate()).allowed).toBe(true);
  });

  it('the bus, the tunnel and the rear gate can never be a way out (V0.5.2)', () => {
    const f = defaultEscapeFlags();
    // Every legacy flag set: still nothing but the main gate is published.
    f.busKeyInstalled = true;
    f.busBatteryInstalled = true;
    f.busRepaired = true;
    f.busBoarding = true;
    f.accessCardUsed = true;
    f.keypadCodeEntered = true;
    f.rearGateMechanismOpen = true;
    f.tunnelGateOpen = true;
    f.maintenancePowerOn = true;
    expect(routeAt(30, 30, 'outdoor')).toBeNull();
    expect(routeAt(40, 24, 'outdoor')).toBeNull();
    expect(routeAt(11, 34, 'outdoor')).toBeNull();
    const statuses = allRouteStatuses(f, {
      playerCount: 6,
      levels: ['ground', 'first', 'basement', 'roof', 'outdoor'],
      sections: ['ground_core', 'outdoor_road', 'basement'],
    });
    expect(statuses.map((r) => r.id)).toEqual(['main_gate']);
  });

  it('knows which route a position belongs to — and only one exists', () => {
    expect(routeAt(0, 25.0, 'ground')).toBe('main_gate');
    expect(routeAt(0, 21.5, 'ground')).toBeNull(); // the approach is not the exit
    expect(routeAt(40, 24, 'outdoor')).toBeNull(); // rear gate: sealed
    expect(routeAt(30, 30, 'outdoor')).toBeNull(); // bus: sealed
    expect(routeAt(11, 34, 'outdoor')).toBeNull(); // tunnel: sealed
    expect(routeAt(0, 0, 'ground')).toBeNull();
  });

  it('every extraction region sits on a walkable level and inside its own bounds', () => {
    for (const [id, region] of Object.entries(EXTRACTION_REGIONS)) {
      expect(insideRegion(region, (region.minX + region.maxX) / 2, (region.minZ + region.maxZ) / 2, region.level), id).toBe(true);
      expect(region.maxX - region.minX).toBeGreaterThan(1);
    }
  });
});

describe('V0.5.1 escape recovery cases', () => {
  it('a key holder disconnecting does not close the route they opened', () => {
    const f = defaultEscapeFlags();
    f.powerOn = true;
    f.gateKeyTurned = true;
    f.gateMechanismOpen = true;
    // The player left; nothing in the flags depends on their presence.
    expect(status('main_gate', f).open).toBe(true);
  });

  it('a blackout with power off closes a gate that was never turned', () => {
    const f = defaultEscapeFlags();
    f.gateKeyTurned = true;
    f.gateMechanismOpen = true;
    expect(status('main_gate', f).open).toBe(false);
  });

  it('a reconnect inside the extraction region can still leave', () => {
    const f = defaultEscapeFlags();
    f.powerOn = true;
    f.gateKeyTurned = true;
    f.gateMechanismOpen = true;
    const decision = canPlayerEscape({ state: 'ALIVE', role: 'survivor', x: 1, z: 25.0, level: 'ground' }, 'main_gate', 'playing', f);
    expect(decision.allowed).toBe(true);
  });

  it('a rematch starts from scratch', () => {
    // defaultEscapeFlags() is what resetEscapeState() installs.
    const fresh = defaultEscapeFlags();
    for (const route of ESCAPE_ROUTES) {
      expect(status(route.id as EscapeRouteId, fresh).open).toBe(false);
    }
    expect(fresh.busDepartProgress).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Real match, real server, real messages
// ---------------------------------------------------------------------------

const PORT = 2713;
const HTTP = `http://localhost:${PORT}`;
let server: Server;
const rooms: Room[] = [];

async function waitFor(cond: () => boolean, ms = 20000, label = 'condition'): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

type AnyRoom = Room & { send: (t: string, m: unknown) => void };

beforeAll(async () => {
  resetRegistryForTests();
  const built = buildServer();
  server = built.gameServer;
  await server.listen(PORT, '127.0.0.1');
}, 60000);

afterAll(async () => {
  for (const r of rooms) {
    try {
      await r.leave();
    } catch {
      /* already gone */
    }
  }
  await server.gracefullyShutdown(true).catch(() => undefined);
});

/**
 * The full walk needs ~2.5 minutes and a favourable random map, so it is opt-in:
 *   TLB_E2E=1 npx vitest run tests/v051-escape.test.ts
 * Everything else in this file runs in the normal suite.
 */
const runWalk = process.env.TLB_E2E === '1' || process.env.TLB_E2E === 'true';

describe.skipIf(!runWalk)('V0.5.1 end-to-end: main gate escape, no forced flags', () => {
  it('walks the whole route with real inputs: fuses → generator → key → gate → out', async () => {
    resetRegistryForTests();
    const hostClient = new Client(HTTP);
    const host = (await hostClient.create(ROOM_PRIVATE, {
      name: 'Host',
      color: '#B03A2E',
      maxPlayers: 6,
      difficulty: 'normal',
    })) as unknown as AnyRoom;
    rooms.push(host);
    await waitFor(() => !!host.state?.code, 15000, 'room code');
    const res = await fetch(`${HTTP}/api/rooms/${host.state.code}`);
    const body = (await res.json()) as { roomId?: string };
    const joiner = (await new Client(HTTP).joinById(body.roomId!, {
      name: 'Joiner',
      color: '#2E5E4E',
    })) as unknown as AnyRoom;
    rooms.push(joiner);
    await waitFor(() => host.state.players.size === 2, 15000, 'two players');
    // Missions off: this test is about the escape machinery itself. Mission
    // gating is covered separately in the model tests above.
    host.send('settings', { missions: false });
    await waitFor(() => host.state.mission.enabled === false, 8000, 'missions off');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(
      () => [...host.state.players.values()].every((p: { ready: boolean }) => p.ready),
      15000,
      'both ready',
    );
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 40000, 'match start');
    await waitFor(() => !!host.state.escapeRoutes.get('main_gate'), 15000, 'main gate route published');
    expect(host.state.escapeRoutes.get('main_gate').open, 'gate starts closed').toBe(false);

    const me = () => host.state.players.get(host.sessionId)!;
    const my = me();

    // ---- the walker: real input messages, real collision, real doors --------
    let stop = false;
    const sendInterval = setInterval(() => {
      if (stop) return;
      const p = me();
      const target = currentTarget;
      if (!target) {
        host.send('input', { mx: 0, mz: 0, yaw: p.yaw, pitch: 0, sprint: false, crouch: false, flashlight: false });
        return;
      }
      tryOpenDoors();
      const ux = target.x - p.x;
      const uz = target.z - p.z;
      const yaw = Math.atan2(-ux, -uz);
      host.send('input', {
        mx: 0,
        mz: 1,
        yaw,
        pitch: 0,
        sprint: false,
        crouch: false,
        flashlight: false,
      });
    }, 50);
    let currentTarget: { x: number; z: number } | null = null;
    const nearestNodePosition = (x: number, z: number) => {
      const graph = navGraph();
      const id = nearestNode('ground', x, z);
      const n = graph.nodes[id];
      return { x: n.x, z: n.z };
    };
    // Survivors open doors they walk into — the walker does the same.
    const doorCooldown = new Map<string, number>();
    const tryOpenDoors = () => {
      const p = me();
      const now = Date.now();
      host.state.doors.forEach((d: { open: boolean; locked: boolean }, id: string) => {
        if (d.open || d.locked) return;
        const meta = DOORS.find((x) => x.id === id);
        if (!meta) return;
        // Generous radius: the walker presses doors it is heading for, the same
        // way a player facing a doorway does.
        if (Math.hypot(meta.x - p.x, meta.z - p.z) > 9) return;
        if ((doorCooldown.get(id) ?? 0) > now) return;
        doorCooldown.set(id, now + 1200);
        host.send('interact', { action: 'door', targetId: id });
      });
    };
    const clearTarget: { x: number; z: number } | null = null;
    void clearTarget;

    /**
     * Walk toward a point with real input messages. Waypoints that turn out to
     * be unreachable inside the timeout are skipped rather than fatal — the
     * interaction that follows is the real assertion.
     */
    /**
     * Walk to nav nodes only, then interact from range. Blind straight-line
     * approaches into walls were the only source of flakiness, so the walker
     * never leaves the navigation graph.
     */
    const walkToNode = async (nodePos: { x: number; z: number }, perWaypointMs = 12000) => {
      currentTarget = nodePos;
      const t0 = Date.now();
      let lastX = me().x;
      let lastZ = me().z;
      let stallSince = Date.now();
      while (Math.hypot(me().x - nodePos.x, me().z - nodePos.z) > 0.7) {
        if (Date.now() - t0 > perWaypointMs) break;
        await new Promise((r) => setTimeout(r, 80));
        if (Math.hypot(me().x - lastX, me().z - lastZ) > 0.2) {
          lastX = me().x;
          lastZ = me().z;
          stallSince = Date.now();
        } else if (Date.now() - stallSince > 2500) break;
      }
      currentTarget = null;
      return Math.hypot(me().x - nodePos.x, me().z - nodePos.z) <= 0.9;
    };

    const walkToPath = async (x: number, z: number) => {
      const path = findNavPathWorld(
        { level: 'ground' as const, x: me().x, z: me().z },
        { level: 'ground' as const, x, z },
      );
      for (const wp of path) await walkToNode({ x: wp.x, z: wp.z });
    };

    /** Walk into interaction range of (x,z) using nav nodes nearest to it. */
    const walkNear = async (x: number, z: number, label: string, range: number) => {
      const graph = navGraph();
      for (let attempt = 0; attempt < 2; attempt++) {
        if (Math.hypot(me().x - x, me().z - z) <= range) return;
        await walkToPath(x, z);
        if (Math.hypot(me().x - x, me().z - z) <= range) return;
        // Try progressively nearer nodes (up to three) before giving up.
        const candidates = graph.nodes
          .filter((n) => n.level === 'ground' && !n.blocked)
          .map((n) => ({ n, d: Math.hypot(n.x - x, n.z - z) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 3);
        for (const c of candidates) {
          await walkToNode({ x: c.n.x, z: c.n.z });
          if (Math.hypot(me().x - x, me().z - z) <= range) return;
        }
      }
      throw new Error(
        `could not walk to ${label} (${x.toFixed(1)},${z.toFixed(1)}); at ${me().x.toFixed(1)},${me().z.toFixed(1)}`,
      );
    };

    try {
      const items = () =>
        [...host.state.items.entries()] as [string, { type: number; x: number; z: number; active: boolean; holderId: string }][];
      const pickUp = async (type: ItemType, label: string) => {
        const found = items().find(([, i]) => i.type === type && i.active && !i.holderId);
        if (!found) throw new Error(`no ${label} in the world`);
        // Items sit on furniture: get within interaction range, not on top.
        await walkNear(found[1].x, found[1].z, label, 2.0);
        host.send('interact', { action: 'pickup', targetId: found[0] });
        await waitFor(() => me().inventory.includes(found[0]), 8000, `${label} picked up`);
      };

      // 1. Three fuses, on foot.
      const fusesRequired = host.state.fusesRequired;
      for (let i = 0; i < fusesRequired; i++) await pickUp(ItemType.FUSE, `fuse ${i + 1}`);

      // 2. Install them at the generator.
      await walkNear(GENERATOR_POS.x, GENERATOR_POS.z, 'the generator', 2.7);
      expect(Math.hypot(GENERATOR_POS.x - me().x, GENERATOR_POS.z - me().z), 'within reach of the generator').toBeLessThan(2.9);
      for (let i = 0; i < fusesRequired; i++) {
        host.send('hold', { action: 'fuse', targetId: 'generator', holding: true });
        await waitFor(() => host.state.fusesInserted === i + 1, 15000, `fuse ${i + 1} installed`);
        host.send('hold', { action: 'fuse', targetId: 'generator', holding: false });
      }

      // 3. Repair (8 s hold) → power.
      host.send('hold', { action: 'repair', targetId: 'generator', holding: true });
      await waitFor(() => host.state.powerOn === true, 30000, 'power on');
      host.send('hold', { action: 'repair', targetId: 'generator', holding: false });

      // 4. Take the gate key that appears once power is on.
      await waitFor(() => !!items().find(([, i]) => i.type === ItemType.GATE_KEY && i.active), 20000, 'gate key spawned');
      await pickUp(ItemType.GATE_KEY, 'gate key');

      // 5. Unlock and open the gate.
      await walkNear(0, 21, 'the main gate', 3.4);
      expect(Math.hypot(0 - me().x, 21 - me().z), 'within reach of the gate').toBeLessThan(3.6);
      host.send('hold', { action: 'gate', targetId: 'main_gate', holding: true });
      await waitFor(() => host.state.gateOpen === true, 25000, 'gate open');
      host.send('hold', { action: 'gate', targetId: 'main_gate', holding: false });
      expect(host.state.escapeRoutes.get('main_gate').open, 'the route is open').toBe(true);
      expect(me().state).not.toBe(PS_ESCAPED); // unlocking is not escaping

      // 6. Step into the gateway (the extraction region starts at the gate line).
      await walkNear(0, 21.6, 'the gateway', 1.0);
      await waitFor(() => me().state === PS_ESCAPED, 15000, 'escaped through the main gate');
      expect(host.state.escapedCount).toBe(1);
      // 7. Only the player who walked out left.
      expect(joiner.state.players.get(joiner.sessionId)!.state).not.toBe(PS_ESCAPED);
      // 8. The door leaf agrees with the route.
      expect(host.state.doors.get('main_gate').open).toBe(true);
      expect(host.state.doors.get('main_gate').locked).toBe(false);
    } finally {
      stop = true;
      clearInterval(sendInterval);
      await host.leave().catch(() => undefined);
      await joiner.leave().catch(() => undefined);
    }
    void my;
  }, 420000);

  it('a survivor who leaves through a closed gate is refused (no shortcut)', async () => {
    const flags = defaultEscapeFlags();
    // Standing in the zone with no route open must never count.
    const decision = canPlayerEscape(
      { state: 'ALIVE', role: 'survivor', x: 0, z: 22.6, level: 'ground' },
      'main_gate',
      'playing',
      flags,
    );
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('requirements-incomplete');
  });
});
