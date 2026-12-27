import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {PlayerState,MatchState} from '../shared/constants.js';
it('two clients see the same victim get injured, protected, then downed by a close encounter',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2781,'127.0.0.1');
 const wait=async(fn:()=>boolean,ms=20000)=>{
   const end=Date.now()+ms;
   while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,60));}
 };
 const a=await new Client('ws://127.0.0.1:2781').create(ROOM_PRIVATE,{name:'A',difficulty:'normal',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2781').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b]){c.onMessage('*',()=>{});c.send('ready',{ready:true});}
  await wait(()=>a.state.players.size===2&&[...a.state.players.values()].every(p=>p.ready));
  const preRoom=matchMaker.getLocalRoomById(a.roomId) as any;
  preRoom.ghostConfigReq.ghost='headmaster';preRoom.ghostConfigReq.personality='aggressive';
  a.send('start');
  await wait(()=>b.state.matchState===MatchState.PLAYING);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const brain=room.ghostCtl.brain, victim=room.state.players.get(a.sessionId);
  // Position the encounter once. All damage, warning and immunity use the real match tick.
  victim.x=0;victim.z=0;brain.spawn(0,1.15);brain.yaw=0;brain.dormantTimer=0;
  const synced=(state:PlayerState)=>[a,b].every(c=>c.state.players.get(a.sessionId)?.state===state);
  await wait(()=>synced(PlayerState.INJURED),12000);
  expect(a.state.players.size).toBe(2);
  const start=Date.now();
  await wait(()=>synced(PlayerState.DOWNED),24000);
  expect(Date.now()-start).toBeGreaterThan(3000);
  expect(b.state.aliveCount).toBe(1);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false);}
},65000);
