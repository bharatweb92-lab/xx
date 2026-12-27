import { Client } from '@colyseus/sdk';
const client = new Client('ws://localhost:2567');
const room = await client.create('the-last-bell-private', { nickname: 'TestHost', color: '#8C171B' });
console.log('joined roomId:', room.roomId, 'sessionId:', room.sessionId);
room.onStateChange((state) => {
  console.log('state:', JSON.stringify({ code: state.code, matchState: state.matchState, players: [...state.players.keys()], host: [...state.players.values()].map(p => ({ name: p.name, isHost: p.isHost, x: p.x, z: p.z })) }));
});
await new Promise(r => setTimeout(r, 1500));
room.send('ready', { ready: true });
await new Promise(r => setTimeout(r, 500));
console.log('code from state:', room.state.code);
await room.leave();
console.log('OK left cleanly');
process.exit(0);
