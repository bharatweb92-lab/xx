import {ROOMS} from '../../../shared/map.js';
import {LEVEL_ROOMS,STAIRS,type LevelId} from '../../../shared/levels.js';
import {ALL_DOORS} from '../../../shared/doors.js';
import {findNavPathWorld} from '../../../shared/navigation.js';
import {ITEM_NAMES} from '../../../shared/constants.js';
import type {GameStateLike} from '../multiplayer/NetClient.js';

const titles={ground:'G',basement:'B1',first:'1F',roof:'Roof',outdoor:'Yard'};
const plans=[...ROOMS.map(r=>({...r,level:'ground' as LevelId})),...LEVEL_ROOMS.map(r=>({...r.rect,id:r.id,name:r.name,level:r.level}))];
type Room=typeof plans[number];
type Point={x:number,z:number,level:LevelId};
export function planRoom(level:LevelId,x:number,z:number){
  return plans.find(r=>r.id==='r_utility'&&level==='roof'&&x>=20&&x<=28&&z>=16&&z<=22)
    ??plans.find(r=>r.level===level&&x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ);
}
const short=(s:string)=>s.replace('First Floor ','').replace('Rooftop ','').replace('Laboratory','Lab').replace('Classroom ','Class ').replace('Underground ','').replace('Central ','').replace(' Room','');
const center=(r:Room)=>({level:r.level,x:(r.minX+r.maxX)/2,z:(r.minZ+r.maxZ)/2});
export class SchoolMap{
  private button=document.createElement('button');
  private panel=document.createElement('dialog');
  private canvas=document.createElement('canvas');
  private status=document.createElement('span');
  private nav=document.createElement('nav');
  private spot:Point={level:'ground',x:0,z:0};
  private yaw=0;
  private next=0;
  private floor:LevelId='ground';
  private target?:Room;
  private path:Point[]=[];
  private reroute=0;
  private seen=new Map<string,Point&{name:string}>();
  private hit=(x:number,z:number)=>({x,z});
  private heading=document.createElement('strong');
  get open(){return this.panel.open}
  constructor(private levels:LevelId[],private allowed:()=>boolean,private release:()=>void,private restore:()=>void){
    this.button.className='plan-trigger';
    this.button.setAttribute('aria-label','School map');
    this.button.onclick=()=>this.toggle();
    document.querySelector('#hud .hud-info')?.prepend(this.button);
    this.panel.className='school-plan';
    const close=document.createElement('button'),clear=document.createElement('button');
    close.textContent='Close';close.onclick=()=>this.close();
    clear.textContent='Clear pin';clear.onclick=()=>{this.target=undefined;this.path=[];this.draw()};
    this.nav.append(this.heading);
    for(const f of ['basement','ground','first','roof','outdoor'] as LevelId[]){
      if(!levels.includes(f))continue;
      const b=document.createElement('button');b.textContent=titles[f];b.dataset.floor=f;
      b.onclick=()=>{this.floor=f;this.draw()};this.nav.append(b);
    }
    this.nav.append(clear,close);
    this.panel.append(this.nav,this.canvas,this.status);
    this.panel.oncancel=e=>{e.preventDefault();this.close()};
    this.panel.onkeydown=e=>{if(e.code==='KeyM'&&!e.repeat)this.close()};
    this.canvas.onclick=e=>{
      const b=this.canvas.getBoundingClientRect(),p=this.hit(e.clientX-b.left,e.clientY-b.top);
      const room=planRoom(this.floor,p.x,p.z);
      if(!room)return;
      this.target=room;this.route();this.draw();
    };
    document.body.append(this.panel);
  }
  private route(){
    this.path=this.target?findNavPathWorld(this.spot,center(this.target)):[];
    this.reroute=performance.now()+1300;
  }
  toggle(){
    if(this.open){this.close();return}
    if(!this.allowed()||document.querySelector('dialog[open]'))return;
    this.floor=this.spot.level;this.release();this.panel.showModal();this.draw();
  }
  close(){if(this.open){this.panel.close();this.restore()}}
  dispose(){this.panel.remove();this.button.remove()}
  update(player:Point&{yaw:number},state:GameStateLike,clear:(x:number,z:number)=>boolean){
    const now=performance.now();if(now<this.next)return;
    this.next=now+140;
    const {x,z,level,yaw}=player;
    this.spot={x,z,level};this.yaw=yaw;
    const room=planRoom(level,x,z);
    const here=titles[level]+' · '+(room?.name??'Stairs');
    if(this.heading.textContent!==here)this.heading.textContent=here;
    for(const [id,p] of this.seen){
      const i=state.items.get(id);
      if(!i?.active||i.holderId||i.x!==p.x||i.z!==p.z||(i.level??'ground')!==p.level)this.seen.delete(id);
    }
    state.items.forEach((i,id)=>{
      if(!i.active||i.holderId||this.seen.has(id)||(i.level??'ground')!==level)return;
      const dx=i.x-x,dz=i.z-z;
      if(dx*dx+dz*dz<=6.25&&-Math.sin(yaw)*dx-Math.cos(yaw)*dz>0&&clear(i.x,i.z))
        this.seen.set(id,{level,x:i.x,z:i.z,name:ITEM_NAMES[i.type]??'Item'});
    });
    if(this.target&&room===this.target){this.target=undefined;this.path=[]}
    let caption='MAP  '+here;
    if(this.target){
      const distance=(q:Point)=>q.level===level?Math.hypot(q.x-x,q.z-z):Infinity;
      let best=Infinity,index=0;
      this.path.forEach((q,i)=>{const d=distance(q);if(d<best){best=d;index=i}});
      if(best>2.8&&now>=this.reroute)this.route();
      else if(index)this.path.splice(0,index);
      const q=this.path.find(v=>distance(v)>1.7)??center(this.target);
      const angle=Math.atan2(q.x-x,z-q.z)+yaw;
      const dir=q.level===level?'↑↗→↘↓↙←↖'[(Math.round(angle*4/Math.PI)%8+8)%8]:'⇅';
      caption+='\n'+dir+'  '+titles[this.target.level]+' · '+short(this.target.name);
    }
    if(this.button.textContent!==caption)this.button.textContent=caption;
    if(this.open)this.draw();
  }
  private draw(){
    const c=this.canvas,ctx=c.getContext('2d')!,w=c.clientWidth,h=c.clientHeight;
    if(!w||!h)return;
    if(c.width!==w*2||c.height!==h*2){c.width=w*2;c.height=h*2}
    const f=this.floor,rooms=plans.filter(r=>r.level===f);
    for(const b of this.nav.querySelectorAll<HTMLButtonElement>('button[data-floor]'))b.setAttribute('aria-pressed',String(b.dataset.floor===f));
    const minX=Math.min(...rooms.map(r=>r.minX)),maxX=Math.max(...rooms.map(r=>r.maxX));
    const minZ=Math.min(...rooms.map(r=>r.minZ)),maxZ=Math.max(...rooms.map(r=>r.maxZ));
    const k=Math.min((w-12)/(maxX-minX),(h-10)/(maxZ-minZ)),ox=w/2-(minX+maxX)/2*k,oz=h/2-(minZ+maxZ)/2*k;
    this.hit=(a,b)=>({x:(a-ox)/k,z:(b-oz)/k});
    ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,w,h);
    ctx.translate(ox,oz);ctx.scale(k,k);
    const here=planRoom(this.spot.level,this.spot.x,this.spot.z);
    ctx.lineWidth=1/k;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='600 '+Math.min(2.4,12/k)+'px sans-serif';
    for(const r of rooms){
      const width=r.maxX-r.minX,height=r.maxZ-r.minZ;
      ctx.fillStyle=r===this.target?'#714d25':r===here?'#19665e':'#1c2e37';
      ctx.strokeStyle='#728c96';ctx.fillRect(r.minX,r.minZ,width,height);ctx.strokeRect(r.minX,r.minZ,width,height);
      const p=center(r);
      ctx.fillStyle='#f0f4ee';ctx.save();ctx.translate(p.x,p.z+(['reception','staffroom','f_staff_lounge','f_art','entrance_hall','f_landing'].includes(r.id)?-4.45:0));
      if(r.id==='b_tunnel')ctx.translate(0,3);
      if(width<4||r.id==='b_tunnel')ctx.rotate(-Math.PI/2);
      ctx.fillText(short(r.name),0,0,(r.id==='b_tunnel'?14:width<4?height:width)-1);ctx.restore();
    }
    ctx.fillStyle='#f2dfae';
    if(f==='ground'){
      // Open connections have no door leaf, so mark the breaks separately.
      ctx.fillStyle='#627c83';
      for(const x of [-43,-35,35,45])for(const z of [-15,-12,-3,6,9])ctx.fillRect(x-1.5,z-.2,3,.4);
      for(const x of [-32,32])for(const z of [-13.5,7.5])ctx.fillRect(x-.2,z-1.3,.4,2.6);
      for(const x of [-10,0,10])for(const z of [-12,6])ctx.fillRect(x-1.2,z-.2,2.4,.4);
      ctx.fillRect(-4,8.8,8,.4);ctx.fillStyle='#f2dfae';
    }
    for(const d of ALL_DOORS)if(d.level===f){
      const a=d.axis==='h'?d.width:.5,b=d.axis==='h'?.5:d.width;
      ctx.fillRect(d.x-a/2,d.z-b/2,a,b);
    }
    for(const s of STAIRS)if((s.from===f||s.to===f)&&this.levels.includes(s.from)&&this.levels.includes(s.to)){
      const r=s.rect;
      ctx.fillStyle='#9dc8ec';
      for(let i=0;i<5;i++)ctx.fillRect(r.minX,r.minZ+i*(r.maxZ-r.minZ)/5,r.maxX-r.minX,.45);
    }
    ctx.beginPath();ctx.strokeStyle='#ffbf68';ctx.lineWidth=2/k;
    this.path.forEach((q,i)=>{if(q.level===f){if(this.path[i-1]?.level===f)ctx.lineTo(q.x,q.z);else ctx.moveTo(q.x,q.z)}});
    ctx.stroke();
    const loot=new Set<string>();
    for(const p of this.seen.values())if(p.level===f){
      ctx.fillStyle='#ffcf64';ctx.beginPath();ctx.arc(p.x,p.z,3.5/k,0,Math.PI*2);ctx.fill();loot.add(p.name);
    }
    if(f===this.spot.level){
      ctx.save();ctx.translate(this.spot.x,this.spot.z);ctx.rotate(-this.yaw);ctx.scale(1/k,1/k);
      ctx.fillStyle='#68fce2';ctx.strokeStyle='#041619';ctx.lineWidth=1.6;
      ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,7);ctx.lineTo(0,4);ctx.lineTo(-7,7);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
    }
    const label=(this.target?'Pin · '+this.target.name:'Tap a room to pin')+'   /   '+(loot.size?'● '+[...loot].join(' · '):'Blue steps · Cream doors');
    if(this.status.textContent!==label)this.status.textContent=label;
  }
}
