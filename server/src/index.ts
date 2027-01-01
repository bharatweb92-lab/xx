// AOW authoritative multiplayer server.
// Node + WebSocket. Private rooms (max 10), room codes AOWxxx, optional passwords,
// host admin (weather/time/chaos), chat, movement validation, 20 Hz snapshots.
// Production: run behind TLS (WSS) — e.g. on Render / Railway / Fly.io / a VPS with
// a reverse proxy. Set PORT env override. No gameplay data touches a database here.
import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'http';
import { randomUUID } from 'crypto';

const PORT = parseInt(process.env.PORT || '2567', 10);
const MAX_PLAYERS = 10;
const TICK_MS = 50; // 20 Hz simulation / broadcast
const CHAOS_POOL = ['low-gravity', 'super-speed', 'giant-jump', 'slippery-roads', 'vehicle-boost', 'moon-gravity', 'super-punch', 'invisible-friends', 'random-teleport'];

interface PlayerState {
  id: string; name: string;
  px: number; py: number; pz: number; heading: number;
  state: string; vehicle: string | null; vehId: string | null; seat: number;
  health: number; anim: string; emote: string; action: string;
  color: string; skin: string; shirt: string; pants: string; hair: string; hairStyle: string;
  glasses: boolean; jacket: boolean; helmet: boolean; speedKmh: number;
  vehPx: number; vehPy: number; vehPz: number; vehHeading: number; vehSpeed: number;
  lastX: number; lastZ: number; lastT: number;
  ws: WebSocket;
}
interface Room {
  code: string; name: string; pass: string; hostId: string; mode: string;
  players: Map<string, PlayerState>;
  timeOfDay: number; weather: string; chaos: string;
  createdAt: number;
}
const rooms = new Map<string, Room>();
const bySocket = new Map<WebSocket, { roomCode: string; playerId: string }>();

function genCode(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 50; tries++) {
    let c = 'AOW';
    for (let i = 0; i < 3; i++) c += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(c)) return c;
  }
  return 'AOW' + Math.floor(100 + Math.random() * 899);
}
function publicPlayer(p: PlayerState) {
  return {
    id: p.id, name: p.name, px: p.px, py: p.py, pz: p.pz, heading: p.heading,
    state: p.state, vehicle: p.vehicle, vehId: p.vehId, seat: p.seat, health: p.health,
    anim: p.anim, emote: p.emote, action: p.action,
    color: p.color, skin: p.skin, shirt: p.shirt, pants: p.pants, hair: p.hair, hairStyle: p.hairStyle,
    glasses: p.glasses, jacket: p.jacket, helmet: p.helmet, speedKmh: p.speedKmh,
    vehPx: p.vehPx, vehPy: p.vehPy, vehPz: p.vehPz, vehHeading: p.vehHeading, vehSpeed: p.vehSpeed,
  };
}
function send(ws: WebSocket, obj: unknown) {
  if (ws.readyState === WebSocket.OPEN) { try { ws.send(JSON.stringify(obj)); } catch { /* noop */ } }
}
function roomInfo(r: Room) {
  return {
    code: r.code, name: r.name, hostId: r.hostId, mode: r.mode, count: r.players.size, max: MAX_PLAYERS,
    players: [...r.players.values()].map(p => ({ id: p.id, name: p.name, host: p.id === r.hostId })),
  };
}
function broadcastRoom(r: Room, obj: unknown) { for (const p of r.players.values()) send(p.ws, obj); }

function makePlayer(ws: WebSocket, name: string): PlayerState {
  const now = Date.now();
  return {
    id: randomUUID().slice(0, 8), name: (name || 'Player').slice(0, 18),
    px: 10, py: 0, pz: 12, heading: 0, state: 'walk', vehicle: null, vehId: null, seat: 0,
    health: 100, anim: 'idle', emote: '', action: '',
    color: '#1677FF', skin: '#c6885a', shirt: '#1677FF', pants: '#232b3a', hair: '#1c140e', hairStyle: 'short',
    glasses: true, jacket: false, helmet: false, speedKmh: 0,
    vehPx: 0, vehPy: 0, vehPz: 0, vehHeading: 0, vehSpeed: 0,
    lastX: 10, lastZ: 12, lastT: now,
    ws,
  };
}

