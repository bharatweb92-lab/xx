import {expect,it} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {MatchState} from '../shared/constants.js';
import {routes} from '../shared/extraction.js';
import {LEVEL_BY_ID,type LevelId} from '../shared/levels.js';

it('keeps helicopter extraction authoritative and separate from the gate',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2988,'127.0.0.1');
 const wait=async(fn:()=>boolean)=>{
  const end=Date.now()+12000;
  while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,35))}
 };
 const a=await new Client('ws://127.0.0.1:2988').create(ROOM_PRIVATE,{name:'A',difficulty:'story',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2988').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b])c.onMessage('*',()=>{});
  // Only the host may choose the extraction mode.
  b.send('settings',{escapeMode:'door'});
  a.send('settings',{escapeMode:'helicopter'});
  await wait(()=>a.state.escape.mode==='helicopter'&&b.state.escape.mode==='helicopter');
  for(const c of [a,b])c.send('ready',{ready:true});
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');
  await wait(()=>b.state.matchState===MatchState.PLAYING);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const seed=room.state.seed;
  const read=()=>JSON.parse(b.state.escape.service);
  expect(room.paths.gate).toEqual([]);
  expect(room.paths.air.length).toBeGreaterThan(routes(seed,2).air.length);
  expect(read().mode).toBe('helicopter');
  room.state.powerOn=true;
  room.prog.mainPowerRestored=true;
  // A gate message is rejected even if its index and seed look valid.
  a.send('extract',{seed,path:'gate',index:0,code:''});
  await new Promise(r=>setTimeout(r,150));
  expect(read().gate).toBe(0);
  // The active helicopter branch remains usable by a nearby survivor.
  const q=room.paths.air[0];
  Object.assign(room.state.players.get(a.sessionId),{x:q.x,z:q.z+1,level:q.level,y:LEVEL_BY_ID[q.level as LevelId].y});
  a.send('extract',{seed,path:'air',index:0,code:q.code});
  await wait(()=>read().air===1);
 }finally{
  await Promise.all([a.leave(),b.leave()]);
  await server.gracefullyShutdown(false);
 }
},40000);

it('runs the longer standalone gate chain without exposing air tasks',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2989,'127.0.0.1');
 const wait=async(fn:()=>boolean)=>{
  const end=Date.now()+12000;
  while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,35))}
 };
 const a=await new Client('ws://127.0.0.1:2989').create(ROOM_PRIVATE,{name:'A',difficulty:'story',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2989').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b])c.onMessage('*',()=>{});
  a.send('settings',{escapeMode:'door'});
  await wait(()=>a.state.escape.mode==='door');
  for(const c of [a,b])c.send('ready',{ready:true});
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');
  await wait(()=>b.state.matchState===MatchState.PLAYING);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const seed=room.state.seed;
  const read=()=>JSON.parse(b.state.escape.service);
  expect(room.paths.air).toEqual([]);
  expect(room.paths.gate.length).toBeGreaterThan(routes(seed,2,'combined').gate.length);
  room.state.powerOn=true;
  room.prog.mainPowerRestored=true;
  for(const [index,q] of room.paths.gate.entries()){
   const c=index%2?b:a;
   Object.assign(room.state.players.get(c.sessionId),{x:q.x,z:q.z,level:q.level,y:LEVEL_BY_ID[q.level as LevelId].y});
   c.send('extract',{seed,path:'gate',index,code:q.code});
   await wait(()=>read().gate===index+1);
  }
  a.send('extract',{seed,path:'air',index:0,code:''});
  await new Promise(r=>setTimeout(r,150));
  expect(read().air).toBe(0);
 }finally{
  await Promise.all([a.leave(),b.leave()]);
  await server.gracefullyShutdown(false);
 }
},40000);
