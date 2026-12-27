import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {PlayerState,MatchState} from '../shared/constants.js';
it('dawn squad shares host choice and survives to sunrise',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2898,'127.0.0.1');
 const wait=async(fn:()=>boolean,ms=20000)=>{
   const end=Date.now()+ms;
   while(!fn()){if(Date.now()>end)throw Error('State timed out');await new Promise(r=>setTimeout(r,60));}
 };
 const a=await new Client('ws://127.0.0.1:2898').create(ROOM_PRIVATE,{name:'A',difficulty:'story',maxPlayers:2});
 const b=await new Client('ws://127.0.0.1:2898').joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b])c.onMessage('*',()=>{});
  b.send('settings',{dawn:true});b.send('ready',{ready:true});
  await wait(()=>a.state.players.get(b.sessionId)?.ready);
  expect(a.state.escape.dawn).toBe(false);
  a.send('settings',{dawn:true});
  await wait(()=>b.state.escape.dawn&&!b.state.players.get(b.sessionId)?.ready);
  for(const c of [a,b])c.send('ready',{ready:true});
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');
  await wait(()=>b.state.matchState===MatchState.PLAYING);
  const r=matchMaker.getLocalRoomById(a.roomId) as any;
  expect(b.state.matchDuration).toBe(1500);
  expect(r.state.items.has('fuse_0')).toBe(false);
  const p=r.state.players.get(a.sessionId);
  const [key,h]=r.state.hideSpots.entries().next().value;
  p.hidingSpotId=key;h.occupant=a.sessionId;r.shelter.set(a.sessionId,34.95);
  await wait(()=>!p.hidingSpotId,2000);
  expect(h.occupant).toBe('');
  expect(p.state).toBe(PlayerState.ALIVE);
  r.state.matchTime=1000;
  await wait(()=>r.ghostCtl.brain.nightPressure>.65);
  expect(r.state.powerOn).toBe(false);
  expect(r.state.matchState).toBe(MatchState.PLAYING);
  r.state.matchTime=1499.8;
  await wait(()=>b.state.matchState===MatchState.FINISHED);
  expect(b.state.winner).toBe('survivors');
  expect(b.state.escapedCount).toBe(0);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false);}
},40000);
import {dawnClock} from '../shared/dawn.js';
import {wallSurfaces} from '../client/src/world/WallSurface.js';
import {WALL_AABBS} from '../shared/map.js';
it('maps the 25 minute clock',()=>{
 expect([0,250,750,1499,1500].map(dawnClock)).toEqual(['12:00 AM','1:00 AM','3:00 AM','5:59 AM','6:00 AM']);
});
it('retains the wall footprint with no double surfaces',()=>{
 const walls=wallSurfaces(WALL_AABBS);
 const cuts=(axis:'X'|'Z')=>[...new Set(WALL_AABBS.flatMap(w=>[w['min'+axis as keyof typeof w],w['max'+axis as keyof typeof w]]))].sort((a,b)=>a-b).flatMap((v,i,a)=>i&&v-a[i-1]>.0001?[(v+a[i-1])/2]:[]);
 for(const x of cuts('X'))for(const z of cuts('Z')){
  const covers=(w:typeof walls[number])=>x>w.minX&&x<w.maxX&&z>w.minZ&&z<w.maxZ;
  expect(walls.filter(covers).length).toBe(+WALL_AABBS.some(covers));
 }
});
import {DRAWERS,drawerStandPoint} from '../shared/drawers.js';
import {hasLineOfSight} from '../shared/physics.js';
it('ground drawer handles and their approach stay on the same side of walls',()=>{
 for(const d of DRAWERS.filter(d=>d.level==='ground')){
  const a=drawerStandPoint(d);
  expect(hasLineOfSight(a.x,a.z,d.x,d.z,WALL_AABBS,.1),d.id).toBe(true);
 }
});
