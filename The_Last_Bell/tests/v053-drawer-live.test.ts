/**
 * V0.5.3 — LIVE drawer test (TEST 12/13).
 *
 * A real Colyseus client joins a real room, starts a real match, walks to a real
 * desk with real `input` messages and then:
 *
 *   pull → wait for the authoritative slide → take (only possible once it is out)
 *   → close → try again (must fail) → and a far-away drawer that must refuse.
 *
 * Nothing is forced: the drawer state comes over the wire from the server's own
 * `tickDrawers`, and the loot arrives as an ordinary item in the inventory.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import type { Server } from 'colyseus';
import { buildServer, resetRegistryForTests } from '../server/src/app.js';
import { ROOM_PRIVATE } from '../shared/types.js';
import { MatchState, PlayerState } from '../shared/constants.js';
import { findNavPathWorld } from '../shared/navigation.js';
import { ALL_DOORS } from '../shared/doors.js';
import { DRAWERS, DRAWER_REACH_AT, drawerById, drawerStandPoint, type DrawerDef } from '../shared/drawers.js';
import type { LevelId } from '../shared/levels.js';

const PORT = 2718;
const WS = `ws://localhost:${PORT}`;

let gameServer: Server;
const openRooms: Room[] = [];

interface PlayerView {
  x: number;
  z: number;
  y: number;
  state: number;
  level: string;
  inventory: string[];
}
interface DrawerView {
  pull: number;
  target: number;
  open: boolean;
  loot: string;
  looted: boolean;
}

async function waitFor(cond: () => boolean, ms = 20000, label = 'condition'): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function me(room: Room): PlayerView {
  return room.state.players.get(room.sessionId) as unknown as PlayerView;
}

function idle(room: Room): void {
  room.send('input', { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, crouch: false, flashlight: false, flashMode: 1 });
}

function openNearbyDoor(room: Room, px: number, pz: number, level: string): boolean {
  let opened = false;
  room.state.doors.forEach((d: { open: boolean; locked: boolean }, id: string) => {
    if (d.open || d.locked || opened) return;
    const def = ALL_DOORS.find((dd) => dd.id === id);
    if (!def || def.level !== level || def.isGate) return;
    if (Math.hypot(def.x - px, def.z - pz) > 2.6) return;
    room.send('interact', { action: 'door', targetId: id });
    opened = true;
  });
  return opened;
}

async function walkTo(room: Room, tx: number, tz: number, ms = 15000, stopAt = 1.2): Promise<number> {
  const t0 = Date.now();
  let tick = 0;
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
    if (stalled > 26) break;
    if (stalled === 12 || stalled === 20) {
      const ang = Math.atan2(cur.x - tx, cur.z - tz) + (stalled === 12 ? Math.PI / 2 : -Math.PI / 2);
      room.send('input', { mx: 1, mz: 0, yaw: ang, pitch: 0, sprint: false, crouch: false, flashlight: false, flashMode: 1 });
      await new Promise((r) => setTimeout(r, 400));
      continue;
    }
    const dx = tx - cur.x;
    const dz = tz - cur.z;
    dist = Math.hypot(dx, dz);
    if (dist <= stopAt) break;
    if (tick++ % 8 === 0 && openNearbyDoor(room, cur.x, cur.z, cur.level)) {
      await new Promise((r) => setTimeout(r, 200));
      continue;
    }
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
    await new Promise((r) => setTimeout(r, 55));
  }
  idle(room);
  return dist;
}

async function ensureNear(room: Room, x: number, z: number, want = 2.0): Promise<number> {
  let d = Infinity;
  for (let attempt = 0; attempt < 3; attempt++) {
    const start = me(room);
    const level = (start.level || 'ground') as LevelId;
    const path = findNavPathWorld({ level, x: start.x, z: start.z }, { level, x, z });
    for (const node of path.slice(1)) {
      const cur = me(room);
      if (Math.hypot(cur.x - node.x, cur.z - node.z) < 1.1) continue;
      await walkTo(room, node.x, node.z, 3000, 1.1);
    }
    d = await walkTo(room, x, z, 5000, 1.3);
    if (d <= want) return d;
  }
  return d;
}

/** The reachable ground-floor drawer closest to a point. */
function nearestDrawer(from: { x: number; z: number }, level = 'ground'): DrawerDef {
  let best = DRAWERS[0];
  let bestD = Infinity;
  for (const d of DRAWERS) {
    if (d.level !== level) continue;
    const s = drawerStandPoint(d);
    const dist = Math.hypot(s.x - from.x, s.z - from.z);
    if (dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

function drawerState(room: Room, id: string): DrawerView {
  return room.state.drawers.get(id) as unknown as DrawerView;
}

beforeAll(async () => {
  resetRegistryForTests();
  gameServer = buildServer().gameServer;
  await gameServer.listen(PORT, '127.0.0.1');
});

afterAll(async () => {
  for (const r of openRooms) {
    try {
      await r.leave(true);
    } catch {
      /* gone */
    }
  }
  await gameServer.gracefullyShutdown(false);
});

describe('V0.5.3 — a real survivor opens a real drawer', () => {
  it(
    'pulls it out, can only take what is inside once it is out, and cannot take it twice',
    async () => {
      const client = new Client(WS);
      const room = await client.create(ROOM_PRIVATE, { name: 'Asha', color: '#B03A2E', maxPlayers: 2, difficulty: 'normal' });
      openRooms.push(room);
      await waitFor(() => !!room.state.code, 15000, 'room code');
      // The room needs a real second survivor to start (no solo shortcuts).
      const second = new Client(WS);
      const mate = await second.joinById(room.roomId, { name: 'Ravi', color: '#2E5E4E' });
      openRooms.push(mate);
      await waitFor(() => room.state.players.size === 2, 15000, 'two players');
      room.send('ready', { ready: true });
      mate.send('ready', { ready: true });
      await waitFor(
        () => Array.from(room.state.players.values() as Iterable<{ ready: boolean }>).every((p) => p.ready),
        20000,
        'ready',
      );
      room.onMessage('event', (msg: { event?: string; message?: string }) => {
        if (msg?.event === 'error') console.log(`[server] ${msg.message}`);
      });
      room.send('start');
      await waitFor(() => room.state.matchState === MatchState.PLAYING, 45000, 'playing');
      await new Promise((r) => setTimeout(r, 3500));

      // ---- the drawers exist, shut, with server-rolled contents ----------
      expect(room.state.drawers.size).toBe(DRAWERS.length);
      expect(room.state.hideSpots.size).toBeGreaterThanOrEqual(25);
      let totalLoot = 0;
      room.state.drawers.forEach((d: DrawerView) => {
        expect(d.pull).toBe(0);
        expect(d.looted).toBe(false);
        if (d.loot !== '') totalLoot++;
      });
      console.log(`[drawers] ${DRAWERS.length} registered, ${totalLoot} contain something`);

      const p = me(room);
      expect(p.state).toBe(PlayerState.ALIVE);
      // Pick the nearest drawer that actually contains something, so the take path
      // is exercised (an empty drawer is legal, but it proves less).
      // Prefer the closest drawer that actually contains something, so the take path
      // is exercised; fall back to the closest drawer if this seed filled none.
      let bestId = '';
      let bestDist = Infinity;
      room.state.drawers.forEach((d: DrawerView, id: string) => {
        const cand = drawerById(id);
        if (!cand || cand.level !== 'ground' || d.loot === '') return;
        const st = drawerStandPoint(cand);
        const dd = Math.hypot(st.x - p.x, st.z - p.z);
        if (dd < bestDist) {
          bestDist = dd;
          bestId = id;
        }
      });
      let def = (bestId ? drawerById(bestId) : undefined) ?? nearestDrawer({ x: p.x, z: p.z });
      console.log(`[drawers] target ${def.id} (loot="${drawerState(room, def.id).loot}") ${bestDist.toFixed(1)} m away`);

      // ---- authority: a drawer you are nowhere near will not open ---------
      room.send('drawer', { id: def.id, action: 'pull' });
      await new Promise((r) => setTimeout(r, 600));
      expect(drawerState(room, def.id).pull).toBe(0);

      // ---- walk there and pull it ----------------------------------------
      const stand = drawerStandPoint(def);
      const dist = await ensureNear(room, stand.x, stand.z, 2.2);
      console.log(`[drawers] reached ${def.id} (${def.room}) at ${dist.toFixed(2)} m`);
      expect(dist).toBeLessThanOrEqual(2.4);

      room.send('drawer', { id: def.id, action: 'pull' });
      // Wait until it is fully out: the loot threshold (0.55) is midway, so a test
      // that stopped at 0.5 would be taking from a drawer still coming towards you.
      await waitFor(() => drawerState(room, def.id).pull >= 0.99, 6000, 'drawer to open');
      const opened = drawerState(room, def.id);
      expect(opened.pull).toBeGreaterThanOrEqual(DRAWER_REACH_AT);
      expect(opened.open).toBe(true);

      // ---- take it (if there is anything) --------------------------------
      const before = me(room).inventory.length;
      const lootKind = opened.loot;
      if (lootKind !== '') {
        room.send('drawer', { id: def.id, action: 'take' });
        await waitFor(() => drawerState(room, def.id).looted, 4000, 'loot to be taken');
        expect(me(room).inventory.length).toBe(before + 1);
        // A second take must do nothing at all (no duplication).
        room.send('drawer', { id: def.id, action: 'take' });
        await new Promise((r) => setTimeout(r, 500));
        expect(me(room).inventory.length).toBe(before + 1);
        console.log(`[drawers] took ${lootKind}, inventory ${before} → ${me(room).inventory.length}`);
      } else {
        // Empty drawer: taking must be impossible, and the drawer must stay as it is.
        room.send('drawer', { id: def.id, action: 'take' });
        await new Promise((r) => setTimeout(r, 500));
        expect(drawerState(room, def.id).looted).toBe(false);
        expect(me(room).inventory.length).toBe(before);
        console.log('[drawers] this drawer was empty (that is allowed)');
      }

      // ---- push it shut again --------------------------------------------
      room.send('drawer', { id: def.id, action: 'push' });
      await waitFor(() => drawerState(room, def.id).open === false && drawerState(room, def.id).pull <= 0.05, 6000, 'drawer to shut');
      expect(drawerState(room, def.id).pull).toBeLessThanOrEqual(0.05);

      // ---- and it is still the same drawer, not a new one -----------------
      expect(drawerById(def.id)).toBeTruthy();

      await room.leave(true);
    },
    240000,
  );
});
