import {it,expect} from 'vitest';
import {servicePlan,correct,supplies,panels} from '../shared/service.js';
import {route} from './groundRoute.js';
import {buildColliders3,moveBody3} from '../shared/physics3.js';
it('connects every service station to the entrance',()=>{
 for(const q of supplies)expect(route({x:0,z:19},q).length).toBeGreaterThan(1);
});
it('admits bodies via both service links',()=>{
 for(const z of [-13.5,7.5]){
  const next=moveBody3({x:-31,y:0,z,level:'ground'},-4,0,buildColliders3(['ground'],{}),['ground']);
  expect(next.x).toBeCloseTo(-35);
 }
});
it('builds repeatable tasks with distinct parts and valid panel codes',()=>{
 const layouts=new Set<string>();let jams=0;
 for(let seed=1;seed<=500;seed++){
  const p=servicePlan(seed);
  expect(p).toEqual(servicePlan(seed));
  expect(new Set(p.parts.map(q=>q.room)).size).toBe(3);
  for(const k of ['wire','breaker'] as const) expect([...p.codes[k]].sort()).toEqual([0,1,2]);
  for(const k of panels){
   expect(correct(k,seed,p.codes[k])).toBe(true);
   expect(correct(k,seed,[9,9,9])).toBe(false);
  }
  if(p.jams)jams++;
  layouts.add(JSON.stringify(p));
 }
 expect(jams).toBeGreaterThan(100);expect(jams).toBeLessThan(350);
 expect(layouts.size).toBeGreaterThan(490);
});

import {generateMatchSetup} from '../server/src/systems/MatchSetup.js';
it('divides supplies across the whole school and leaves the four links clear',()=>{
 for(let seed=1;seed<=250;seed++){
  const parts=servicePlan(seed).parts;
  expect(new Set(parts.map(p=>p.x>32?'east':p.x< -32?'west':'core')).size).toBe(3);
  const m=generateMatchSetup(seed,2);
  expect(m.items.some(i=>['north_link','south_link','east_n','east_s'].includes(i.room??''))).toBe(false);
 }
});
it('crosses both east openings with a survivor-sized body',()=>{
 for(const z of [-13.5,7.5]){
  const next=moveBody3({x:31,y:0,z,level:'ground'},4,0,buildColliders3(['ground'],{}),['ground']);
  expect(next.x).toBeCloseTo(35);
 }
});
