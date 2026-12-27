import {routes} from '../shared/extraction.js';
import {servicePlan,type Stage} from '../shared/service.js';
/**
 * V0.5.2 "THE FINAL EXIT" — REAL end-to-end Door Escape (TEST 55).
 *
 * Two genuine Colyseus clients (real @colyseus/sdk rooms, real input at ~16 Hz)
 * walk the school including the security stations:
 *
 *   fuses → install → repair (together) → start → main power switch
 *   → crowbar → chain → gate motor → walk through the gate → ESCAPED
 *
 * Nothing is forced. Items are found by reading the authoritative state, the
 * survivors walk to them with `input` messages, every interaction is the same
 * `interact` / `hold` message the browser sends, and the escape is registered
 * only when the server sees a body inside the extraction region.
 */
import { vi } from 'vitest';
import {TheLastBellRoom} from '../server/src/rooms/TheLastBellRoom.js';
vi.mock('../shared/rng.js', async (original) => {
  const rng = await original<typeof import('../shared/rng.js')>();
  let round = 0;
  return { ...rng, randomSeed: () => 531 + round++ };
});
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import type { Server } from 'colyseus';
import { buildServer, resetRegistryForTests } from '../server/src/app.js';
import { ROOM_PRIVATE } from '../shared/types.js';
import { ItemType, MatchState, PlayerState } from '../shared/constants.js';
import { route } from './groundRoute.js';
import { ALL_DOORS } from '../shared/doors.js';
import { GATE_POS, GENERATOR_POS } from '../shared/map.js';
import type { LevelId } from '../shared/levels.js';

const PORT = Number(process.env.BELL_TEST_PORT || 2717);
const WS = `ws://localhost:${PORT}`;
const PS_ESCAPED = PlayerState.ESCAPED;

let gameServer: Server;
const openRooms: Room[] = [];

interface PlayerView {
  x: number;
  z: number;
  y: number;
  state: number;
  level: string;
}
interface ItemView {
  type: number;
  x: number;
  z: number;
  y: number;
  level: string;
  active: boolean;
  holderId: string;
}

async function waitFor(cond: () => boolean, ms = 20000, label = 'condition'): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Is this client's survivor still on their feet? */
function standing(room: Room): boolean {
  const st = me(room).state;
  return st === PlayerState.ALIVE || st === PlayerState.INJURED;
}

function me(room: Room): PlayerView {
  return room.state.players.get(room.sessionId) as unknown as PlayerView;
}

function idle(room: Room): void {
  room.send('input', { mx: 0, mz: 0, yaw: 0, pitch: 0, sprint: false, crouch: false, flashlight: false, flashMode: 1 });
}

/** Walk with real input messages: nav waypoints first, then a short beeline. */
/**
 * Open any closed door the survivor is standing next to, with the same interact
 * message a real player sends. Without this the walker would be blocked by the
 * doors that are simply shut at match start.
 */
function openNearbyDoor(room: Room, px: number, pz: number, level: string): boolean {
  let opened = false;
  room.state.doors.forEach((d: { open: boolean; locked: boolean }, id: string) => {
    if (d.open || d.locked || opened) return;
    const def = ALL_DOORS.find((dd) => dd.id === id);
    if (!def || def.level !== level || def.isGate) return;
    if (Math.hypot(def.x - px, def.z - pz) > 1.9) return;
    room.send('interact', { action: 'door', targetId: id });
    opened = true;
  });
  return opened;
}

async function walkPath(room: Room, tx: number, tz: number, level: LevelId = 'ground'): Promise<number> {
  let dist = Infinity;
  for (let attempt = 0; attempt < 3; attempt++) {
    const start = me(room);
    if (start.level !== level) throw new Error(`walker asked to cross levels (${start.level} → ${level})`);
    // Follow the WHOLE node chain from here to the target, in order. (Taking the
    // tail of the path — the V0.5.1 shortcut — walks straight into walls.)
    const path = route(start,{x:tx,z:tz});
    for(const node of path.slice(1)){
      const d = await walkTo(room,node.x,node.z,12000,.15);
      if(d>.38) { console.log('replan',me(room).x,me(room).z,node);break; }
    }
    dist=Math.hypot(me(room).x-tx,me(room).z-tz);
    if (dist <= 2.0) return dist;
  }
  return dist;
}

