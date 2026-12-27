import {it,expect} from 'vitest';
import {routes,pad} from '../shared/extraction.js';
import {LEVEL_BY_ID,type LevelId} from '../shared/levels.js';
import {buildColliders3,moveBody3} from '../shared/physics3.js';
import {ALL_DOORS} from '../shared/doors.js';
import {generateMatchSetup} from '../server/src/systems/MatchSetup.js';
import {SPAWN_POINTS} from '../shared/spawns.js';
import {supplies} from '../shared/service.js';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {MatchState,ItemType} from '../shared/constants.js';
import {ItemModels} from '../client/src/entities/ItemModels.js';
import {Scene,Box3} from 'three';
const levels:LevelId[]=['ground','first','basement','roof'];
it('renders grounded, stationary pickups on shelves and after drops',()=>{
 const scene=new Scene(),models=new ItemModels(scene);
 for(const type of [ItemType.FUSE,ItemType.CROWBAR,ItemType.BATTERY,ItemType.MEDKIT,ItemType.GATE_KEY]){
  for(const y of [.82,0]){
   models.sync(new Map([['one',{type,active:true,x:1,y,z:2,level:'ground',holderId:''}]]) as any);
   const obj=scene.children[0];
   scene.updateMatrixWorld(true); // Apply parent transforms as the renderer does.
   expect(new Box3().setFromObject(obj.children[0],true).min.y).toBeCloseTo(y,4);
  }
  models.disposeAll();
 }
});
it('connects school stations and pickup points with door leaves open and the exit shut',()=>{
 const cols=buildColliders3(levels,Object.fromEntries(ALL_DOORS.map(d=>[d.id,!d.isGate])));
 const queue=[{x:0,z:19,y:0,level:'ground' as LevelId}],seen=new Set<string>();
 for(const p of queue){
  for(const [dx,dz] of [[.5,0],[-.5,0],[0,.5],[0,-.5]]){
   const q=moveBody3(p,dx,dz,cols,levels);
   const key=[q.x,q.z,q.y].map(t=>Math.round(t*2)).join();
   if(!seen.has(key)){seen.add(key);queue.push(q)}
  }
 }
 const goals=new Map<string,{x:number;z:number;level:string}>();
 for(const p of SPAWN_POINTS)if(p.level!=='outdoor')goals.set(p.id,p);
 for(const q of [...supplies,{...pad,room:'pad'}])goals.set(q.room+q.x,{...q,level:q.room==='pad'?'roof':'ground'});
 for(let seed=0;seed<256;seed++){
  const r=routes(seed,4);
  for(const q of [...r.air,...r.gate])goals.set(q.label+q.x,q);
  const m=generateMatchSetup(seed,2,{mode:'full',levels});
  expect(m.items.filter(i=>i.type===ItemType.FUSE)).toHaveLength(3);
  expect(m.items.some(i=>i.level==='outdoor'||i.room==='b_tunnel'||i.type===ItemType.FUSE&&i.room==='f_computer_lab')).toBe(false);
 }
 for(const [id,g] of goals)expect(queue.some(p=>p.level===g.level&&Math.hypot(g.x-p.x,g.z-p.z)<1.65),id).toBe(true);
},45000);
it('synchronizes air and gate progress and rejects remote, premature, stale and wrong answers',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2987,'127.0.0.1');
 const wait=async(fn:()=>boolean)=>{
  const end=Date.now()+12000;while(!fn()){if(Date.now()>end)throw Error('Timed out '+fn);await new Promise(r=>setTimeout(r,35))}
 };
 const client=()=>new Client('ws://127.0.0.1:2987');
 const a=await client().create(ROOM_PRIVATE,{name:'A',difficulty:'story',maxPlayers:2});
 const b=await client().joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b])c.onMessage('*',()=>{});
  // This legacy integration test intentionally covers the old combined route
  // layout. New rooms default to the separate Door Escape mode.
  a.send('settings',{escapeMode:'combined'});
  await wait(()=>a.state.escape.mode==='combined');
  for(const c of [a,b])c.send('ready',{ready:true});
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');await wait(()=>b.state.matchState===MatchState.PLAYING);
  const r=matchMaker.getLocalRoomById(a.roomId) as any;
  expect(r.state.activeLevels).toBe('ground,first,basement,roof');
  expect(r.state.doors.get('f_computer_door').locked).toBe(true);
  const seed=r.state.seed,plan=routes(seed,2);
  const read=()=>JSON.parse(b.state.escape.service);
  const step=(path:string,index:number,code='')=>({seed,path,index,code});
  const at=(id:string,q:{x:number;z:number;level:LevelId})=>Object.assign(r.state.players.get(id),{x:q.x,z:q.z+1,level:q.level,y:LEVEL_BY_ID[q.level].y});
  const pause=()=>new Promise(resolve=>setTimeout(resolve,120));
  at(a.sessionId,plan.air[0]);a.send('extract',step('air',0));await pause();expect(read().air).toBe(0);
  r.prog.mainPowerRestored=r.state.powerOn=true;
  b.send('extract',step('air',0));await pause();expect(read().air).toBe(0);
  for(const path of ['gate','air'] as const){
   for(const [index,q] of plan[path].entries()){
    const c=index%2?a:b;
    at(c.sessionId,q);
    c.send('extract',step(path,index,'bad'));await pause();expect(read()[path]).toBe(index);
    c.send('extract',step(path,index,q.code));c.send('extract',step(path,index,q.code));
    await wait(()=>read()[path]===index+1);
   }
  }
  expect(read().eta-r.state.matchTime).toBeGreaterThan(178);
  for(const c of [a,b])at(c.sessionId,{...pad,level:'roof'});
  const board=step('air',plan.air.length);
  a.send('extract',board);await pause();expect(r.state.escapedCount).toBe(0);
  r.state.matchTime=read().eta+1;
  const bar=r.state.items.get('crowbar_0');
  bar.holderId=a.sessionId;r.state.players.get(a.sessionId).inventory.push('crowbar_0');
  r.prog.crowbarFound=true;
  a.send('extract',board);
  await wait(()=>b.state.escapedCount===1);
  const dropped=b.state.items.get('crowbar_0');
  expect(dropped.active).toBe(true);
  expect(dropped.holderId).toBe('');
  expect(dropped.level).toBe('roof');
  expect(Math.hypot(dropped.x-pad.x,dropped.z-pad.z)).toBeGreaterThan(3);
  at(b.sessionId,{x:dropped.x,z:dropped.z,level:'roof'});
  b.send('interact',{action:'pickup',targetId:'crowbar_0'});
  await wait(()=>b.state.items.get('crowbar_0')?.holderId===b.sessionId);
  at(b.sessionId,{...pad,level:'roof'});b.send('extract',board);
  await wait(()=>b.state.matchState===MatchState.FINISHED);
  expect(b.state.escapedCount).toBe(2);expect(b.state.winner).toBe('survivors');
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false)}
},40000);
