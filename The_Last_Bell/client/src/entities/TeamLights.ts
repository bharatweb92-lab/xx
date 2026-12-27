import * as T from 'three';
import {KITS} from '../../../shared/constants.js';
import {WALL_AABBS} from '../../../shared/map.js';
import {LEVEL_WALLS} from '../../../shared/levels.js';
import {blocks} from '../../../shared/campus.js';
import {ALL_DOORS,doorAABBOf} from '../../../shared/doors.js';
import type {GameStateLike,PlayerLike} from '../multiplayer/NetClient.js';
import type {AABB} from '../../../shared/physics.js';

// Slab intersection along the actual beam, including shut doors.
export function stopAtWall(origin:T.Vector3,dir:T.Vector3,limit:number,boxes:readonly AABB[]){
 const dx=dir.x||1e-9,dz=dir.z||1e-9;
 for(const b of boxes){
  const a=(b.minX-origin.x)/dx,c=(b.maxX-origin.x)/dx,d=(b.minZ-origin.z)/dz,e=(b.maxZ-origin.z)/dz;
  const start=Math.max(0,Math.min(a,c),Math.min(d,e));
  if(Math.min(Math.max(a,c),Math.max(d,e))>=start)limit=Math.min(limit,start+1.15);
 }
 return limit;
}
type Candidate={id:string,p:PlayerLike,root:T.Object3D,score:number};
export class TeamLights{
 private pool:T.SpotLight[]=[];
 private dir=new T.Vector3();
 private ray=new T.Vector3();
 private walls:AABB[]=[];
 private next=0;
 private key='';
 constructor(scene:T.Scene,count:number){
  for(let i=0;i<count;i++){
   const l=new T.SpotLight(0xffffff,0,20,.55,.56,1.32);
   l.name='Teammate beam';l.castShadow=false;
   scene.add(l,l.target);this.pool.push(l);
  }
 }
 update(state:GameStateLike,camera:T.Vector3,models:Map<string,{root:T.Object3D}>,local:string,level:string,brightness:number){
  const campus=!!state.escape?.coach,now=performance.now(),key=campus?'campus':level;
  if(now>=this.next||this.key!==key){
   this.key=key;this.next=now+100;
   this.walls=campus?[...blocks]:level==='ground'?[...WALL_AABBS]:LEVEL_WALLS.filter(w=>w.level===level);
   if(!campus)for(const d of ALL_DOORS)if(d.level===level&&!state.doors.get(d.id)?.open)this.walls.push(doorAABBOf(d));
  }
  const candidates:Candidate[]=[];
  for(const [id,{root}] of models){
   const p=state.players.get(id);
   if(!p?.connected||id===local||!root.visible||!p.flashlightOn||p.hidingSpotId||p.role==='ghost'||p.state===2||p.state===3)continue;
   if((p.level??'ground')!==level||Math.abs(root.position.y+1.35-camera.y)>3.1)continue;
   this.ray.subVectors(root.position,camera);
   const d=this.ray.length();
   if(d>31||stopAtWall(camera,this.ray.normalize(),d+2,this.walls)<d+1.11)continue;
   candidates.push({id,p,root,score:d-(this.pool.some(l=>l.userData.id===id)?.6:0)});
  }
  candidates.sort((a,b)=>a.score-b.score);
  this.pool.forEach((l,i)=>{
   const q=candidates[i];
   if(!q){l.intensity=0;l.userData.id='';return}
   const {p,root}=q,yaw=root.rotation.y,pitch=p.pitch||0,c=Math.cos(pitch);
   l.userData.id=q.id;
   this.dir.set(-Math.sin(yaw)*c,Math.sin(pitch),-Math.cos(yaw)*c);
   l.position.copy(root.position);
   l.position.y+=p.state===1?.45:p.crouching?.88:1.19;
   l.position.x+=.23*Math.cos(yaw);l.position.z-=.23*Math.sin(yaw);
   l.position.addScaledVector(this.dir,.24);
   l.target.position.copy(l.position).add(this.dir);
   l.color.setHex((KITS[p.kit??0]??KITS[0]).beam);
   const m=p.flashMode??1;
   l.angle=p.emergency?.79:m===0?.55:.66;
   l.distance=stopAtWall(l.position,this.dir,p.emergency?7:m===0?19:m===2?37:30,this.walls);
   l.intensity=(p.emergency?12:m===0?48:m===2?126:82)*(.32+.98*brightness);
  });
 }
 dispose(){for(const l of this.pool){l.target.removeFromParent();l.removeFromParent();l.dispose()}this.pool=[]}
}
