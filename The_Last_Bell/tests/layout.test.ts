import {describe,it,expect} from 'vitest';
import {defaultSettings} from '../shared/configuration.js';
import {arrange,keys,geometry,type Layout} from '../client/src/ui/layout.js';

const c=defaultSettings().controls;
describe('Touch layout',()=>{
 for(const [w,h] of [[556,308],[728,348],[832,378],[1012,756]]){
  it('fits controls and separates targets at '+w+'x'+h,()=>{
   const a={x:6,y:6,w,h};
   for(const leftHanded of [true,false]){
    for(const l of [{},{use:{scale:1.8,x:0,y:0},pause:{x:0,y:0,hidden:true},flash:{x:1,y:1}}] as Layout[]){
     const boxes=arrange({...c,leftHanded},l,a);
     expect(boxes.pause.hidden).toBe(false);
     for(const k of keys){
      const b=boxes[k];
      expect(b.x-b.w/2).toBeGreaterThanOrEqual(a.x);
      expect(b.x+b.w/2).toBeLessThanOrEqual(a.x+w);
      expect(b.y-b.h/2).toBeGreaterThanOrEqual(a.y);
      expect(b.y+b.h/2).toBeLessThanOrEqual(a.y+h);
      for(const other of keys.filter(o=>o!==k)){
       const d=boxes[other];
       expect(Math.abs(d.x-b.x)>=(d.w+b.w)/2||Math.abs(d.y-b.y)>=(d.h+b.h)/2).toBe(true);
      }
     }
    }
   }
  });
 }
 it('mirrors positions, clamps size and preserves floating joystick on resize',()=>{
  const a={x:0,y:0,w:800,h:380};
  const l={stick:{scale:1.3},flash:{hidden:true},use:{x:.35,y:.42,scale:50}};
  expect(geometry(c,l,a,'stick').fixed).toBe(false);
  expect(geometry(c,l,a,'flash').hidden).toBe(true);
  expect(geometry(c,l,a,'use').w).toBe(108);
  expect(geometry({...c,leftHanded:true},l,a,'use').x).toBe(520);
 });
});
