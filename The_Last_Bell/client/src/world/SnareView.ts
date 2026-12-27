import * as T from 'three';
import type {Snare} from '../../../shared/snares.js';
import {disposeObject} from '../rendering/Renderer.js';
export class SnareView{
 private root=new T.Group();
 private raw='';
 private list:Snare[]=[];
 constructor(scene:T.Scene){
  scene.add(this.root);this.root.name='Bell snares';
  const iron=new T.MeshStandardMaterial({color:0x745746,roughness:.75,metalness:.3});
  for(let i=0;i<3;i++){
   const g=new T.Group();this.root.add(g);
   const rim=new T.Mesh(new T.TorusGeometry(.49,.033,5,24),iron);
   rim.rotation.x=Math.PI/2;g.add(rim);
   const teeth=new T.InstancedMesh(new T.ConeGeometry(.058,.16,4),iron,16);
   for(let j=0;j<16;j++){
    const a=j*Math.PI/8;
    teeth.setMatrixAt(j,new T.Matrix4().makeRotationY(a).multiply(new T.Matrix4().makeRotationX(-.54)).setPosition(.466*Math.sin(a),.067,.466*Math.cos(a)));
   }
   g.add(teeth);
   const plate=new T.Mesh(new T.CylinderGeometry(.21,.26,.05,12),new T.MeshLambertMaterial({color:0x713322,emissive:0xff3814}));
   g.add(plate);
   for(const a of [0,Math.PI/2]){
    const spring=new T.Mesh(new T.BoxGeometry(.96,.027,.06),iron);spring.rotation.y=a;g.add(spring);
   }
   g.visible=false;
  }
 }
 sync(raw:string,time:number,level:string){
  if(raw!==this.raw){this.raw=raw;this.list=raw?JSON.parse(raw):[]}
  this.root.children.forEach((g,i)=>{
   const t=this.list[i];
   g.visible=!!t&&t.level===level&&time<t.expires;
   if(!g.visible)return;
   g.position.set(t.x,t.y+.04,t.z);
   const armed=time>=t.arm;
   g.scale.y=armed?1:.3;
   const plate=g.children[2] as T.Mesh<T.CylinderGeometry,T.MeshLambertMaterial>;
   plate.material.emissiveIntensity=armed?.22+.06*Math.sin(time*3):.035;
  });
 }
 dispose(){this.root.removeFromParent();disposeObject(this.root)}
}
