import {it,expect} from 'vitest';
import {Mesh,Texture,Vector3,Raycaster} from 'three';
import {buildLevels} from '../client/src/world/LevelBuilder.js';
import {planRoom} from '../client/src/ui/SchoolMap.js';
import {findNavPathWorld} from '../shared/navigation.js';
import {PRESETS} from '../shared/configuration.js';
import {LEVEL_ROOMS,LEVEL_BY_ID,STAIRS} from '../shared/levels.js';
import {ROOMS} from '../shared/map.js';
const built=buildLevels(new Proxy({},{get:()=>new Texture()}) as any,['ground','first','roof','basement']);
built.root.updateMatrixWorld(true);
it('keeps the whole roof solid with every room hidden except the stair aperture',()=>{
 for(const g of built.roomGroups.values())g.visible=false;
 const roof=built.perLevel.get('roof')!;
 const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,.2);
 const stair=STAIRS.find(s=>s.to==='roof')!.rect;
 let checked=0;
 for(let x=-31.5;x<32;x++)for(let z=-21.5;z<22;z++){
   ray.ray.origin.set(x,8.5,z);
   const hits=ray.intersectObjects(roof.children.filter(c=>c instanceof Mesh),false).filter(h=>Math.abs(h.point.y-8.4)<1e-4);
   if(x>stair.minX&&x<stair.maxX&&z>stair.minZ&&z<stair.maxZ){expect(hits.length).toBe(0);continue}
   expect(hits.length).toBeGreaterThan(0);
   for(const h of hits)expect((h.object as Mesh).material).toMatchObject({transparent:false,opacity:1});
   checked++;
 }
 expect(checked).toBeGreaterThan(2700);
});
it('shows all school rooms and navigates across floors',()=>{
 for(const r of ROOMS)expect(planRoom('ground',(r.minX+r.maxX)/2,(r.minZ+r.maxZ)/2)?.id).toBe(r.id);
 for(const r of LEVEL_ROOMS.filter(r=>r.level!=='outdoor')){
   const {minX,maxX,minZ,maxZ}=r.rect;
   const q={level:r.level,x:(minX+maxX)/2,z:(minZ+maxZ)/2};
   expect(planRoom(q.level,q.x,q.z)?.id).toBe(r.id);
   const path=findNavPathWorld({x:0,z:17,level:'ground'},q);
   expect(path.at(-1)?.level,r.id).toBe(r.level);
 }
});
it('batches static geometry and avoids a forced low 30 fps cap',()=>{
 let count=0;built.root.traverse(m=>{if(m instanceof Mesh)count++});
 expect(count).toBeLessThan(350);
 expect(PRESETS.low.fpsLimit).toBe(60);
});
