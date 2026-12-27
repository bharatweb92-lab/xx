import {NightRoad} from './NightRoad.js';
import {route} from '../../../shared/campusRoute.js';
import * as T from 'three';
import {upper,lockers,height,blocks,trees,coach,sites,gate,bay,range,visible,journey,obstacle,type Point,type BusSnapshot} from '../../../shared/campus.js';
import type {NetClient} from '../multiplayer/NetClient.js';
import {disposeObject} from '../rendering/Renderer.js';
import {ItemType} from '../../../shared/constants.js';
const icons={Hose:103,Coolant:101,Tyre:100,Cell:ItemType.BATTERY,Fuel:101,Relay:102,Belt:103,Motor:104,Key:ItemType.BUS_KEY};
const signal=['◆','▲','●','■'];
const shades=['#f6c27a','#8cd4cc','#d8aee4','#f3e5ce'];
export class Campus {
 root=new T.Group();
 private shutter=new T.Group();
 private parts=new T.Group();
 private rebuildParts(){
  disposeObject(this.parts);this.parts.clear();
  for(const {stop:s} of this.data.jobs??[]){
   if(s.name==='Bus'||s.name==='Exit gate')continue;
   const g=new T.Group();this.parts.add(g);g.position.set(s.x,height(s.x,s.z)+.03,s.z);
   const metal=0x858b89,black=0x24282c,gold=0xd99b43;
   const shape=(geom:T.BufferGeometry,x:number,y:number,z:number,c:number)=>{
    const m=new T.Mesh(geom,new T.MeshLambertMaterial({color:c,emissive:c,emissiveIntensity:.13}));m.position.set(x,y,z);g.add(m);return m;
   };
   const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:number)=>shape(new T.BoxGeometry(w,h,d),x,y,z,c);
   const ring=(r:number,t:number,y:number,c:number)=>shape(new T.TorusGeometry(r,t,10,32),0,y,0,c);
   switch(s.cargo){
    case 'Tyre':
     ring(.44,.16,.6,0x202229);
     shape(new T.CylinderGeometry(.31,.31,.22,20),0,.6,0,metal).rotation.x=Math.PI/2;
     for(const sign of [-1,1]){
      const rim=ring(.29,.026,.6,gold);rim.position.z=sign*.12;
      for(let n=0;n<5;n++)shape(new T.CylinderGeometry(.049,.049,.03,8),Math.cos(n*1.257)*.16,.6+Math.sin(n*1.257)*.16,sign*.11,black).rotation.x=Math.PI/2;
     }break;
    case 'Belt':case 'Hose':
     for(let i=0;i<3;i++)ring(.37,.044,.045+i*.085,s.cargo==='Belt'?black:0x94502a).rotation.x=Math.PI/2;
     box(.36,.13,0,.12,.26,.14,gold);break;
    case 'Cell':
     box(0,.22,0,.69,.44,.38,0x344759);box(0,.46,0,.73,.07,.4,black);
     for(const a of [-1,1])box(a*.22,.54,0,.11,.09,.1,a<0?metal:0xe63920);
     box(0,.2,.2,.34,.19,.02,gold);break;
    case 'Fuel':case 'Coolant':
     box(0,.33,0,.56,.66,.29,s.cargo==='Fuel'?0xb83b22:0x309293);
     for(const a of [-1,1]){
      box(a*.13,.74,0,.05,.16,.09,black);
      box(0,.34,.152,.04,.48,.018,gold).rotation.z=a*.75;
     }
     box(0,.82,0,.31,.05,.09,black);box(.22,.7,0,.084,.11,.1,metal);break;
    case 'Motor':
     shape(new T.CylinderGeometry(.3,.3,.7,14),0,.3,0,metal).rotation.z=Math.PI/2;
     for(let i=-2;i<=2;i++)box(i*.11,.4,0,.046,.45,.54,black);
     box(.4,.3,0,.17,.14,.14,gold);break;
    case 'Key':
     box(0,.025,0,.58,.05,.4,0x753d22);
     ring(.084,.019,.072,gold).rotation.x=Math.PI/2;box(.16,.07,0,.23,.031,.04,gold);box(.23,.07,.04,.06,.031,.09,gold);break;
    default:
     box(0,.45,0,.72,.9,.45,0x475459);box(0,.62,-.24,.58,.33,.04,black);
     for(let i=-1;i<=1;i++)box(i*.16,.62,-.28,.1,.14,.04,i?metal:gold);
     box(0,.93,0,.74,.06,.47,gold);
   }
  }
 }

 private door=new T.Group();
 private wheels:T.Mesh[]=[];
 private trail:Point[]=[];
 private repath=0;
 private turn?:Point;
 bearing(p:Point,time:number){
  if(time>=this.repath||!this.turn){
   this.repath=time+.36;
   if(!this.trail.length||range(this.trail[0],p)>6)this.trail=route(p,this.stop);
   while(this.trail.length&&range(this.trail[0],p)<1.3)this.trail.shift();
   this.turn=this.stop;
   for(let i=0;i<Math.min(11,this.trail.length);i++){
    if(!visible(p,this.trail[i]))break;
    this.turn=this.trail[i];
   }
   if(range(p,this.stop)<9&&visible(p,this.stop))this.turn=this.stop;
  }
  return this.turn;
 }
 get carriedBy(){
  const id=this.job?.carrier;
  if(!id)return '';
  return id===this.net.sessionId?'You':this.net.state?.players.get(id)?.name??'';
 }
 private jobsButton=document.createElement('button');
 private board=document.createElement('dialog');
 private stage=-1;
 private get job(){
   const jobs=this.data.jobs??[];
   return jobs.find(a=>a.carrier===this.net.sessionId)??jobs.find(a=>a.stop.stage===this.stage)??jobs.find(a=>!a.carrier)??jobs[0];
 }
 private seen=new Set<number>();
 toggleBoard(){if(this.board.open)this.board.close();else this.showBoard()}
 private showBoard(){
   const d=this.board,j=this.data,p=this.net.state?.players.get(this.net.sessionId);
   if(!p||this.open||this.driving)return;
   document.exitPointerLock?.();d.replaceChildren();
   const col=document.createElement('div'),canvas=document.createElement('canvas');
   canvas.width=720;canvas.height=600;d.append(canvas,col);
   const c=canvas.getContext('2d')!;
   c.fillStyle='#101c23';c.fillRect(0,0,720,600);
   c.translate(360,300);c.scale(4,4);
   c.font='bold 4.4px sans-serif';c.textAlign='center';
   for(const site of [...sites,upper,gate]){
     const {x,z,name}=site;
     if(sites.includes(site)){
       c.fillStyle=site.name===this.stop.name||site.name==='Garage'&&this.stop.name==='Bus'?'#795624':'#263e49';
       c.fillRect(x-20,z-15,40,30);
     }
     c.fillStyle='#f5e7ce';c.fillText(name,x,z+1);
   }
   c.fillStyle='#799199';for(const b of blocks)c.fillRect(b.minX,b.minZ,Math.max(.6,b.maxX-b.minX),Math.max(.6,b.maxZ-b.minZ));
   const dot=(a:Point,color:string,r=1.6)=>{c.fillStyle=color;c.beginPath();c.arc(a.x,a.z,r,0,7);c.fill()};
   for(const a of j.jobs??[])if(this.seen.has(a.index)||a.stop.name==='Bus')dot(a.stop,'#ffbd41',2);
   this.net.state?.players.forEach(a=>{if(a.connected)dot(a,'#79c9dc')});dot(p,'white',2);
   const close=document.createElement('button');close.textContent='Close  ×';close.onclick=()=>d.close();col.append(close);
   const title=document.createElement('strong');col.append(title);
   title.textContent=((p.y??0)>3?'Upper lab':sites.find(a=>Math.abs(a.x-p.x)<20&&Math.abs(a.z-p.z)<15)?.name??'Grounds')+' · '+(j.completed??0)+'/'+j.total;
   for(const a of j.jobs??[]){
     const b=document.createElement('button');b.classList.toggle('tracked',a===this.job);
     b.textContent=a.stop.label+' · '+a.stop.name+(a.carrier?' / '+(a.carrier===this.net.sessionId?'You':this.net.state?.players.get(a.carrier)?.name??'Team'):'');
     b.disabled=!!this.inventory.length&&a.carrier!==this.net.sessionId;
     b.onclick=()=>{this.stage=a.stop.stage;this.key='';d.close()};col.append(b);
   }
   const legend=document.createElement('small');legend.textContent='White · You    Blue · Team    Gold · Found';col.append(legend);
   d.showModal();
 }
 hide(id:string){this.net.send('journey',{step:this.data.step,hide:Number(id.split('-')[1])})}
 private key='';
 private panel=document.createElement('dialog');
 private road=document.createElement('section');
 private highway?:NightRoad;
 private note=document.createElement('div');
 private data:BusSnapshot={...journey(),seed:0,stop:{...bay,stage:0,label:'Inspect',code:'',cargo:''},carrier:'',cargo:'',fitted:0};
 private active=-1;
 private drawAt=0;
 private busLight=new T.MeshBasicMaterial({color:0x4e4132});
 constructor(scene:T.Scene,private net:NetClient,private sound:(pickup:boolean)=>void){
  this.jobsButton.className='jobs46 plan-trigger';this.jobsButton.textContent='Map · Jobs';this.jobsButton.onclick=()=>this.showBoard();
  this.board.onkeydown=e=>{if(e.code==='KeyM'&&!e.repeat){e.stopPropagation();this.board.close()}};this.board.className='map46';document.body.append(this.board);
  document.querySelector('#hud .hud-info')?.prepend(this.jobsButton);
  this.root.add(new T.HemisphereLight(0xc0ddff,0x8a7762,.66));

  scene.add(this.root);this.root.add(this.parts,this.door,this.shutter);
  this.panel.className='bell-task';this.road.className='bell-drive';this.road.hidden=true;
  document.body.classList.add('bus-run');document.body.append(this.panel,this.road);
  this.road.append(this.note);
  const pad=document.createElement('div');this.road.append(pad);
  for(const [i,name] of ['◀ Left','Centre','Right ▶','Boost'].entries()){
   const b=document.createElement('button');b.textContent=name;pad.append(b);
   b.onclick=()=>this.net.send('journey',{step:this.data.step,lane:i-1,boost:i===3});
  }
  const batch=new Map<string,{m:T.Matrix4;c:T.Color}[]>();
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,light=false)=>{
   const key=[Math.floor(x/32),Math.floor(z/32),Number(light)].join(',');
   if(!batch.has(key))batch.set(key,[]);
   const m=new T.Matrix4().makeScale(w,h,d);m.setPosition(x,y,z);
   batch.get(key)!.push({m,c:new T.Color(c)});
  };
  const solid=(parent:T.Group,x:number,y:number,z:number,w:number,h:number,d:number,c:number)=>{
   const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color:c}));m.position.set(x,y,z);parent.add(m);return m;
  };
  box(0,-.17,0,181,.3,151,0x34463d);
  for(const x of [-28,28]){
   box(x,-.05,0,10,.1,150,0x424850);
   for(let z=-72;z<75;z+=6)box(x,.012,z,.16,.015,2.4,0xc8bd93);
  }
  for(const z of [-24,24])box(0,-.043,z,179,.1,7,0x424850);
  box(29,-.12,93,10,.2,38,0x424850);
  box(0,0,0,30,.04,32,0x465c5c);
  for(const side of [-1,1]){
   box(14*side,.031,0,.1,.02,30,0xeddfbc);box(0,.031,15*side,28,.02,.1,0xeddfbc);
   box(0,3.4,15*side,3,1.6,.14,0xccccbb);box(0,2.94,14.78*side,1,.14,.48,0xb84524);
  }
  for(const b of blocks.slice(0,-trees.length-1)){
   const x=(b.maxX+b.minX)/2,z=(b.maxZ+b.minZ)/2,w=b.maxX-b.minX,d=b.maxZ-b.minZ;
   if(z===75){
    box(-32.75,1.35,75,114.5,2.7,.5,0x515863);
    box(61.75,1.35,75,56.5,2.7,.5,0x515863);continue;
   }
   if(w>1.59&&w<1.61){
    box(x,1.1,z,w,2.2,d,0x293942);
    for(const side of [-1,1]){
     box(x+side*.39,1.09,z-.51,.75,2.1,.05,0x466063);
     for(let k=0;k<4;k++)box(x+side*.39,1.91-k*.065,z-.55,.48,.03,.04,0x17232c);
     box(x+side*.1,1.1,z-.58,.05,.25,.09,0xffcf82,true);
    }continue;
   }
   const bench=d>1&&w>1;
   if(bench){box(x,.9,z,w,.15,d,0x996447);for(const a of [-4,0,4])box(x+a,.42,z,.23,.84,1,0x44434a);continue}
   const exterior=Math.abs(x)>89||Math.abs(z)>74;
   box(x,.69,z,w,1.38,d,exterior?0x464d57:0x375760);
   box(x,exterior?2:2.74,z,w,exterior?1.24:2.72,d,exterior?0x676151:0x9e9e8b);
  }
  // North computer gallery with a shared walkable incline.
  for(let k=0;k<64;k++)box(-42.125-k*.25,(k+.5)*.06875-.05,-69.5,.25,.1,10.1,0x8a8c85);
  box(-68,4.31,-69.5,20,.18,10.1,0x7b8585);
  box(-68,8.35,-69.5,20,.24,10.2,0x354652);
  for(const z of [-74.5,-64.5])box(-68,4.96,z,20,1.12,.26,0x455452);
  for(let i=0;i<5;i++){
   box(-76+i*3,5.35,-74,2.4,.2,1.1,0x8f6a50);
   box(-76+i*3,5.93,-74,1.1,.87,.3,0x17212a);
   box(-76+i*3,5.96,-73.83,.93,.64,.05,i===3?0x76aa93:0x2c4048,true);
  }
  box(-77.95,6.25,-69.5,.24,4,10,0x3b535a);
  for(let i=0;i<14;i++)solid(this.shutter,57,.11+i*.205,53.72,3.25,.2,.08,i%2?0x4e5963:0x737e82);
  for(const {x,z} of trees){
   box(x,2.6,z,.85,5.2,.85,0x453833);
   const tree=new T.Mesh(new T.ConeGeometry(2.74,8.6,7),new T.MeshLambertMaterial({color:0x274337}));
   tree.position.set(x,6.2,z);tree.rotation.z=Math.sin(z)*.08;this.root.add(tree);
   if(Math.abs(x)<40){
    box(x+.6,2.5,z,.18,5,.18,0x42505b);
    box(x+.6,5,z+.86,.21,.22,1.9,0x75858e);
    box(x+.6,4.84,z+1.64,.58,.15,.84,0xffd397,true);
    const glow=new T.Mesh(new T.CircleGeometry(3.3,18),new T.MeshBasicMaterial({color:0xfeba73,opacity:.095,transparent:true,depthWrite:false}));
    glow.rotation.x=-Math.PI/2;glow.position.set(x,.037,z+1.6);this.root.add(glow);
   }
  }
  for(const [i,{x,z,name}] of sites.entries()){
   box(x,.008,z,40,.04,30,0x606464);
   box(x,4.24,z,41,.28,31,0x373e48);
   for(const side of [-1,1]){
    box(x,3.62,z+side*15,4,1,.4,0x272f32);
    box(x,3.03,z+side*15,3.3,.11,.44,0xe2c17f,true);
    box(x+side*20,3.63,z,.4,.94,3.4,0x333638);
    for(let a=-16;a<=16;a+=8){
     if(!a)continue;
     box(x+a,2.35,z+side*15.24,4.3,1.55,.06,(a+i)%7?0x273a48:0xe3bf79,(a+i)%7===0);
     box(x+a,2.35,z+side*15.29,.1,1.57,.06,0x55646a);
     box(x+a,1.56,z+side*15.3,4.55,.13,.26,0x66645a);
    }
    for(let a=-1;a<=1;a++){
     box(x+side*12.5,4.03,z+a*10,4,.1,.34,(i+a)%3?0x95c1c1:0x604536,true);
     box(x+side*19.65,2.36,z+6+a*1.4,.12,1.7,1.15,0x292e35);
     for(let k=0;k<4;k++)box(x+side*19.55,2.7-k*.26,z+6+a*1.4,.09,.13,.87,0x745440+k*0x090700);
    }
   }
   for(const side of [-1,1])for(let k=-1;k<=1;k++){
    const u=x+side*11+k*3,v=z+7;
    if(i===0||i===6){
     box(u,1.31,v,.12,.68,.16,0x1f2931);box(u,1.54,v,1.1,.65,.12,0x22282c);
     box(u,1.54,v-.07,.93,.51,.02,k===0?0x85b9b0:0x172734,k===0);box(u,1,v-.4,.8,.05,.22,0x262c2c);
    }else if(i===1||i===3||i===5){
     for(let n=0;n<6;n++)box(u+n*.15,1.2,v,.13,.45,.33,[0x9b6747,0x577482,0x786041][n%3]);
    }else{
     box(u,1.24,v,1.6,.53,.85,0x893a24);
     for(let n=0;n<3;n++)box(u,1.08+n*.16,v-.43,1.4,.03,.06,0xc8ada0);
    }
   }
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
   const ctx=canvas.getContext('2d')!;ctx.fillStyle='#152730';ctx.fillRect(0,0,512,96);ctx.fillStyle='#ffe1a7';ctx.textAlign='center';ctx.font='bold 46px sans-serif';ctx.fillText(name.toUpperCase(),256,65);
   const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
   for(const a of [-1,1]){
    const plaque=new T.Mesh(new T.PlaneGeometry(4,.75),new T.MeshBasicMaterial({map}));
    plaque.position.set(x,3.62,z+a*15.22);plaque.rotation.y=a===1?0:Math.PI;this.root.add(plaque);
   }
  }
  const {x,z}=coach;
  box(x,1.18,z,3,1.58,11,0xd69c21);box(x,2.47,z,2.94,1.1,10.96,0x152433);
  box(x,3.12,z,3.1,.24,11.18,0xe7b64c);
  for(const side of [-1,1]){
   box(x+side*1.51,1.6,z,.035,.15,10.96,0x262931);
   for(let k=-5;k<=5;k++)box(x+side*1.48,2.49,z+k,.085,1.06,.1,0xffbc33);
   box(x, .55,z+side*5.55,3.1,.26,.23,0x42434a);
   const lamp=new T.Mesh(new T.BoxGeometry(.62,.28,.15),this.busLight);
   lamp.position.set(x+side,1.15,z+5.54);this.root.add(lamp);
   for(const a of [-1,1]){
    const wheel=new T.Mesh(new T.CylinderGeometry(.67,.67,.44,16),new T.MeshLambertMaterial({color:0x151619}));
    wheel.rotation.z=Math.PI/2;wheel.position.set(x+1.4*side,.69,z+3.6*a);this.root.add(wheel);
    if(side===-1)this.wheels.push(wheel);
   }
  }
  for(let a=-4;a<=4;a++)solid(this.door,gate.x+a,1.64,74.6,.15,3.3,.15,0x202830);
  solid(this.door,gate.x,1.46,74.6,9,.25,.2,0xd78822);
  // Gate opening in the perimeter, aligned with the extraction road.
  for(const [key,list] of batch){
   const mesh=new T.InstancedMesh(new T.BoxGeometry(),key.endsWith(',1')?new T.MeshBasicMaterial():new T.MeshLambertMaterial(),list.length);
   list.forEach(({m,c},i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)});this.root.add(mesh);
  }

 }
 get open(){return this.board.open||this.panel.open||!this.road.hidden}
 get stop(){return this.job?.stop??this.data.stop}
 get fitted(){return this.data.fitted}
 get inventory(){
  const name=this.job?.cargo;
  return name&&this.job?.carrier===this.net.sessionId?[{type:icons[name],name}]:[];
 }
 get seated(){return this.data.seats.includes(this.net.sessionId)}
 get driving(){return !!this.data.driver}
 target(p:Point){
  const l=lockers.findIndex(a=>range(a,p)<1.55&&visible(p,a));
  if(l>=0&&!this.open&&!this.seated)return {kind:'hide' as const,id:'campus-'+l,label:'Hide in locker'};
  if(!this.open&&!this.inventory.length&&range(p,this.stop)>2.7){
   const nearby=this.data.jobs?.find(a=>!a.carrier&&range(a.stop,p)<2.6&&visible(a.stop,p));
   if(nearby){this.stage=nearby.stop.stage;this.key='';return null}
  }
  const s=this.stop;
  if(!this.key||!s||this.open||range(s,p)>2.7||!visible(p,s))return null;
  const id=this.job?.carrier,owner=id&&this.net.state?.players.get(id);
  if(owner&&range(owner,p)>4)return {kind:'coach' as const,id:'bus',label:'Wait for '+owner.name,info:true};
  return {kind:'coach' as const,id:'bus',label:this.seated?'Step out':s.label};
 }
 use(){
  const s=this.stop,step=this.data.step,job=this.job?.index;
  if(!this.key||!s||this.open)return;
  const submit=(code:string)=>{this.net.send('journey',{step,job,code});this.panel.close()};
  if(!s.code){submit('');return}
  const d=this.panel;document.exitPointerLock?.();d.replaceChildren();
  const title=document.createElement('strong'),pattern=document.createElement('p'),pad=document.createElement('div'),close=document.createElement('button');
  close.textContent='Back';close.onclick=()=>d.close();
  let attempt='',hidden=false;
  const replay=document.createElement('button');replay.textContent='Replay';
  let timer=0;
  replay.onclick=()=>{clearTimeout(timer);hidden=false;display();timer=window.setTimeout(()=>{hidden=true;display()},2600)};
  d.onclose=()=>clearTimeout(timer);
  const reverse=s.stage===6||s.stage===8;
  const answer=reverse?s.code.split('').reverse().join(''):s.code;
  title.textContent=s.label+(reverse?' · Right to left':' · Left to right');
  function display(){
   pattern.replaceChildren(...Array.from(answer,(k,i)=>{
    const el=document.createElement('span');el.style.color=shades[+k];el.textContent=(reverse?answer.length-1-i:i)<attempt.length?'✓':hidden?'·':signal[+k];return el;
   }));
  }
  replay.click();
  signal.forEach((symbol,i)=>{
   const b=document.createElement('button');b.textContent=symbol;b.style.color=shades[i];pad.append(b);
   b.onclick=()=>{attempt+=i;if(!s.code.startsWith(attempt)){attempt='';title.textContent=reverse?'Retry · Right to left':'Retry · Left to right'}
    display();if(attempt===s.code)submit(attempt)};
  });
  d.append(title,pattern,pad,replay,close);d.showModal();
 }
 sync(raw:string,p:Point,time:number){
  if(raw&&raw!==this.key){
   const previous=this.data;this.key=raw;this.data=JSON.parse(raw);
   const j=this.data;
   if(previous.completed!==j.completed||previous.seed!==j.seed){
    this.rebuildParts();
    if(this.board.open)this.board.close();
   }
   const index=this.job?.index??j.step;
   this.wheels.forEach((w,i)=>w.visible=i<j.fitted);
   if(index!==this.active||previous.seed!==j.seed){

    if(this.active>=0)this.sound(this.inventory.length>0);
    this.active=index;this.trail=[];this.turn=undefined;this.panel.close();
    const s=this.stop;
    this.stage=s.stage;
    this.shutter.position.y=s.stage>=8?3.1:0;
    this.door.position.y=s.stage>=9?4:0;
    this.busLight.color.setHex(s.stage>=6?0xffdfad:0x4e4132);
   }
   this.road.hidden=!this.driving;
  }
  for(const a of this.data.jobs??[])if(range(a.stop,p)<7&&visible(p,a.stop))this.seen.add(a.index);
  if(this.panel.open&&(range(this.stop,p)>2.8||(this.net.state?.players.get(this.net.sessionId)?.state??0)===1))this.panel.close();
  
  
  if(this.driving&&document.pointerLockElement)document.exitPointerLock();
  if(this.driving&&time>=this.drawAt){
   this.drawAt=time+.04;this.paint();
  }
 }
 renderDrive(renderer:T.WebGLRenderer){
   this.highway??=new NightRoad();this.highway.draw(renderer,this.data);
 }
 private paint(){
  const j=this.data,driver=j.driver===this.net.sessionId;
  const lane=['Left','Centre','Right'][obstacle(j.seed,j.hazard)+1];
  this.note.textContent=(j.blocked?'Blocked · change lane':j.hazard===18?'Clear road':lane+' blocked')+' · '+Math.floor(j.distance/145*100)+'%'+(j.charge?' · Slowed':'')+(driver?'':' · Passenger');
  this.road.querySelectorAll('button').forEach((b,i)=>{b.hidden=i===3?driver&&j.seats.length>1:!driver;b.disabled=i===3&&j.recharge>0;if(i===3)b.textContent=j.boost?'Lights on':j.recharge?'Ready in '+Math.ceil(j.recharge)+'s':'Boost';b.classList.toggle('active',i===j.steer+1)});
 }
 dispose(){this.highway?.dispose();this.jobsButton.remove();this.board.close();this.board.remove();document.body.classList.remove('bus-run');this.panel.close();this.panel.remove();this.road.remove();this.root.removeFromParent();disposeObject(this.root)}
}
