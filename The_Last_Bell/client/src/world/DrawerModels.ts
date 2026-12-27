import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
/**
 * V0.5.3 "FEEL THE FEAR" — the visible half of drawers.
 *
 * Each registered drawer gets a real front panel, a handle and a shallow tray, all
 * authored from the same registry the server uses (`shared/drawers.ts`). The panel
 * slides along its facing by the authoritative `pull` value, and whatever is inside
 * rides out with it. Nothing here can be looted by looking: the interaction is
 * validated on the server against the same numbers.
 */
import * as THREE from 'three';
import { DRAWERS, DRAWER_TRAVEL, type DrawerDef } from '../../../shared/drawers.js';

interface DrawerUnit {
  def: DrawerDef;
  group: THREE.Group;
  loot: THREE.Group;
  /** V0.5.3 — a faint edge that only appears when you can actually reach it. */
  glow: THREE.Mesh;
  /** Last pull applied, so a frame with no change costs nothing. */
  applied: number;
}

/** Unit vector pointing out of the drawer face. */
function outOf(d: DrawerDef): { x: number; z: number } {
  switch (d.facing) {
    case 'n':
      return { x: 0, z: -1 };
    case 's':
      return { x: 0, z: 1 };
    case 'e':
      return { x: 1, z: 0 };
    default:
      return { x: -1, z: 0 };
  }
}

export class DrawerModels {
  private campus=false;
  private units: DrawerUnit[] = [];
  private readonly wood = new THREE.MeshLambertMaterial({ color: 0x6b4c30 });
  private readonly dark = new THREE.MeshLambertMaterial({ color: 0x2c2118 });
  private readonly brass = new THREE.MeshLambertMaterial({ color: 0xa8874b });
  private readonly lootMats: Record<string, THREE.MeshLambertMaterial> = {
    fuse: new THREE.MeshLambertMaterial({ color: 0xd9d2c2 }),
    battery: new THREE.MeshLambertMaterial({ color: 0x2f5d3a }),
    medkit: new THREE.MeshLambertMaterial({ color: 0xe6e0d4 }),
  };

  constructor(scene: THREE.Scene, lowQuality = false) {
    for (const def of DRAWERS) {
      const group = new THREE.Group();
      // The drawer is attached to the level the desk is on.
      group.position.set(def.x, def.y, def.z);
      if (def.facing === 'e') group.rotation.y = Math.PI / 2;
      else if (def.facing === 'w') group.rotation.y = -Math.PI / 2;
      else if (def.facing === 'n') group.rotation.y = Math.PI;

      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.02), this.wood);
      panel.position.z = 0.01;
      group.add(panel);

      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.007, 0.007, 0.16, lowQuality ? 5 : 7),
        this.brass,
      );
      handle.rotation.z = Math.PI / 2;
      handle.position.set(0, 0.03, 0.026);
      group.add(handle);

      // The tray only exists visually once the drawer is out; before that the panel
      // hides it, which is exactly the point of a drawer.
      const pieces=[
        new THREE.BoxGeometry(.38,.03,.4).translate(0,-.05,-.2),
        ...[-.188,.188].map(x=>new THREE.BoxGeometry(.014,.094,.4).translate(x,.004,-.2)),
        new THREE.BoxGeometry(.39,.094,.014).translate(0,.004,-.396),
        ...[-.174,.174].map(x=>new THREE.BoxGeometry(.018,.019,.57).translate(x,-.065,-.29))
      ];
      group.add(new THREE.Mesh(mergeGeometries(pieces),this.dark));
      pieces.forEach(g=>g.dispose());

      const loot = new THREE.Group();
      loot.position.set(0, -0.02, -0.22);
      group.add(loot);

      // Reachability highlight: a thin, very faint frame around the handle. It is
      // deliberately subtle (and has no bloom, so a low-end phone pays nothing).
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.46, 0.18),
        new THREE.MeshBasicMaterial({ color: 0xd8e6c8, transparent: true, opacity: 0.14, depthWrite: false }),
      );
      glow.position.set(0, 0, 0.022);
      glow.visible = false;
      group.add(glow);

      (scene as THREE.Scene).add(group);
      this.units.push({ def, group, loot, glow, applied: -1 });
    }
  }

  /** Rebuild the little loot model inside a drawer (called when loot/state changes). */
  private dressLoot(unit: DrawerUnit, kind: string): void {
    for(const child of unit.loot.children)if(child instanceof THREE.Mesh)child.geometry.dispose();
    unit.loot.clear();
    const mat = this.lootMats[kind];
    if (!mat) return;
    let mesh: THREE.Mesh;
    if (kind === 'fuse') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.06, 6), mat);
      mesh.rotation.z = Math.PI / 2;
    } else if (kind === 'battery') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.05, 6), mat);
      mesh.rotation.x = Math.PI / 2;
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.04), mat);
    }
    unit.loot.position.y=-.035-new THREE.Box3().setFromObject(mesh,true).min.y;
    unit.loot.add(mesh);
  }

  /**
   * Apply the authoritative drawer state. `states` is the schema map from the room
   * (id → { pull, loot, looted }); anything missing is treated as shut.
   */
  update(states: {get:(id:string)=>{pull:number;loot:string;looted:boolean}|undefined}|undefined,camera?:THREE.Vector3): void {
    if(!states||this.campus)return;
    for(const unit of this.units){
      if(camera){
        const d=unit.def;
        unit.group.visible=Math.abs(camera.y-d.y)<3.5&&(camera.x-d.x)**2+(camera.z-d.z)**2<225;
        if(!unit.group.visible)continue;
      }
      const state=states.get(unit.def.id);
      if(!state)continue;
      const {pull,loot,looted}=state;
      if(Math.abs(pull-unit.applied)<.002 && unit.group.userData.loot===loot && unit.group.userData.looted===looted)continue;
      unit.group.userData.loot=loot;unit.group.userData.looted=looted;
      unit.applied=pull;
      const out = outOf(unit.def);
      const travel = DRAWER_TRAVEL * pull;
      unit.group.position.set(unit.def.x + out.x * travel, unit.def.y, unit.def.z + out.z * travel);
      // Contents are visible only when the drawer is actually out, and only if the
      // server still says they are there.
      const showLoot = !looted && loot !== '' && pull > 0.15;
      if (showLoot && unit.loot.children.length === 0) this.dressLoot(unit, loot);
      if (!showLoot && unit.loot.children.length > 0) this.dressLoot(unit,'');
    }
  }

  /**
   * Highlight exactly one drawer (the one the survivor could use right now), or
   * none. Called with the current interaction target; nothing is highlighted
   * through walls or floors because the target logic has already rejected those.
   */
  setHighlight(id: string | null): void {
    for (const u of this.units) {
      const on = id !== null && u.def.id === id;
      if (u.glow.visible !== on) u.glow.visible = on;
    }
  }

  /** How many physical drawers are in the world (report / debug). */
  setCampus(on:boolean){this.campus=on;for(const u of this.units)u.group.visible=!on}
  count(): number {
    return this.units.length;
  }

  dispose(): void {
    for (const u of this.units) {
      u.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if(m===u.glow) (u.glow.material as THREE.Material).dispose();
        if (m.geometry) m.geometry.dispose();
      });
    }
    this.wood.dispose();
    this.dark.dispose();
    this.brass.dispose();
    for (const m of Object.values(this.lootMats)) m.dispose();
  }
}
