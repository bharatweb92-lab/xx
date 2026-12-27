import {makeAABB,moveCircle,hasLineOfSight,type AABB} from './physics.js';
import {PLAYER} from './constants.js';
export type Point={x:number;z:number};
export const blocks:AABB[]=[];
const rect=(x:number,z:number,w:number,d:number)=>blocks.push(makeAABB(x,z,w,d));
rect(-90,0,.5,150);rect(90,0,.5,150);rect(0,-75,180,.5);rect(0,75,180,.5);
export const sites=[
 ['Academy',-57,-49],['Library',0,-49],['Workshop',57,-49],
 ['Canteen',-57,0],['Generator',57,0],['Science lab',-57,49],['Security',0,49],['Garage',57,49]
].map(([name,x,z])=>({name:String(name),x:Number(x),z:Number(z)}));
export const yard={x:0,z:0,name:'Sports court'};
for(const {x,z} of sites){
 for(const side of [-1,1]){
  for(const half of [-1,1]){
   rect(x+half*11,z+side*15,18,.4);
   rect(x+side*20,z+half*8.5,.4,13.6);
  }
  rect(x+side*9,z-7,.35,16);
  rect(x+side*11,z+7,10,1.2);
 }
}
// The north lab is reached by a single sloped walkway from the eastern end.
rect(-78,-69.4,.4,10.4);rect(-58,-64.35,40,.36);
export const upper={x:-69,z:-69,name:'Upper lab'};
export function height(x:number,z:number){
 return x>-78&&z<-64.35?Math.min(4.4,Math.max(0,(-42-x)*.275)):0;
}
export const lockers=sites.map(({x,z})=>({x:x+5,z:z+12.9}));
for(const l of lockers)rect(l.x,l.z+1.25,1.6,1);
export const coach={x:57,z:47};
rect(57,47,3,11);
export const trees:Point[]=[];
for(const x of [-83,-28,28,83])for(const z of [-65,-36,-13,14,38,63]){
 trees.push({x,z});rect(x,z,.85,.85);
}
export function walk(x:number,z:number,dx:number,dz:number){
 const a=moveCircle(x,z,dx,dz,PLAYER.RADIUS,blocks),y=height(a.x,a.z);
 return {...a,level:'ground' as const,y,onStair:y>0&&y<4.4,moved:a.x!==x||a.z!==z};
}
export const range=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
export const visible=(a:Point,b:Point)=>hasLineOfSight(a.x,a.z,b.x,b.z,blocks,.08);
export const bay={x:53,z:48,name:'Bus'};
export const gate={x:29,z:71,name:'Exit gate'};
export const tasks=['Inspect bus','Fit two wheels','Connect battery','Fill tank','Restore electricity','Rebuild engine','Find bus key','Raise shutter','Release gate','Board bus'];
export type Cargo='Hose'|'Coolant'|'Tyre'|'Cell'|'Fuel'|'Relay'|'Belt'|'Motor'|'Key'|'';
export type BusSnapshot=Journey&{jobs?:{index:number;stop:Stop;carrier:string;cargo:Cargo}[];completed?:number;total?:number;seed:number;stop:Stop;carrier:string;cargo:Cargo;fitted:number};
export type Stop=Point&{cargo:Cargo;name:string;label:string;stage:number;code:string};
export function itinerary(seed:number){
 let n=seed>>>0;
 const rand=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const plan:Stop[]=[];
 function add(stage:number,site:typeof bay,label:string,puzzle=0,cargo:Cargo=''){
  const corner=site===bay||site===gate||site===upper?0:rand()<.5?-1:1;
  plan.push({...site,stage,cargo,label,x:site.x+corner*14,z:site.z+(corner?(rand()<.5?-9:3):0),
    code:Array.from({length:puzzle},()=>String(Math.floor(rand()*4))).join('')});
 }
 const [school,books,shop,food,power,lab,security,garage]=sites;
 add(0,bay,'Inspect');
 for(const site of rand()<.5?[shop,food]:[food,shop]){
  add(1,site,'Pick up tyre',0,'Tyre');add(1,bay,'Fit tyre',4);
 }
 add(2,lab,'Collect cell',0,'Cell');add(2,shop,'Charge cell',5,'Cell');add(2,bay,'Link contacts',4);
 for(const site of [food,school]){add(3,site,'Take fuel pack',0,'Fuel');add(3,bay,'Load pack')}
 add(4,books,'Read circuit key');add(4,lab,'Take relay',0,'Relay');add(4,power,'Route power',6);
 add(5,shop,'Take drive belt',0,'Belt');add(5,bay,'Align belt',5);add(5,school,'Find spare motor',0,'Motor');add(5,bay,'Tune engine',6);
 add(6,books,'Read dispatch log');add(6,upper,'Decode cabinet',5);add(6,security,'Collect key',0,'Key');
 add(7,power,'Reset lift',4);add(7,garage,'Lift shutter',5);
 add(8,security,'Unlock terminal',6);add(8,gate,'Release barrier',4);// A failed brake test or coolant leak is rolled per trip.
 const brake=rand()<.5;
 add(8,bay,'Test ignition',4);
 add(8,brake?shop:lab,brake?'Find brake hose':'Find coolant',0,brake?'Hose':'Coolant');
 add(8,bay,brake?'Bleed brakes':'Prime cooling loop',5);
 add(8,rand()<.5?security:books,'Transmit departure',4);
 add(9,bay,'Board');
 // Spread independent parts across distinct floor positions, even on repeat rolls.
 const used=new Set<string>();
 for(const s of plan){
   const site=sites.find(a=>a.name===s.name);if(!site)continue;
   const key=()=>s.x+','+s.z;
   if(used.has(key())){
     for(const [dx,dz] of [[-5,-11],[5,-11],[-14,11],[14,11],[-5,5],[5,5],[-14,-5],[14,-5]]){
       s.x=site.x+dx;s.z=site.z+dz;if(!used.has(key()))break;
     }
   }
   used.add(key());
 }
 return plan;
}
export type Journey={step:number;seats:string[];driver:string;distance:number;lane:number;hazard:number;charge:number;boost:number;recharge:number;blocked:boolean;steer:number};
export const journey=():Journey=>({step:0,seats:[],driver:'',distance:0,lane:0,hazard:0,charge:0,boost:0,recharge:0,blocked:false,steer:0});
export const obstacle=(seed:number,i:number)=>(((seed>>>0)%3+i*5+Math.floor(i/3))%3)-1;
// A lane change avoids each obstruction. Passengers power the lights between turns.
export function drive(j:Journey,seed:number,dt:number){
 j.lane+=(j.steer-j.lane)*Math.min(1,dt*5);
 j.charge=Math.max(0,j.charge-dt);j.boost=Math.max(0,j.boost-dt);
 j.recharge=Math.max(0,j.recharge-dt);
 if(j.blocked&&Math.abs(j.lane-obstacle(seed,j.hazard))<.62)return false;
 j.blocked=false;
 j.distance+=dt*(j.charge>0?.32:j.boost>0?1.3:1);
 if(j.distance>=(j.hazard+1)*8){
  if(Math.abs(j.lane-obstacle(seed,j.hazard))<.52){
   j.distance=(j.hazard+1)*8-.5;j.blocked=true;j.charge=4;return false;
  }
  j.hazard++;
 }
 return j.distance>=145;
}
