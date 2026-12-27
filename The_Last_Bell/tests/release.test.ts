import {it,expect,describe} from 'vitest';
import {ALL_DOORS} from '../shared/doors.js';
import {LEVEL_BY_ID, STAIRS, type LevelId} from '../shared/levels.js';
import {buildColliders3, moveBody3, resolveSurface} from '../shared/physics3.js';
import {WorldV3} from '../server/src/systems/WorldV3.js';
const all:LevelId[]=['ground','first','basement','roof','outdoor'];
const opened=Object.fromEntries(ALL_DOORS.map(d=>[d.id,true]));
describe('Door Escape release',()=>{
 for(const d of ALL_DOORS){
  it('walks through '+d.id+' when open',()=>{
   const x=d.axis==='h'?0:1,z=1-x;
   const start={level:d.level,x:d.x-.72*x,z:d.z-.72*z,y:LEVEL_BY_ID[d.level].y};
   const result=moveBody3(start,1.44*x,1.44*z,buildColliders3(all,opened),all);
   expect((result.x-d.x)*x+(result.z-d.z)*z).toBeGreaterThan(.32);
  });
 }
 it('does not tunnel through the closed main gate',()=>{
   const pos=moveBody3({x:0,y:0,z:21,level:'ground'},0,4,buildColliders3(['ground']),['ground']);
   expect(pos.z).toBeLessThan(22);
 });
 it('keeps disabled ramps flat in compact games',()=>{
   const h=resolveSurface(-10.6,17.9,0,['ground']);
   expect(h?.y).toBe(0);
   expect(h?.stairId).toBeUndefined();
 });
 for(const stair of STAIRS){
  it('traverses '+stair.id+' between landings',()=>{
   const r=stair.rect,ax=stair.axis==='x',sign=stair.ascending?1:-1;
   const start={x:ax?(sign>0?r.minX:r.maxX):(r.minX+r.maxX)/2,z:ax?(r.minZ+r.maxZ)/2:(sign>0?r.minZ:r.maxZ),level:stair.from,y:stair.fromY};
   const result=moveBody3(start,ax?(r.maxX-r.minX)*sign:0,ax?0:(r.maxZ-r.minZ)*sign,buildColliders3(all,opened),all);
   expect(result.y).toBeCloseTo(stair.toY,1);
  });
 }
 it('bounds cached collision arrays across many door states',()=>{
   const world=new WorldV3(123);
   world.resolve(2,'compact');
   for(let i=0;i<100;i++)world.colliders(Object.fromEntries(ALL_DOORS.slice(0,8).map((d,j)=>[d.id,!!(i&(1<<j))])));
   expect((world as any).colliderCache.size).toBeLessThanOrEqual(16);
 });
});
