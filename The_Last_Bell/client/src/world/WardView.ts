import * as T from 'three';
import {countParts,parts,type Ward} from '../../../shared/ward.js';
import type {NetClient} from '../multiplayer/NetClient.js';
import {disposeObject} from '../rendering/Renderer.js';
export class WardView {
 private root=new T.Group();
 private button=document.createElement('button');
 private raw='';
 private burst=new T.Group();
 private end=0;
 data?:Ward;
 private key=(e:KeyboardEvent)=>{
  if(e.code==='KeyR'&&!e.repeat&&!this.button.hidden&&!this.button.disabled&&
   !(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)&&!document.querySelector('dialog[open]'))this.button.click();
 };
 constructor(scene:T.Scene,private net:NetClient,private boom:(own:boolean,hit:boolean)=>void,private chime:()=>void){
  scene.add(this.root,this.burst);this.burst.visible=false;
  const shard=new T.OctahedronGeometry(.085);
  const ice=new T.MeshBasicMaterial({color:0x91fff6});
  for(let i=0;i<12;i++)this.burst.add(new T.Mesh(shard,ice));
  this.button.hidden=true;this.button.className='ward-key';
  this.button.onclick=()=>{if(!this.button.hidden&&!this.button.disabled)this.net.send('ward',{action:this.data?.built?'fire':'build'})};
  document.body.append(this.button);window.addEventListener('keydown',this.key);
 }
 sync(raw:string,time:number,active:boolean,reduced:boolean){
  if(!raw){this.button.hidden=true;return}
  if(raw!==this.raw){
   const w:Ward=JSON.parse(raw),old=this.data;
   this.raw=raw;this.data=w;
   if(!old){
    w.drops.forEach((q,i)=>{
     const m=new T.Group(),c=i<3?0x69f2eb:0xffbb55;
     const metal=new T.MeshLambertMaterial({color:0x584839});
     const light=new T.MeshLambertMaterial({color:c});
     const body=new T.Mesh(i===1?new T.OctahedronGeometry(.16):i===2?new T.IcosahedronGeometry(.14):new T.CylinderGeometry(.085,.1,i===0?.34:.2,8),i===1?light:metal);
     body.position.y=.17;m.add(body);
     for(const h of [.11,.23]){
      const ring=new T.Mesh(new T.TorusGeometry(i===0?.14:.115,.018,5,12),light);
      ring.position.y=h;ring.rotation.x=Math.PI/2;m.add(ring);
     }
     const icon=new T.Mesh(new T.OctahedronGeometry(.06),light);icon.position.y=.26;m.add(icon);
     m.position.set(q.x,q.y-new T.Box3().setFromObject(m,true).min.y,q.z);this.root.add(m);
    });
   }else if(w.shots!==old.shots){
    const own=w.shooter===this.net.sessionId;
    this.boom(own,w.hit);
    const g=this.net.state?.ghost;
    if(g&&w.hit&&!reduced){
      this.end=time+.72;this.burst.position.set(g.x,(g.y??0)+1.1,g.z);
    }
    if(own&&!reduced)this.button.animate([{boxShadow:'0 0 24px 7px #a2fff2'},{boxShadow:'none'}],{duration:340});
   }else if(w.taken!==old.taken||w.built!==old.built||old.until&&!w.until)this.chime();
   this.root.children.forEach((m,i)=>m.visible=!(w.taken&(1<<i)));
  }
  const w=this.data!,n=countParts(w),left=Math.ceil(w.until-time);
  this.burst.visible=time<this.end;
  if(this.burst.visible){
   const a=1-(this.end-time)/.72;
   this.burst.children.forEach((m,i)=>{
    const angle=i*2.4+a*2;
    m.position.set(Math.cos(angle)*a*1.6,(i%5-2)*a*.65+a*a*.5,Math.sin(angle)*a);
    m.scale.set(1-a,3*(1-a),1-a);
   });
  }
  this.button.hidden=!active||!w.taken||(left<=0&&w.shots===3);
  this.button.disabled=left>0||(w.built?!w.ammo:n<3);
  const label=left>0?'Gone · '+left+'s':!w.built?n===3?'Assemble':'Relic '+n+'/3 · ◈ '+w.ammo:w.ammo?'Fire · '+w.ammo:w.shots===3?'Spent':'Find rounds';
  if(this.button.textContent!==label)this.button.textContent=label;
  this.button.classList.toggle('armed',w.built&&!this.button.disabled);
 }
 target(x:number,z:number,level:string,see:(x:number,z:number)=>boolean){
  const w=this.data;if(!w)return;
  for(const [i,q] of w.drops.entries()){
   if(!(w.taken&(1<<i))&&q.level===level&&Math.hypot(q.x-x,q.z-z)<2.2&&see(q.x,q.z))
    return {kind:'ward' as const,id:String(i),label:'Take '+parts[i]};
  }
 }
 dispose(){window.removeEventListener('keydown',this.key);this.button.remove();this.burst.removeFromParent();disposeObject(this.burst);this.root.removeFromParent();disposeObject(this.root)}
}