async function walkTo(room: Room, tx: number, tz: number, ms = 20000, stopAt = 1.2): Promise<number> {
  const t0 = Date.now();
  let tick = 0;
  let dist = Infinity;
  let lastX = me(room).x;
  let lastZ = me(room).z;
  let stalled = 0;
  while (Date.now() - t0 < ms) {
    const cur = me(room);
    if (!standing(room)) {
      if (cur.state === PS_ESCAPED) return 0;
      throw new Error('Walker incapacitated '+cur.state+' at '+cur.x+','+cur.z);
    }
    const dc = { x: tx - cur.x, z: tz - cur.z };
    if (Math.hypot(cur.x - lastX, cur.z - lastZ) < 0.02) stalled += 1;
    else stalled = 0;
    lastX = cur.x;
    lastZ = cur.z;
    if (stalled > 30) { console.log('blocked',cur.x,cur.z,tx,tz); break; } // ~1.8 s against a wall: let the path walker re-plan
    // Stuck on a corner or a piece of furniture: sidestep like a player would.
    if (stalled === 14 || stalled === 24) {
      const ang = Math.atan2(-dc.x, -dc.z) + (stalled === 14 ? Math.PI / 2 : -Math.PI / 2);
      room.send('input', { mx: 1, mz: 0, yaw: ang, pitch: 0, sprint: false, crouch: false, flashlight: false, flashMode: 1 });
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    const dx = tx - cur.x;
    const dz = tz - cur.z;
    dist = Math.hypot(dx, dz);
    if (dist <= stopAt) break;
    // Every so often, open the door we are standing against.
    if (tick++ % 8 === 0 && openNearbyDoor(room, cur.x, cur.z, cur.level)) {
      await new Promise((r) => setTimeout(r, 220));
      continue;
    }
    room.send('input', {
      mx: 0,
      mz: Math.min(1,dist*1.8),
      yaw: Math.atan2(-dx, -dz),
      pitch: 0,
      sprint: dist > 3,
      crouch: false,
      flashlight: false,
      flashMode: 1,
    });
    await new Promise((r) => setTimeout(r, 60));
  }
  idle(room);
  return dist;
}

/**
 * Walk until the survivor is genuinely within interaction range of a point,
 * retrying the path a few times. Returns the final distance (for the assertion).
 */
async function ensureNear(room: Room, x: number, z: number, dist = 2.2): Promise<number> {
  let d = Infinity;
  for (let i = 0; i < 4; i++) {
    d = await walkPath(room, x, z);
    if (d <= dist) return d;
  }
  return d;
}

/** Press and hold an interaction for `ms`, exactly like the browser does. */
async function hold(room: Room, action: string, targetId = '', ms = 1200): Promise<void> {
  room.send('hold', { action, targetId, holding: true });
  await new Promise((r) => setTimeout(r, ms));
  room.send('hold', { action, targetId, holding: false });
}

function items(room: Room): { id: string; item: ItemView }[] {
  const out: { id: string; item: ItemView }[] = [];
  room.state.items.forEach((v: ItemView, id: string) => out.push({ id, item: v }));
  return out;
}

function fusesInWorld(room: Room): { id: string; item: ItemView }[] {
  return items(room).filter((e) => e.item.type === ItemType.FUSE && e.item.active && !e.item.holderId);
}

function crowbarInWorld(room: Room): { id: string; item: ItemView } | undefined {
  return items(room).find((e) => e.item.type === ItemType.CROWBAR && e.item.active && !e.item.holderId);
}

/** Walk up to an item and pick it up with the real interact message. */
async function collect(room: Room, id: string): Promise<void> {
  // An item sits against a wall or on a shelf, so the body must approach from the
  // open side. Try the surface itself first, then the four approaches around it.
  const offsets: [number, number][] = [[0, 0], [0, 1.1], [0, -1.1], [1.1, 0], [-1.1, 0], [0, 1.6], [0, -1.6]];
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const [ox, oz] of offsets) {
      const item = items(room).find((e) => e.id === id)!.item;
      if (items(room).find((e) => e.id === id)!.item.holderId) return;
      await walkPath(room, item.x + ox, item.z + oz, (item.level || 'ground') as LevelId);
      const p = me(room);
      if (Math.hypot(p.x - item.x, p.z - item.z) > 2.15) continue;
      room.send('interact', { action: 'pickup', targetId: id });
      try {
        await waitFor(() => items(room).find((e) => e.id === id)!.item.holderId === room.sessionId, 3000, `pickup ${id}`);
        return;
      } catch {
        /* try the next approach */
      }
    }
  }
  const item = items(room).find((e) => e.id === id)!.item;
  const p = me(room);
  throw new Error(
    `could not reach ${id} (item ${item.x.toFixed(1)},${item.z.toFixed(1)} @${item.y.toFixed(2)}; body ${p.x.toFixed(1)},${p.z.toFixed(1)} @${p.y.toFixed(2)})`,
  );
}

