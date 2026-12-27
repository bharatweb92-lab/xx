import {isBlocked, WALL_AABBS} from '../shared/map.js';
import {hasLineOfSight} from '../shared/physics.js';
import {resolveSurface} from '../shared/physics3.js';
type Pos={x:number,z:number};
// Subdivide the real floor into 0.25 m cells. A clear centre needs body clearance.
const W=377,H=177;
const pos=(n:number)=>({x:(n%W)/4-46,z:Math.floor(n/W)/4-22});
const walk=new Uint8Array(W*H);
for(let n=0;n<walk.length;n++){
 const {x,z}=pos(n);
 if(!isBlocked(x,z,.34) && resolveSurface(x,z,0,['ground'])?.level==='ground') walk[n]=1;
}
export function route(from:Pos,to:Pos){
 const prior=new Int32Array(walk.length).fill(-1);
 let start=-1,best=Infinity;
 for(let n=0;n<walk.length;n++)if(walk[n]){
   const p=pos(n),d=(from.x-p.x)**2+(from.z-p.z)**2;
   if(d<best){start=n;best=d;}
 }
 prior[start]=start;
 const queue=[start];
 let goal=-1;best=Infinity;
 for(let i=0;i<queue.length;i++){
   const n=queue[i],p=pos(n),d=Math.hypot(p.x-to.x,p.z-to.z);
   if(d<best && d<2 && hasLineOfSight(p.x,p.z,to.x,to.z,WALL_AABBS)){goal=n;best=d;}
   for(const k of [1,-1,W,-W]){
    if(walk[n+k]&&prior[n+k]===-1){prior[n+k]=n;queue.push(n+k);}
   }
 }
 if(goal<0)throw Error('No path '+JSON.stringify([from.x,from.z,to.x,to.z]));
 const rev:Pos[]=[];
 for(let n=goal;n!==start;n=prior[n])rev.push(pos(n));
 rev.push(pos(start));rev.reverse();
 const result=[rev[0]];
 for(let i=0;i<rev.length-1;){
   const a=rev[i];let k=i+1;
   for(let j=k+1;j<rev.length;j++){
    const b=rev[j],steps=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)*12);
    let clear=true;
    for(let t=1;t<steps;t++)if(isBlocked(a.x+(b.x-a.x)*t/steps,a.z+(b.z-a.z)*t/steps,.36)){clear=false;break;}
    if(!clear)break;
    k=j;
   }
   result.push(rev[k]);i=k;
 }
 return result;
}
