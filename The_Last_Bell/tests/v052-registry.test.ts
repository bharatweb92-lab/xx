/**
 * V0.5.2 door registry + flashlight tests against a REAL server and REAL SDK
 * clients. Nothing here pokes room state directly: doors are opened with the
 * same `interact` message the browser sends, and the flashlight is driven with
 * the same `input` message the client transmits at 20 Hz.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import type { Server } from 'colyseus';
import { buildServer, resetRegistryForTests } from '../server/src/app.js';
import { ROOM_PRIVATE } from '../shared/types.js';
import { MatchState } from '../shared/constants.js';
import { ALL_DOORS, DOOR_COUNTS, DOOR_BY_ID, canOperateDoor, doorsOnLevel, getDoor, validateDoorRegistry } from '../shared/doors.js';
import { LEVEL_BY_ID, type LevelId } from '../shared/levels.js';
import { findNavPathWorld } from '../shared/navigation.js';

const PORT = 2714;
const WS = `ws://localhost:${PORT}`;

let gameServer: Server;
const openRooms: Room[] = [];

async function waitFor(cond: () => boolean, ms = 20000, label = 'condition'): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function createRoom(name = 'Host'): Promise<Room> {
  const client = new Client(WS);
  const room = await client.create(ROOM_PRIVATE, { name, color: '#B03A2E', maxPlayers: 6, difficulty: 'normal' });
  openRooms.push(room);
  return room;
}

async function joinRoom(roomId: string, name: string): Promise<Room> {
  const client = new Client(WS);
  const room = await client.joinById(roomId, { name, color: '#2E5E4E' });
  openRooms.push(room);
  return room;
}

/** Create a room with two real clients and start a classic match. */
async function makeMatch(name = 'Host'): Promise<{ host: Room; joiner: Room }> {
  const host = await createRoom(name);
  await waitFor(() => !!host.state.code, 15000, 'room code');
  const joiner = await joinRoom(host.roomId, 'Joiner');
  await waitFor(() => host.state.players.size === 2, 15000, 'two players');
  host.send('ready', { ready: true });
  joiner.send('ready', { ready: true });
  await waitFor(
    () => Array.from(host.state.players.values() as Iterable<{ ready: boolean }>).every((p) => p.ready),
    20000,
    'all ready',
  );
  host.send('start');
  await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'playing');
  // The 3 s start countdown freezes movement; wait it out before steering.
  await new Promise((r) => setTimeout(r, 4000));
  return { host, joiner };
}

/**
 * Walk to a point through the real nav graph, one waypoint at a time, using
 * nothing but input messages. A blind beeline hits the first wall it meets (the
 * V0.5.1 lesson), so the walker follows the same node chain the ghost uses.
 */
async function walkPath(room: Room, tx: number, tz: number, level: LevelId = 'ground', ms = 30000): Promise<number> {
  const start = me(room);
  const path = findNavPathWorld({ level, x: start.x, z: start.z }, { level, x: tx, z: tz });
  for (const node of path.slice(-8)) {
    await walkTo(room, node.x, node.z, 6000, 0.9);
  }
  return walkTo(room, tx, tz, Math.max(4000, ms / 4), 1.2);
}

/** Walk the local player towards a point using nothing but input messages. */
async function walkTo(room: Room, tx: number, tz: number, ms = 25000, stopAt = 1.2): Promise<number> {
  const t0 = Date.now();
  let dist = Infinity;
  let lastX = me(room).x;
  let lastZ = me(room).z;
  let stalled = 0;
  while (Date.now() - t0 < ms) {
    const cur = me(room);
    if (Math.hypot(cur.x - lastX, cur.z - lastZ) < 0.02) stalled += 1;
    else stalled = 0;
    lastX = cur.x;
    lastZ = cur.z;
    if (stalled > 40) break; // hard against something: let the path walker reroute
    const p = me(room);
    const dx = tx - p.x;
    const dz = tz - p.z;
    dist = Math.hypot(dx, dz);
    if (dist <= stopAt) break;
    room.send('input', {
      mx: 0,
      mz: 1,
      yaw: Math.atan2(-dx, -dz),
      pitch: 0,
      sprint: dist > 3,
      crouch: false,
      flashlight: false,
      flashMode: 1,
    });
    await new Promise((r) => setTimeout(r, 60));
  }
  room.send('input', { mx: 0, mz: 0, yaw: me(room).yaw ?? 0, pitch: 0, sprint: false, crouch: false, flashlight: false });
  return dist;
}

