import {freshWard,countParts,type Drop} from '../../../shared/ward.js';
import {isStanding,MatchState} from '../../../shared/constants.js';
import {GHOST_SPAWNS} from '../../../shared/map.js';
import {sites} from '../../../shared/campus.js';
import {spawnPointsFor,type SpawnArea} from '../../../shared/spawns.js';
import {RNG} from '../../../shared/rng.js';
import type {GameState} from '../schemas/GameState.js';
export class Ward {
 data;
 next=0;
 constructor(private state:GameState,area:SpawnArea,private sight:(a:number,b:number,c:number,d:number,l:string)=>boolean){
  const rng=new RNG(state.seed^0x7534);
  const drops:Drop[]=[];
  if(state.escape.coach){
   for(const s of rng.shuffle(sites.slice(0,7)).slice(0,6))drops.push({x:s.x,z:s.z+4,y:0,level:'ground'});
  }else{
   const all=rng.shuffle(spawnPointsFor(area).filter(p=>p.level==='ground'));
   const used=new Set<string>();
   for(const gap of [3,1.1,.42])for(const p of all){
    if(drops.length===6||gap>1.5&&used.has(p.room))continue;
    if([...drops,...state.items.values()].some(q=>Math.hypot(q.x-p.x,q.z-p.z)<gap))continue;
    drops.push({x:p.x,z:p.z,y:0,level:p.level});used.add(p.room);
   }
  }
  this.data=freshWard(drops);this.sync();
 }
 sync(){this.state.escape.ward=JSON.stringify(this.data)}
 get gone(){return this.data.until>this.state.matchTime}
 act(id:string,msg:{action?:string;index?:number}){
  const s=this.state,w=this.data,p=s.players.get(id),t=s.matchTime;
  if(!msg||s.matchState!==MatchState.PLAYING||!p?.connected||!isStanding(p.state)||p.hidingSpotId)return;
  if(msg.action==='take'){
   const i=msg.index;
   if(typeof i!=='number'||!Number.isInteger(i)||!w.drops[i]||(w.taken&(1<<i)))return;
   const d=w.drops[i];
   if(d.level!==p.level||Math.abs(p.y-d.y)>1.65||Math.hypot(d.x-p.x,d.z-p.z)>2.45||!this.sight(p.x,p.z,d.x,d.z,p.level))return;
   w.taken|=1<<i;if(i>=3)w.ammo++;
  }else if(msg.action==='build'){
   if(w.built||countParts(w)!==3)return;
   w.built=true;
  }else if(msg.action==='fire'){
   if(!w.built||!w.ammo||this.gone||t<this.next)return;
   const g=s.ghost,dx=g.x-p.x,dz=g.z-p.z,d=Math.hypot(dx,dz);
   const dot=-Math.sin(p.yaw)*dx-Math.cos(p.yaw)*dz;
   w.ammo--;w.shots++;w.shooter=id;this.next=t+1.2;
   w.hit=(g.visible||g.stateName==='CHASE')&&g.level===p.level&&Math.abs(g.y-p.y)<1.7&&d<=16&&
    dot>=d*Math.cos(.125+Math.atan2(.47,d))&&Math.abs(p.pitch-Math.atan2(g.y-p.y-.25,d))<.22+Math.atan2(1,d)&&this.sight(p.x,p.z,g.x,g.z,p.level);
   if(w.hit){
    w.until=t+50;
    Object.assign(g,{visible:false,silent:true,speed:0,targetId:'',state:0,stateName:'BANISHED',warningTimer:0,warningCue:'',intent:''});
   }
  }else return;
  this.sync();
 }
 tick(respawn:(x:number,z:number)=>void){
  if(this.gone||!this.data.until)return;
  const s=this.state;
  const team=[...s.players.values()].filter(p=>p.connected&&isStanding(p.state));
  const distance=(q:{x:number;z:number})=>Math.min(...team.map(p=>Math.hypot(p.x-q.x,p.z-q.z)));
  const q=(s.escape.coach?[...sites]:[...GHOST_SPAWNS]).sort((a,b)=>distance(b)-distance(a))[0];
  respawn(q.x,q.z);
  Object.assign(s.ghost,{x:q.x,z:q.z,y:0,level:'ground',silent:false,visible:true,stateName:'PATROL'});
  this.data.until=0;this.sync();
 }
}
