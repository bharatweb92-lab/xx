// AOW multiplayer smoke test — run the server first (`npm run dev:server`), then:
//   node tests/mp-smoke.mjs [ws-url]
import WebSocket from '../server/node_modules/ws/wrapper.mjs';
const URL = process.argv[2] || 'ws://127.0.0.1:2567/multiplayer';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function client(name) {
  const ws = new WebSocket(URL);
  const c = { ws, name, id: null, room: null, lastSnap: null, chat: [], err: null };
  ws.on('message', (d) => { const m = JSON.parse(d);
    if (m.t === 'welcome') c.id = m.id; if (m.t === 'room') c.room = m.room;
    if (m.t === 'snap') c.lastSnap = m; if (m.t === 'chat') c.chat.push(m);
    if (m.t === 'error') c.err = m.message; });
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', name })));
  return c;
}
const send = (c, o) => c.ws.send(JSON.stringify(o));
const ok = (cond, label) => console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
const A = client('Avinash'); await sleep(400);
send(A, { t: 'create', roomName: "Avinash's Crew", pass: '', mode: 'freeroam' }); await sleep(500);
ok(!!A.room?.code?.startsWith('AOW'), `host creates room ${A.room?.code}`);
const B = client('Priya'); await sleep(300);
send(B, { t: 'join', name: 'Priya', code: A.room.code, pass: '' }); await sleep(500);
ok(A.room.count === 2, 'second player joins (2/10)');
send(A, { t: 'state', px: 20, py: 0, pz: 30, heading: 1.2, state: 'drive', vehicle: 'sedan', vehId: A.id, seat: 0, health: 100, anim: 'drive', speedKmh: 55, vehPx: 20, vehPy: 0, vehPz: 30, vehHeading: 1.2, vehSpeed: 15 });
send(A, { t: 'state', px: 5000, py: 0, pz: 5000, heading: 0, state: 'walk', vehicle: null, vehId: null, seat: -1, health: 100, anim: 'walk', speedKmh: 0 });
await sleep(600);
const seen = B.lastSnap?.players?.find((p) => p.id === A.id);
ok(!!seen, 'driver state synced to teammate');
ok(seen && Math.hypot(seen.px - 20, seen.pz - 30) < 120, 'server clamps teleport attempts');
send(B, { t: 'chat', text: 'hello crew!' }); await sleep(400);
ok(A.chat.some((c) => c.text === 'hello crew!'), 'room chat relays');
console.log('DONE'); process.exit(0);
