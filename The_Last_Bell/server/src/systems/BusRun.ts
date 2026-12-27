import {lockers,drive,itinerary,journey,range,sites,visible,walk,type BusSnapshot,type Point} from '../../../shared/campus.js';
import {isStanding,PlayerState as PS} from '../../../shared/constants.js';
import type {GameState} from '../schemas/GameState.js';

import {route} from '../../../shared/campusRoute.js';
export class BusRun{
 j=journey();
 plan;
 private next=0;
 private goal:Point;
 private path:Point[]=[];
 private attackAt=0;
 private stalking=0;
 private listenUntil=0;
 private investigateUntil=0;
 private listen(x:number,z:number){
  const g=this.state.ghost,t=this.state.matchTime;
  this.goal={x,z};this.path=route(g,this.goal);this.listenUntil=t+.53;
  this.investigateUntil=t+9;this.next=t+3;
 }
 private cooldown=0;
 private sendAt=0;
 private last=new Map<string,number>();
 private done=new Set<number>();
 private owners=new Map<number,string>();
 private witnessed=new Set<string>();
 private jobs(){
  const i=this.j.step;
  const slots=i<1||i>=19?[i]:[1,5,8,12,15].map((start,k)=>{
    while(start<[5,8,12,15,19][k]&&this.done.has(start))start++;
    return start<[5,8,12,15,19][k]?start:-1;
  }).filter(n=>n>=0);
  return slots.map(index=>({index,stop:this.plan[index],carrier:this.owners.get(index)??'',cargo:this.plan[index-1]?.cargo??''}));
 }
 private persist(){
  const jobs=this.jobs();
  const snapshot:BusSnapshot={...this.j,seed:this.state.seed,jobs,completed:this.done.size,total:this.plan.length-1,
    stop:jobs[0].stop,carrier:jobs[0].carrier,cargo:jobs[0].cargo,fitted:Number(this.done.has(2))+Number(this.done.has(4))};
  this.state.escape.route=JSON.stringify(snapshot);
 }
 constructor(private state:GameState,private hit:(id:string)=>void,private cue:(id:string)=>void){
  this.plan=itinerary(state.seed);
  this.goal=this.plan[0];
  state.items.clear();state.drawers.clear();state.hideSpots.clear();state.doors.clear();
  state.activeLevels='ground';
  let i=0;
  for(const p of state.players.values()){p.x=3*(i%3)-3;p.z=6+Math.floor(i++/3)*2;p.yaw=-2.24}
  Object.assign(state.ghost,{x:-45,z:-43,y:0,level:'ground',ghostType:'headmaster',visible:true});
  this.persist();
 }
 action(id:string,m:{step:number;job?:number;hide?:number;code?:string;lane?:number;boost?:boolean}){
  const t=this.state.matchTime,p=this.state.players.get(id),j=this.j;
  const index=m?.job??j.step;
  const job=this.jobs().find(q=>q.index===index);
  if(!job)return;
  const s=job.stop;
  if(!p?.connected||!isStanding(p.state)||!m||(m.step!==j.step&&m.job===undefined)||((j.driver||s.stage===9)&&t-(this.last.get(id)??-1)<.14))return;
  if(m.hide!==undefined&&!j.driver){
   if(p.hidingSpotId){p.hidingSpotId='';this.witnessed.delete(id);return}
   const l=lockers[m.hide],g=this.state.ghost;
   if(!Number.isInteger(m.hide)||!l||range(p,l)>1.65||!visible(p,l)||j.seats.includes(id))return;
   const spot='campus-'+m.hide;
   if([...this.state.players.values()].some(a=>a.connected&&a.hidingSpotId===spot))return 'Occupied';
   if(g.visible&&visible(g,p)&&(g.targetId===id||range(g,p)<3))this.witnessed.add(id);
   p.hidingSpotId=spot;p.flashlightOn=false;return;
  }
  if(p.hidingSpotId)return;
  this.last.set(id,t);
  if(j.driver){
   if(id===j.driver && [-1,0,1].includes(m.lane??9))j.steer=m.lane!;
   if(m.boost && (id!==j.driver||j.seats.length===1)&&!j.recharge){j.boost=5;j.recharge=11;j.charge=0}
  }else{
   if(!s||range(p,s)>3||!visible(p,s))return 'Move closer to the marker';
   if(s.code!==(m.code??''))return 'Retry the pattern';
   if(s.stage===9){
    if(j.seats.includes(id))j.seats=j.seats.filter(x=>x!==id);else j.seats.push(id);
   }else{
    if([...this.owners].some(([k,v])=>v===id&&k!==index))return 'Deliver your part first';
    if(job.carrier&&job.carrier!==id){
     const owner=this.state.players.get(job.carrier);
     if(owner?.connected&&isStanding(owner.state)&&range(p,owner)>4)return 'Wait for '+owner.name;
    }
    this.done.add(index);p.objectivesDone++;
    this.owners.delete(index);
    if(s.cargo)this.owners.set(index+1,id);
    while(this.done.has(j.step))j.step++;
    if(s.stage===4&&s.code)this.state.powerOn=true;
    if(!this.state.ghost.targetId)this.listen(p.x,p.z);
    if(p.state===PS.INJURED&&s.code)p.state=PS.ALIVE;
   }
  }
  this.persist();
 }
 hearSnare(x:number,z:number){
  if(this.state.ghost.targetId||this.j.driver)return;
  this.listen(x,z);
 }
 returnGhost(x:number,z:number){this.path=[];this.next=0;this.goal={x,z};this.cooldown=this.state.matchTime+2}
 tick(dt:number,banished=false){
  const state=this.state,t=state.matchTime,g=state.ghost,j=this.j;
  const team=[...state.players.entries()].filter(([,p])=>p.connected&&isStanding(p.state));
  state.aliveCount=team.length;
  if(!team.length)return 'ghost';
  const active=(id:string)=>team.some(([key])=>key===id);
  for(const [index,id] of this.owners)if(!active(id)){
    const free=team.find(([key])=>![...this.owners.values()].includes(key));
    if(free)this.owners.set(index,free[0]);else this.owners.delete(index);
    this.persist();
  }
  for(const id of this.witnessed)if(!active(id)||!state.players.get(id)?.hidingSpotId)this.witnessed.delete(id);
  j.seats=j.seats.filter(id=>active(id)&&(j.driver||range(state.players.get(id)!,this.plan[j.step])<=2.8));
  if(j.seats.length===team.length&&!j.driver)j.driver=j.seats[0];
  if(j.driver){
   if(!active(j.driver))j.driver=j.seats[0]??team[0][0];
   g.visible=false;g.state=0;g.speed=0;g.targetId='';
   if(drive(j,state.seed,dt)){
    for(const [,p] of team)p.state=PS.ESCAPED;
    state.escapedCount=team.length;this.persist();return 'survivors';
   }
  }else if(t>14&&!banished){
   const pressure=this.done.size/this.plan.length;
   const targets=team.filter(([id,p])=>{
     if(p.hidingSpotId)return this.witnessed.has(id)&&visible(g,p);
     const d=range(g,p);
     // Direct contact works behind the ghost. Longer sight needs a facing check.
     const facing=(p.x-g.x)*Math.sin(g.yaw)+(p.z-g.z)*Math.cos(g.yaw);
     if(d>2.45&&facing<d*(id===g.targetId?-.42:.16))return false;
     return d<(p.crouching?9:p.flashlightOn?32:21)+pressure*6&&visible(g,p);
   }).sort((a,b)=>range(a[1],g)-(a[0]===g.targetId?2:0)-range(b[1],g)+(b[0]===g.targetId?2:0));
   const target=targets[0];
   if(target&&t>=this.cooldown){
    const [id,p]=target;this.listenUntil=this.investigateUntil=0;
    if(g.targetId!==id){
      this.stalking=t+(range(g,p)>9?1.2:0);
      this.attackAt=this.stalking+1.15;this.cue(id);
    }
    g.targetId=id;g.state=5;g.stateName='CHASE';g.speed=(state.difficulty==='story'?2.5:2.96)+pressure*.85;
    if(t<this.stalking){g.speed=0;g.state=8;g.stateName='OBSERVE'}
    this.goal={x:p.x,z:p.z};this.path=[];this.next=0;
    if(range(g,p)<1.36&&Math.abs(g.y-p.y)<1.5&&t>=this.attackAt&&t>=g.bendUntil){
     p.hidingSpotId='';this.witnessed.delete(id);
     g.state=6;this.hit(id);this.cooldown=t+5;g.targetId='';
     this.goal=sites[(state.seed+j.step)%sites.length];this.next=0;
    }
   }else{
    if(g.targetId){this.investigateUntil=t+6;this.next=t+1;this.path=route(g,this.goal)}
    g.targetId='';g.speed=2.55+pressure;
    if(t>=this.next){
     const noisy=team.filter(([,p])=>!p.hidingSpotId&&p.sprinting&&range(g,p)<(visible(g,p)?32:16)).sort((a,b)=>range(g,a[1])-range(g,b[1]))[0];
     if(noisy){
       if(t>=this.investigateUntil)this.listen(noisy[1].x,noisy[1].z);
       else this.goal={x:noisy[1].x,z:noisy[1].z};
     }
     else if(t>=this.investigateUntil&&(range(g,this.goal)<2||!this.next&&t<16))this.goal=sites[(state.seed+Math.floor(t/7))%sites.length];
     this.path=route(g,this.goal);this.next=t+2;
    }
    if(t<this.listenUntil){g.state=9;g.stateName='LISTEN';g.speed=0}
    else if(t<this.investigateUntil){
      g.state=range(g,this.goal)<1.1?4:2;g.stateName=g.state===4?'SEARCH':'INVESTIGATE';
      if(g.state===4){g.speed=0;g.yaw+=dt*1.7;return}
    }else{g.state=1;g.stateName='PATROL'}
    if(t<g.bendUntil)g.speed=0;
   }
   if(t<g.bendUntil)g.speed=0;
   while(this.path.length&&range(g,this.path[0])<.22)this.path.shift();
   const aim=this.path[0]??this.goal;
   const dx=aim.x-g.x,dz=aim.z-g.z,f=Math.min(1,dt*g.speed/Math.max(.01,range(g,aim)));
   const q=walk(g.x,g.z,dx*f,dz*f);g.x=q.x;g.z=q.z;g.y=q.y;const delta=Math.atan2(dx,dz)-g.yaw;
   g.yaw+=Math.max(-dt*5,Math.min(dt*5,Math.atan2(Math.sin(delta),Math.cos(delta))));
  }
  if(t>this.sendAt){this.persist();this.sendAt=t+(j.driver ? .1 : .5)}
  return '';
 }
}