function carrierOfFuse(host: Room, joiner: Room): Room | null {
  for (const room of [host, joiner]) {
    const inv = (room.state.players.get(room.sessionId) as unknown as { inventory: string[] }).inventory;
    for (let i = 0; i < inv.length; i++) {
      const it = items(host).find((e) => e.id === inv[i]);
      if (it && it.item.type === ItemType.FUSE) return room;
    }
  }
  return null;
}

function state(room: Room): EscapeView & { powerOn: boolean; gateOpen: boolean; escapedCount: number; winner: string; matchState: number } {
  const st = room.state as unknown as {
    escape: EscapeView;
    powerOn: boolean;
    gateOpen: boolean;
    escapedCount: number;
    winner: string;
    matchState: number;
  };
  return { ...st.escape, powerOn: st.powerOn, gateOpen: st.gateOpen, escapedCount: st.escapedCount, winner: st.winner, matchState: st.matchState };
}

async function makeMatch(): Promise<{ host: Room; joiner: Room }> {
  const c1 = new Client(WS);
  const host = await c1.create(ROOM_PRIVATE, { name: 'Asha', color: '#B03A2E', maxPlayers: 2, difficulty: process.env.BELL_TEST_DIFFICULTY || 'normal' });
  openRooms.push(host);
  await waitFor(() => !!host.state.code, 15000, 'room code');
  const c2 = new Client(WS);
  const joiner = await c2.joinById(host.roomId, { name: 'Ravi', color: '#2E5E4E' });
  openRooms.push(joiner);
  await waitFor(() => host.state.players.size === 2, 15000, 'two players');
  // This scenario is the original combined-route regression. Standalone Door
  // Escape now defaults to its own longer gate chain; new mode tests cover that.
  host.send('settings', { escapeMode: 'combined' });
  await waitFor(() => host.state.escape.mode === 'combined', 5000, 'combined mode');
  host.send('ready', { ready: true });
  joiner.send('ready', { ready: true });
  await waitFor(
    () => Array.from(host.state.players.values() as Iterable<{ ready: boolean }>).every((p) => p.ready),
    20000,
    'ready',
  );
  // Surface the server's own refusals — the same 'event' the HUD shows.
  for (const r of [host, joiner]) {
    r.onMessage('event', (msg: { event?: string; message?: string }) => {
      if (msg?.event === 'error') console.log(`[server] ${msg.message}`);
    });
  }
  for (const r of [host,joiner]) r.onMessage('*',()=>{});
  host.send('start');
  await waitFor(() => state(host).matchState === MatchState.PLAYING, 45000, 'playing');
  await new Promise((r) => setTimeout(r, 4000)); // the start countdown freezes movement
  return { host, joiner };
}

beforeAll(async () => {
  resetRegistryForTests();
  // Optional path isolation for collision regressions. Normal test runs include combat.
  if(process.env.BELL_ROUTE_ONLY==='1'){
    console.log('Route-only diagnostic, ghost damage disabled in this test process');
    vi.spyOn(TheLastBellRoom.prototype as any,'applyGhostAttack').mockImplementation(()=>{});
  }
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
  vi.restoreAllMocks();
});

