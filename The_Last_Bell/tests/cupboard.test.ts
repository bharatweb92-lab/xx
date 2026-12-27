import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {PlayerState,MatchState} from '../shared/constants.js';
it('unseen hiding is safe, witnessed hiding triggers approach, warning and synced elimination',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2787,'127.0.0.1');
 const wait=async(fn:()=>boolean,ms=20000)=>{
   const end=Date.now()+ms;
   while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,60));}
 };
 const a=await new Client('ws://127.0.0.1:2787').create(ROOM_PRIVATE,{name:'A',difficulty:'normal',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2787').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b]){c.onMessage('*',()=>{});c.send('ready',{ready:true});}
  await wait(()=>a.state.players.size===2&&[...a.state.players.values()].every(p=>p.ready));
  a.send('start');
  await wait(()=>b.state.matchState===MatchState.PLAYING);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const brain=room.ghostCtl.brain, victim=room.state.players.get(a.sessionId);
  const spot='hide_reception';
  const hide=()=>a.send('interact',{action:'hide',targetId:spot});
  const stage=(yaw:number)=>{
    victim.x=-29.5;victim.z=11;brain.spawn(-26,11);brain.yaw=yaw;
    brain.dormantTimer=0;brain.state=1;
  };
  let warned=false;
  a.onMessage('event',(ev:any)=>{if(ev.event==='cupboardWarning')warned=true;});
  stage(Math.PI/2);hide();
  await wait(()=>victim.hidingSpotId===spot,1800);
  expect(brain.witnesses.size).toBe(0);
  brain.x=-29.4;brain.yaw=-Math.PI/2;
  await new Promise(r=>setTimeout(r,2200));
  expect(victim.state).toBe(PlayerState.ALIVE);
  expect(warned).toBe(false);
  hide();await wait(()=>!victim.hidingSpotId,1800);
  stage(-Math.PI/2);hide();
  await wait(()=>victim.hidingSpotId===spot,1800);
  expect(brain.witnesses.size).toBe(1);
  const w=brain.witnesses.get(a.sessionId);
  w.feint=0; // exercise the optional feint deterministically
  await wait(()=>w.feint===1,5000);
  expect(warned).toBe(false);
  await wait(()=>warned,9000);
  expect(victim.state).toBe(PlayerState.ALIVE);
  await wait(()=>[a,b].every(c=>c.state.players.get(a.sessionId)?.state===PlayerState.ELIMINATED),5000);
  expect(room.state.hideSpots.get(spot).occupant).toBe('');
  expect(b.state.players.get(b.sessionId)?.state).toBe(PlayerState.ALIVE);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false);}
},65000);
