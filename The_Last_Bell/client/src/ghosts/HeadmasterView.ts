import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { disposeObject } from '../rendering/Renderer.js';
import type { AnimSample } from './GhostAnimations.js';

/** The room still owns position, visibility, attacks and collision. */
export class HeadmasterView {
  private strikeScene=new THREE.Scene();
  private strikeCamera=new THREE.PerspectiveCamera(44,1,.035,5);
  private double?:THREE.Object3D;
  private end=0;
  private span=0;
  private side=1;
  private angle=0;
  private rig = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private head?: THREE.Object3D;
  private left?: THREE.Object3D;
  private right?: THREE.Object3D;
  private materials = new Set<THREE.MeshStandardMaterial>();
  private disposed = false;
  private reach = 0;
  private shape='';
  private tilt=0;
  variant(id:string){
    if(this.shape===id)return;
    this.shape=id;
    const [width,angle,tint]=({
      hollow:[.76,.22,0x92afbc],echo:[.86,-.35,0xc4bfab],
      observer:[.99,.47,0xcbb5a7],imitator:[.82,-.19,0xa1b8ad]
    } as Record<string,number[]>)[id]??[.91,0,0xffffff];
    this.rig.scale.x=width;
    this.tilt=angle;
    for(const mat of this.materials)mat.color.setHex(tint);
  }
  private warning = 0;
  private attackLeft = 0;

  constructor(root: THREE.Group) {
    this.rig.name = 'BellKeeper';
    this.rig.visible = false;
    // The imported face looks along +Z. The procedural renderer expects -Z.
    this.rig.rotation.y = Math.PI;
    this.rig.scale.setScalar(2.01 / 2.29);
    root.add(this.rig);
    void this.load().catch(error => {
      if (!this.disposed) console.warn('Keeping built-in Headmaster', error);
    });
  }

  private async load() {
    const asset = await new GLTFLoader().loadAsync('/models/Headmaster.glb?v=25');
    const model = asset.scene;
    const loop = asset.animations.find(c => c.name === 'Haunt');
    if (this.disposed || !loop) {
      disposeObject(model);
      return;
    }
    this.head = model.getObjectByName('Head');
    if(this.head){
      this.head.scale.set(1.08,1.13,1.06);
      // Sparse, torn veil. One draw call, attached to the animated head.
      const points:number[]=[];
      for(const side of [-1,1])for(let i=0;i<13;i++){
        const x=side*(.098+.005*i),z=.145-.003*i;
        const y=-.08-.028*(i*7%13);
        points.push(x,.245,z,x+side*.023,.15,z+.015,x+side*.048,y,z+.037);
      }
      const veil=new THREE.BufferGeometry();
      veil.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
      this.head.add(new THREE.Mesh(veil,new THREE.MeshBasicMaterial({color:0x100f15,side:THREE.DoubleSide})));
    }
    this.left = model.getObjectByName('Sleeve_L');
    this.right = model.getObjectByName('Sleeve_R');
    model.traverse(part => {
      if (part instanceof THREE.Mesh) {
        const materials = Array.isArray(part.material) ? part.material : [part.material];
        for (const mat of materials) if (mat instanceof THREE.MeshStandardMaterial) this.materials.add(mat);
      }
    });
    // Share geometry with the world actor. The short impact pass never moves the collider.
    this.double=model.clone(true);
    const key=new THREE.DirectionalLight(0xbadadb,2.8);
    key.position.set(-.9,1,.8);
    const rim=new THREE.DirectionalLight(0xa75943,2.1);
    rim.position.set(1,.1,-1);
    this.strikeScene.add(this.double,key,rim,new THREE.AmbientLight(0x999fb0,.39));
    this.rig.add(model);
    const variant=this.shape;this.shape='';this.variant(variant);
    this.mixer = new THREE.AnimationMixer(model);
    this.mixer.clipAction(loop).play();
  }

  strike(intensity:number,glimpse=false){
    this.span=glimpse?230:280+intensity*220;
    this.end=performance.now()+this.span;
    this.angle=glimpse?1+Math.floor(Math.random()*3):0;
    this.side=Math.random()<.5?-1:1;
  }

