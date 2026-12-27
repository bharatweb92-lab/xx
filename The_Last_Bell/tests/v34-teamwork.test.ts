import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {PlayerState as PS,MatchState,ItemType} from '../shared/constants.js';
import {nightProfile} from '../shared/night.js';
import {generateMatchSetup} from '../server/src/systems/MatchSetup.js';
import {effectivePixelRatio} from '../shared/resolution.js';
it('seeded replayability keeps essential items and varies ghost, doors and night profile',()=>{
 const samples=Array.from({length:100},(_,i)=>generateMatchSetup(i*911+4,2));
 expect(new Set(samples.map(s=>s.ghostSpawn.id)).size).toBeGreaterThan(2);
 expect(new Set(samples.map(s=>s.openDoors.join(','))).size).toBeGreaterThan(3);
 expect(new Set(samples.map(s=>nightProfile(s.seed).id)).size).toBe(4);
 for(const s of samples)expect(s.items.filter(i=>i.type===ItemType.FUSE)).toHaveLength(3);
 expect(generateMatchSetup(99,2)).toEqual(generateMatchSetup(99,2));
});
it('adaptive resolution reduces pixel count even when the device cap binds',()=>{
 const full=effectivePixelRatio(2,.8,800000,2400,1080,1);
 const reduced=effectivePixelRatio(2,.8,800000,2400,1080,.7);
 expect(reduced/full).toBeCloseTo(.7);
 expect(reduced*reduced*2400*1080).toBeLessThan(400000);
});
it('real clients share items and supplies, reject invalid assists, and safely revive',async()=>{
 const server=buildServer().gameServer;await server.listen(2794,'127.0.0.1');
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 const wait=async(fn:()=>boolean,ms=7000)=>{const end=Date.now()+ms;while(!fn()){if(Date.now()>end)throw Error('State timed out');await sleep(60);}};
 const a=await new Client('ws://127.0.0.1:2794').create(ROOM_PRIVATE,{name:'A',difficulty:'normal',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2794').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b]){c.onMessage('*',()=>{});c.send('ready',{ready:true});}
  await wait(()=>a.state.players.size===2&&[...a.state.players.values()].every(p=>p.ready));
  a.send('start');await wait(()=>b.state.matchState===MatchState.PLAYING,20000);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const p=room.state.players.get(a.sessionId),q=room.state.players.get(b.sessionId);
  room.ghostCtl.brain.dormantTimer=1000;
  p.x=0;p.z=19;q.x=1;q.z=19;
  for(const [type,id] of [[ItemType.FUSE,'fuse_0'],[ItemType.MEDKIT,'medkit_0'],[ItemType.BATTERY,'battery_0']] as const){
   const item=room.state.items.get(id);expect(item.type).toBe(type);
   item.x=0;item.y=0;item.z=19;item.level='ground';
   a.send('interact',{action:'pickup',targetId:id});await wait(()=>p.inventory.includes(id));
  }
  const held=room.prog.fusesHeld;
  a.send('input',{mx:0,mz:0,yaw:0,pitch:0,sprint:false,crouch:true,flashlight:false});
  await wait(()=>p.crouching);
  const assist=(action:string,id:string)=>a.send('hold',{action,targetId:b.sessionId+'|'+id,holding:true});
  const synced=(id:string)=>[a,b].every(c=>c.state.items.get(id)?.holderId===b.sessionId);
  q.x=12;assist('giveItem','fuse_0');await sleep(1400);expect(p.inventory.includes('fuse_0')).toBe(true);
  q.x=1;assist('giveItem','fuse_0');await wait(()=>synced('fuse_0'));
  expect(room.prog.fusesHeld).toBe(held);expect(p.inventory.includes('fuse_0')).toBe(false);
  q.state=PS.INJURED;assist('assistHeal','medkit_0');await wait(()=>[a,b].every(c=>c.state.players.get(b.sessionId).state===PS.ALIVE&&c.state.items.get('medkit_0').active===false));
  q.battery=10;assist('assistCharge','battery_0');await wait(()=>[a,b].every(c=>c.state.players.get(b.sessionId).battery>=99&&c.state.items.get('battery_0').active===false));
  expect(p.assistCount).toBe(2);
  q.state=PS.DOWNED;q.downedTimer=40;q.x=12;
  a.send('hold',{action:'revive',targetId:b.sessionId,holding:true});await sleep(400);expect(q.reviveProgress).toBe(0);
  q.x=1;a.send('hold',{action:'revive',targetId:b.sessionId,holding:true});await wait(()=>[a,b].every(c=>c.state.players.get(b.sessionId).state===PS.ALIVE),9000);
  expect(p.rescues).toBe(1);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false);}
},45000);
