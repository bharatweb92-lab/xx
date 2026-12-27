import {it,expect} from 'vitest';
import {matchMaker} from 'colyseus';
import {Client} from '@colyseus/sdk';
import {buildServer} from '../server/src/app.js';
import {ROOM_PRIVATE} from '../shared/types.js';
import {MatchState} from '../shared/constants.js';
import {route} from '../shared/campusRoute.js';
import {itinerary,range,walk,drive,journey} from '../shared/campus.js';
it('all randomized stops reachable through actual colliders',()=>{
 const done=new Set<string>();
 for(let seed=0;seed<256;seed++){
  let last={x:0,z:6};
  for(const s of itinerary(seed)){
   const key=[last.x,last.z,s.x,s.z].join(',');
   if(!done.has(key)){
    done.add(key);
    const path=route(last,s);let p=last;
    for(const a of path)for(let i=0;i<5;i++)p=walk(p.x,p.z,(a.x-p.x)/(5-i),(a.z-p.z)/(5-i));
    expect(range(p,s),key).toBeLessThan(.25);
   }
   last=s;
  }
 }
 console.log('Distinct campus routes',done.size);
},30000);
it('driver steering and obstacle penalties lead to a finite exit',()=>{
 const j=journey();
 for(let k=0;k<600;k++)drive(j,24,.05);
 expect(j.blocked).toBe(true);
 let lastBlock=-1;let t=30;while(!drive(j,24,.05)&&t<300){
  if(j.blocked&&lastBlock!==j.hazard){lastBlock=j.hazard;j.steer=j.steer===1?-1:1;}
  t+=.05;
 }
 expect(j.distance).toBeGreaterThanOrEqual(145);expect(t).toBeGreaterThan(145);expect(t).toBeLessThan(285);
});
it('shared school bus objectives for two, three and four clients',async()=>{
 const server=buildServer().gameServer;
 await server.listen(2918,'127.0.0.1');
 const wait=async(fn:()=>boolean,ms=12000)=>{
  const end=Date.now()+ms;
  while(!fn()){if(Date.now()>end)throw Error('Timed out '+fn);await new Promise(r=>setTimeout(r,32))}
 };
 try{
 for(const size of [2,3,4]){
 const connect=()=>new Client('ws://127.0.0.1:2918');
 const a=await connect().create(ROOM_PRIVATE,{name:'Driver',difficulty:'story',maxPlayers:size}),team=[a];
 for(let i=1;i<size;i++)team.push(await connect().joinById(a.roomId,{name:'Seat'+i}));
 try{
  for(const c of team)c.onMessage('*',()=>{});
  a.send('settings',{coach:true,dawn:false});
  await wait(()=>team.every(c=>c.state.escape.coach));
  for(const c of team)c.send('ready',{ready:true});
  await wait(()=>[...a.state.players.values()].every(p=>p.ready));
  a.send('start');await wait(()=>a.state.matchState===MatchState.PLAYING);
  expect(a.state.items.size).toBe(0);expect(a.state.drawers.size).toBe(0);expect(a.state.fusesRequired).toBe(0);expect(a.state.players.get(a.sessionId)?.z).toBe(6);
  const room=matchMaker.getLocalRoomById(a.roomId) as any,run=room.coach;
  const send=(i:number,extra={})=>team[i].send('journey',{step:run.j.step,...extra});
  send(0);await new Promise(r=>setTimeout(r,180));expect(run.j.step).toBe(0);
  for(const [i,stop] of run.plan.entries()){
   await wait(()=>team.every(c=>JSON.parse(c.state.escape.route).step===i));
   for(const c of team){
    const snap=JSON.parse(c.state.escape.route);
    expect(snap.stop).toEqual(stop);
    expect(snap.seed).toBe(room.state.seed);
    expect(snap.cargo).toBe(run.plan[i-1]?.cargo??'');
    expect(snap.carrier).toBe(snap.cargo?team[(i-1)%size].sessionId:'');
    expect(snap.fitted).toBe(i<3?0:i<5?1:2);
    if(i===2||i===4)expect(snap.cargo).toBe('Tyre');
   }
   for(const p of room.state.players.values()){p.x=stop.x;p.z=stop.z}
   if(stop.stage===9)break;
   if(i===2){send(1,{code:'wrong'});await new Promise(r=>setTimeout(r,180));expect(run.j.step).toBe(2)}
   await new Promise(r=>setTimeout(r,172));
   send(i%size,{code:stop.code});await wait(()=>run.j.step===i+1);
  }
  await new Promise(r=>setTimeout(r,210));
  for(const [i] of team.entries()){send(i);await wait(()=>run.j.seats.length===i+1)}
  await wait(()=>!!run.j.driver);
  await new Promise(r=>setTimeout(r,190));
  send(0,{lane:1});send(1,{boost:true});await wait(()=>run.j.steer===1&&run.j.boost>0);
  if(size===4){await a.leave();await wait(()=>run.j.driver===team[1].sessionId)}
  run.j.distance=144.94;run.j.hazard=18;
  await wait(()=>team[1].state.matchState===MatchState.FINISHED);
  expect(team[1].state.winner).toBe('survivors');
  expect(team[1].state.escapedCount).toBe(size===4?3:size);
 }finally{await Promise.all(team.filter(c=>c.connection.isOpen).map(c=>c.leave()))}
 }
 }finally{await server.gracefullyShutdown(false)}
},80000);
