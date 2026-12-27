import {Extraction} from './Extraction.js';
import * as THREE from 'three';
import {servicePlan,freshService,titles,station,type Stage,type Service} from '../../../shared/service.js';
import type {AudioEngine} from '../audio/AudioEngine.js';
import type {NetClient} from '../multiplayer/NetClient.js';
import {disposeObject} from '../rendering/Renderer.js';

// All permanent progress arrives in the room snapshot. A player can close
// a panel mid-chase without holding an exclusive lock on the controls.
export class ServiceView {
  extraction:Extraction;
  data:Service=freshService(0);
  plan=servicePlan(0);
  private last='';
  private group=new THREE.Group();
  private boxes:THREE.Group[]=[];
  private modal?:HTMLDialogElement;
  private active?:Stage;
  private alarm=new THREE.MeshBasicMaterial({color:0x741f19});
  private nextBell=0;
  constructor(private audio:AudioEngine,private net:NetClient,scene:THREE.Scene){
    scene.add(this.group);this.extraction=new Extraction(scene,net,audio);
    for(const side of [-1,1]){
      const beacon=new THREE.Mesh(new THREE.BoxGeometry(.28,.15,.25),this.alarm);
      beacon.position.set(side*2.75,2.6,21.69);
      this.group.add(beacon);
    }
  }
  sync(raw:string,time:number,motor:boolean,reduced:boolean){
    if(raw && this.last!==raw){
      const before=this.data;
      this.data=JSON.parse(raw);
      if(!this.last||before.seed!==this.data.seed){
        this.plan=servicePlan(this.data.seed);
        this.build();
      }else if(this.data.found!==before.found)this.audio.play('pickup',{subtitle:false});
      if(this.active && this.data[this.active]){this.audio.play('powerUp',{volume:.45,subtitle:false});this.close();}
      if(this.data.errors>before.errors)this.audio.play('powerDown',{volume:.4,subtitle:false});
      this.last=raw;
      this.boxes.forEach((b,i)=>b.visible=!(this.data.found&(1<<i))&&(this.data.mode!=='helicopter'||i<2));
    }
    this.alarm.color.setHex(!motor?0x541e19:reduced||Math.sin(time*5)>0?0xff4a22:0x9b2217);
    if(motor&&time>this.nextBell){
      this.audio.play('bell',{...station.latch,volume:.45,label:'Exit alarm'});
      this.nextBell=time+3.6;
    }
  }
  private build(){
    for(const b of this.boxes){this.group.remove(b);disposeObject(b);}
    this.boxes=this.plan.parts.map((p,i)=>{
      const g=new THREE.Group();
      const paint=new THREE.MeshLambertMaterial({color:[0xbe4226,0x447c82,0xbf872e][i]});
      const steel=new THREE.MeshLambertMaterial({color:0x292e35});
      const mark=new THREE.MeshLambertMaterial({color:0xffdda6});
      const box=(x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material)=>{
        const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);g.add(m);
      };
      const h=i===0?.64:.36;
      box(0,h/2,0,.53,h,.36,paint);
      for(const x of [-.16,.16])box(x,h+.06,0,.05,.15,.08,steel);
      box(0,h+.13,0,.37,.05,.08,steel);
      box(0,h*.63,0,.55,.06,.38,mark);
      if(!i)box(.18,h+.045,.11,.13,.09,.12,steel);
      else for(let j=0;j<=i;j++)box(-.15+j*.15,h*.25,0,.06,.09,.38,steel);
      g.position.set(p.x,0,p.z);this.group.add(g);return g;
    });
  }
  get open(){return !!this.modal?.open||this.extraction.open}
  close(){this.extraction.close();this.modal?.close();this.modal?.remove();this.modal=undefined;this.active=undefined;}
  dispose(){this.close();this.extraction.dispose();this.group.removeFromParent();disposeObject(this.group);}
  show(k:Stage,restore:()=>void){
    if(this.open||(this.data.mode==='helicopter'&&(k==='latch'||k==='jam')))return;
    this.active=k;
    const modal=this.modal=document.createElement('dialog');
    modal.className='service-panel';
    const code=this.plan.codes[k];
    const tones=['A','B','C','D'];
    const dial=k==='latch',reverse=k==='breaker';
    const sequence=reverse?[...code].reverse():code;
    const answer:number[]=[];
    const formula=dial?'Rotate each pin one step clockwise':reverse?'Switch from right to left':k==='wire'?`Trace leads 1–${code.length} to their letters`:'Release the brakes in order';
    const arrow=['↑','→','↓','←'];
    modal.innerHTML='<header>WEST WORKS &nbsp; / &nbsp; '+titles[k]+'</header><p>'+formula+'</p><strong>'+sequence.map(n=>dial?arrow[(n+3)%4]:tones[n]).join('　')+'</strong><output></output><section></section><footer><button>Clear</button><button>Back</button></footer>';
    if(k==='wire'){
      const leads=code.map((end,i)=>{
        const x=32+76*i,y=32+76*end;
        const line='M'+x+' 21 C'+x+' 50 '+y+' 56 '+y+' 86';
        return '<text x="'+x+'" y="16">'+(i+1)+'</text><text x="'+x+'" y="105">'+tones[i]+'</text>'+
          '<path fill="none" d="'+line+'" stroke="#10171a" stroke-width="10"/><path fill="none" d="'+line+'" stroke="'+['#8ed9bc','#efbd71','#98c5f5','#ef9396'][i]+'" stroke-width="4"/>';
      });
      modal.querySelector('strong')!.innerHTML='<svg viewBox="0 0 '+(64+76*(code.length-1))+' 110" aria-label="Wiring diagram" style="display:block;width:100%;height:min(110px,26vh);fill:#fff;font:700 17px monospace;text-anchor:middle"><g>'+leads.join('')+'</g></svg>';
    }
    const readout=modal.querySelector('output')!;
    const paint=()=>{readout.textContent=code.map((_,i)=>answer[i]===undefined?'·':(dial?arrow:tones)[answer[i]]).join('　');};
    paint();
    const finish=()=>{this.close();restore();};
    for(const [i,label] of (dial?arrow:tones.slice(0,code.length)).entries()){
      const btn=document.createElement('button');btn.textContent=label;
      btn.onclick=()=>{
        this.audio.play('fuse',{volume:.3,subtitle:false});
        if(answer.length===code.length){answer.length=0;readout.style.color='';}
        answer.push(i);paint();
        if(answer.length===code.length){
          this.net.send('service',{seed:this.data.seed,stage:k,answer:[...answer]});
          if(k==='wire' && !code.every((n,j)=>n===answer[j])){readout.style.color='#ef9396';return;}
          readout.style.color='#8ed9bc';
          finish();
        }
      };
      modal.querySelector('section')!.append(btn);
    }
    const [clear,back]=modal.querySelectorAll('footer button');
    clear.addEventListener('click',()=>{answer.length=0;readout.style.color='';paint();});
    back.addEventListener('click',finish);
    modal.oncancel=e=>{e.preventDefault();finish();};
    document.body.append(modal);modal.showModal();
  }
}
