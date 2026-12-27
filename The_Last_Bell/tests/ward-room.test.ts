import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {GhostState,MatchState} from '../shared/constants.js';
it('both players see a hit, a safe interval and the return without another dormant period',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2946,'127.0.0.1');
 const wait=async(fn:()=>boolean)=>{
  const end=Date.now()+15000;
  while(!fn()){if(Date.now()>end)throw Error('timeout '+fn);await new Promise(r=>setTimeout(r,30))}
 };
 const client=()=>new Client('ws://127.0.0.1:2946');
 const a=await client().create(ROOM_PRIVATE,{name:'Alice',difficulty:'story',maxPlayers:2});
 const b=await client().joinById(a.roomId,{name:'Ben'});
 try{
  for(const c of [a,b]){c.onMessage('*',()=>{});c.send('ready',{ready:true})}
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');await wait(()=>b.state.matchState===MatchState.PLAYING);
  const room=matchMaker.getLocalRoomById(a.roomId) as any;
  const w=room.ward;
  expect(room.state.fusesRequired).toBe(3);
  for(const [i,d] of w.data.drops.entries()){
   const p=room.state.players.get(a.sessionId);
   p.x=d.x;p.z=d.z;
   a.send('ward',{action:'take',index:i});
   await wait(()=>!!(w.data.taken&(1<<i)));
  }
  b.send('ward',{action:'build'});await wait(()=>w.data.built);
  const p=room.state.players.get(b.sessionId);
  p.x=0;p.z=19;p.yaw=0;p.pitch=0;
  room.ghostCtl.spawn(0,15);room.ghostCtl.brain.transition(GhostState.PATROL,'test');
  await wait(()=>room.state.ghost.visible);
  b.send('ward',{action:'fire'});
  await wait(()=>[a,b].every(c=>JSON.parse(c.state.escape.ward).until>0&&!c.state.ghost.visible));
  expect(w.data.ammo).toBe(2);
  room.state.matchTime=w.data.until-.25;
  await wait(()=>[a,b].every(c=>!JSON.parse(c.state.escape.ward).until));
  expect(room.ghostCtl.brain.state).not.toBe(GhostState.DORMANT);
  expect(Math.hypot(p.x-room.state.ghost.x,p.z-room.state.ghost.z)).toBeGreaterThan(10);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false)}
},45000);