  renderStrike(renderer:THREE.WebGLRenderer,aspect:number){
    const left=this.end-performance.now();
    if(left<=0||!this.double)return;
    const t=1-left/this.span;
    const lunge=Math.min(1,t*4);
    const retreat=Math.max(0,(t-.72)/.28);
    const far=this.span===230;
    const z=(far?.96:.69)+.64*(1-lunge)**2+retreat*retreat*.84;
    this.double.position.set(this.side*(.13*(1-lunge)+.018*Math.sin(17*t)),-2.06,-z);
    this.double.rotation.y=this.side*.13*(1-lunge);
    this.strikeCamera.rotation.z=this.angle===2?Math.PI:this.angle===3?this.side*.44:0;
    if(this.angle===1)this.double.position.x+=this.side*(.74-.55*lunge);
    if(this.angle===3)this.double.position.z+=.18;
    const head=this.double.getObjectByName('Head');
    if(head)head.rotation.set(-.12+t*.26,this.side*.16*(1-lunge),this.side*(.34-.6*t));
    this.strikeCamera.aspect=aspect;
    this.strikeCamera.updateProjectionMatrix();
    const clear=renderer.autoClear;
    renderer.autoClear=false;
    renderer.clearDepth();
    renderer.render(this.strikeScene,this.strikeCamera);
    renderer.autoClear=clear;
  }

  update(active: boolean, alpha: number, dt: number, speed: number, pose: AnimSample, attacking: boolean, warning=false,height=2.05) {
    this.rig.scale.y=height/2.29;this.rig.scale.z=.91;
    this.rig.visible = active && !!this.mixer && alpha > 0.02;
    if (!this.rig.visible || !this.mixer) return false;
    this.mixer.update(dt * (1 + speed * 0.8));
    this.warning+=(Number(warning)-this.warning)*(1-Math.exp(-dt*6));
    this.attackLeft=attacking ? .24 : Math.max(0,this.attackLeft-dt);
    this.reach+=(Number(this.attackLeft>0)-this.reach)*(1-Math.exp(-dt*(this.attackLeft>0?21:7)));
    this.rig.position.z=-.18*this.reach+.045*this.warning;
    this.rig.position.y = pose.bob * speed + .028*Math.sin(this.mixer.time*3.3);
    this.rig.rotation.x = pose.lean-.085*this.warning+.16*this.reach;
    // Scan the hall at rest. Lean into alternating steps when moving.
    const scan=Math.sin(this.mixer.time*1.24)*.37*(1-Math.min(speed,1));
    this.rig.rotation.y=Math.PI+scan*(1-this.reach);
    this.rig.rotation.z = pose.sway+Math.sin(this.mixer.time*6.2)*.046*speed;
    this.rig.position.x=.045*Math.sin(this.mixer.time*5.1)*speed;
    // Haunt keys the head and both sleeves each frame. Layer the chase on top.
    if(this.head){
      const phase=this.mixer.time;
      const lock=Math.pow(Math.max(0,Math.cos(phase*1.19)),12);
      this.head.rotation.z+=pose.headTilt+this.tilt+.25*this.reach-.48*this.warning+(.54*lock-.09)*(1-speed*.5);
      this.head.rotation.x+=.16*speed-.12*lock;
      this.head.position.z=.103+.082*this.reach+.03*lock;
    }
    if (this.left) this.left.rotation.x += pose.armSwing * speed - this.reach * .45;
    if (this.right) this.right.rotation.x -= pose.armSwing * speed + this.reach * 1.28;
    for (const mat of this.materials) {
      // Keep depth testing for the eye sockets and teeth during fades.
      mat.opacity = alpha;
      if (mat.alphaHash !== (alpha < .97)) {
        mat.alphaHash = alpha < .97;
        mat.needsUpdate = true;
      }
    }
    return true;
  }

  dispose() {
    this.disposed = true;
    this.mixer?.stopAllAction();
    if (this.mixer) this.mixer.uncacheRoot(this.mixer.getRoot());
    this.rig.removeFromParent();
    disposeObject(this.rig);
    this.strikeScene.clear();this.double=undefined;
    this.materials.clear();
  }
}