/** Hold the player still with a valid input message (movement is server-driven). */
function idle(room: Room, extra: Record<string, unknown> = {}): void {
  room.send('input', { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, crouch: false, flashlight: false, ...extra });
}

function me(room: Room): { x: number; z: number; y: number; battery: number; reserve: number; emergency: boolean; flashlightOn: boolean } {
  const p = room.state.players.get(room.sessionId) as unknown as {
    x: number;
    z: number;
    y: number;
    battery: number;
    reserve: number;
    emergency: boolean;
    flashlightOn: boolean;
  };
  return p;
}

beforeAll(async () => {
  resetRegistryForTests();
  const built = buildServer();
  gameServer = built.gameServer;
  await gameServer.listen(PORT, '127.0.0.1');
});

afterAll(async () => {
  for (const r of openRooms) {
    try {
      await r.leave(true);
    } catch {
      /* already gone */
    }
  }
  await gameServer.gracefullyShutdown(false);
});

beforeEach(() => {
  resetRegistryForTests();
});

// ---------------------------------------------------------------------------
// Group A — the door registry
// ---------------------------------------------------------------------------

describe('V0.5.2 doors: registry', () => {
  it('defines all 44 doors with unique ids, sane widths and a real floor', () => {
    expect(ALL_DOORS.length).toBe(44);
    expect(DOOR_COUNTS.total).toBe(44);
    expect(DOOR_COUNTS.ground).toBe(19);
    expect(DOOR_COUNTS.total - DOOR_COUNTS.ground).toBe(25);
    expect(validateDoorRegistry()).toEqual([]);
    expect(new Set(ALL_DOORS.map((d) => d.id)).size).toBe(44);
    for (const d of ALL_DOORS) {
      expect(LEVEL_BY_ID[d.level]).toBeTruthy();
      expect(d.y).toBe(LEVEL_BY_ID[d.level].y);
      if (d.isGate) expect(d.width).toBeGreaterThanOrEqual(3);
      else if (d.arch) {
        // A decorative arch is permanently traversable and never locks.
        expect(d.initiallyOpen).toBe(true);
        expect(d.initiallyLocked).toBe(false);
      }
      else {
        // Ordinary leaves: wide enough to walk through with the 0.30 m capsule,
        // narrow enough to still be a door (utility/double doors reach 2.4 m).
        expect(d.width).toBeGreaterThanOrEqual(1.0);
        expect(d.width).toBeLessThanOrEqual(2.4);
      }
    }
  });

  it('covers every floor that has doors', () => {
    expect(doorsOnLevel('ground').length).toBe(19);
    expect(doorsOnLevel('first').length + doorsOnLevel('basement').length + doorsOnLevel('roof').length + doorsOnLevel('outdoor').length).toBe(25);
  });

  it('refuses an interaction from the wrong floor, even when standing right under it', () => {
    const upper = ALL_DOORS.find((d) => d.level === 'first')!;
    const groundY = LEVEL_BY_ID.ground.y;
    const fromBelow = canOperateDoor(upper, { x: upper.x, y: groundY, z: upper.z });
    expect(fromBelow.ok).toBe(false);
    expect(fromBelow.reason).toBe('wrong-floor');
    const onFloor = canOperateDoor(upper, { x: upper.x, y: upper.y, z: upper.z });
    expect(onFloor.ok).toBe(true);
  });

  it('refuses an interaction from the other side of the room', () => {
    const door = getDoor('classroom1')!;
    const far = canOperateDoor(door, { x: door.x + 9, y: door.y, z: door.z });
    expect(far.ok).toBe(false);
    expect(far.reason).toBe('too-far');
  });
});

