/** Server placements specify the contact surface. */
import { LEVEL_BY_ID, type LevelId } from '../../../shared/levels.js';
import * as THREE from 'three';
import { ItemType } from '../../../shared/constants.js';
import type { ItemLike } from '../multiplayer/NetClient.js';
import { disposeObject } from '../rendering/Renderer.js';

export class ItemModels {
  private scene: THREE.Scene;
  private meshes = new Map<string, THREE.Group>();


  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private build(type: number): THREE.Group {
    const g = new THREE.Group();
    switch (type) {
      case ItemType.FUSE: {
        // Brass cartridge with ceramic shoulders, a copper link and two contact pins.
        const brass=new THREE.MeshStandardMaterial({color:0xb77a38,metalness:.45,roughness:.48});
        const ceramic=new THREE.MeshLambertMaterial({color:0xafa285});
        const link=new THREE.MeshLambertMaterial({color:0xcd8949});
        const core=new THREE.MeshLambertMaterial({color:0x143332});
        const ring=(x:number,r:number,len:number,mat:THREE.Material)=>{
          const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,12),mat);
          m.rotation.z=Math.PI/2;m.position.set(x,.056,0);g.add(m);
        };
        ring(0,.039,.19,core);
        for(const sign of [-1,1]){
          ring(sign*.097,.05,.037,ceramic);
          ring(sign*.14,.056,.054,brass);
          ring(sign*.183,.017,.035,brass);
          ring(sign*.065,.041,.009,link);
        }
        for(let i=0;i<3;i++){
          const m=new THREE.Mesh(new THREE.BoxGeometry(.14,.009,.009),link);
          m.position.set(0,.056+.039*Math.sin(i*Math.PI/2),.039*Math.cos(i*Math.PI/2));g.add(m);
        }
        g.rotation.y=.38;

        break;
      }
      case ItemType.CROWBAR: {
        const steel = new THREE.MeshStandardMaterial({color:0xc6cbd0,roughness:.48,metalness:.3});
        const enamel = new THREE.MeshStandardMaterial({color:0xae351b});
        const bar = new THREE.Group();
        const hook = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-.32,0,0),new THREE.Vector3(-.40,.05,0),
          new THREE.Vector3(-.38,.135,0),new THREE.Vector3(-.30,.15,0),new THREE.Vector3(-.23,.1,0)]);
        bar.add(new THREE.Mesh(new THREE.TubeGeometry(hook,14,.024,7,false),steel));
        const shaft=new THREE.Mesh(new THREE.CylinderGeometry(.024,.024,.68,8),enamel);
        shaft.rotation.z=Math.PI/2;
        const tip=new THREE.Mesh(new THREE.BoxGeometry(.13,.018,.06),steel);
        tip.position.set(.39,-.023,0); tip.rotation.z=-.32;
        bar.add(shaft,tip); bar.rotation.x=Math.PI/2;
        g.add(bar);
        break;
      }
      case ItemType.GATE_KEY: {
        const shaft = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.26, 0.03),
          new THREE.MeshLambertMaterial({ color: 0xd8c060 }),
        );
        const bow = new THREE.Mesh(
          new THREE.TorusGeometry(0.08, 0.03, 6, 12),
          new THREE.MeshLambertMaterial({ color: 0xd8c060 }),
        );
        bow.position.y = 0.17;
        const tooth = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.04, 0.03),
          new THREE.MeshLambertMaterial({ color: 0xd8c060 }),
        );
        tooth.position.set(0.06, -0.11, 0);
        g.add(shaft, bow, tooth);g.rotation.x=Math.PI/2;
        break;
      }
      case ItemType.BATTERY: {
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.06, 0.24, 10),
          new THREE.MeshLambertMaterial({ color: 0x3e5a46 }),
        );
        const tip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.025, 0.05, 8),
          new THREE.MeshLambertMaterial({ color: 0x8f959c }),
        );
        tip.position.y = 0.14;
        g.add(body, tip);
        break;
      }
      case ItemType.MEDKIT: {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(0.34, 0.2, 0.24),
          new THREE.MeshLambertMaterial({ color: 0xd9d5ca }),
        );
        const crossA = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.05, 0.02),
          new THREE.MeshLambertMaterial({ color: 0x8c171b }),
        );
        crossA.position.set(0, 0, 0.13);
        const crossB = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.16, 0.02),
          new THREE.MeshLambertMaterial({ color: 0x8c171b }),
        );
        crossB.position.set(0, 0, 0.13);
        g.add(box, crossA, crossB);
        break;
      }
      default: {
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshLambertMaterial({ color: 0xffffff })));
      }
    }
    const support=new THREE.Group();
    g.position.y=-new THREE.Box3().setFromObject(g,true).min.y;
    support.add(g);
    return support;
  }

  sync(items: { forEach(cb: (item: ItemLike, id: string) => void): void }, myLevel?: string): void {
    const seen = new Set<string>();
    items.forEach((item, id) => {
      seen.add(id);
      let mesh = this.meshes.get(id);
      if (!item.active || item.holderId) {
        // Held or consumed — hide the world model.
        if (mesh) mesh.visible = false;
        return;
      }
      // V0.5.2 — a fuse on the library table is not rendered from the courtyard.
      if (myLevel && (item.level ?? 'ground') !== myLevel) {
        if (mesh) mesh.visible = false;
        return;
      }
      if (!mesh) {
        mesh = this.build(item.type);
        this.meshes.set(id, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = true;
      // Items sit on their real surface (a desk is 0.76 m, a bench 0.74 m…).
      mesh.userData.baseY = (item.y ?? 0);
      {
        const height=(item.y??0)-(LEVEL_BY_ID[(item.level??'ground') as LevelId]?.y??0);
        let stand=mesh.userData.stand as THREE.Group|undefined;
        if(!stand && height>.005){
          stand=new THREE.Group();mesh.userData.stand=stand;mesh.add(stand);
          const wood=new THREE.MeshLambertMaterial({color:0x503829});
          const iron=new THREE.MeshLambertMaterial({color:0x252827});
          const shelf=new THREE.Mesh(new THREE.BoxGeometry(.56,.064,.39),wood);
          shelf.position.y=-.032;stand.add(shelf);
          for(const x of [-.23,.23])for(const z of [-.15,.15]){
            const leg=new THREE.Mesh(new THREE.BoxGeometry(.036,1,.036),iron);
            leg.position.set(x,-.5,z);stand.add(leg);
          }
        }
        if(stand){
          stand.visible=height>.005;
          if(stand.userData.height!==height){
            stand.userData.height=height;
            for(const leg of stand.children.slice(1)){leg.scale.y=height;leg.position.y=-height/2;}
          }
        }
      }
      mesh.position.set(item.x,mesh.userData.baseY,item.z);
    });
    for (const [id, mesh] of this.meshes) {
      if (!seen.has(id)) {
        this.scene.remove(mesh);
        disposeObject(mesh);
        this.meshes.delete(id);
      }
    }
  }

  disposeAll(): void {
    for (const [, mesh] of this.meshes) {
      this.scene.remove(mesh);
      disposeObject(mesh);
    }
    this.meshes.clear();
  }
}
