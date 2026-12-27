// Smoke-run the integration flow outside vitest to find the failure.
import { buildServer, resetRegistryForTests } from '../server/src/app.js';
import { Client } from '@colyseus/sdk';
import { ROOM_PRIVATE } from '../shared/types.js';

resetRegistryForTests();
const { gameServer } = buildServer();
await gameServer.listen(2713, '127.0.0.1');
console.log('server up on 2713');
const client = new Client('ws://localhost:2713');
const room = await client.create(ROOM_PRIVATE, { name: 'Host', color: '#B03A2E', maxPlayers: 6, difficulty: 'normal' });
console.log('created, waiting for code...');
const t0 = Date.now();
while (Date.now() - t0 < 8000) {
  if (room.state && room.state.code && room.state.code.length === 6) break;
  await new Promise((r) => setTimeout(r, 50));
}
console.log('code:', room.state?.code, 'matchState:', room.state?.matchState);
await room.leave(true);
await gameServer.gracefullyShutdown(false);
console.log('done');
