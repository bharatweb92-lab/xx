import {slabs} from './StairCuts.js';
import {wallSurfaces} from './WallSurface.js';
/**
 * Builds SARASWATI RESIDENTIAL SCHOOL (V0.1 ground floor) as merged,
 * zone-culled geometry from the shared map definition. All surfaces use
 * procedural CanvasTextures; nothing is an untextured placeholder.
 *
 * Static geometry is merged per zone per material so room-based visibility
 * culling keeps draw calls inside the low-end budget.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  DOORS,
  FURNITURE_DEFS,
  GATE_DOOR_ID,
  GENERATOR_POS,
  HIDING_SPOTS,
  ROOMS,
  WALL_AABBS,
  WALL_HEIGHT,
  roomAt,
  type DoorDef,
  type FurnitureDef,
} from '../../../shared/map.js';
import type { TextureSet } from './Textures.js';

export interface ZoneGroup {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  group: THREE.Group;
}

export interface DoorVisual {
  def: DoorDef;
  pivot: THREE.Group; // rotates around hinge
  open: boolean;
  locked: boolean;
  angle: number;
  targetAngle: number;
  lockMesh?: THREE.Object3D;
}

export interface FanVisual {
  rotor: THREE.Object3D;
  speed: number;
}

export interface BuiltSchool {
  root: THREE.Group;
  zones: ZoneGroup[];
  doors: Map<string, DoorVisual>;
  fans: FanVisual[];
  tubeLights: { x: number; y: number; z: number; zone: string; material: THREE.MeshBasicMaterial }[];
  emergencyLights: { x: number; y: number; z: number; material: THREE.MeshBasicMaterial }[];
  generatorLamp: THREE.MeshBasicMaterial;
  generatorLever: THREE.Object3D;
  fuseLamps: THREE.MeshBasicMaterial[];
  gateChain: THREE.Object3D;
  gateSignal: THREE.MeshBasicMaterial;
  panelSignal: THREE.MeshBasicMaterial;
  chalkboardMaterial: THREE.MeshBasicMaterial;
  moonSprite: THREE.Sprite;
  ghostSpawnHint: THREE.Object3D;
}

/** Accumulates transformed geometry per material, then merges into one mesh. */
class MaterialBucket {
  private parts: BufferGeometryEntry[] = [];
  add(geo: THREE.BufferGeometry, uvScaleU = 1, uvScaleV = 1): void {
    if (uvScaleU !== 1 || uvScaleV !== 1) {
      const uv = geo.getAttribute('uv');
      if (uv) {
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, uv.getX(i) * uvScaleU, uv.getY(i) * uvScaleV);
        }
      }
    }
    this.parts.push(geo);
  }
  build(material: THREE.Material): THREE.Mesh | null {
    if (this.parts.length === 0) return null;
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    if (!merged) return null;
    const mesh = new THREE.Mesh(merged, material);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }
}
type BufferGeometryEntry = THREE.BufferGeometry;

/** Box helper: returns a box geometry positioned at (cx, cy, cz). */
function box(cx: number, cy: number, cz: number, w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(cx, cy, cz);
  return g;
}

function zoneIdAt(x: number, z: number): string {
  const r = roomAt(x, z);
  return r ? r.id : 'exterior';
}

