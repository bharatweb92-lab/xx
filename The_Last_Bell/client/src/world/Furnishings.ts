import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRAWERS} from '../../../shared/drawers.js';
import {FURNITURE_DEFS} from '../../../shared/map.js';
import {LEVEL_HIDING_SPOTS,LEVEL_SEARCHABLES} from '../../../shared/levels.js';
import type {BuiltSchool} from './SchoolBuilder.js';

type Kind='desk'|'piano'|'cabinet'|'chest';
type Placement={parent:T.Object3D,x:number,z:number,w:number,h:number,d:number,angle:number};
const turn=Math.PI/2;
const loader=new GLTFLoader();
// Reuse downloaded data across rematches. GPU objects belong to one scene only.
const sources=new Map<Kind,Promise<ArrayBuffer>>();
function source(kind:Kind){
  let data=sources.get(kind);
  if(!data){
    data=fetch('/models/'+kind+'.glb').then(r=>{
      if(!r.ok)throw Error(String(r.status));
      return r.arrayBuffer();
    }).catch(err=>{sources.delete(kind);throw err});
    sources.set(kind,data);
  }
  return data;
}

export class Furnishings{
  private groups=new Map<Kind,Placement[]>();
  constructor(private root:T.Group){}
  put(kind:Kind,parent:T.Object3D,x:number,z:number,w:number,h:number,d:number,angle=0){
    if(!this.groups.has(kind))this.groups.set(kind,[]);
    this.groups.get(kind)!.push({parent,x,z,w,h,d,angle});
  }
  // All footprints on the floor share one soft, depth-tested shadow pass.
  private contact(){
    const all=[...this.groups.values()].flat();
    if(!all.length||typeof document==='undefined')return;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const gradient=ctx.createRadialGradient(32,32,0,32,32,32);
    gradient.addColorStop(0,'rgba(0,0,0,.6)');
    gradient.addColorStop(.57,'rgba(0,0,0,.38)');
    gradient.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
    const mat=new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false});
    const shadow=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),mat,all.length);
    this.root.updateMatrixWorld(true);
    const local=this.root.matrixWorld.clone().invert();
    all.forEach((s,i)=>{
      const m=new T.Matrix4().makeRotationY(s.angle);
      m.scale(new T.Vector3(s.w*1.55,1,s.d*1.68));
      m.setPosition(s.x,.009,s.z);
      shadow.setMatrixAt(i,m.premultiply(s.parent.matrixWorld).premultiply(local));
    });
    shadow.name='furniture-contact';
    this.root.add(shadow);
  }
  finish(){
    this.contact();
    for(const [kind,list] of this.groups){
      const groups=new Map<T.Object3D,T.InstancedMesh>();
      const box=new T.BoxGeometry().translate(0,.5,0);
      const fallback=new T.MeshLambertMaterial({color:kind==='cabinet'?0x525853:0x54382b});
      for(const p of list){
        if(groups.has(p.parent))continue;
        const set=list.filter(q=>q.parent===p.parent);
        const mesh=new T.InstancedMesh(box,fallback,set.length);
        mesh.name='fallback-'+kind;
        set.forEach((s,i)=>{
          // Chest drawers and piano keys face local +X in the source meshes.
          const side=kind==='chest'||kind==='piano';
          const m=new T.Matrix4().makeRotationY(s.angle-(side?turn:0));
          m.scale(new T.Vector3(side?s.d:s.w,s.h,side?s.w:s.d));
          m.setPosition(s.x,0,s.z);mesh.setMatrixAt(i,m);
        });
        mesh.receiveShadow=true;
        p.parent.add(mesh);groups.set(p.parent,mesh);
      }
      if(typeof window==='undefined')continue;
      source(kind).then(data=>loader.parseAsync(data,'')).then(asset=>{
        const model=asset.scene.children[0] as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
        const tex=model.material.map!;
        model.material.dispose();
        if(this.root.userData.retired){
          tex.dispose();(tex.source.data as ImageBitmap)?.close?.();model.geometry.dispose();return;
        }
        tex.anisotropy=2;
        tex.addEventListener('dispose',()=>{(tex.source.data as ImageBitmap)?.close?.()});
        const surface=new T.MeshLambertMaterial({map:tex,color:kind==='piano'?0xb2a391:0xffffff});
        for(const mesh of groups.values()){
          mesh.geometry=model.geometry;mesh.material=surface;
          mesh.name='fitted-'+kind;mesh.computeBoundingSphere();
        }
        box.dispose();fallback.dispose();
      }).catch(err=>console.warn('Furniture fallback',kind,err));
    }
  }
}

export function fitSchool(school:BuiltSchool){
  const batch=new Furnishings(school.root);
  const zone=(id:string)=>school.zones.find(z=>z.id===id)!.group;
  for(const f of FURNITURE_DEFS){
    const g=zone(f.room);
    if(f.kind==='desk'){
      const def=DRAWERS.find(d=>d.room===f.room&&d.x===f.x&&Math.abs(d.z-f.z)<.4);
      batch.put('desk',g,f.x,f.z,f.w,.755,f.d,def?.facing==='n'?Math.PI:0);
    }
    if(f.kind==='cupboard'){
      const side=f.d>f.w;
      const n=side&&f.d>1.6?2:1;
      for(let i=0;i<n;i++)batch.put('cabinet',g,f.x,f.z+(n===2?i-.5:0),side?f.d/n:f.w,2.08,side?f.w:f.d,side?(f.x<0?turn:-turn):0);
    }
    if(f.kind==='piano')batch.put('piano',g,f.x,f.z,f.w,2.02,f.d);
    if(f.kind==='teacher_table'||f.kind==='principal_desk'||f.kind==='reception_desk'){
      const h=f.kind==='teacher_table'?.74:f.kind==='principal_desk'?.79:1;
      for(const sign of [-1,1])batch.put('chest',g,f.x+sign*(f.w/2-.44),f.z,.74,h,f.d-.06);
    }
  }
  batch.finish();
}
export function fitSearchables(root:T.Group,searchables:Map<string,T.Object3D>,hiding:Map<string,T.Object3D>){
  const batch=new Furnishings(root);
  for(const s of LEVEL_SEARCHABLES){
    const g=searchables.get(s.id);
    if(!g)continue;
    if(s.kind==='locker'||s.kind==='cabinet')batch.put('cabinet',g,0,0,.92,1.94,.62);
    if(s.kind==='drawer'||s.kind==='desk')batch.put('chest',g,0,0,1.04,.76,.63);
  }
  for(const s of LEVEL_HIDING_SPOTS){
    const g=hiding.get(s.id);
    if(!g)continue;
    if(s.kind==='cabinet'||s.kind==='cupboard')batch.put('cabinet',g,0,0,1.1,2,.65);
    if(s.kind==='desk')batch.put('desk',g,0,0,1.3,.78,.7);
  }
  batch.finish();
}