const http = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, game: 'AOW — Avinash Open World', rooms: rooms.size, players: [...rooms.values()].reduce((a, r) => a + r.players.size, 0) }));
    return;
  }
  res.writeHead(404); res.end('not found');
});
const wss = new WebSocketServer({ noServer: true });
http.on('upgrade', (req, socket, head) => {
  // accept /multiplayer (and any path for flexible proxy setups)
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws: WebSocket) => {
  let me: PlayerState | null = null;
  let room: Room | null = null;
  ws.on('message', (data) => {
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    const t = msg.t as string;
    try {
      if (t === 'hello') {
        if (!me) { me = makePlayer(ws, (msg.name as string) || 'Player'); send(ws, { t: 'welcome', id: me.id }); }
      } else if (t === 'create') {
        // leave any previous room on this socket (re-create / reuse flow)
        if (me && room && room.players.has(me.id)) {
          room.players.delete(me.id);
          if (room.players.size === 0) rooms.delete(room.code);
          else if (room.hostId === me.id) room.hostId = room.players.keys().next().value as string;
        }
        room = null;
        if (!me) { me = makePlayer(ws, (msg.name as string) || 'Player'); send(ws, { t: 'welcome', id: me.id }); }
        const reuse = String((msg as Record<string, unknown>).reuse || '').toUpperCase();
        const code = reuse && !rooms.has(reuse) ? reuse : genCode();
        room = {
          code, name: String(msg.roomName || `${me.name}'s Room`).slice(0, 32),
          pass: String(msg.pass || ''), hostId: me.id, mode: String(msg.mode || 'freeroam'),
          players: new Map(), timeOfDay: 12.5, weather: 'clear', chaos: '', createdAt: Date.now(),
        };
        rooms.set(code, room);
        room.players.set(me.id, me);
        bySocket.set(ws, { roomCode: code, playerId: me.id });
        send(ws, { t: 'room', room: roomInfo(room) });
      } else if (t === 'join') {
        if (!me) { me = makePlayer(ws, (msg.name as string) || 'Player'); send(ws, { t: 'welcome', id: me.id }); }
        const code = String(msg.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) { send(ws, { t: 'error', message: `Room ${code || '?'} not found. Check the code and try again.` }); return; }
        if (r.pass && r.pass !== String(msg.pass || '')) { send(ws, { t: 'error', message: 'Wrong room password.' }); return; }
        if (r.players.size >= MAX_PLAYERS) { send(ws, { t: 'error', message: 'Room is full (10 players max).' }); return; }
        room = r;
        me.name = String(msg.name || me.name).slice(0, 18);
        r.players.set(me.id, me);
        bySocket.set(ws, { roomCode: code, playerId: me.id });
        send(ws, { t: 'room', room: roomInfo(r) });
        broadcastRoom(r, { t: 'room', room: roomInfo(r) });
        broadcastRoom(r, { t: 'chat', from: 'NOVA', text: `${me.name} joined the crew (${r.players.size}/${MAX_PLAYERS})`, id: 'nova' });
      } else if (t === 'state') {
        if (!me || !room) return;
        const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
        // --- server-side movement validation (anti-teleport) ---
        const nx = num(msg.px, me.px), nz = num(msg.pz, me.pz);
        const now = Date.now();
        const dt = Math.max(0.05, (now - me.lastT) / 1000);
        const isVeh = msg.state === 'drive' || !!msg.vehicle || (typeof msg.vehId === 'string' && !!msg.vehId);
        const maxSpeed = isVeh ? 110 : 26; // m/s incl. chaos super-speed slack
        const dx = nx - me.lastX, dz = nz - me.lastZ;
        const dist = Math.hypot(dx, dz);
        const allowed = maxSpeed * dt * 1.6 + 6;
        if (dist > allowed && dist > 0.001) {
          me.px = me.lastX + (dx / dist) * allowed;
          me.pz = me.lastZ + (dz / dist) * allowed;
        } else { me.px = nx; me.pz = nz; me.lastX = nx; me.lastZ = nz; }
        me.lastT = now;
        me.py = num(msg.py, me.py); me.heading = num(msg.heading, me.heading);
        me.state = String(msg.state || me.state);
        me.vehicle = (msg.vehicle as string) || null;
        me.vehId = (msg.vehId as string) || null;
        me.seat = num(msg.seat, 0);
        me.health = Math.max(0, Math.min(100, num(msg.health, me.health)));
        me.anim = String(msg.anim || 'idle'); me.emote = String(msg.emote || ''); me.action = String(msg.action || '');
        me.speedKmh = Math.max(0, Math.min(400, num(msg.speedKmh, 0)));
        // customization (only length-checked strings)
        const s = (v: unknown, d: string) => (typeof v === 'string' && v.length <= 24 ? v : d);
        me.skin = s(msg.skin, me.skin); me.shirt = s(msg.shirt, me.shirt); me.pants = s(msg.pants, me.pants);
        me.hair = s(msg.hair, me.hair); me.color = s(msg.color, me.color); me.hairStyle = s(msg.hairStyle, me.hairStyle);
        me.glasses = !!msg.glasses; me.jacket = !!msg.jacket; me.helmet = !!msg.helmet;
        me.vehPx = num(msg.vehPx, me.vehPx); me.vehPy = num(msg.vehPy, me.vehPy); me.vehPz = num(msg.vehPz, me.vehPz);
        me.vehHeading = num(msg.vehHeading, me.vehHeading); me.vehSpeed = num(msg.vehSpeed, 0);
      } else if (t === 'chat') {
        if (!me || !room) return;
        const text = String(msg.text || '').slice(0, 160).trim();
        if (!text) return;
        broadcastRoom(room, { t: 'chat', from: me.name, text, id: me.id });
      } else if (t === 'event') {
        if (!me || !room) return;
        broadcastRoom(room, { t: 'event', kind: String(msg.kind || ''), payload: msg.payload, from: me.id });
      } else if (t === 'admin') {
        if (!me || !room) return;
        if (room.hostId !== me.id) { send(ws, { t: 'error', message: 'Only the room host (founder) can use admin controls in this room.' }); return; }
        const cmd = String(msg.cmd || ''); const arg = String(msg.arg || '');
        if (cmd === 'weather') room.weather = arg || 'clear';
        else if (cmd === 'time') { const h = parseFloat(arg); if (Number.isFinite(h)) room.timeOfDay = ((h % 24) + 24) % 24; }
        else if (cmd === 'mode') room.mode = arg || room.mode;
        else if (cmd === 'chaos') room.chaos = CHAOS_POOL[Math.floor(Math.random() * CHAOS_POOL.length)];
        else if (cmd === 'chaosset') room.chaos = arg;
        else if (cmd === 'kick') {
          const target = room.players.get(arg);
          if (target && target.id !== me.id) {
            send(target.ws, { t: 'error', message: 'You were kicked by the host.' });
            try { target.ws.close(); } catch { /* noop */ }
            room.players.delete(arg);
            broadcastRoom(room, { t: 'room', room: roomInfo(room) });
          }
          return;
        }
        broadcastRoom(room, { t: 'admin', cmd, arg: cmd === 'chaos' ? room.chaos : arg });
        if (cmd === 'chaos') broadcastRoom(room, { t: 'chat', from: 'NOVA', text: `CHAOS MODE: ${room.chaos.replace(/-/g, ' ').toUpperCase()}!`, id: 'nova' });
      } else if (t === 'ping') {
        send(ws, { t: 'pong', at: msg.at });
      }
    } catch (err) { console.error('[aow] handler error', err); }
  });
  ws.on('close', () => {
    bySocket.delete(ws);
    if (me && room) {
      room.players.delete(me.id);
      if (room.players.size === 0) rooms.delete(room.code);
      else {
        if (room.hostId === me.id) { const first = room.players.keys().next().value as string; room.hostId = first; }
        broadcastRoom(room, { t: 'room', room: roomInfo(room) });
        broadcastRoom(room, { t: 'chat', from: 'NOVA', text: `${me.name} left the crew`, id: 'nova' });
      }
    }
  });
});

// 20 Hz authoritative snapshot broadcast (interest = room members only;
// <=10 players per room keeps JSON snapshots tiny).
setInterval(() => {
  for (const room of rooms.values()) {
    const players = [...room.players.values()].map(publicPlayer);
    // attach freshness: drop ghosts silently handled by client timeout
    broadcastRoom(room, {
      t: 'snap', players,
      server: { timeOfDay: room.timeOfDay, weather: room.weather, chaos: room.chaos, mode: room.mode },
    });
  }
}, TICK_MS);

http.listen(PORT, () => {
  console.log(`[aow] Avinash's Open World server listening on ws://0.0.0.0:${PORT}/multiplayer (20Hz snapshots, max 10/room)`);
});
process.on('SIGTERM', () => { console.log('[aow] shutting down'); process.exit(0); });