export function buildSchool(tex: TextureSet,levels:readonly import('../../../shared/levels.js').LevelId[]=['ground']): BuiltSchool {
  const root = new THREE.Group();
  root.name = 'school';

  // ------------------------------------------------------------------
  // Shared materials (kept low in count on purpose).
  // ------------------------------------------------------------------
  const mat = {
    wallUpper: new THREE.MeshLambertMaterial({ map: tex.plaster }),
    wallLower: new THREE.MeshLambertMaterial({ map: tex.plasterLower }),
    floorCorridor: new THREE.MeshLambertMaterial({ map: tex.floorCorridor }),
    floorRoom: new THREE.MeshLambertMaterial({ map: tex.floorRoom }),
    floorCourtyard: new THREE.MeshLambertMaterial({ map: tex.floorCourtyard }),
    ceiling: new THREE.MeshLambertMaterial({ map: tex.ceiling }),
    wood: new THREE.MeshLambertMaterial({ map: tex.wood }),
    woodDark: new THREE.MeshLambertMaterial({ map: tex.woodDark }),
    metal: new THREE.MeshLambertMaterial({ map: tex.metal }),
    metalRust: new THREE.MeshLambertMaterial({ map: tex.metalRust }),
    tiles: new THREE.MeshLambertMaterial({ map: tex.tiles }),
    gate: new THREE.MeshLambertMaterial({ map: tex.gate }),
    foliage: new THREE.MeshLambertMaterial({ color: 0x1d2b18 }),
    trunk: new THREE.MeshLambertMaterial({ color: 0x2e2318 }),
    darkMetal: new THREE.MeshLambertMaterial({ color: 0x23262b }),
    paper: new THREE.MeshLambertMaterial({ color: 0xb7b2a2 }),
    chrome: new THREE.MeshLambertMaterial({ color: 0x8f959c }),
    posterA: new THREE.MeshLambertMaterial({ map: tex.posterA }),
    posterB: new THREE.MeshLambertMaterial({ map: tex.posterB }),
    posterC: new THREE.MeshLambertMaterial({ map: tex.posterC }),
    noticeBoard: new THREE.MeshLambertMaterial({ map: tex.noticeBoard }),
    clock: new THREE.MeshLambertMaterial({ map: tex.clock }),
    grass: new THREE.MeshLambertMaterial({ map: tex.grass }),
  };

  // ------------------------------------------------------------------
  // Zones (one group per room, plus exterior).
  // ------------------------------------------------------------------
  const zones: ZoneGroup[] = [];
  const zoneMap = new Map<string, ZoneGroup>();
  for (const r of ROOMS) {
    const zg: ZoneGroup = { id: r.id, minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ, group: new THREE.Group() };
    zg.group.name = `zone_${r.id}`;
    zones.push(zg);
    zoneMap.set(r.id, zg);
    root.add(zg.group);
  }
  const exteriorZone: ZoneGroup = { id: 'exterior', minX: -34, maxX: 34, minZ: -30, maxZ: 30, group: new THREE.Group() };
  exteriorZone.group.name = 'zone_exterior';
  zones.push(exteriorZone);
  zoneMap.set('exterior', exteriorZone);
  root.add(exteriorZone.group);

  // Material buckets per zone.
  type MatKey = keyof typeof mat;
  const buckets = new Map<string, Map<MatKey, MaterialBucket>>();
  const bucket = (zone: string, key: MatKey): MaterialBucket => {
    let m = buckets.get(zone);
    if (!m) {
      m = new Map();
      buckets.set(zone, m);
    }
    let b = m.get(key);
    if (!b) {
      b = new MaterialBucket();
      m.set(key, b);
    }
    return b;
  };

  const tubeLights: BuiltSchool['tubeLights'] = [];
  const emergencyLights: BuiltSchool['emergencyLights'] = [];
  const fans: FanVisual[] = [];

  // Corridors use the red oxide floor; special rooms their own.
  const corridorIds = new Set(['north_corridor', 'south_corridor', 'entrance_hall']);

  // ------------------------------------------------------------------
  // Baked props reuse one batch per room and material.
  for(const [zone,z] of [['art',-18],['science',-7],['music',1],['theatre',15]] as const){
    bucket(zone,'metal').add(box(40,2.97,z,4,.12,.34));
    bucket(zone,'paper').add(box(40,2.89,z,3.65,.04,.23));
    if(zone==='science')for(let i=0;i<7;i++){
      const x=38.6+i*.44;
      bucket(zone,'metalRust').add(box(x,.935,z,.21,.32,.21));
      bucket(zone,'chrome').add(box(x,1.165,z,.09,.14,.09));
    }
    if(zone==='art')for(let i=0;i<4;i++){
      bucket(zone,'darkMetal').add(box(37+i*2,1.69,-21.74,1.35,1.68,.09));
      bucket(zone,i%2?'paper':'metalRust').add(box(37+i*2,1.69,-21.67,1.2,1.53,.05));
    }
    if(zone==='music'){
      // Faded stage surround and sound panels. The keyboard faces south.
      for(const x of [37.5,42.5]){
        bucket(zone,'woodDark').add(box(x,1.55,-2.75,2.4,2.84,.14));
        for(let j=-4;j<=4;j++)bucket(zone,'wood').add(box(x+j*.25,1.55,-2.63,.105,2.72,.11));
      }
      for(const x of [38.6,41.4])bucket(zone,'woodDark').add(box(x,.009,1,.04,.014,3));
      for(const zz of [-.5,2.5])bucket(zone,'woodDark').add(box(40,.009,zz,2.8,.014,.04));
    }
    if(zone==='theatre'){
      bucket(zone,'paper').add(box(40,1.94,21.73,7,2.5,.06));
      for(const x of [35.7,44.3])bucket(zone,'metalRust').add(box(x,1.65,21.64,1.5,3.22,.18));
    }
  }
  // The two silver floor strips trace the service loop. Equipment is batched
  // with the existing room materials and leaves both walking lanes clear.
  for(const [zone,z] of [['print',-18],['archive',-7],['workshop',1],['boiler',15]] as const){
    for(let i=0;i<9;i++){
      const x=-40.18+i*.29;
      bucket(zone,zone==='archive'?'paper':zone==='print'?'metal':'metalRust').add(box(x,.885+(i%3)*.06,z,.23,.22+(i%3)*.12,.6));
    }
    for(const y of [2.68,2.94]) bucket(zone,'metalRust').add(box(-45.67,y,z,.19,.18,6));
    bucket(zone,'darkMetal').add(box(-39,2.65,z,3.6,.18,.38));
    bucket(zone,'paper').add(box(-39,2.54,z,3.3,.05,.22));
  }
  for(const [zone,z] of [['north_link',-13.5],['south_link',7.5]] as const){
    for(const d of [-.56,.56])bucket(zone,'chrome').add(box(-39,.012,z+d,14,.014,.064));
  }
  // Entrance trophy cabinets, brass borders and a tiled runner.
  const hall='entrance_hall';
  for(const sign of [-1,1]){
    const x=sign*7;
    bucket(hall,'woodDark').add(box(x,1.27,9.29,4.4,2.54,.26));
    for(const y of [.24,.98,1.72,2.46])bucket(hall,'wood').add(box(x,y,9.5,4.4,.08,.37));
    for(let i=-2;i<=2;i++){
      const a=x+i*.79;
      bucket(hall,'darkMetal').add(box(a,.35,9.52,.51,.14,.23));
      bucket(hall,'chrome').add(box(a,.55,9.52,.11,.26,.11));
      bucket(hall,'metalRust').add(box(a,.78,9.52,.34,.22,.19));
      for(const y of [1.02,1.76]){
        bucket(hall,'metal').add(box(a,y+.32,9.46,.53,.64,.08));
        bucket(hall,'paper').add(box(a,y+.32,9.52,.46,.56,.045));
        for(const d of [0,.1,-.1])bucket(hall,'woodDark').add(box(a,y+.32+d,9.55,.3,.02,.01));
      }
    }
    for(const dx of [1.8,1.92])bucket(hall,'metalRust').add(box(dx*sign,.006,15.5,.046,.01,12.9));
    for(const z of [11,15,19]){
      bucket(hall,'darkMetal').add(box(4*sign,3.38,z,1.9,.2,.36));
      bucket(hall,'paper').add(box(4*sign,3.265,z,1.75,.04,.29));
    }
  }
  for(const [zone,x,z] of [['staffroom',24,14],['staffroom',24,18],['art',40,-18]] as const){
    for(const dx of [-.85,.85]){
      bucket(zone,'woodDark').add(box(x+dx,.828,z,.49,.1,.37));
      bucket(zone,'paper').add(box(x+dx,.895,z,.46,.05,.35));
    }
  }
  // Permanent cornices and low wing roofs. Keep the main stair apertures clear.
  for(const [x,width] of [[-39,14],[40,16]]){
    bucket('exterior','wallLower').add(box(x,3.83,0,width,.46,44),width/3,11);
    for(const z of [-21.9,21.9])bucket('exterior','metal').add(box(x,4.18,z,width,.24,.2));
  }
  for(const z of [-22,22])bucket('exterior','wallUpper').add(box(0,3.8,z,64,.6,.26),16,1);
  for(const x of [-32,32])bucket('exterior','wallUpper').add(box(x,3.8,0,.26,.6,44),12,1);
  for(const z of [-12,6])bucket('exterior','wallLower').add(box(0,3.8,z,30,.6,.24),10,1);
  for(const x of [-15,15])bucket('exterior','wallLower').add(box(x,3.8,-3,.24,.6,18),6,1);

  // Recessed displays and equipment along the outside walls leave the aisles free.
  for(const [zone,z] of [['print',-18],['archive',-7],['workshop',1],['boiler',15]] as const){
    for(const dz of [-2,2]){
      const at=z+dz;
      bucket(zone,'darkMetal').add(box(-45.68,1.18,at,.25,2.36,1.76));
      if(zone==='boiler'){
        for(let i=-2;i<=2;i++)bucket(zone,'metalRust').add(box(-45.46,1.2,at+i*.31,.18,2.23,.18));
      }else for(let j=0;j<4;j++){
        const y=.2+.53*j;
        bucket(zone,'woodDark').add(box(-45.49,y,at,.36,.07,1.75));
        for(let k=-2;k<=2;k++){
          const h=.31+.055*((j+k+2)%3);
          bucket(zone,zone==='workshop'?'metalRust':(k+j)%2?'paper':'metal').add(box(-45.45,y+.035+h/2,at+k*.31,.27,h,.27));
        }
      }
    }
  }
  for(const [zone,z] of [['art',-18],['science',-7],['music',1],['theatre',15]] as const){
    for(const dz of [-2,2]){
      bucket(zone,'woodDark').add(box(47.72,1.7,z+dz,.12,1.7,1.46));
      bucket(zone,zone==='art'?'posterA':zone==='science'?'posterB':'posterC').add(box(47.64,1.7,z+dz,.05,1.55,1.34));
    }
  }
  for(const z of [12,18,20])for(let j=-2;j<=2;j++){
    bucket('theatre','metalRust').add(box(40+j,.76,z-.23,.91,.57,.09));
    bucket('theatre','woodDark').add(box(40+j,.5,z,.92,.05,.43));
  }
  for(const [zone,x,z] of [['east_n',40,-13.5],['east_s',40,7.5],['north_link',-39,-13.5],['south_link',-39,7.5],['north_corridor',0,-13.5],['south_corridor',0,7.5]] as const){
    for(const dx of [-4,4]){
      bucket(zone,'darkMetal').add(box(x+dx,3.4,z,2,.19,.4));
      bucket(zone,'paper').add(box(x+dx,3.29,z,1.9,.04,.3));
    }
  }
  // Floors + ceilings per room.
  // ------------------------------------------------------------------
  for (const r of ROOMS) {
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const floorKey: MatKey = r.id === 'courtyard' ? 'floorCourtyard' : corridorIds.has(r.id) ? 'floorCorridor' : r.id === 'washroom' ? 'tiles' : 'floorRoom';
    for(const piece of slabs(r,'ground',levels,false)){
      const fg=new THREE.BoxGeometry(piece.w,.12,piece.d);
      fg.translate(piece.x,-.06,piece.z);
      bucket('exterior',floorKey).add(fg,piece.w/2,piece.d/2);
    }
    if(r.id!=='courtyard')for(const piece of slabs(r,'ground',levels,true)){
      const cg=new THREE.BoxGeometry(piece.w,.1,piece.d);
      cg.translate(piece.x,WALL_HEIGHT+.05,piece.z);
      bucket('exterior','ceiling').add(cg,piece.w/2.5,piece.d/2.5);
    }
  }

  // Exterior ground (through the gate + around the building is not walkable,
  // but must be visible for the escape).
  {
    const g = new THREE.BoxGeometry(70, 0.12, 12);
    g.translate(0, -0.06, 28);
    bucket('exterior', 'grass').add(g, 10, 2);
    const road = new THREE.BoxGeometry(60, 0.1, 4);
    road.translate(0, -0.02, 27.5);
    bucket('exterior', 'floorRoom').add(road, 12, 1);
    // Distant tree silhouettes beyond the gate.
    for (let i = 0; i < 6; i++) {
      const tx = -26 + i * 10 + (i % 2) * 3;
      const tz = 26 + (i % 3) * 2;
      bucket('exterior', 'trunk').add(box(tx, 1.2, tz, 0.5, 2.4, 0.5));
      const fol = new THREE.IcosahedronGeometry(1.8, 0);
      fol.translate(tx, 3.4, tz);
      bucket('exterior', 'foliage').add(fol);
    }
    // Guard shelter beside the gate.
    bucket('exterior', 'wallLower').add(box(6.4, 1.4, 23.6, 2.2, 2.8, 2.4), 1, 1);
    bucket('exterior', 'darkMetal').add(box(6.4, 2.95, 23.6, 2.6, 0.2, 2.8));
  }

  // ------------------------------------------------------------------
  // Walls (lower painted band + upper damp plaster).
  // ------------------------------------------------------------------
  for (const wall of wallSurfaces(WALL_AABBS)) {
    const w = wall.maxX - wall.minX;
    const d = wall.maxZ - wall.minZ;
    const cx = (wall.minX + wall.maxX) / 2;
    const cz = (wall.minZ + wall.maxZ) / 2;
    const zone = 'exterior';
    // Project each face in metres. A narrow return used to repeat an entire
    // corridor's texture across 30 cm, producing shimmer at grazing angles.
    const band=(base:number,height:number)=>{
      const g=box(cx,base+height/2,cz,w,height,d);
      const {position,normal,uv}=g.attributes;
      for(let i=0;i<uv.count;i++){
        const u=normal.getX(i)!==0?position.getZ(i):position.getX(i);
        uv.setXY(i,u/2,uv.getY(i));
      }
      return g;
    };
    bucket(zone,'wallLower').add(band(0,1.15));
    bucket(zone,'wallUpper').add(band(1.15,WALL_HEIGHT-1.15));
  }

  // ------------------------------------------------------------------
  // Door frames + doors.
  // ------------------------------------------------------------------
  const doors = new Map<string, DoorVisual>();
  const plateCanvasCache = new Map<string, THREE.MeshLambertMaterial>();
  const plateMaterial = (label: string): THREE.MeshLambertMaterial => {
    let m = plateCanvasCache.get(label);
    if (m) return m;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const x = c.getContext('2d')!;
    x.fillStyle = '#2c2a24';
    x.fillRect(0, 0, 128, 64);
    x.strokeStyle = '#8b9d91';
    x.lineWidth = 4;
    x.strokeRect(3, 3, 122, 58);
    x.fillStyle = '#d9d5ca';
    x.font = 'bold 30px Georgia, serif';
    x.textAlign = 'center';
    x.fillText(label, 64, 42);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshLambertMaterial({ map: t });
    plateCanvasCache.set(label, m);
    return m;
  };

  // Porcelain enamel wayfinding. The marks stay readable with a flat battery.
  const plaques=new Map<string,THREE.MeshBasicMaterial>();
  function sign(text:string,x:number,y:number,z:number,yaw:number,width:number,ink:string){
    let material=plaques.get(text);
    if(!material){
      const c=document.createElement('canvas');
      c.width=384;c.height=104;
      const g=c.getContext('2d')!;
      g.fillStyle='#111b1c';g.fillRect(0,0,384,104);
      g.strokeStyle=ink;g.lineWidth=4;g.strokeRect(6,6,372,92);
      g.fillStyle=ink;g.font='bold 53px sans-serif';g.textAlign='center';
      g.fillText(text,192,71,340);
      for(const x of [18,366]){g.fillStyle='#657170';g.beginPath();g.arc(x,52,4,0,2*Math.PI);g.fill();}
      const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
      material=new THREE.MeshBasicMaterial({map});plaques.set(text,material);
    }
    const board=new THREE.Mesh(new THREE.PlaneGeometry(width,width*104/384),material);
    board.position.set(x,y,z);board.rotation.y=yaw;root.add(board);
  }
  const amber='#e3b66e', mint='#92ceae';
  sign('⚡ POWER',14.8,2.49,1,-Math.PI/2,1.6,amber);
  sign('⚡ POWER',24,2.49,6.21,0,1.6,amber);
  sign('⚡ POWER',24,2.49,-3.21,Math.PI,1.6,amber);
  sign('←  ⚡',5.6,2.12,5.80,Math.PI,1.4,amber);
  sign('⚡  →',-5.6,2.12,9.2,0,1.4,amber);
  
  sign('EXIT  ↓',-4.95,2.4,8.81,Math.PI,1.45,mint);
  const gateSignal=new THREE.MeshBasicMaterial({color:0xbd3820});
  const panelSignal=new THREE.MeshBasicMaterial({color:0x411c13});
  for (const x of [-2.8,2.8]){
    const beacon=new THREE.Mesh(new THREE.BoxGeometry(.38,.12,.12),gateSignal);
    beacon.position.set(x,2.05,21.65);root.add(beacon);
  }
  const strip=new THREE.Mesh(new THREE.BoxGeometry(.05,.065,1.64),panelSignal);
  strip.position.set(31.12,2.25,1.5);root.add(strip);
  // Painted yellow/black threshold on the electrical-room side of each door.
  for(let i=-4;i<=4;i++){
    bucket('electrical',i%2?'darkMetal':'chrome').add(box(15.37,.006,1+i*.13,.23,.01,.12));
  }

  for (const door of DOORS) {
    const zone = zoneIdAt(door.x, door.z);
    const frameW = 0.12;
    const doorH = 2.1;
    if (!door.isGate) {
      // Frame posts + lintel (static, merged into zone).
      if (door.axis === 'h') {
        bucket(zone, 'woodDark').add(box(door.x - door.width / 2 - frameW / 2, doorH / 2, door.z, frameW + .016, doorH, 0.39));
        bucket(zone, 'woodDark').add(box(door.x + door.width / 2 + frameW / 2, doorH / 2, door.z, frameW + .016, doorH, 0.39));
        bucket(zone, 'woodDark').add(box(door.x, doorH + frameW / 2, door.z, door.width + frameW * 2, frameW, 0.39));
      } else {
        bucket(zone, 'woodDark').add(box(door.x, doorH / 2, door.z - door.width / 2 - frameW / 2, 0.39, doorH, frameW + .016));
        bucket(zone, 'woodDark').add(box(door.x, doorH / 2, door.z + door.width / 2 + frameW / 2, 0.39, doorH, frameW + .016));
        bucket(zone, 'woodDark').add(box(door.x, doorH + frameW / 2, door.z, 0.39, frameW, door.width + frameW * 2));
      }
    } else {
      // Gate pillars.
      bucket(zone, 'wallLower').add(box(door.x - door.width / 2 - 0.3, 1.6, door.z, 0.6, 3.2, 0.6), 1, 1);
      bucket(zone, 'wallLower').add(box(door.x + door.width / 2 + 0.3, 1.6, door.z, 0.6, 3.2, 0.6), 1, 1);
      bucket(zone, 'darkMetal').add(box(door.x, 3.3, door.z, door.width + 1.2, 0.2, 0.3));
    }

    // Door leaf (dynamic — rotates around its hinge).
    const pivot = new THREE.Group();
    let leaf: THREE.Mesh;
    let lockMesh: THREE.Object3D | undefined;
    if (door.isGate) {
      // Two swinging barred leaves.
      const leafGeo = new THREE.BoxGeometry(door.width / 2 - 0.05, 2.6, 0.1);
      leafGeo.translate(door.width / 4, 1.3, 0);
      leaf = new THREE.Mesh(leafGeo, mat.gate);
      pivot.position.set(door.x - door.width / 2, 0, door.z);
      const pivot2 = new THREE.Group();
      const leaf2Geo = new THREE.BoxGeometry(door.width / 2 - 0.05, 2.6, 0.1);
      leaf2Geo.translate(-door.width / 4, 1.3, 0);
      const leaf2 = new THREE.Mesh(leaf2Geo, mat.gate);
      pivot2.position.set(door.x + door.width / 2, 0, door.z);
      pivot2.add(leaf2);
      root.add(pivot2);
      pivot.userData.secondLeaf = pivot2;
      // Lock chain across the gate.
      const chain = new THREE.Group();
      const linkGeo = new THREE.TorusGeometry(.061,.014,5,10);
      const chainLinks=new THREE.InstancedMesh(linkGeo,mat.metalRust,17);
      chain.add(chainLinks);
      const link=new THREE.Object3D();
      for(let i=-8;i<=8;i++){
        link.scale.x=1.65;
        link.position.set(i*.146,.004*i*i,-.10);
        link.rotation.x=i%2 ? 1.04 : .12;
        link.updateMatrix(); chainLinks.setMatrixAt(i+8,link.matrix);
      }
      const clasp=new THREE.Mesh(new THREE.BoxGeometry(.19,.23,.12),new THREE.MeshLambertMaterial({color:0xbc8b40}));
      clasp.position.set(0,-.10,-.16);
      chain.add(clasp);
      chain.position.set(door.x, 1.3, door.z);
      root.add(chain);
      lockMesh = chain;
    } else {
      const leafGeo = new THREE.BoxGeometry(door.width - 0.04, doorH - 0.04, 0.07);
      leafGeo.translate((door.width - 0.04) / 2, (doorH - 0.04) / 2, 0);
      leaf = new THREE.Mesh(leafGeo, mat.wood);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.16), mat.chrome);
      handle.position.set(door.width - 0.18, 1.02, 0.06);
      leaf.add(handle);
      // Hinge placement: leaf extends +x from the pivot; orient by axis.
      if (door.axis === 'h') {
        pivot.position.set(door.x - door.width / 2, 0, door.z);
      } else {
        pivot.position.set(door.x, 0, door.z - door.width / 2);
        pivot.rotation.y = -Math.PI / 2; // leaf now extends along +z... corrected below
        pivot.rotation.y = 0;
        pivot.position.set(door.x, 0, door.z + door.width / 2);
        pivot.rotation.y = Math.PI / 2; // leaf extends along -z from the hinge
      }
    }
    leaf.castShadow = false;
    pivot.add(leaf);
    root.add(pivot);

    // Classroom number plates.
    if (door.id.startsWith('classroom')) {
      const n = door.id.replace('classroom', '');
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), plateMaterial(n));
      plate.position.set(door.x, 2.45, door.z + 0.17);
      zoneMap.get(zone)?.group.add(plate);
      const plateBack = plate.clone();
      plateBack.rotation.y = Math.PI;
      plateBack.position.z = door.z - 0.17;
      zoneMap.get(zone)?.group.add(plateBack);
    }

    doors.set(door.id, {
      def: door,
      pivot,
      open: false,
      locked: door.isGate === true,
      angle: 0,
      targetAngle: 0,
      lockMesh,
    });
  }

  // ------------------------------------------------------------------
  // Arches between courtyard and corridors (decorative posts/lintels).
  // ------------------------------------------------------------------
  for (const az of [-12, 6]) {
    for (const ax of [-10, 0, 10]) {
      const zone = zoneIdAt(ax, az + (az === -12 ? -1 : 1));
      bucket(zone, 'wallLower').add(box(ax - 1.3, WALL_HEIGHT / 2, az, 0.35, WALL_HEIGHT, 0.4), 1, 1);
      bucket(zone, 'wallLower').add(box(ax + 1.3, WALL_HEIGHT / 2, az, 0.35, WALL_HEIGHT, 0.4), 1, 1);
      bucket(zone, 'wallUpper').add(box(ax, 3.1, az, 2.95, 0.8, 0.4), 1, 1);
    }
  }
  // Entrance arch (south corridor → entrance hall) at z=9, x∈[-4,4].
  bucket('south_corridor', 'wallLower').add(box(-4.2, WALL_HEIGHT / 2, 9, 0.4, WALL_HEIGHT, 0.4), 1, 1);
  bucket('south_corridor', 'wallLower').add(box(4.2, WALL_HEIGHT / 2, 9, 0.4, WALL_HEIGHT, 0.4), 1, 1);
  bucket('south_corridor', 'wallUpper').add(box(0, 3.1, 9, 8.8, 0.8, 0.4), 1, 1);

  // ------------------------------------------------------------------
  // Furniture.
  // ------------------------------------------------------------------
  let generatorLamp: THREE.MeshBasicMaterial | null = null;
  let generatorLever: THREE.Object3D | null = null;
  const fuseLamps: THREE.MeshBasicMaterial[] = [];
  const chalkboardMaterial = new THREE.MeshBasicMaterial({ map: tex.blackboard });

  const addFurniture = (f: FurnitureDef): void => {
    const zone = f.room;
    const rot = f.rot ?? 0;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const B = (key: MatKey, lx: number, ly: number, lz: number, w: number, h: number, d: number, uvU = 1, uvV = 1): void => {
      // Local offset rotated into world around (f.x, f.z).
      const wx = f.x + lx * cos + lz * sin;
      const wz = f.z - lx * sin + lz * cos;
      const g = box(wx, ly, wz, w, h, d);
      if (rot !== 0) g.rotateY(0); // boxes stay axis-aligned; rot only shifts offsets
      bucket(zone, key).add(g, uvU, uvV);
    };
    switch (f.kind) {
      case 'desk': {
        // A metal-frame stool tucked against the side opposite the working drawer.
        const sign=f.z===-16?1:-1;
        const sx=f.x<0?-.28:.28,sz=sign*.29;
        B('woodDark',sx,.425,sz,.43,.055,.38);
        for(const dx of [-.17,.17])for(const dz of [-.14,.14])B('darkMetal',sx+dx,.2,sz+dz,.035,.4,.035);
        for(const dx of [-.17,.17])B('darkMetal',sx+dx,.59,sz+sign*.17,.034,.79,.034);
        B('woodDark',sx,.91,sz+sign*.17,.43,.155,.044);
        const i=Math.abs(f.x+f.z)%4;
        if(i!==0){
          B('woodDark',.21,.769,0,.3,.028,.21);
          B('paper',.21,.787,0,.29,.009,.202);
          if(i===2)B('metalRust',.21,.798,0,.31,.014,.22);
          else for(let k=0;k<4;k++)B('darkMetal',.2,.793,-.05+.03*k,.16-.012*k,.002,.004);
        }
        B('woodDark',0,.62,sign*-.23,.46,.153,.2);
        break;
      }
      case 'teacher_table': {
        B('wood', 0, 0.78, 0, f.w, 0.08, f.d, 1.5, 1);


        B('woodDark',0,.42,-.27,1.45,.62,.08);
        B('woodDark',0,.63,.17,.48,.22,.44);
        B('paper', -0.5, 0.85, 0, 0.35, 0.05, 0.28, 1, 1); // attendance register
        break;
      }
      case 'blackboard': {
        const bb = new THREE.Mesh(new THREE.BoxGeometry(f.w, 1.3, 0.08), mat.woodDark);
        bb.position.set(f.x, 1.9, f.z);
        zoneMap.get(zone)?.group.add(bb);
        const surface = new THREE.Mesh(new THREE.PlaneGeometry(f.w - 0.2, 1.1), chalkboardMaterial);
        surface.position.set(f.x, 1.9, f.z + 0.05);
        zoneMap.get(zone)?.group.add(surface);
        // Chalk ledge + chalk.
        B('woodDark', 0, 1.22, 0.12, f.w, 0.05, 0.16, 1, 1);
        B('paper', 0.5, 1.27, 0.12, 0.1, 0.03, 0.03, 1, 1);
        break;
      }
      case 'cupboard':
      case 'piano':
        break; // Detailed models are batched per room in Furnishings.
      case 'principal_desk': {
        B('woodDark',0,.4,-.12,.8,.79,.65);
        B('woodDark',0,.62,.29,.52,.19,.2);
        B('wood', 0, 0.83, 0, f.w + 0.15, 0.07, f.d + 0.15, 1.5, 1);
        B('paper', 0.3, 0.9, 0.1, 0.4, 0.04, 0.3, 1, 1); // register
        B('darkMetal', -0.6, 0.92, -0.2, 0.3, 0.14, 0.2, 1, 1); // old telephone
        break;
      }
      case 'bookshelf': {
        B('woodDark', 0, 1.0, 0, f.w, 2.0, f.d, 1, 2);
        for (let s = 0; s < 4; s++) {
          B('wood', f.w / 2 + 0.02, 0.35 + s * 0.5, 0, 0.04, 0.05, f.d - 0.2, 1, 1);
          for (let bk = 0; bk < 6; bk++) {
            const h = 0.24 + ((bk * 7 + s * 3) % 5) * 0.03;
            B(bk % 3 === 0 ? 'paper' : bk % 3 === 1 ? 'wallLower' : 'metal', f.w / 2 + 0.05, 0.4 + s * 0.5 + h / 2, -f.d / 2 + 0.4 + bk * (f.d - 0.8) / 6, 0.14, h, 0.16, 1, 1);
          }
        }
        break;
      }
      case 'chair': {
        B('woodDark', 0, 0.45, 0, 0.5, 0.06, 0.5, 1, 1);
        B('woodDark', 0, 0.75, -0.22, 0.5, 0.6, 0.06, 1, 1);
        for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) B('woodDark', lx, 0.22, lz, 0.06, 0.44, 0.06, 1, 1);
        break;
      }
      case 'shelf': {
        for (let s = 0; s < 3; s++) {
          B('metalRust', 0, 0.5 + s * 0.65, 0, f.w, 0.06, f.d, 2, 1);
        }
        for (const lx of [-f.w / 2 + 0.05, f.w / 2 - 0.05]) {
          for (const lz of [-f.d / 2 + 0.05, f.d / 2 - 0.05]) B('metalRust', lx, 0.8, lz, 0.08, 1.6, 0.08, 1, 1);
        }
        // Old trunks + jars on shelves.
        B('woodDark', -f.w / 4, 0.72, 0, 0.7, 0.36, f.d - 0.15, 1, 1);
        B('metal', f.w / 4, 1.35, 0, 0.4, 0.3, 0.4, 1, 1);
        break;
      }
      case 'boxes': {
        B('woodDark', 0, 0.4, 0, f.w, 0.8, f.d, 1, 1);
        B('paper', 0.2, 1.05, -0.1, f.w * 0.6, 0.5, f.d * 0.6, 1, 1);
        break;
      }
      case 'sinks': {
        B('tiles', 0, 0.5, 0, f.w, 1.0, f.d, 2, 1);
        B('chrome', 0, 1.08, 0, f.w - 0.3, 0.06, f.d - 0.3, 1, 1);
        for (const lx of [-f.w / 4, f.w / 4]) B('chrome', lx, 1.2, -0.1, 0.06, 0.24, 0.06, 1, 1); // taps
        break;
      }
      case 'stall': {
        B('metal', 0, 1.0, 0, f.w, 2.0, f.d, 1, 2);
        B('darkMetal', 0, 1.0, f.d / 2 + 0.02, f.w - 0.1, 1.9, 0.04, 1, 1);
        B('chrome', .39, 1, f.d / 2 + .064,.12,.06,.055);
        for(const x of [-.45,.45]) B('metal',x,1.8,f.d / 2 + .046,.04,.22,.012);
        break;
      }
      case 'generator': {
        B('metalRust', 0, 0.55, 0, f.w, 1.1, f.d, 2, 1);
        B('darkMetal', 0, 1.25, 0, f.w * 0.55, 0.35, f.d * 0.7, 1, 1); // engine block
        B('chrome', f.w / 2 - 0.15, 1.5, 0, 0.14, 0.7, 0.14, 1, 1); // exhaust pipe
        B('darkMetal', -f.w / 4, 1.32, f.d / 2 - 0.1, 0.5, 0.4, 0.12, 1, 1); // control panel
        // Status lamp (dynamic material).
        generatorLamp = new THREE.MeshBasicMaterial({ color: 0x661111 });
        const lampMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.06), generatorLamp);
        lampMesh.position.set(f.x - f.w / 4, 1.5, f.z + f.d / 2 + 0.02);
        zoneMap.get(zone)?.group.add(lampMesh);
        // Lever (dynamic — thrown when repaired).
        generatorLever = new THREE.Group();
        const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.06), mat.chrome);
        leverArm.position.y = 0.25;
        const leverKnob = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.14), new THREE.MeshLambertMaterial({ color: 0x8c171b }));
        leverKnob.position.y = 0.5;
        generatorLever.add(leverArm, leverKnob);
        generatorLever.position.set(f.x + f.w / 4, 1.1, f.z + f.d / 2 + 0.06);
        generatorLever.rotation.x = -0.9; // off position
        zoneMap.get(zone)?.group.add(generatorLever);
        break;
      }
      case 'switchboard': {
        B('darkMetal', 0, 1.6, 0, f.w, 1.4, f.d, 1, 1);
        B('metalRust', 0, 1.6, 0, f.w + 0.06, 1.2, f.d - 0.3, 1, 1);
        // Three fuse slots with indicator lamps (dynamic).
        for (let i = 0; i < 3; i++) {
          const lampMat = new THREE.MeshBasicMaterial({ color: 0x2a2a2a });
          fuseLamps.push(lampMat);
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.12), lampMat);
          lamp.position.set(f.x - 0.26, 2.0 - i * 0.35, f.z + 0.02);
          zoneMap.get(zone)?.group.add(lamp);
        }
        break;
      }
      case 'reception_desk': {
        B('woodDark',0,.5,-.03,1.94,1,.84,2,1);
        B('wood', 0, 1.04, 0, f.w + 0.2, 0.08, f.d + 0.2, 2, 1);
        B('paper', -0.7, 1.12, 0, 0.5, 0.06, 0.35, 1, 1); // visitor register
        const bell=new THREE.Mesh(new THREE.LatheGeometry([
          [0,0],[.14,0],[.14,.023],[.11,.035],[.126,.047],[.117,.094],
          [.089,.132],[.045,.155],[.012,.158],[.012,.18],[.04,.18],[.036,.2],[0,.2]
        ].map(([r,y])=>new THREE.Vector2(r,y)),16),new THREE.MeshPhongMaterial({color:0xc5954a,specular:0xffe4af,shininess:38}));
        bell.position.set(f.x+.9,1.08,f.z);
        zoneMap.get(zone)?.group.add(bell);
        break;
      }
      case 'notice_board': {
        B('woodDark', 0, 1.8, 0, f.w < f.d ? f.w + 0.06 : f.w, 1.3, f.w < f.d ? f.d : f.d + 0.06, 1, 1);
        const plane = new THREE.Mesh(
          new THREE.PlaneGeometry(f.w < f.d ? f.d - 0.2 : f.w - 0.2, 1.1),
          mat.noticeBoard,
        );
        plane.position.set(f.x + (f.w < f.d ? 0.06 : 0), 1.8, f.z + (f.w < f.d ? 0 : 0.06));
        if (f.w < f.d) plane.rotation.y = f.x < 0 ? Math.PI / 2 : -Math.PI / 2;
        zoneMap.get(zone)?.group.add(plane);
        break;
      }
      case 'table': {
        B('woodDark',0,.62,.18,.49,.18,.43);
        B('wood', 0, 0.74, 0, f.w, 0.07, f.d, 2, 1);
        for (const [lx, lz] of [[-f.w / 2 + 0.15, -f.d / 2 + 0.15], [f.w / 2 - 0.15, -f.d / 2 + 0.15], [-f.w / 2 + 0.15, f.d / 2 - 0.15], [f.w / 2 - 0.15, f.d / 2 - 0.15]]) {
          B('woodDark', lx, 0.37, lz, 0.1, 0.74, 0.1, 1, 1);
        }
        break;
      }
      case 'bench': {
        B('wood', 0, 0.44, 0, f.w, 0.07, f.d, 2, 1);
        for (const lx of [-f.w / 2 + 0.2, f.w / 2 - 0.2]) B('woodDark', lx, 0.22, 0, 0.12, 0.44, f.d - 0.1, 1, 1);
        break;
      }
      case 'tree': {
        B('trunk', 0, 1.3, 0, f.w, 2.6, f.w, 1, 1);
        const fol = new THREE.IcosahedronGeometry(1.5, 0);
        fol.translate(f.x, 3.4, f.z);
        bucket(zone, 'foliage').add(fol);
        const fol2 = new THREE.IcosahedronGeometry(1.1, 0);
        fol2.translate(f.x + 0.7, 4.2, f.z + 0.3);
        bucket(zone, 'foliage').add(fol2);
        break;
      }
      case 'flagpole': {
        B('chrome', 0, 1.8, 0, 0.12, 3.6, 0.12, 1, 1);
        B('wallLower', 0, 0.15, 0, 0.6, 0.3, 0.6, 1, 1);
        break;
      }
      case 'dustbin': {
        B('metal', 0, 0.4, 0, f.w, 0.8, f.d, 1, 1);
        B('darkMetal', 0, 0.82, 0, f.w + 0.06, 0.06, f.d + 0.06, 1, 1);
        break;
      }
      default:
        break;
    }
  };
  for (const f of FURNITURE_DEFS) addFurniture(f);

  // Hiding-spot marker plates on cupboards (small chalk mark so players learn them).
  for (const spot of HIDING_SPOTS) {
    const zone = zoneIdAt(spot.x, spot.z);
    if(spot.room==='washroom'){bucket(zone,'paper').add(box(spot.x,1.55,spot.z+.65,.15,.1,.01));continue;}
    const side=Math.sign(spot.yaw);
    bucket(zone,'paper').add(box(spot.x+side*.279,1.55,spot.z+.25,.008,.095,.16));
    for(let i=0;i<3;i++)bucket(zone,'darkMetal').add(box(spot.x+side*.286,1.575-i*.023,spot.z+.25,.006,.008,.105-i*.02));
  }

  // ------------------------------------------------------------------
  // Ceiling fans (dynamic rotors) + tube lights per zone.
  // ------------------------------------------------------------------
  const addFan = (x: number, z: number, zone: string): void => {
    const mount = box(x, WALL_HEIGHT - 0.06, z, 0.22, 0.1, 0.22);
    bucket(zone, 'darkMetal').add(mount);
    bucket(zone, 'darkMetal').add(box(x, WALL_HEIGHT - 0.25, z, 0.06, 0.34, 0.06));
    const rotor = new THREE.Group();
    rotor.position.set(x, WALL_HEIGHT - 0.42, z);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 8), mat.darkMetal);
    rotor.add(hub);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.03, 0.16), mat.metalRust);
      blade.position.x = 0.5;
      const holder = new THREE.Group();
      holder.rotation.y = (i / 3) * Math.PI * 2;
      holder.add(blade);
      rotor.add(holder);
    }
    zoneMap.get(zone)?.group.add(rotor);
    fans.push({ rotor, speed: 0 });
  };
  addFan(-24, -18.5, 'classroom1');
  addFan(-8, -18.5, 'classroom2');
  addFan(8, -18.5, 'classroom3');
  addFan(24, -18.5, 'classroom4');
  addFan(-24, -7.5, 'principal');
  addFan(24, 14, 'staffroom');
  addFan(0, 16, 'entrance_hall');

  const addTubeLight = (x: number, z: number, zone: string): void => {
    bucket(zone, 'darkMetal').add(box(x, WALL_HEIGHT - 0.05, z, 1.3, 0.08, 0.24));
    const m = new THREE.MeshBasicMaterial({ color: 0x9fb0a4 });
    const tube = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 0.12), m);
    tube.position.set(x, WALL_HEIGHT - 0.12, z);
    zoneMap.get(zone)?.group.add(tube);
    tubeLights.push({ x, y: WALL_HEIGHT - 0.25, z, zone, material: m });
  };
  // Corridors + rooms get tube lights.
  for (const x of [-26, -18, -10, -2, 6, 14, 22, 30]) addTubeLight(x, -13.5, 'north_corridor');
  for (const x of [-26, -18, -10, -2, 6, 14, 22, 30]) addTubeLight(x, 7.5, 'south_corridor');
  addTubeLight(-8, 16, 'entrance_hall');
  addTubeLight(8, 16, 'entrance_hall');
  addTubeLight(-24, -18, 'classroom1');
  addTubeLight(-8, -18, 'classroom2');
  addTubeLight(8, -18, 'classroom3');
  addTubeLight(24, -18, 'classroom4');
  addTubeLight(-24, -7, 'principal');
  addTubeLight(-24, 1.5, 'storage');
  addTubeLight(24, -7, 'washroom');
  addTubeLight(24, 1.5, 'electrical');
  addTubeLight(-24, 14, 'reception');
  addTubeLight(24, 16, 'staffroom');

  // Emergency lights (dim red boxes above some doors).
  const addEmergency = (x: number, z: number, zone: string): void => {
    const m = new THREE.MeshBasicMaterial({ color: 0x7a1d1d });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.1), m);
    lamp.position.set(x, 2.6, z);
    zoneMap.get(zone)?.group.add(lamp);
    emergencyLights.push({ x, y: 2.6, z, material: m });
  };
  addEmergency(-23.2, -14.8, 'north_corridor');
  addEmergency(24.8, -14.8, 'north_corridor');
  addEmergency(-3.4, 9.2, 'south_corridor');
  addEmergency(3.4, 9.2, 'south_corridor');
  addEmergency(-24, -11.6, 'principal');
  addEmergency(24, 6.4, 'south_corridor');

  // ------------------------------------------------------------------
  // Posters + clocks + school name signage.
  // ------------------------------------------------------------------
  const addPoster = (m: THREE.Material, x: number, y: number, z: number, ry: number, zone: string): void => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.15), m);
    p.position.set(x, y, z);
    p.rotation.y = ry;
    zoneMap.get(zone)?.group.add(p);
  };
  addPoster(mat.posterA, -31.8, 1.9, -19, Math.PI / 2, 'classroom1');
  addPoster(mat.posterB, -15.8, 1.9, -19, -Math.PI / 2, 'classroom1');
  addPoster(mat.posterC, -0.2, 1.9, -19, Math.PI / 2, 'classroom3');
  addPoster(mat.posterA, 31.8, 1.9, -19, -Math.PI / 2, 'classroom4');
  addPoster(mat.posterB, -15.8, 1.9, -9, -Math.PI / 2, 'principal');
  addPoster(mat.posterC, 15.2, 1.9, -5, Math.PI / 2, 'washroom');
  addPoster(mat.posterA, 15.2, 1.9, 3, Math.PI / 2, 'electrical');
  addPoster(mat.posterB, -23, 1.9, 21.8, Math.PI, 'reception');

  const addClock = (x: number, y: number, z: number, ry: number, zone: string): void => {
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), mat.clock);
    c.position.set(x, y, z);
    c.rotation.y = ry;
    zoneMap.get(zone)?.group.add(c);
  };
  addClock(0, 2.6, 21.8, Math.PI, 'entrance_hall');
  addClock(-15.7, 2.6, -10, Math.PI / 2, 'principal');
  addClock(0, 2.6, -14.8, 0, 'north_corridor');

  // School name board over the gate (inside face).
  {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const x = c.getContext('2d')!;
    x.fillStyle = '#1c1a16';
    x.fillRect(0, 0, 512, 96);
    x.strokeStyle = '#7a5c2e';
    x.lineWidth = 6;
    x.strokeRect(4, 4, 504, 88);
    x.fillStyle = '#cfc9b4';
    x.font = 'bold 34px Georgia, serif';
    x.textAlign = 'center';
    x.fillText('SARASWATI RESIDENTIAL SCHOOL', 256, 44);
    x.font = '20px Georgia, serif';
    x.fillStyle = '#8b9d91';
    x.fillText('EST. 1971 — CLOSED 2004', 256, 76);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.85), new THREE.MeshLambertMaterial({ map: t }));
    board.position.set(0, 3.0, 21.82);
    board.rotation.y = Math.PI;
    zoneMap.get('entrance_hall')?.group.add(board);
  }

  // Assembly area marker in the courtyard (flagpole platform).
  bucket('courtyard', 'wallLower').add(box(0, 0.12, -3, 1.6, 0.24, 1.6), 1, 1);

  // ------------------------------------------------------------------
  // Fake windows on outer walls (moonlit panes).
  // ------------------------------------------------------------------
  const windowMat = new THREE.MeshBasicMaterial({ color: 0x2a3644 });
  const addWindow = (x: number, y: number, z: number, w: number, h: number, ry: number, zone: string): void => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.1), mat.woodDark);
    frame.position.set(x, y, z);
    frame.rotation.y = ry;
    zoneMap.get(zone)?.group.add(frame);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), windowMat);
    pane.position.set(x, y, z);
    pane.rotation.y = ry;
    // Offset slightly off the wall.
    pane.position.x += Math.sin(ry) * 0.06;
    pane.position.z += Math.cos(ry) * 0.06;
    zoneMap.get(zone)?.group.add(pane);
    // Window bars.
    for (let i = -1; i <= 1; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, 0.05), mat.darkMetal);
      bar.position.set(x + Math.cos(ry) * (i * w) / 3 + Math.sin(ry) * 0.08, y, z - Math.sin(ry) * (i * w) / 3 + Math.cos(ry) * 0.08);
      zoneMap.get(zone)?.group.add(bar);
    }
  };
  // North classroom windows (z = -21.8 inner face).
  for (const cx of [-24, -8, 8, 24]) {
    addWindow(cx - 3, 1.9, -21.82, 1.6, 1.3, 0, `classroom${cx === -24 ? 1 : cx === -8 ? 2 : cx === 8 ? 3 : 4}`);
    addWindow(cx + 3, 1.9, -21.82, 1.6, 1.3, 0, `classroom${cx === -24 ? 1 : cx === -8 ? 2 : cx === 8 ? 3 : 4}`);
  }
  // Reception & staffroom outer walls (z = 21.8).
  addWindow(-24, 1.9, 21.82, 1.6, 1.3, Math.PI, 'reception');
  addWindow(24, 1.9, 21.82, 1.6, 1.3, Math.PI, 'staffroom');
  // Courtyard-facing interior windows onto corridors are skipped (arches instead).

  // ------------------------------------------------------------------
  // Sky dome + moon (visible from the courtyard and through the gate).
  // ------------------------------------------------------------------
  const skyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(90, 16, 12),
    new THREE.MeshBasicMaterial({ map: tex.sky, side: THREE.BackSide, fog: false }),
  );
  skyMesh.position.y = 0;
  exteriorZone.group.add(skyMesh);
  const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.moon, fog: false, depthWrite: false }));
  moonSprite.scale.set(14, 14, 1);
  moonSprite.position.set(-30, 38, 55);
  exteriorZone.group.add(moonSprite);
  if(!levels.includes("roof")){
  // Sky must also be visible from the courtyard: add a cheap sky disc above it.
  const courtyardSky = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 20),
    new THREE.MeshBasicMaterial({ map: tex.sky, fog: false }),
  );
  courtyardSky.rotation.x = Math.PI / 2;
  courtyardSky.position.set(0, 12, -3);
  zoneMap.get('courtyard')?.group.add(courtyardSky);
  const courtyardMoon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.moon, fog: false, depthWrite: false }));
  courtyardMoon.scale.set(7, 7, 1);
  courtyardMoon.position.set(-8, 11, -9);
  zoneMap.get('courtyard')?.group.add(courtyardMoon);
  }

  // ------------------------------------------------------------------
  // Flush buckets → merged meshes.
  // ------------------------------------------------------------------
  for (const [zoneId, matMap] of buckets) {
    const zg = zoneMap.get(zoneId);
    if (!zg) continue;
    for (const [key, b] of matMap) {
      const mesh = b.build(mat[key]);
      if (mesh) zg.group.add(mesh);
    }
  }

  return {
    root,
    zones,
    doors,
    fans,
    tubeLights,
    emergencyLights,
    generatorLamp: generatorLamp ?? new THREE.MeshBasicMaterial({ color: 0x661111 }),
    generatorLever: generatorLever ?? new THREE.Object3D(),
    fuseLamps,
    gateSignal,panelSignal,
    gateChain: doors.get(GATE_DOOR_ID)?.lockMesh ?? new THREE.Object3D(),
    chalkboardMaterial,
    moonSprite,
    ghostSpawnHint: new THREE.Object3D(),
  };
}
