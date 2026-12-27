import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {FURNITURE_DEFS,STATIC_COLLIDERS} from '../shared/map.js';
import {HIDE_SPOTS} from '../shared/hiding.js';
import {DRAWERS,DRAWER_TRAVEL} from '../shared/drawers.js';
import {DrawerModels} from '../client/src/world/DrawerModels.js';
import {Scene,Vector3} from 'three';
it('packs attributed, grounded furniture with one primitive per asset',()=>{
 let total=0;
 for(const name of ['desk','chest','cabinet','piano']){
   const b=readFileSync('client/public/models/'+name+'.glb');total+=b.length;
   const j=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
   expect(j.asset.extras.license).toBeTruthy();
   expect(j.meshes[0].primitives).toHaveLength(1);
   expect(j.accessors[0].min[1]).toBeCloseTo(0);
   expect(j.accessors[0].max[1]).toBeCloseTo(1);
 }
 expect(total).toBeLessThan(1200000);
});
it('fits every ground hiding spot to a real cabinet or cubicle with a clear exit',()=>{
 for(const h of HIDE_SPOTS.filter(h=>h.level==='ground')){
   expect(FURNITURE_DEFS.some(f=>f.kind===(h.kind==='cubicle'?'stall':'cupboard')&&f.x===h.x&&f.z===h.z)).toBe(true);
   for(const c of STATIC_COLLIDERS){
     const d=Math.hypot(Math.max(c.minX-h.standX,0,h.standX-c.maxX),Math.max(c.minZ-h.standZ,0,h.standZ-c.maxZ));
     expect(d,h.id).toBeGreaterThan(.30);
   }
 }
});
it('syncs tray travel after culling and keeps school drawers out of the bus mode',()=>{
 const scene=new Scene(),models=new DrawerModels(scene);
 const d=DRAWERS.findIndex(q=>q.facing==='n'),def=DRAWERS[d];
 const data=new Map([[def.id,{pull:1,loot:'battery',looted:false}]]);
 models.update(data,new Vector3(0,9,0));expect(scene.children[d].visible).toBe(false);
 models.update(data,new Vector3(def.x,1.6,def.z+1));
 expect(scene.children[d].visible).toBe(true);
 expect(scene.children[d].position.z).toBeCloseTo(def.z-DRAWER_TRAVEL);
 models.setCampus(true);models.update(data,new Vector3(def.x,1.6,def.z));
 expect(scene.children.every(o=>!o.visible)).toBe(true);
 models.dispose();
});
