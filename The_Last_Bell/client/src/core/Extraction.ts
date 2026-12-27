import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {LEVEL_BY_ID} from '../../../shared/levels.js';
import {routes,pad,type Path,type ExtractionMode} from '../../../shared/extraction.js';
import type {Service} from '../../../shared/service.js';
import type {NetClient} from '../multiplayer/NetClient.js';
import {disposeObject} from '../rendering/Renderer.js';
import type {AudioEngine} from '../audio/AudioEngine.js';

const axes=['gate','air'] as const;
const letters='ABCD';
function axesFor(mode:ExtractionMode):readonly Path[]{
 return mode==='door'?['gate']:mode==='helicopter'?['air']:axes;
}
export class Extraction {
 private root=new T.Group();
 private craft=new T.Group();
 private blades:T.Object3D=new T.Group();
 private loaded=false;
 private deck=new T.Group();
 private fixtures={gate:new T.Group(),air:new T.Group()};
 private paths=routes(0,1);
 private seed=-1;
 private selector=document.createElement('div');
 private panel=document.createElement('dialog');
 private editing?:{path:Path,index:number};
 private nextSound=0;

 selected:Path='gate';
 mode:ExtractionMode='combined';
 private toggle=(e:KeyboardEvent)=>{
  if(e.code==='KeyH'&&!e.repeat&&!this.open&&!this.selector.hidden&&document.pointerLockElement){
   const available=axesFor(this.mode);
   if(available.length<2)return;
   this.selected=this.selected==='gate'?'air':'gate';
  }
 };
 get open(){return this.panel.open}
 close(){this.panel.close();this.editing=undefined}
 constructor(scene:T.Scene,private net:NetClient,private audio:AudioEngine){
  scene.add(this.root);window.addEventListener('keydown',this.toggle);
  this.selector.className='route-tabs';this.selector.hidden=true;
  this.panel.className='service-panel';
  document.querySelector('#hud .hud-obj')?.append(this.selector);
  document.body.append(this.panel);
  this.selector.onpointerdown=e=>e.stopPropagation();
  for(const path of axes){
   const b=document.createElement('button');b.textContent=path==='gate'?'Gate':'Helicopter';b.dataset.path=path;
   b.onclick=e=>{e.stopPropagation();if(axesFor(this.mode).includes(path))this.selected=path};
   this.selector.append(b);
   const g=this.fixtures[path];this.root.add(g);
   this.box(g,0,.47,0,.72,.94,.52,0x363739);
   this.box(g,0,.94,0,.76,.065,.56,path==='air'?0x409492:0xdc9a45);
   this.box(g,0,1.04,0,.44,.14,.31,0x1b2023);
   for(let j=0;j<4;j++)this.box(g,j*.085-.13,1.116,0,.055,.02,.07,0xd5cca6);
   this.box(g,-.28,1.25,-.18,.02,.62,.02,0xababab);
  }
  this.root.add(this.deck);this.deck.position.set(pad.x,LEVEL_BY_ID.roof.y+.012,pad.z);
  const ring=new T.Mesh(new T.RingGeometry(4.1,4.32,40),new T.MeshLambertMaterial({color:0xe1ba61}));
  ring.rotation.x=-Math.PI/2;this.deck.add(ring);
  for(const x of [-1,1])this.box(this.deck,x,0,0,.36,.018,3.8,0xe9e1bf);
  this.box(this.deck,0,0,0,1.7,.018,.36,0xe9e1bf);
  const h=this.craft;this.deck.add(h);h.add(this.blades);
  const pod=(x:number,y:number,z:number,a:number,b:number,c:number,color:number)=>{
   const m=new T.Mesh(new T.SphereGeometry(1,16,10),new T.MeshPhongMaterial({color}));
   m.scale.set(a,b,c);m.position.set(x,y,z);h.add(m)
  };
  pod(0,1.68,0,1.44,1.29,2.65,0xd89932);pod(0,1.93,1.04,1.37,.94,1.71,0x243c47);
  pod(0,2.8,-.55,.86,.46,1.54,0x52595a);
  this.box(h,0,2,-4.45,.43,.52,5.9,0xc5923b).rotation.x=.09;
  this.box(h,0,2.93,-7.1,.14,1.75,.73,0xc5923b).rotation.x=-.32;
  this.box(h,0,3.29,0,.17,.6,.17,0x313637);
  this.blades.position.y=3.61;
  for(const side of [-1,1]){
   this.box(h,side*1.06,.07,0,.13,.14,4.32,0x34383c);
   for(const z of [-1,1])this.box(h,side*.95,.46,z,.1,.86,.1,0x34383c).rotation.z=side*.31;
   this.box(h,side*1.389,1.64,-.32,.055,1.41,1.15,0x1d292d);
   this.box(h,side*1.42,1.36,-.32,.055,.2,.72,0xe1e5ce);
   this.box(h,side*1.42,1.36,-.32,.055,.72,.2,0xe1e5ce);
   this.box(this.blades,0,0,0,11,.046,.19,0x24272a).rotation.y=side*Math.PI/4;
  }
  for(const x of [-1,1])for(const z of [-1,1]){
    const lamp=new T.Mesh(new T.CylinderGeometry(.12,.14,.17,8),new T.MeshBasicMaterial({color:0xff572d}));
    lamp.position.set(x*3.6,.085,z*3.6);this.deck.add(lamp)
  }
  const lamp=new T.Mesh(new T.SphereGeometry(.17,10,6),new T.MeshBasicMaterial({color:0xfff3c4}));
  lamp.position.set(0,1.22,2.51);h.add(lamp);
  this.root.visible=false;
 }
 private async loadCraft(){
  if(this.loaded)return;
  this.loaded=true;
  try{
    const {scene}=await new GLTFLoader().loadAsync('/models/Fenice.glb');
    const rotor=scene.getObjectByName('FeniceRotor');
    if(!rotor||this.root.userData.retired){disposeObject(scene);return}
    scene.name='AW249 Fenice';
    scene.scale.setScalar(.69);
    scene.position.y=1.39;
    scene.rotation.y=Math.PI/2;
    const lamp=new T.Mesh(new T.SphereGeometry(.095,8,6),new T.MeshBasicMaterial({color:0xffedaf}));
    lamp.position.set(0,-.6,5.31);scene.add(lamp);
    for(const sign of [-1,1]){
      const led=new T.Mesh(new T.SphereGeometry(.077,6,5),new T.MeshBasicMaterial({color:sign===1?0xff3022:0x42ff8e}));
      led.position.set(sign*2.36,-.69,.29);scene.add(led);
    }
    for(const child of [...this.craft.children]){child.removeFromParent();disposeObject(child)}
    this.craft.add(scene);this.blades=rotor;
  }catch{console.warn('Using backup rescue aircraft')}
 }
 private box(g:T.Object3D,x:number,y:number,z:number,w:number,h:number,d:number,color:number){
  const b=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color}));
  b.position.set(x,y,z);g.add(b);return b;
 }
 current(s:Service,path:Path){return this.paths[path][s[path]]}
 total(path:Path){return this.paths[path].length}
 sync(s:Service,time:number,level:string,power:boolean){
  const mode:ExtractionMode=s.mode??'combined';
  if(s.seed!==this.seed||mode!==this.mode){this.seed=s.seed;this.mode=mode;this.paths=routes(s.seed,s.party,mode)}
  const available=axesFor(mode);
  if(!available.includes(this.selected))this.selected=available[0];
  this.root.visible=power;this.selector.hidden=!power||available.length<2;
  this.deck.visible=mode!=='door'&&level==='roof';this.craft.visible=false;
  if(this.editing&&(!available.includes(this.editing.path)||this.editing.index!==s[this.editing.path]))this.close();
  if(!power){this.audio.rescueSound(0);return}
  for(const [i,path] of axes.entries()){
   const enabled=available.includes(path),q=this.current(s,path),g=this.fixtures[path];
   g.visible=enabled&&!!q&&q.level===level;
   if(g.visible)g.position.set(q.x,LEVEL_BY_ID[q.level].y,q.z);
   const b=this.selector.children[i];
   if(b){(b as HTMLButtonElement).hidden=!enabled;b.classList.toggle('chosen',path===this.selected)}
  }
  this.deck.visible=mode!=='door'&&level==='roof';
  if(mode!=='door'&&!this.loaded&&(s.air>0||s.eta>0))void this.loadCraft();
  const left=s.eta-time;
  this.craft.visible=mode!=='door'&&s.eta>0&&left<19;
  const lift=Math.max(0,left)/19;
  this.craft.position.set(0,16*lift,32*lift*lift);
  this.blades.rotation.y=time*14;
  if(time>=this.nextSound){
   this.audio.rescueSound(this.deck.visible&&this.craft.visible?1-lift:0);
   this.nextSound=time+.16;
  }
 }
 flyout(camera:T.PerspectiveCamera,t:number){
  this.root.visible=this.deck.visible=this.craft.visible=true;
  this.craft.position.set(0,t*t*1.2,t*t*.8);
  this.blades.rotation.y=t*18;
  camera.position.set(pad.x+10,LEVEL_BY_ID.roof.y+3+t,pad.z+6);
  camera.lookAt(pad.x,LEVEL_BY_ID.roof.y+1.5+t*t*1.2,pad.z+t*t*.8);
 }
 target(s:Service,time:number,level:string,x:number,z:number,can:(x:number,z:number)=>boolean){
  if(!this.root.visible)return;
  if(this.mode!=='door'&&level==='roof'&&s.eta>0&&time>=s.eta&&Math.hypot(x-pad.x,z-pad.z)<2.85)
   return {kind:'service' as const,id:'air',label:'Board helicopter'};
  for(const path of axesFor(this.mode)){
   const q=this.current(s,path);
   if(q&&q.level===level&&Math.hypot(x-q.x,z-q.z)<2.5&&can(q.x,q.z))
    return {kind:'service' as const,id:path,label:q.label};
  }
 }
 use(s:Service,path:Path,restore:()=>void){
  if(this.open||!axesFor(this.mode).includes(path))return;
  const index=s[path],q=this.current(s,path);
  const submit=(code:string)=>this.net.send('extract',{path,index,seed:s.seed,code});
  this.selected=path;
  if(!q?.code){submit('');return}
  document.exitPointerLock?.();this.editing={path,index};
  const d=this.panel;
  d.innerHTML='<header>'+q.label+'</header><p>'+(q.reverse?'Read right to left':'Read left to right')+'</p><strong></strong><output></output><section></section><footer><button>Back</button></footer>';
  const seq=[...q.code].map(k=>letters[+k]);
  d.querySelector('strong')!.textContent=(q.reverse?seq.reverse():seq).join(' ');
  let attempt='';
  const out=d.querySelector('output')!;
  out.textContent='·'.repeat(q.code.length);
  d.querySelector('button')!.onclick=()=>{this.close();restore()};
  for(const [i,l] of [...letters].entries()){
   const b=document.createElement('button');b.textContent=l;d.querySelector('section')!.append(b);
   b.onclick=()=>{
    attempt+=i;
    if(!q.code.startsWith(attempt)){attempt='';out.textContent='Retry';return}
    out.textContent='✓'.repeat(attempt.length);
    if(attempt===q.code){submit(attempt);this.close();restore()}
   };
  }
  d.showModal();
 }
 dispose(){window.removeEventListener('keydown',this.toggle);this.audio.rescueSound(0);this.close();this.panel.remove();this.selector.remove();this.root.removeFromParent();disposeObject(this.root)}
}
