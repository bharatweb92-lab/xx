import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {PlayerState,MatchState} from '../shared/constants.js';
it('two clients reinforce, remove, break a barricade and traverse a validated passage',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2790,'127.0.0.1');
 const wait=async(fn:()=>boolean,ms=20000)=>{
   const end=Date.now()+ms;
   while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,60));}
 };
 const a=await new Client('ws://127.0.0.1:2790').create(ROOM_PRIVATE,{name:'A',difficulty:'normal',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2790').joinById(a.roomId,{name:'B'});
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
  const mate=room.state.players.get(b.sessionId);
  const ds=room.state.doors.get('classroom1');
  const input=(crouch:boolean,mz=0)=>a.send('input',{mx:0,mz,yaw:0,pitch:0,sprint:false,crouch,flashlight:false});
  const hold=(action:string,targetId:string,holding=true)=>a.send('hold',{action,targetId,holding});
  const both=(fn:(r:any)=>boolean)=>[a,b].every(fn);
  // Set up far from the door. A forged remote hold may not change it.
  brain.spawn(29,20);brain.dormantTimer=1000;
  victim.x=0;victim.z=19;input(true);await sleep(150);
  hold('brace','classroom1');await sleep(1900);expect(ds.brace).toBe(0);
  // Place the survivor on the corridor side and brace via the real hold handler.
  victim.x=-24;victim.z=-13.6;
  await sleep(150);hold('brace','classroom1');
  await wait(()=>both(c=>c.state.doors.get('classroom1').brace===1),4000);
  a.send('interact',{action:'door',targetId:'classroom1'});await sleep(250);
  expect(ds.open).toBe(false);
  hold('unbrace','classroom1');
  await wait(()=>both(c=>c.state.doors.get('classroom1').brace===0),3000);
  hold('brace','classroom1');
  await wait(()=>both(c=>c.state.doors.get('classroom1').brace===1),4000);
  // Isolate a genuine ghost route from the classroom to the corridor.
  victim.x=-24;victim.z=-10;mate.x=0;mate.z=19;
  room.noise.reset();brain.spawn(-24,-16.4);brain.dormantTimer=0;
  brain.state=2;brain.yaw=0;brain.goTo(-24,-13.5,'ground');
  brain.stateDeadline=room.state.matchTime+25;
  brain.lastKnownX=-24;brain.lastKnownZ=-13.5;brain.lastKnownLevel='ground';brain.hasLastKnown=true;
  let hit=false;
  a.onMessage('event',(ev:any)=>{if(ev.event==='braceSound'&&ev.action==='hit')hit=true;});
  await wait(()=>hit,6500);
  const begin=Date.now();
  expect(ds.open).toBe(false);
  await wait(()=>both(c=>c.state.doors.get('classroom1').brace===2&&c.state.doors.get('classroom1').open),8000);
  expect(Date.now()-begin).toBeGreaterThan(3000);
  brain.spawn(29,20);brain.dormantTimer=1000;
  // Crawl only from the designated entrance. The pair is server-owned.
  victim.x=-17.8;victim.z=-18.5;victim.state=PlayerState.ALIVE;
  input(false);await sleep(200);hold('vent','classrooms_w');await sleep(2900);
  expect(victim.x).toBeCloseTo(-17.8,1);
  input(true);await sleep(200);hold('vent','classrooms_w');
  await wait(()=>both(c=>c.state.players.get(a.sessionId).x>-15),4500);
  expect(victim.x).toBeCloseTo(-14.2,1);
  expect(victim.passageReadyAt).toBeGreaterThan(room.state.matchTime);
  hold('vent','classrooms_e');await sleep(2900);
  expect(victim.x).toBeCloseTo(-14.2,1);
  expect(room.state.gateOpen).toBe(false);
  // A seeded environmental slam may close a real interior door for both clients.
  victim.x=-24;victim.z=-12.5;mate.x=-25;mate.z=-12.4;
  ds.open=true;await sleep(160);
  const original=room.hauntDeck.pick;
  room.hauntDeck.pick=()=>5;
  room.tickHauntCues();room.hauntDeck.pick=original;
  await wait(()=>both(c=>!c.state.doors.get('classroom1').open),2500);
  // The same cue cannot close on a player standing in the doorway.
  ds.open=true;victim.x=-24;victim.z=-15;
  room.hauntDeck.pick=()=>5;room.tickHauntCues();room.hauntDeck.pick=original;
  expect(ds.open).toBe(true);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false);}
},65000);
