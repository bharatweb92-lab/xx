/** Door Escape 3.0, shared interaction rules and original school shortcuts. */
import type { UnifiedDoor } from './doors.js';
export const BRACE_SECONDS=1.65;
export const UNBRACE_SECONDS=.85;
export const BRACE_BREAK_SECONDS=3.8;
export const VENT_SECONDS=2.6;
export const VENT_COOLDOWN=16;
export const VENT_RANGE=1.25;
export const canBrace=(d:UnifiedDoor)=>d.level==='ground'&&!d.arch&&!d.isGate&&!d.needsPower&&!d.section&&d.kind==='wooden';
export interface VentEnd {id:string;pair:string;x:number;z:number;wallX:number;face:number}
const ends:VentEnd[]=[];
for(const [pair,wallX,z] of [['classrooms',-16,-18.5],['maintenance',15,4.5],['reception',-16,19]] as const){
 for(const face of [-1,1])ends.push({id:pair+(face<0?'_w':'_e'),pair,x:wallX+face*1.8,z,wallX,face});
}
export const VENT_ENDS:readonly VentEnd[]=ends;
export const ventById=(id:string)=>VENT_ENDS.find(v=>v.id===id);
export const ventExit=(v:VentEnd)=>VENT_ENDS.find(e=>e.pair===v.pair&&e.id!==v.id)!;
export const nearVent=(p:{x:number;z:number;level:string},v:VentEnd)=>p.level==='ground'&&Math.hypot(p.x-v.x,p.z-v.z)<=VENT_RANGE;
/** Burst lasts at most 4s and cannot be repeated for another 17s. */
export const BURST_SECONDS=4;
export const BURST_COOLDOWN=21;
export const burstPace=(time:number,until:number,kind:string,difficulty:string)=>
 kind==='hunt'&&time<until?(difficulty==='story'?1.04:1.13):1;

/** Interception comes from observed movement and public waypoints only. */
export function interceptPoint(t:{x:number;z:number;level:string},vx:number,vz:number,
  ghost:{x:number;z:number},points:readonly {x:number;z:number;level:string}[],
  clear:(x:number,z:number)=>boolean){
 const speed=Math.hypot(vx,vz);
 if(speed<2.3)return null;
 const ux=vx/speed,uz=vz/speed;
 let best:null|{x:number;z:number}=null,bestScore=Infinity;
 for(const p of points){
  if(p.level!==t.level)continue;
  const dx=p.x-t.x,dz=p.z-t.z,along=dx*ux+dz*uz,side=Math.abs(dx*uz-dz*ux);
  if(along<3||along>8||side>2.4||!clear(p.x,p.z))continue;
  const score=Math.abs(Math.hypot(ghost.x-p.x,ghost.z-p.z)/5-along/speed)+side*.22;
  if(score<bestScore){bestScore=score;best=p;}
 }
 return best;
}