describe('V0.5.2 THE FINAL EXIT — real two-client escape', () => {
  it(
    'CONFIGURATION A: two survivors find three fuses, power the gate and both walk out',
    async () => {
      const { host, joiner } = await makeMatch();
      const s0 = state(host);
      const log = (m: string) => console.log(`[escape +${Math.round((Date.now() - t0) / 1000)}s] ${m}`);
      const t0 = Date.now();
      log('match playing');

      // ---- the match starts in the canonical zero state -------------------
      expect(s0.fusesInstalled).toBe(0);
      expect(s0.powerOn).toBe(false);
      expect(s0.chainRemoved).toBe(false);
      expect(s0.crowbarFound).toBe(false);
      expect(s0.gateOpen).toBe(false);
      expect(s0.generatorPhase).not.toBe('RUNNING');

      // Exactly three fuses and one crowbar exist — and no gate key anywhere.
      expect(fusesInWorld(host)).toHaveLength(3);
      expect(crowbarInWorld(host)).toBeTruthy();
      expect(items(host).filter((e) => e.item.type === ItemType.GATE_KEY)).toHaveLength(0);

      // ---- Player A collects two fuses, Player B collects one -------------
      const world = fusesInWorld(host);
      const [a1, a2, b1] = world;
      log(`fuses at ${world.map((w) => `${w.id}(${w.item.x.toFixed(0)},${w.item.z.toFixed(0)})`).join(' ')}`);
      await Promise.all([
        (async()=>{await collect(host,a1.id);log('A has fuse 1');await collect(host,a2.id);log('A has fuse 2');})(),
        (async()=>{await collect(joiner,b1.id);log('B has fuse 3');await ensureNear(joiner,GENERATOR_POS.x,GENERATOR_POS.z,2.4);})()
      ]);
      const invA = Array.from((host.state.players.get(host.sessionId) as unknown as { inventory: string[] }).inventory);
      expect(invA.length).toBeGreaterThanOrEqual(2);

      // ---- install the three fuses: whoever carries one walks it over -----
      // A carries two, B carries one; each sinks their own fuse, which is the
      // "different players contribute independently" requirement (TEST 11/13).
      for (let i = 0; i < 3; i++) {
        const carrier = carrierOfFuse(host, joiner);
        expect(carrier).toBeTruthy();
        const d = await ensureNear(carrier!, GENERATOR_POS.x, GENERATOR_POS.z, 2.4);
        expect(d).toBeLessThanOrEqual(2.4);
        await hold(carrier!, 'fuse', 'generator', 1500);
        await waitFor(() => state(host).fusesInstalled === i + 1, 9000, `fuse ${i + 1} installed`);
      }
      expect(state(host).fusesInstalled).toBe(3);

      const seed=host.state.seed;
      const plan=servicePlan(seed);
      const service=()=>JSON.parse(host.state.escape.service);
      const solve=async(r:Room,stage:Stage)=>{
        r.send('service',{seed,stage,answer:plan.codes[stage]});
        await waitFor(()=>service()[stage],5000,stage);
      };
      host.send('hold',{action:'repair',targetId:'generator',holding:true});
      await new Promise(r=>setTimeout(r,500));
      expect(state(host).generatorPhase).toBe('READY_TO_REPAIR');
      host.send('hold',{action:'repair',targetId:'generator',holding:false});
      const visit=async(r:Room,part:number)=>{
        const q=plan.parts[part];
        log('travel '+q.room);
        expect(await ensureNear(r,q.x,q.z)).toBeLessThanOrEqual(2.2);
        r.send('service',{seed,part});
        await waitFor(()=>service().found&(1<<part),5000,q.name);
        log(q.name+' taken');
      };
      await Promise.all([visit(host,0),visit(joiner,1)]);
      await visit(host,2);
      await Promise.all([host,joiner].map(r=>ensureNear(r,27,1.5,2.4)));
      await solve(host,'wire');
      // ---- A and B repair together (5 s for two), then A starts it --------
      expect(await ensureNear(joiner, GENERATOR_POS.x, GENERATOR_POS.z, 2.4)).toBeLessThanOrEqual(2.4);
      expect(await ensureNear(host, GENERATOR_POS.x, GENERATOR_POS.z, 2.4)).toBeLessThanOrEqual(2.4);
      log(`repairing together (phase ${state(host).generatorPhase})`);
      host.send('hold', { action: 'repair', targetId: 'generator', holding: true });
      joiner.send('hold', { action: 'repair', targetId: 'generator', holding: true });
      await waitFor(() => state(host).generatorPhase === 'REPAIRED', 20000, 'generator repaired');
      host.send('hold', { action: 'repair', targetId: 'generator', holding: false });
      joiner.send('hold', { action: 'repair', targetId: 'generator', holding: false });
      log('repaired');

      expect(await ensureNear(host, GENERATOR_POS.x, GENERATOR_POS.z, 2.4)).toBeLessThanOrEqual(2.4);
      await hold(host, 'start', 'generator', 2400);
      await waitFor(() => state(host).generatorPhase === 'RUNNING', 8000, 'generator running');
      log('generator running');

      // ---- B throws the main power switch ---------------------------------
      const switchMan = standing(joiner) ? joiner : host;
      expect(await ensureNear(switchMan, 31.4, 1.5, 2.2)).toBeLessThanOrEqual(2.2);
      await solve(switchMan,'breaker');
      await hold(switchMan, 'powerSwitch', 'power_switch', 2200);
      await waitFor(() => state(host).powerOn === true, 8000, 'power restored');
      log('power restored');
      // The gate still refuses to move: the chain is on.
      expect(state(host).chainRemoved).toBe(false);
      expect(state(host).gateOpen).toBe(false);

      const jobs=routes(seed,2).gate;
      async function trace(r:Room,points:number[][]){
        for(const [x,z] of points){
          const d=await walkTo(r,x,z,9000,.13);
          if(d>.34)throw Error('blocked at '+JSON.stringify([me(r).x,me(r).z,me(r).level,x,z]));
        }
      }
      async function authorize(r:Room,index:number){
        const q=jobs[index];
        expect(me(r).level).toBe(q.level);
        r.send('extract',{seed,path:'gate',index,code:q.code});
        await waitFor(()=>service().gate===index+1,4000,q.label);
        log(q.label);
      }
      const west=[[-10.7,18.6],[-10.7,11],[0,10.2],[0,7.5],[-14,7.5],[-14,1],[-18,1]];
      const east=west.slice(0,4).concat([[14,7.5],[14,-7],[19,-7]]);
      const cellar=[[11,11],[11,19],[9,19],[9,10],[14,11],[14,-6],[jobs[1].x,-8]];
      await ensureNear(host,0,18);
      await trace(host,west);await authorize(host,0);
      await trace(host,west.slice().reverse());await trace(host,[[0,18.6]]);
      await ensureNear(host,10,11);
      await trace(host,cellar);await authorize(host,1);
      await trace(host,cellar.slice().reverse());await trace(host,[[8,11]]);
      await ensureNear(host,0,18);
      await trace(host,east);await authorize(host,2);
      await trace(host,east.slice().reverse());await trace(host,[[0,18.6]]);

      // ---- A finds the crowbar and levers the chain off (6 s) -------------
      const cb = crowbarInWorld(host)!;
      log('crowbar at '+cb.item.x+','+cb.item.z);
      await Promise.all([
        collect(host,cb.id),
        ensureNear(joiner,GATE_POS.x,GATE_POS.z-1.5,2.6)
      ]);
      log('crowbar acquired');
      await waitFor(() => state(host).crowbarFound === true, 5000, 'crowbar found');
      expect(await ensureNear(host, GATE_POS.x, GATE_POS.z - 1.5, 2.6)).toBeLessThanOrEqual(2.6);
      await hold(host, 'chain', 'main_gate', 7000);
      await waitFor(() => state(host).chainRemoved === true, 8000, 'chain removed');
      log('chain removed');

      // ---- B presses the gate motor; the leaves swing ----------------------
      log(`states A=${me(host).state} B=${me(joiner).state}`);
      const gateMan = standing(joiner) ? joiner : host;
      expect(await ensureNear(gateMan, GATE_POS.x, GATE_POS.z - 1.5, 2.6)).toBeLessThanOrEqual(2.6);
      await solve(gateMan,'latch');
      await hold(gateMan, 'gate', 'main_gate', 2600);
      await waitFor(() => state(host).gateProgress > 0, 8000, 'gate starts opening');
      for (let i = 0; i < 20 && !state(host).gateOpen; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        if(service().stalled)await solve(gateMan,'jam');
        log(`gate progress ${state(host).gateProgress.toFixed(3)} open=${state(host).gateOpen}`);
      }
      await waitFor(() => state(host).gateOpen === true, 10000, 'gate fully open');
      log('gate open');

      // ---- both survivors physically cross the threshold ------------------
      await Promise.all([host,joiner].map(r=>walkTo(r,0,25,14000,.9)));
      await waitToEscape(host, 'A');
      await waitToEscape(joiner, 'B');

      expect(state(host).escapedCount).toBeGreaterThanOrEqual(2);
      await waitFor(() => state(host).winner === 'survivors' || state(host).matchState !== MatchState.PLAYING, 20000, 'match end');
      await waitFor(() => state(host).matchState === MatchState.FINISHED, 15000, 'results');
      log('both escaped');
      for (const room of [host, joiner]) room.send('rematch',{vote:true});
      await waitFor(() => [host,joiner].every(r=>state(r).matchState===MatchState.PLAYING),30000,'rematch');
      for (const r of [host,joiner]) {
        expect(state(r).gateOpen).toBe(false);
        expect(state(r).powerOn).toBe(false);
        expect(state(r).chainRemoved).toBe(false);
        expect(state(r).fusesInstalled).toBe(0);
        expect(fusesInWorld(r)).toHaveLength(3);
        expect(crowbarInWorld(r)).toBeTruthy();
      }
      expect(service().found).toBe(0);expect(service().wire).toBe(false);
      log('rematch verified');
    },
    460000,
  );

  async function waitToEscape(room: Room, who: string): Promise<void> {
    try {
      await waitFor(() => me(room).state === PS_ESCAPED, 15000, `${who} escaped`);
    } catch {
      // Keep the failure legible: report the body position the server saw.
      const p = me(room);
      throw new Error(`${who} did not escape: standing at x=${p.x.toFixed(2)} z=${p.z.toFixed(2)} level=${p.level}`);
    }
  }
});
