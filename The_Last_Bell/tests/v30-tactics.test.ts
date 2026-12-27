import {describe,it,expect} from 'vitest';
import {BURST_SECONDS,burstPace,interceptPoint,VENT_ENDS,ventExit,nearVent,canBrace} from '../shared/pursuit.js';
import {getDoor} from '../shared/doors.js';
import {isBlocked,WALL_AABBS} from '../shared/map.js';
import {hasLineOfSight} from '../shared/physics.js';
import {resolveSurface} from '../shared/physics3.js';
import {HAUNT_CUES,HauntDeck} from '../shared/haunt.js';
describe('V3.0 tactics and physical shortcuts',()=>{
 it('has 30 distinct seeded non-repeating event recipes and quiet periods',()=>{
  expect(new Set(HAUNT_CUES.map(c=>c.id)).size).toBe(30);
  const a=new HauntDeck(),b=new HauntDeck();a.reset(101);b.reset(101);
  expect(a.pick(1,0,1,true)).toBeNull();
  const seq:number[]=[];
  for(let t=50;t<3050;t+=100){
   expect(a.pick(t,0,1,false)).toBeNull();
   const n=a.pick(t,0,1,true);expect(n).toBe(b.pick(t,0,1,true));if(n!==null)seq.push(n);
   expect(a.pick(t+1,0,1,true)).toBeNull();
  }
  expect(new Set(seq).size).toBe(30);
 });
 it('predicts only from observed heading, same floor and valid visible waypoints',()=>{
  const t={x:0,z:0,level:'ground'},g={x:0,z:5};
  const points=[{x:4,z:0,level:'first'},{x:-4,z:0,level:'ground'},{x:5,z:1,level:'ground'},{x:4,z:0,level:'ground'}];
  expect(interceptPoint(t,5,0,g,points,(x,z)=>z===1)).toEqual(points[2]);
  expect(interceptPoint(t,0,0,g,points,()=>true)).toBeNull();
  expect(interceptPoint(t,5,0,g,points,()=>false)).toBeNull();
  expect(burstPace(1,BURST_SECONDS,'hunt','normal')).toBeGreaterThan(1);
  expect(burstPace(4,BURST_SECONDS,'hunt','normal')).toBe(1);
  expect(burstPace(1,BURST_SECONDS,'patrol','normal')).toBe(1);
 });
 it('each vent endpoint is on walkable ground, on opposite sides of real walls and never exterior',()=>{
  for(const v of VENT_ENDS){
   expect(isBlocked(v.x,v.z,.4),v.id).toBe(false);
   expect(resolveSurface(v.x,v.z,0,['ground'])?.level).toBe('ground');
   const e=ventExit(v);
   expect(hasLineOfSight(v.x,v.z,e.x,e.z,WALL_AABBS),v.id).toBe(false);
   expect(nearVent({...v,level:'first'},v)).toBe(false);
   expect(nearVent({...v,level:'ground'},v)).toBe(true);
  }
  expect(canBrace(getDoor('main_gate')!)).toBe(false);
  expect(canBrace(getDoor('classroom1')!)).toBe(true);
 });
});
