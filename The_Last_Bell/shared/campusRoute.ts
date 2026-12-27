import {blocks,type Point} from './campus.js';
import {pointInAABB} from './physics.js';
// Clearance grid, baked once and shared by all rooms. Door gaps are >= 2.8 m.
const W=179,H=149;
const cell=(p:Point)=>Math.min(148,Math.max(0,Math.round(p.z+74)))*W+Math.min(178,Math.max(0,Math.round(p.x+89)));
const point=(i:number)=>({x:i%W-89,z:Math.floor(i/W)-74});
const free=Uint8Array.from({length:W*H},(_,i)=>{
 const p=point(i);return +!blocks.some(b=>pointInAABB(p.x,p.z,b,.39));
});
export function route(start:Point,end:Point){
 const from=cell(start),to=cell(end),prev=new Int32Array(W*H).fill(-1);
 const queue=[from];prev[from]=from;
 let best=from,d=Infinity;
 for(let head=0;head<queue.length;head++){
  const i=queue[head],p=point(i);
  const r=(p.x-end.x)**2+(p.z-end.z)**2;
  if(r<d){best=i;d=r}
  if(i===to)break;
  for(const n of [i-1,i+1,i-W,i+W]){
   if(!free[n]||prev[n]!==-1||Math.abs(i%W-n%W)>1)continue;
   prev[n]=i;queue.push(n);
  }
 }
 const path:Point[]=[];
 for(let i=best;i!==from;i=prev[i])path.push(point(i));
 return path.reverse();
}