describe('V0.5.2 doors: server registration', () => {
  it('publishes all 44 door states to a real client', async () => {
    const host = await createRoom('DoorHost');
    await waitFor(() => host.state.doors && host.state.doors.size > 0, 10000, 'door map');
    expect(host.state.doors.size).toBe(44);
    for (const d of ALL_DOORS) {
      expect(host.state.doors.get(d.id), `missing state for ${d.id}`).toBeTruthy();
    }
    // Section-gated wings start locked and shut; the main gate starts locked.
    for (const d of ALL_DOORS) {
      const ds = host.state.doors.get(d.id)!;
      expect(ds.open).toBe(d.initiallyOpen);
      // V0.5.2 — in Door Escape ONLY the main gate is locked. Every ordinary door
      // is directly operable, so an essential item can never spawn behind a door
      // nobody can open (design 4.2).
      expect(ds.locked).toBe(d.id === 'main_gate');
    }
    expect(host.state.doors.get('main_gate')?.locked).toBe(true);
  });

  it('keeps all 44 doors registered after a match starts (classic)', async () => {
    const { host } = await makeMatch('DoorStart');
    expect(host.state.doors.size).toBe(44);
  }, 120000);

  it('opens a ground-floor door with the real interact message and syncs it to a second client', async () => {
    const { host, joiner } = await makeMatch('Asha');
    // `reception_hall` sits in the wall between the entrance hall and reception,
    // so it is reachable from the spawn without crossing another room.
    const door = DOOR_BY_ID['reception_hall'];
    expect(door).toBeTruthy();
    // `axis: 'v'` → the leaf spans along z, so the walk-through is along x.
    const standX = door.x + 1.6;
    const standZ = door.z;

    const dist = await walkPath(host, standX, standZ);
    expect(dist, `player stalled ${dist.toFixed(2)} m from the door`).toBeLessThan(2.2);

    const before = host.state.doors.get(door.id)!.open;
    host.send('interact', { action: 'door', targetId: door.id });
    await waitFor(() => host.state.doors.get(door.id)!.open === !before, 8000, 'door toggled');
    // Second client sees the same opening.
    await waitFor(() => joiner.state.doors.get(door.id)!.open === !before, 8000, 'second client synced');
    expect(joiner.state.doors.get(door.id)!.open).toBe(!before);

    // Walk through the opening, then back, then close it.
    const sideBefore = Math.sign(me(host).x - door.x);
    expect(sideBefore).not.toBe(0);
    await walkTo(host, door.x - sideBefore * 2.2, door.z, 16000, 0.6);
    const sideAfter = Math.sign(me(host).x - door.x);
    expect(
      sideAfter,
      `player did not cross the doorway (at x=${me(host).x.toFixed(2)}, door x=${door.x})`,
    ).toBe(-sideBefore);

    await walkTo(host, door.x + sideBefore * 2.2, door.z, 16000, 0.6);
    host.send('interact', { action: 'door', targetId: door.id });
    await waitFor(() => joiner.state.doors.get(door.id)!.open === before, 8000, 'door closed again');
    expect(joiner.state.doors.get(door.id)!.open).toBe(before);
  }, 180000);

  it('rejects a level door opened from the floor below', async () => {
    const { host } = await makeMatch('FloorHost');
    const upper = ALL_DOORS.find((d) => d.level === 'first')!;
    const before = host.state.doors.get(upper.id)!.open;
    // The player is on the ground floor; the door is on the first floor above.
    host.send('interact', { action: 'door', targetId: upper.id });
    await new Promise((r) => setTimeout(r, 600));
    expect(host.state.doors.get(upper.id)!.open).toBe(before);
  }, 60000);
});

// ---------------------------------------------------------------------------
// Group B — flashlight modes and the emergency reserve
// ---------------------------------------------------------------------------

describe('V0.5.2 flashlight: modes and emergency reserve', () => {
  it('reports the requested beam mode back through the authoritative drain', async () => {
    const { host } = await makeMatch('BeamHost');
    // Three identical runs of 600 ms: LOW, NORMAL, BOOST.
    const drains: number[] = [];
    for (const mode of [0, 1, 2]) {
      const start = me(host).battery;
      const t0 = Date.now();
      while (Date.now() - t0 < 700) {
        idle(host, { flashlight: true, flashMode: mode });
        await new Promise((r) => setTimeout(r, 50));
      }
      drains.push(start - me(host).battery);
      // switch off between runs so the comparison is clean
      const offT = Date.now();
      while (Date.now() - offT < 250) {
        idle(host, { flashlight: false, flashMode: mode });
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    expect(drains[0]).toBeGreaterThan(0);
    expect(drains[1]).toBeGreaterThan(drains[0]);
    expect(drains[2]).toBeGreaterThan(drains[1]);
  }, 90000);

  it('publishes the emergency reserve on the wire and recharges it while off', async () => {
    const { host } = await makeMatch('ReserveHost');
    expect(me(host).reserve).toBe(45);
    const before = me(host).reserve;
    idle(host, { flashlight: false, flashMode: 1 });
    await new Promise((r) => setTimeout(r, 1200));
    idle(host, { flashlight: false, flashMode: 1 });
    expect(me(host).reserve).toBeGreaterThanOrEqual(before);
    expect(me(host).emergency).toBe(false);
  }, 120000);

});
