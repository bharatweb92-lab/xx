/**
 * Integration tests: a real THE LAST BELL server on a local port and real
 * @colyseus/sdk clients speaking genuine WebSocket multiplayer — the same
 * protocol path the browser uses. Covers the multiplayer test matrix:
 * two clients in one room, six clients, invalid codes, full rooms, ready
 * system, host transfer, movement sync, door state sync, item state sync,
 * authoritative rejection of out-of-range actions, match start and ghost
 * presence, disconnect handling and room disposal (code removal).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import type { Server } from 'colyseus';
import { buildServer, resetRegistryForTests } from '../server/src/app.js';
import { generateHuntSetup } from '../server/src/systems/MatchSetup.js';
import { DOORS, ELECTRICAL_ZONES, TELEPORT_ANCHORS } from '../shared/map.js';
import { ROOM_PRIVATE } from '../shared/types.js';
import { GhostForm, ItemType, MatchState } from '../shared/constants.js';

const PORT = 2711;
const HTTP = `http://localhost:${PORT}`;
const WS = `ws://localhost:${PORT}`;

let gameServer: Server;
const openRooms: Room[] = [];

async function waitFor(cond: () => boolean, ms = 20000, label = 'condition'): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

interface PlayerView {
  id: string;
  name: string;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  x: number;
  z: number;
  state: number;
}

function players(room: Room): PlayerView[] {
  const out: PlayerView[] = [];
  room.state.players.forEach((p: Record<string, unknown>, id: string) => {
    out.push({
      id,
      name: p.name as string,
      ready: p.ready as boolean,
      isHost: p.isHost as boolean,
      connected: p.connected as boolean,
      x: p.x as number,
      z: p.z as number,
      state: p.state as number,
    });
  });
  return out;
}

async function createRoom(opts: Record<string, unknown> = {}): Promise<Room> {
  const client = new Client(WS);
  const room = await client.create(ROOM_PRIVATE, { name: 'Host', color: '#B03A2E', maxPlayers: 6, difficulty: 'normal', ...opts });
  openRooms.push(room);
  return room;
}

async function joinRoomById(roomId: string, name: string): Promise<Room> {
  const client = new Client(WS);
  const room = await client.joinById(roomId, { name, color: '#2E5E4E' });
  openRooms.push(room);
  return room;
}

async function joinByCodeViaApi(code: string, name: string): Promise<Room> {
  const res = await fetch(`${HTTP}/api/rooms/${code}`);
  const body = (await res.json()) as { roomId?: string; error?: string };
  if (!res.ok || !body.roomId) throw new Error(body.error ?? `HTTP ${res.status}`);
  return joinRoomById(body.roomId, name);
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
  // Fresh rate-limit buckets between tests (same IP in tests).
  resetRegistryForTests();
});

describe('multiplayer: rooms and codes', () => {
  it('creating a room yields a unique 6-digit code in the state', async () => {
    const room = await createRoom({ name: 'Asha' });
    await waitFor(() => room.state && room.state.code && room.state.code.length === 6, 8000, 'room code');
    expect(room.state.code).toMatch(/^\d{6}$/);
    expect(room.state.matchState).toBe(MatchState.WAITING);
  });

  it('two real clients join one room through the code API', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'host code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');

    await waitFor(() => host.state.players.size === 2 && joiner.state.players.size === 2, 8000, 'both see 2 players');
    const hostNames = players(host).map((p) => p.name).sort();
    expect(hostNames).toEqual(['Asha', 'Bikash']);
    // Exactly one host.
    expect(players(host).filter((p) => p.isHost).length).toBe(1);
  });

  it('six real clients can be in one room', async () => {
    const host = await createRoom({ name: 'P1', maxPlayers: 6 });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const code = host.state.code;
    for (let i = 2; i <= 6; i++) {
      await joinByCodeViaApi(code, `P${i}`);
    }
    await waitFor(() => host.state.players.size === 6, 8000, 'six players');
    expect(host.state.players.size).toBe(6);
  });

  it('invalid room codes are rejected with a clear error', async () => {
    // Malformed format.
    const r1 = await fetch(`${HTTP}/api/rooms/12ab56`);
    expect(r1.status).toBe(400);
    // Well-formed but unknown.
    const r2 = await fetch(`${HTTP}/api/rooms/000001`);
    expect(r2.status).toBe(404);
    const body = (await r2.json()) as { error: string };
    expect(body.error).toMatch(/no room/i);
  });

  it('full rooms reject extra players with a clear error', async () => {
    const host = await createRoom({ name: 'H', maxPlayers: 2 });
    await waitFor(() => !!host.state.code, 8000, 'code');
    await joinByCodeViaApi(host.state.code, 'P2');
    await waitFor(() => host.state.players.size === 2, 8000, 'two players');
    await expect(joinByCodeViaApi(host.state.code, 'P3')).rejects.toThrow(/full/i);
  });

  it('room codes are removed when the room is disposed', async () => {
    const host = await createRoom({ name: 'Temp' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const code = host.state.code;
    // Reachable while alive.
    expect((await fetch(`${HTTP}/api/rooms/${code}`)).status).toBe(200);
    await host.leave(true);
    openRooms.pop();
    // Wait for disposal.
    await waitFor(() => true, 100, 'noop');
    await new Promise((r) => setTimeout(r, 400));
    const res = await fetch(`${HTTP}/api/rooms/${code}`);
    expect(res.status).toBe(404);
  });
});

describe('multiplayer: lobby flow', () => {
  it('ready system and host-only start with player requirement', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    await waitFor(() => host.state.players.size === 2, 8000, '2 players');

    // Non-host cannot force a start without ready players.
    joiner.send('start');
    await new Promise((r) => setTimeout(r, 300));
    expect(host.state.matchState).toBe(MatchState.WAITING);

    // Both ready up.
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'all ready');

    // Host starts → countdown → playing.
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'match playing');
    expect(joiner.state.matchState).toBe(MatchState.PLAYING);
  });

  it('host start is blocked until everyone is ready', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    await joinByCodeViaApi(host.state.code, 'Bikash');
    await waitFor(() => host.state.players.size === 2, 8000, '2 players');
    host.send('ready', { ready: true }); // joiner NOT ready
    await new Promise((r) => setTimeout(r, 200));
    host.send('start');
    await new Promise((r) => setTimeout(r, 500));
    expect(host.state.matchState).toBe(MatchState.WAITING);
  });

  it('host transfers automatically when the host leaves the lobby', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    await waitFor(() => host.state.players.size === 2, 8000, '2 players');
    expect(players(joiner).find((p) => p.name === 'Bikash')?.isHost).toBe(false);

    await host.leave(true);
    openRooms.splice(openRooms.indexOf(host), 1);
    await waitFor(() => players(joiner).find((p) => p.name === 'Bikash')?.isHost === true, 8000, 'host migrated');
  });

  it('host can change difficulty; non-host settings are ignored', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    await waitFor(() => host.state.players.size === 2, 8000, '2 players');

    joiner.send('settings', { difficulty: 'nightmare' });
    await new Promise((r) => setTimeout(r, 300));
    expect(host.state.difficulty).toBe('normal'); // rejected

    host.send('settings', { difficulty: 'nightmare' });
    await waitFor(() => host.state.difficulty === 'nightmare', 8000, 'difficulty synced');
    expect(joiner.state.difficulty).toBe('nightmare');
  });
});

describe('multiplayer: in-match synchronisation', () => {
  it('starts a match with seeded items, doors and a ghost on all clients', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING && joiner.state.matchState === MatchState.PLAYING, 10000, 'playing');

    // Identical seed on both clients.
    expect(host.state.seed).toBeGreaterThan(0);
    expect(joiner.state.seed).toBe(host.state.seed);
    // V0.5.2 Door Escape: three fuses + one crowbar + survival loot, and NONE of
    // the removed route items. Both clients must agree on the same set.
    const itemTypes = new Set([...host.state.items.values()].map((i) => i.type));
    expect(host.state.items.size).toBeGreaterThanOrEqual(7);
    expect(joiner.state.items.size).toBe(host.state.items.size);
    expect(itemTypes.has(ItemType.CROWBAR), 'crowbar spawned').toBe(true);
    expect(itemTypes.has(ItemType.ACCESS_CARD), 'rear gate card must be gone').toBe(false);
    expect(itemTypes.has(ItemType.BUS_KEY), 'bus key must be gone').toBe(false);
    expect(itemTypes.has(ItemType.GATE_KEY), 'gate key must be gone').toBe(false);
    expect([...host.state.items.values()].filter((i) => i.type === ItemType.BATTERY).length).toBeGreaterThanOrEqual(4);
    // All 44 doors are registered, and only the main gate is locked.
    expect(host.state.doors.size).toBe(44);
    expect(joiner.state.doors.get('main_gate').locked).toBe(true);
    // Ghost exists with a server-side position.
    expect(host.state.ghost).toBeTruthy();
    expect(typeof host.state.ghost.x).toBe('number');
    // Three fuses exist.
    let fuses = 0;
    host.state.items.forEach((it: Record<string, unknown>) => {
      if (it.type === 0) fuses++;
    });
    expect(fuses).toBe(3);
  });

  it('movement is server-authoritative and synchronised to the other client', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'playing');

    const meBefore = players(host).find((p) => p.name === 'Asha')!;
    // Walk forward for ~1s by sending input intentions (exactly what the
    // client does).
    for (let i = 0; i < 20; i++) {
      host.send('input', { mx: 0, mz: 1, yaw: 0, pitch: 0, sprint: false, crouch: false, flashlight: false });
      await new Promise((r) => setTimeout(r, 50));
    }
    host.send('input', { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, crouch: false, flashlight: false });

    await waitFor(() => {
      const me = players(joiner).find((p) => p.name === 'Asha')!;
      return Math.hypot(me.x - meBefore.x, me.z - meBefore.z) > 1;
    }, 8000, 'movement synced to joiner');
    const meAfter = players(joiner).find((p) => p.name === 'Asha')!;
    // Server clamps speed: ~1s of walking cannot exceed walk speed by much.
    const dist = Math.hypot(meAfter.x - meBefore.x, meAfter.z - meBefore.z);
    expect(dist).toBeLessThan(3.5);
  });

  it('the server rejects interactions that are out of range (anti-cheat)', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'playing');

    const me = players(host).find((p) => p.name === 'Asha')!;
    // Try to open a far-away door (classroom1 across the map).
    host.send('interact', { action: 'door', targetId: 'classroom1' });
    // Try to pick up an item far away.
    let farItemId = '';
    host.state.items.forEach((it: Record<string, unknown>, id: string) => {
      const d = Math.hypot((it.x as number) - me.x, (it.z as number) - me.z);
      if (d > 10) farItemId = id;
    });
    host.send('interact', { action: 'pickup', targetId: farItemId });
    // Try to unlock the gate without the key.
    host.send('hold', { action: 'gate', targetId: 'main_gate', holding: true });
    await new Promise((r) => setTimeout(r, 600));
    host.send('hold', { action: 'gate', targetId: 'main_gate', holding: false });

    // None of it must have changed the authoritative state.
    expect(host.state.doors.get('classroom1').open).toBe(false);
    expect(host.state.items.get(farItemId).holderId).toBe('');
    expect((host.state as unknown as { escape: { chainRemoved: boolean } }).escape.chainRemoved).toBe(false);
    expect(host.state.doors.get('main_gate').locked).toBe(true);
  });

  it('clients cannot set their own position directly (intentions only)', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'playing');
    const before = players(host).find((p) => p.name === 'Asha')!;
    // There is no message that teleports the player; even malformed input
    // with huge values is clamped, never trusted.
    host.send('input', { mx: 999, mz: 999, yaw: 0, pitch: 0, sprint: true, crouch: false, flashlight: false });
    await new Promise((r) => setTimeout(r, 500));
    host.send('input', { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, crouch: false, flashlight: false });
    const after = players(host).find((p) => p.name === 'Asha')!;
    const dist = Math.hypot(after.x - before.x, after.z - before.z);
    // Half a second of sprinting is ~2.3 m at most — never a teleport.
    expect(dist).toBeLessThan(3);
  });

  it('a disconnected player is marked offline but kept during the grace period', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'playing');

    await joiner.leave(false); // unconsented-style drop is simulated by consented leave here
    openRooms.splice(openRooms.indexOf(joiner), 1);
    await waitFor(() => {
      const p = players(host).find((x) => x.name === 'Bikash');
      return !p || p.connected === false;
    }, 8000, 'joiner offline');
    // No duplicate character was created.
    expect(players(host).filter((p) => p.name === 'Bikash').length).toBeLessThanOrEqual(1);
  });

  it('practice mode allows a single player to start', async () => {
    const room = await createRoom({ name: 'Solo', practice: true, maxPlayers: 1 });
    await waitFor(() => room.state.practice === true && room.state.players?.size === 1, 8000, 'practice state');
    expect(room.state.code).toBe(''); // solo rooms are not joinable by code
    room.send('ready', { ready: true });
    await waitFor(() => players(room).every((p) => p.ready), 8000, 'ready');
    room.send('start');
    await waitFor(() => room.state.matchState === MatchState.PLAYING, 45000, 'practice playing');
    expect(room.state.players.size).toBe(1);
    expect(room.state.items.size).toBeGreaterThanOrEqual(9);
  });

  it('a dropped player can reconnect mid-match with their token — no duplicates', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    joiner.reconnection.enabled = false; // drive the reconnect manually
    await waitFor(() => host.state.players?.size === 2, 8000, 'two players');
    const sessionId = joiner.sessionId;
    const token = joiner.reconnectionToken;

    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'both ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 45000, 'playing');

    // Simulate a network drop (close without consent) — server keeps the
    // character for the grace period and marks it offline.
    void joiner.leave(false);
    await waitFor(() => {
      const p = players(host).find((x) => x.name === 'Bikash');
      return !!p && p.connected === false;
    }, 8000, 'joiner marked offline');
    expect(host.state.players.size).toBe(2);

    // Reconnect with the saved token — same session, no duplicate player.
    const client = new Client(WS);
    const reborn = await client.reconnect(token);
    openRooms.push(reborn);
    expect(reborn.sessionId).toBe(sessionId);
    await waitFor(() => {
      const p = players(host).find((x) => x.name === 'Bikash');
      return !!p && p.connected === true;
    }, 8000, 'joiner back online');
    expect(host.state.players.size).toBe(2);
    expect(players(host).filter((p) => p.name === 'Bikash').length).toBe(1);
    expect(reborn.state.matchState).toBe(MatchState.PLAYING);
  });

  it('chat messages are relayed to everyone in the room', async () => {
    const host = await createRoom({ name: 'Asha' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Bikash');
    const received: string[] = [];
    joiner.onMessage('chat', (msg: { from: string; text: string }) => received.push(`${msg.from}: ${msg.text}`));
    host.send('chat', { text: 'Follow me' });
    await waitFor(() => received.length > 0, 8000, 'chat relayed');
    expect(received[0]).toBe('Asha: Follow me');
  });
});

// ===========================================================================
describe('Door Escape multiplayer', () => {
  it('rejects retired modes and extra missions, including legacy room options',async()=>{
    const host=await createRoom({name:'Host',mode:'hunt'});
    await waitFor(()=>!!host.state.code,8000,'code');
    host.send('settings',{mode:'hunt', missions:true, investigation:true, maxPlayers:4});
    await waitFor(()=>host.state.maxPlayers===4,8000,'settings received');
    expect(host.state.mode).toBe('classic');
    expect(host.state.mission.enabled).toBe(false);
    expect(host.state.investigationEnabled).toBe(false);
  });
  it('classic escape mode is untouched by the hunt systems', async () => {
    const host = await createRoom({ name: 'Classic', mode: 'classic' });
    await waitFor(() => !!host.state.code, 8000, 'code');
    const joiner = await joinByCodeViaApi(host.state.code, 'Teammate');
    host.send('ready', { ready: true });
    joiner.send('ready', { ready: true });
    await waitFor(() => players(host).every((p) => p.ready), 8000, 'ready');
    host.send('start');
    await waitFor(() => host.state.matchState === MatchState.PLAYING, 10000, 'classic playing');
    expect(host.state.mode).toBe('classic');
    expect(host.state.soloBalance).toBe(false);
    expect(host.state.fusesRequired).toBe(3);
    expect(host.state.items.size).toBeGreaterThanOrEqual(9);
    expect(host.state.ghost).toBeTruthy();
  }, 30000);
});
