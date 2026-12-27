import {it,expect} from 'vitest';import {GhostState} from '../shared/constants.js';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {MatchState,ItemType} from '../shared/constants.js';
it('shared snares and sound investigation',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2989,'127.0.0.1');
 const wait=async(fn:()=>boolean)=>{
  const end=Date.now()+12000;while(!fn()){if(Date.now()>end)throw Error('Timed out '+fn);await new Promise(r=>setTimeout(r,35))}
 };
 const client=()=>new Client('ws://127.0.0.1:2989');
 const a=await client().create(ROOM_PRIVATE,{name:'A',difficulty:'story',maxPlayers:2});
 const b=await client().joinById(a.roomId,{name:'B'});
 try{
  for(const c of [a,b]){c.onMessage('*',()=>{});c.send('ready',{ready:true})}
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');await wait(()=>b.state.matchState===MatchState.PLAYING);
  const r=matchMaker.getLocalRoomById(a.roomId) as any;
  const p=r.state.players.get(a.sessionId),q=r.state.players.get(b.sessionId);
  const sounds:string[][]=[[],[]];
  [a,b].forEach((c,i)=>c.onMessage('event',(v:any)=>{if(v.event==='impactSound')sounds[i].push(v.kind)}));
  r.updateGhost=()=>{};
  Object.assign(p,{x:0,z:18,y:0,level:'ground'});
  Object.assign(q,{x:1,z:19,y:0,level:'ground'});
  r.state.matchTime=46;
  Object.assign(r.state.ghost,{x:0,z:12,y:0,visible:true,level:'ground',state:GhostState.PATROL});
  r.nextSnare=0;r.updateSnares();
  expect(r.snares.length).toBe(1);
  await wait(()=>[a,b].every(c=>c.state.escape.snares===JSON.stringify(r.snares)));
  p.z=12;r.updateSnares();expect(r.snares.length).toBe(1);
  r.state.matchTime+=3;p.crouching=true;r.updateSnares();expect(r.snares.length).toBe(1);
  p.crouching=false;r.updateSnares();expect(r.snares.length).toBe(0);
  expect(p.snaredUntil).toBe(r.state.matchTime+3);
  const brain=r.ghostCtl.brain;
  brain.spawn(0,10,'ground');brain.transition(GhostState.PATROL,'test');
  r.nextImpact=0;p.z=18;
  const item=r.state.items.get('crowbar_0');
  item.holderId=a.sessionId;p.inventory.push('crowbar_0');
  r.handleInteract(a.sessionId,'drop','crowbar_0');
  expect(item.type).toBe(ItemType.CROWBAR);
  expect(brain.state).toBe(GhostState.INVESTIGATE);
  expect(brain.lastKnownZ).toBe(item.z);
  const view=r.ghostWorld();view.players=[];view.noises=[];
  for(let i=0;i<45;i++){view.time+=.05;brain.update(.05,view)}
  expect(brain.z).toBeGreaterThan(10.6);
  brain.transition(GhostState.CHASE,'test');
  expect(brain.followImpact(0,14,'ground')).toBe(false);
  await wait(()=>sounds.every(v=>v.length>=2));
  expect(sounds).toEqual([['snap','clank'],['snap','clank']]);
  await wait(()=>[a,b].every(c=>c.state.escape.snares==='[]'&&c.state.players.get(a.sessionId).snaredUntil>0));
  q.z=p.z+4;r.handleInteract(b.sessionId,'free',a.sessionId);expect(p.snaredUntil).toBeGreaterThan(0);
  q.x=p.x;q.z=p.z+1;
  b.send('interact',{action:'free',targetId:a.sessionId});
  await wait(()=>[a,b].every(c=>c.state.players.get(a.sessionId).snaredUntil===0));
  expect(r.trapSlow.has(a.sessionId)).toBe(false);
 }finally{await Promise.all([a.leave(),b.leave()]);await server.gracefullyShutdown(false)}
},40000);

import * as T from 'three';
import {TeamLights,stopAtWall} from '../client/src/entities/TeamLights.js';
it('team light follows pitch, stops at walls and clears when hidden or disconnected',()=>{
 const s=new T.Scene(),team=new TeamLights(s,2);
 const pos=new T.Vector3(0,1.6,18),root=new T.Object3D();
 root.position.set(1,0,15);
 const p={connected:true,flashlightOn:true,level:'ground',state:0,pitch:-.2,hidingSpotId:''};
 const state={players:new Map([['friend',p]]),doors:new Map()};
 const models=new Map([['friend',{root}]]);
 const update=()=>team.update(state as any,pos,models,'me','ground',.5);
 const light=s.getObjectByName('Teammate beam') as T.SpotLight;
 update();expect(light.intensity).toBeGreaterThan(0);
 expect(light.target.position.y).toBeLessThan(light.position.y);
 p.pitch=.4;update();expect(light.target.position.y).toBeGreaterThan(light.position.y);
 p.level='first';update();expect(light.intensity).toBe(0);
 p.level='ground';p.hidingSpotId='locker';update();expect(light.intensity).toBe(0);
 p.hidingSpotId='';p.connected=false;update();expect(light.intensity).toBe(0);
 expect(stopAtWall(pos,new T.Vector3(0,0,-1),30,[{minX:-1,maxX:1,minZ:9,maxZ:10}])).toBeCloseTo(9.15);
 team.dispose();expect(s.children.length).toBe(0);
});
