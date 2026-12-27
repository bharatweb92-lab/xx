import {it,expect} from 'vitest';
import {GhostBase} from '../server/src/ghosts/GhostBase.js';
import {GhostState as G,DIFFICULTIES} from '../shared/constants.js';
import {makeNoise} from '../shared/noise.js';
import {pressure} from '../client/src/audio/Pursuit.js';
import type {GhostWorldV4} from '../server/src/ghosts/GhostEvents.js';

function setup(){
 const b=new GhostBase({seed:33,ghost:'headmaster',personality:'patient',difficulty:'normal',levels:['ground'],dormantTime:.1});
 const v:GhostWorldV4={players:[],doors:new Map(),noises:[],difficulty:DIFFICULTIES.normal,time:2,dt:.05,powerOn:true,generatorRunning:false,blackoutZones:new Set(),progress:0,pressure:0,rooms:[],waypoints:[]};
 b.spawn(0,18);b.transition(G.PATROL,'test');
 const step=()=>{v.time+=.05;b.update(.05,v);v.noises=[]};
 return {b,v,step};
}
it.each([true,false])('prioritizes a bell over a footstep regardless of arrival order, then walks to it %s',reverse=>{
 const {b,v,step}=setup();
 const bell=makeNoise('schoolBell',{x:0,y:0,z:12,level:'ground'},'a',2);
 const foot=makeNoise('walk',{x:1,y:0,z:18,level:'ground'},'b',2);
 v.noises=reverse?[foot,bell]:[bell,foot];
 step();expect(b.state).toBe(G.LISTEN);expect(b.lastHeard()!.z).toBeLessThan(13);
 expect(b.z).toBe(18);expect(b.speed).toBe(0);
 for(let i=0;i<55;i++)step();
 expect(b.z).toBeLessThan(17);
});
it('ignores quiet crouching and its own door slam',()=>{
 const {b,v,step}=setup();
 v.noises=[makeNoise('doorSlam',b,''),makeNoise('crouchStep',b,'quiet')];step();
 expect(b.state).toBe(G.PATROL);expect(b.lastHeard()).toBeNull();
});
it('an objective across the map cannot reposition the ghost',()=>{
 const {b,v,step}=setup();
 v.waypoints=[{x:21,z:1,level:'ground',y:0,room:'electrical'}];
 b.hearObjective(27,1.5);step();
 expect(b.state).toBe(G.INVESTIGATE);expect(b.x).toBe(0);expect(b.z).toBe(18);
});
it('investigation displacement never exceeds one authoritative step',()=>{
 const {b,step}=setup();b.yaw=Math.PI;
 expect(b.followImpact(0,11,'ground')).toBe(true);
 let moved=0;
 for(let i=0;i<40;i++){
  const {x,z}=b;step();const d=Math.hypot(b.x-x,b.z-z);
  expect(d).toBeLessThanOrEqual(b.speed*.05+.001);moved+=d;
 }
 expect(moved).toBeGreaterThan(1);
});
it('music builds from hearing to search to chase and respects quiet mode',()=>{
 const cues=[G.LISTEN,G.INVESTIGATE,G.SEARCH,G.CHASE].map(s=>pressure(s,true,true,5,false));
 expect(cues[0]).toBeGreaterThan(0);
 expect(cues).toEqual([...cues].sort((a,b)=>a-b));
 expect(pressure(G.SEARCH,true,true,5,true)).toBe(0);
});
