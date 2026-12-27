import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {PlayerState,MatchState} from '../shared/constants.js';
it('fuse summons a visible ghost and never kills a survivor by countdown',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2797,'127.0.0.1');
 const wait=async(fn:()=>boolean,ms=20000)=>{
   const end=Date.now()+ms;
   while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,60));}
 };
 const a=await new Client('ws://127.0.0.1:2797').create(ROOM_PRIVATE,{name:'A',difficulty:'story',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2797').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b]){c.onMessage('*',()=>{});c.send('ready',{ready:true});}
  await wait(()=>a.state.players.size===2&&[...a.state.players.values()].every(p=>p.ready));
  const preRoom=matchMaker.getLocalRoomById(a.roomId) as any;
  preRoom.ghostConfigReq.ghost='headmaster';preRoom.ghostConfigReq.personality='aggressive';
  a.send('start');
  await wait(()=>b.state.matchState===MatchState.PLAYING);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const brain=room.ghostCtl.brain, victim=room.state.players.get(a.sessionId);
  const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
  victim.x=25;victim.z=1.5;
  const item=room.state.items.get('fuse_0');
  item.x=25;item.z=1.5;item.level='ground';item.y=0;
  brain.spawn(17,1.5);brain.dormantTimer=1000;
  let warned=false;let summoned=false;
  b.onMessage('event',(e:any)=>{if(e.event==='reckoning')summoned=true;if(e.event==='chaseStart')warned=true});
  a.send('interact',{action:'pickup',targetId:'fuse_0'});
  await wait(()=>victim.inventory.includes('fuse_0'),4000);
  a.send('hold',{action:'fuse',targetId:'generator',holding:true});
  await wait(()=>summoned&&room.prog.fusesInstalled===1,4500);
  await wait(()=>a.state.ghost.visible&&b.state.ghost.visible,3000);
  // Stop movement for eight seconds to isolate the former timer bug.
  room.ghostCtl.aiActive=false;
  await sleep(8100);
  expect(victim.state).toBe(PlayerState.ALIVE);
  room.ghostCtl.aiActive=true;
  await wait(()=>victim.state!==PlayerState.ALIVE,22000);
  expect(warned).toBe(true);
  expect(victim.state).toBe(PlayerState.INJURED);
  expect(Math.hypot(brain.x-victim.x,brain.z-victim.z)).toBeLessThan(2.5);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false);}
},65000);
