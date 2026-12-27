import * as T from 'three';
import {obstacle,type BusSnapshot} from '../../../shared/campus.js';
import {disposeObject} from '../rendering/Renderer.js';

// One camera on the existing GPU context. Roadside geometry is recycled every 12 m.
export class NightRoad{
 private scene=new T.Scene();
 private eye=new T.PerspectiveCamera(60,1,.1,150);
 private scenery=new T.Group();
 private block=new T.Group();
 private lamp=new T.SpotLight(0xffe5b4,260,55,.55,.56,1.3);
 private wheel=new T.Mesh(new T.TorusGeometry(.28,.022,6,28),new T.MeshBasicMaterial({color:0x45505a}));
 private lane=0;
 private dist=0;
 constructor(){
  const scene=this.scene;scene.background=new T.Color(0x26394d);scene.fog=new T.FogExp2(0x30445a,.019);
  scene.add(this.eye,this.scenery,this.block,new T.HemisphereLight(0xbadaff,0x655f61,.94));
  const cube=new T.BoxGeometry();
  const box=(parent:T.Object3D,x:number,y:number,z:number,w:number,h:number,d:number,color:number,lit=false)=>{
   const b=new T.Mesh(cube,lit?new T.MeshBasicMaterial({color}):new T.MeshLambertMaterial({color}));
   b.position.set(x,y,z);b.scale.set(w,h,d);parent.add(b);return b;
  };
  box(scene,0,-.2,-52,80,.3,120,0x182728);
  box(scene,0,-.06,-52,11,.12,120,0x414750);
  const moon=new T.Mesh(new T.SphereGeometry(3,16,12),new T.MeshBasicMaterial({color:0xffefd3,fog:false}));
  moon.position.set(26,20,-79);scene.add(moon);
  for(const sign of [-1,1]){
   box(scene,sign*5.23,.015,-52,.11,.03,120,0xb3aa82);
   box(scene,sign*5.62,.36,-52,.2,.36,120,0x525b60);
   for(let i=0;i<10;i++){
    const z=-12*i-2;
    for(const shift of [0,-6])box(this.scenery,sign*1.75,.011,z+shift,.1,.02,2.9,0xc8c8b8);
    box(this.scenery,sign*5.62,.7,z,.15,.32,.17,0xffc67b,true);
    box(this.scenery,sign*7,3,z,.12,6,.12,0x282e32);
    box(this.scenery,sign*6,6,z,2.2,.12,.22,0x292f32);
    box(this.scenery,sign*5.1,5.91,z,.72,.1,.34,0xffdd9b,true);
    const tree=new T.Mesh(new T.ConeGeometry(3.6,14,7),new T.MeshLambertMaterial({color:0x10251e}));
    tree.position.set(9.5*sign,6,z-4);this.scenery.add(tree);
   }
  }
  this.eye.add(this.lamp,this.lamp.target,this.wheel);
  this.lamp.position.set(0,-.45,0);this.lamp.target.position.set(0,-1.6,-12);
  this.wheel.position.set(0,-.471,-.72);
  box(this.eye,0,-.55,-1,5,.39,.28,0x11171c,true);
  for(const a of [-1,1])box(this.eye,a*.14,-.52,-.72,.28,.026,.03,0x32383b,true);
  for(const side of [-1,1]){
   const dial=new T.Mesh(new T.CircleGeometry(.06,24),new T.MeshBasicMaterial({color:0x253b46}));
   dial.position.set(side*.36,-.37,-.81);this.eye.add(dial);
   box(this.eye,side*.36,-.36,-.8,.006,.072,.014,0xe0944f,true).rotation.z=side*.5;
   box(this.eye,side*.94,0,-.85,.07,1.5,.07,0x11171c,true).rotation.z=side*.14;
  }
  box(this.eye,0,.424,-.82,3,.06,.16,0x11171c,true);
  box(this.block,0,.61,0,3,1.22,.55,0x251f23);
  for(let i=-3;i<=3;i++)box(this.block,i*.4,.69,.29,.23,.77,.04,0xff4828,true).rotation.z=-.35;
  const head=new T.Mesh(new T.SphereGeometry(.26,12,8),new T.MeshBasicMaterial({color:0x07070b}));
  this.block.add(head);head.position.y=2.36;head.scale.y=1.35;
  const coat=new T.Mesh(new T.CylinderGeometry(.33,.55,1.2,10),head.material);
  coat.position.y=1.6;this.block.add(coat);
  for(const a of [-1,1])box(this.block,a*.11,2.37,.25,.05,.025,.03,0xffe6a3,true);
 }
 draw(r:T.WebGLRenderer,j:BusSnapshot){
  this.lane+=(j.lane-this.lane)*.22;this.dist+=(j.distance-this.dist)*.26;
  this.eye.position.set(this.lane*3.5,1.94+.018*Math.sin(this.dist*21),0);
  this.eye.aspect=innerWidth/innerHeight;this.eye.updateProjectionMatrix();
  this.wheel.rotation.z=(this.lane-j.steer)*.6;
  this.scenery.position.z=(this.dist*9)%12;
  this.block.visible=j.hazard<18;
  this.block.position.set(obstacle(j.seed,j.hazard)*3.5,0,-4-9*Math.max(0,(j.hazard+1)*8-this.dist));
  this.lamp.intensity=j.boost?750:240;
  r.render(this.scene,this.eye);
 }
 dispose(){disposeObject(this.scene)}
}
