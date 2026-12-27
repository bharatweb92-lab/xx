import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
// Batch only static direct children. Hinges, lights and searchable groups stay independent.
function bake(group: THREE.Group) {
  const batches=new Map<THREE.Material,THREE.Mesh[]>();
  for(const child of group.children){
    if(!(child instanceof THREE.Mesh)||child.geometry.type!=='BoxGeometry'||Array.isArray(child.material)||child.name)continue;
    if(!batches.has(child.material))batches.set(child.material,[]);
    batches.get(child.material)!.push(child);
  }
  for(const [material,parts] of batches){
    if(parts.length<2)continue;
    const merged=mergeGeometries(parts.map(m=>{m.updateMatrix();return m.geometry.applyMatrix4(m.matrix)}));
    for(const m of parts){group.remove(m);m.geometry.dispose()}
    const mesh=new THREE.Mesh(merged,material);
    mesh.receiveShadow=true;
    group.add(mesh);
  }
}
import {slabs} from './StairCuts.js';
import {wallSurfaces} from './WallSurface.js';
/**
 * V0.3 "THE FORGOTTEN SCHOOL" — data-driven level construction.
 *
 * Everything above, below and outside the ground floor is built from
 * `shared/levels.ts`: floors per room, real walls with real door/stair
 * openings, furnished rooms chosen by room id, staircases with steps and
 * railings, rooftop plant, the campus, the school bus and the basement
 * generator. Nothing here decides gameplay — the server does — this module
 * only turns the shared data into geometry and remembers interactive handles.
 */
import * as THREE from 'three';
import {
  LEVEL_BY_ID,
  LEVEL_ROOMS,
  LEVEL_WALLS,
  LEVEL_DOORS,
  STAIRS,
  LEVEL_SEARCHABLES,
  LEVEL_HIDING_SPOTS,
  CCTV_CAMERAS,
  LEVEL_WALL_THICKNESS,
  type LevelId,
  type LevelRoomDef,
  type StairDef,
} from '../../../shared/levels.js';
import { ALL_DOORS } from '../../../shared/doors.js';
import type { TextureSet } from './Textures.js';

export interface LevelDoorHandle {
  id: string;
  level: LevelId;
  group: THREE.Group;
  leaf: THREE.Mesh;
  axis: 'h' | 'v';
  width: number;
  x: number;
  z: number;
  open: boolean;
}

export interface LevelLight {
  level: LevelId;
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  mesh: THREE.Object3D;
  seed: number;
}

export interface BuiltLevels {
  root: THREE.Group;
  perLevel: Map<LevelId, THREE.Group>;
  doors: Map<string, LevelDoorHandle>;
  lights: LevelLight[];
  searchables: Map<string, { mesh: THREE.Object3D; level: LevelId }>;
  hidingSpots: Map<string, { mesh: THREE.Object3D; level: LevelId }>;
  cameras: { id: string; pos: THREE.Vector3; yaw: number }[];
  /** Objects whose visibility is toggled per level for portal culling. */
  roomGroups: Map<string, THREE.Group>;
}

const METRES = {
  ceiling: 3.5,
  doorHeight: 2.2,
  desk: 0.76,
  bench: 0.45,
  locker: 1.85,
};

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

function mat(tex: THREE.Texture, color = 0xffffff, opts: { rough?: number; metal?: number; repeat?: [number, number] } = {}): THREE.MeshStandardMaterial {
  const t = tex.clone();
  t.needsUpdate = true;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  return new THREE.MeshStandardMaterial({
    map: t,
    color,
    roughness: opts.rough ?? 0.85,
    metalness: opts.metal ?? 0.05,
  });
}

/** Room-specific colour identity — every room reads differently at a glance. */
function roomTint(room: LevelRoomDef): number {
  const id = room.id;
  if (id.includes('library') || id.includes('records')) return 0xb08d63;
  if (id.includes('lab')) return 0x9fb6c4;
  if (id.includes('computer')) return 0x8fa2b8;
  if (id.includes('cctv')) return 0xa8b0a0;
  if (id.includes('music') || id.includes('art')) return 0xc4a08f;
  if (id.includes('generator') || id.includes('pump') || id.includes('storage')) return 0x8d8a80;
  if (id.includes('tunnel')) return 0x6f6a63;
  if (id.includes('roof') || id.includes('tank')) return 0x9aa0a6;
  if (id.includes('playground') || id.includes('yard')) return 0x7f8a6a;
  if (id.includes('balcony')) return 0xa9a49a;
  if (room.corridor) return 0xb9b4a8;
  return 0xc0bcb2;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

export function buildLevels(tex: TextureSet, levels: readonly LevelId[]): BuiltLevels {
  const root = new THREE.Group();
  root.name = 'levels';
  const perLevel = new Map<LevelId, THREE.Group>();
  const doors = new Map<string, LevelDoorHandle>();
  const lights: LevelLight[] = [];
  const searchables = new Map<string, { mesh: THREE.Object3D; level: LevelId }>();
  const hidingSpots = new Map<string, { mesh: THREE.Object3D; level: LevelId }>();
  const roomGroups = new Map<string, THREE.Group>();
  const active = new Set(levels);
  const cameras: { id: string; pos: THREE.Vector3; yaw: number }[] = [];

  const floorMat = mat(tex.floorRoom, 0xffffff, { rough: 0.95, repeat: [4, 4] });
  const corridorMat = mat(tex.floorCorridor, 0xffffff, { rough: 0.9, repeat: [4, 4] });
  const ceilingMat = mat(tex.ceiling, 0xffffff, { rough: 1, repeat: [4, 4] });
  const wallMat = mat(tex.plaster, 0xffffff, { rough: 0.95, repeat: [2, 1] });
  const wallLowerMat = mat(tex.plasterLower, 0xffffff, { rough: 0.9, repeat: [2, 1] });
  const woodMat = mat(tex.wood, 0xffffff, { rough: 0.8 });
  const woodDarkMat = mat(tex.woodDark, 0xffffff, { rough: 0.85 });
  const metalMat = mat(tex.metal, 0xffffff, { rough: 0.55, metal: 0.55 });
  const rustMat = mat(tex.metalRust, 0xffffff, { rough: 0.7, metal: 0.35 });
  const tileMat = mat(tex.tiles, 0xffffff, { rough: 0.5 });
  const screenMat=new THREE.MeshLambertMaterial({color:0x142429,emissive:0x061b20});
  const fabricMat=new THREE.MeshLambertMaterial({color:0x395954});
  const boardMat = mat(tex.blackboard, 0xffffff, { rough: 0.9 });
  const grassMat = mat(tex.grass, 0xffffff, { rough: 1, repeat: [10, 10] });
  const gateMat = mat(tex.gate, 0xffffff, { rough: 0.6, metal: 0.6 });

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---------------- Floors, ceilings and walls ----------------
  for (const level of active) {
    if (level === 'ground') continue; // ground is the detailed V0.2 build
    const def = LEVEL_BY_ID[level];
    const group = new THREE.Group();
    group.name = `level-${level}`;
    perLevel.set(level, group);
    root.add(group);

    if(level==='roof'){
      const deck=mat(tex.floorRoom,0x959da3,{rough:1});
      for(const part of slabs({minX:-32,maxX:32,minZ:-22,maxZ:22},level,levels,false)){
        const m=addBox(group,part.w,.65,part.d,deck,part.x,def.y-.325,part.z);
        const uv=m.geometry.attributes.uv,pos=m.geometry.attributes.position;
        for(let i=0;i<uv.count;i++)uv.setXY(i,(pos.getX(i)+part.x)/3,(pos.getZ(i)+part.z)/3);
      }
      // Close utility hut and stairwell reveals.
      addBox(group,8.3,.18,6.3,wallMat,24,def.y+3.59,19);
      for(const x of [-13.06,-10.34])addBox(group,.12,.66,6,wallLowerMat,x,def.y-.34,15);
      addBox(group,2.6,.66,.12,wallLowerMat,-11.7,def.y-.34,18.06);
      addBox(group,2.6,1,.09,metalMat,-11.7,def.y+.5,18.06);
      for(const x of [-13.06,-10.34])addBox(group,.07,.08,6,metalMat,x,def.y+1,15);
      addBox(group,1.4,.32,1.4,wallLowerMat,6,def.y+.16,2);
    }
    for (const room of LEVEL_ROOMS.filter((r) => r.level === level)) {
      const w = room.rect.maxX - room.rect.minX;
      const d = room.rect.maxZ - room.rect.minZ;
      const cx = (room.rect.minX + room.rect.maxX) / 2;
      const cz = (room.rect.minZ + room.rect.maxZ) / 2;
      const roomGroup = new THREE.Group();
      roomGroup.name = `room-${room.id}`;
      group.add(roomGroup);
      roomGroups.set(room.id, roomGroup);

      if(level!=='roof'){
      const surface=level==='outdoor'?grassMat:room.corridor?corridorMat:floorMat;
      const tint=surface.clone();
      tint.color.set(roomTint(room));
      for(const part of slabs(room.rect,level,levels,false)){
        const floor=addBox(group,part.w,.12,part.d,tint,part.x,def.y-.06,part.z);
        floor.userData.roomId=room.id;
      }
      if(level!=='outdoor')for(const part of slabs(room.rect,level,levels,true)){
        addBox(group,part.w,.1,part.d,ceilingMat,part.x,def.y+METRES.ceiling,part.z);
      }

      }
      buildRoomProps(roomGroup, room, def.y, level, {
        addBox,
        woodMat,
        woodDarkMat,
        metalMat,
        rustMat,
        boardMat,screenMat,fabricMat,
        tileMat,
        tex,
        searchables,
        hidingSpots,
      });

      bake(roomGroup);
      // Room light: a real point light for the rooms the player can enter.
      if (!room.openSky) {
        const color = room.id.includes('cctv') ? 0x9fc4a8 : room.id.includes('generator') ? 0xc8a86a : 0xb9c2c4;
        const bulb = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.08, 0.16),
          new THREE.MeshBasicMaterial({ color }),
        );
        bulb.position.set(cx, def.y + METRES.ceiling - 0.12, cz);
        roomGroup.add(bulb);
        lights.push({
          level,
          x: cx,
          y: def.y + METRES.ceiling - 0.25,
          z: cz,
          color,
          intensity: room.id.includes('tunnel') || room.id.includes('bump') ? 0.35 : 0.55,
          mesh: bulb,
          seed: (room.id.length * 0.618) % 1,
        });
      }
    }

    if(level==='basement'){
      // Back the unwalkable recesses and the tunnel mouth with masonry.
      for(const [x,z,width,depth] of [[0,-10,8,12],[0,7,8,10],[-8,12,32,.24],[19,12,10,.24]]){
        addBox(group,width,3.5,depth,wallMat,x,def.y+1.75,z);
      }
    }
    // Walls (already cut for doors, stair mouths and archways).
    for (const w of wallSurfaces(LEVEL_WALLS.filter(w=>w.level===level))) {
      const width = w.maxX - w.minX;
      const depth = w.maxZ - w.minZ;
      const utility=level==='roof'&&w.minZ>15.5&&w.minZ<21&&w.minX>=19.5&&w.maxX<=28.5;
      const h=level==='roof'&&!utility?1.18:METRES.ceiling;
      const wall = addBox(
        group,
        width,
        h - .9,
        depth,
        wallMat,
        (w.minX + w.maxX) / 2,
        def.y + (h + .9) / 2,
        (w.minZ + w.maxZ) / 2,
      );
      // Painted lower band: cheap two-tone detail, no extra draw calls.
      const lower = addBox(
        group,
        width,
        0.9,
        depth,
        wallLowerMat,
        (w.minX + w.maxX) / 2,
        def.y + 0.45,
        (w.minZ + w.maxZ) / 2,
      );
      wall.userData.wall = true;
      lower.userData.wall = true;
    }

    // Doors.
    for (const d of ALL_DOORS) {
      if (d.level === 'ground') continue;
      if (d.level !== level) continue;
      const group2 = new THREE.Group();
      group2.position.set(d.x, def.y, d.z);
      const leafW = d.width;
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(d.axis === 'h' ? leafW : 0.08, METRES.doorHeight, d.axis === 'h' ? 0.08 : leafW),
        woodMat,
      );
      leaf.position.set(d.axis === 'h' ? -leafW / 2 : 0, METRES.doorHeight / 2, d.axis === 'h' ? 0 : -leafW / 2);
      group2.add(leaf);
      // Hinge pivot correction: rotate around the left edge.
      const pivot = new THREE.Group();
      pivot.position.set(d.axis === 'h' ? -leafW / 2 : 0, 0, d.axis === 'h' ? 0 : -leafW / 2);
      leaf.position.set(d.axis === 'h' ? leafW / 2 : 0, METRES.doorHeight / 2, d.axis === 'h' ? 0 : leafW / 2);
      pivot.add(leaf);
      group2.add(pivot);
      group.add(group2);
      doors.set(d.id, {
        id: d.id,
        level,
        group: group2,
        leaf,
        axis: d.axis,
        width: leafW,
        x: d.x,
        z: d.z,
        open: false,
      });
      // Frame.
      addBox(group, d.axis === 'h' ? leafW + 0.16 : 0.14, 0.1, d.axis === 'h' ? 0.14 : leafW + 0.16, woodDarkMat, d.x, def.y + METRES.doorHeight, d.z);
    }

    if(level==='roof'){
      // South wall backs the utility room against the parapet.
      addBox(group,8,2.32,.24,wallMat,24,def.y+2.34,22);

      addBox(group,2.2,3.5-METRES.doorHeight,.24,wallMat,24,def.y+(3.5+METRES.doorHeight)/2,16);
    }
    if(level==='first'||level==='basement'){
      for(const door of LEVEL_DOORS.filter(d=>d.level===level)){
        const h=METRES.ceiling-METRES.doorHeight-.05;
        addBox(group,door.axis==='h'?door.width:.23,h,door.axis==='h'?.23:door.width,wallMat,door.x,def.y+METRES.ceiling-h/2,door.z);
      }
    }
    // Stairs that touch this level.
    for (const stair of STAIRS) {
      if(stair.from!==level||stair.to==='ground'||!active.has(stair.to))continue;
      buildStair(group, stair, woodDarkMat, metalMat, addBox);
    }

    // CCTV camera bodies (real cameras, real positions — the feed is live).
    for (const cam of CCTV_CAMERAS) {
      if (cam.level !== level) continue;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.42), metalMat);
      body.position.set(cam.x, cam.y, cam.z);
      body.rotation.y = cam.yaw;
      group.add(body);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2b2b }));
      led.position.set(cam.x + Math.sin(cam.yaw) * 0.22, cam.y - 0.05, cam.z + Math.cos(cam.yaw) * 0.22);
      group.add(led);
      cameras.push({
        id: cam.id,
        pos: new THREE.Vector3(cam.x, cam.y, cam.z),
        yaw: cam.yaw,
      });
    }
  }

  // ---------------- Ground-floor extras (walls already exist in V0.2) ----
  if (active.has('ground')) {
    // Ground staircases are new in V0.3: build the visual ramps.
    const gGroup = new THREE.Group();
    gGroup.name = 'level-ground-stairs';
    root.add(gGroup);
    for (const stair of STAIRS) {
      if ((stair.from !== 'ground' && stair.to !== 'ground')||!active.has(stair.from)||!active.has(stair.to)) continue;
      buildStair(gGroup, stair, woodDarkMat, metalMat, addBox);
    }
    perLevel.set('ground', gGroup);
  }

  // ---------------- Outdoor campus extras ----------------
  if (active.has('outdoor')) {
    const group = perLevel.get('outdoor')!;
    const y = LEVEL_BY_ID.outdoor.y;
    // Boundary wall cap + gate pillars.
    for (const [x, z] of [
      [-20, 40],
      [20, 40],
      [-20, 40.4],
      [20, 40.4],
    ] as const) {
      addBox(group, 0.8, 3.2, 0.8, wallMat, x, y + 1.6, z);
    }
    // School bus (enterable escape route) parked in the bus yard.
    const bus = new THREE.Group();
    bus.name = 'school-bus';
    bus.position.set(30, y, 31);
    bus.rotation.y = Math.PI / 2;
    addBox(bus, 2.5, 2.2, 9.5, mat(tex.metal, 0xd8b53a, { rough: 0.6, metal: 0.3 }), 0, 1.5, 0);
    addBox(bus, 2.3, 0.9, 0.3, mat(tex.metal, 0x2b2f33, { rough: 0.3, metal: 0.4 }), 0, 1.9, 4.6);
    for (const side of [-1, 1]) {
      addBox(bus, 0.12, 0.8, 8.6, mat(tex.metal, 0x1d2226, { rough: 0.2, metal: 0.6 }), side * 1.26, 2.0, -0.2);
      for (const zz of [-3.2, -1.4, 0.4, 2.2]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.35, 12), mat(tex.metal, 0x141618));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * 1.25, 0.55, zz);
        bus.add(wheel);
      }
    }
    addBox(bus, 1.1, 1.9, 0.1, mat(tex.metal, 0x22282c), 0, 1.4, 4.8);
    group.add(bus);
    // Bus interior light so entering at night is readable.
    lights.push({
      level: 'outdoor',
      x: 30,
      y: y + 2.2,
      z: 31,
      color: 0xf0e2b0,
      intensity: 0.6,
      mesh: bus,
      seed: 0.3,
    });
    // Playground equipment: swings, slide, goal posts.
    const pgY = y;
    for (let i = 0; i < 3; i++) {
      const swing = new THREE.Group();
      swing.position.set(-18 + i * 4, pgY, -30);
      addBox(swing, 0.12, 2.4, 0.12, metalMat, -1.6, 1.2, 0);
      addBox(swing, 0.12, 2.4, 0.12, metalMat, 1.6, 1.2, 0);
      addBox(swing, 3.2, 0.1, 0.1, metalMat, 0, 2.4, 0);
      addBox(swing, 0.5, 0.06, 0.4, woodMat, 0, 0.9, 0);
      group.add(swing);
    }
    addBox(group, 0.25, 2.0, 0.25, metalMat, 16, pgY + 1, -32);
    addBox(group, 0.25, 2.0, 0.25, metalMat, 24, pgY + 1, -32);
    addBox(group, 8.0, 0.15, 0.15, mat(tex.metal, 0xdddddd), 20, pgY + 2.0, -32);
  }

  // ---------------- Rooftop plant ----------------
  if (active.has('roof')) {
    const group = perLevel.get('roof')!;
    const y = LEVEL_BY_ID.roof.y;
    // Water tanks on legs.
    for (const [x, z] of [
      [-18, -4],
      [-18, 2],
    ] as const) {
      const tank = new THREE.Group();
      tank.position.set(x, y, z);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.6, 14), rustMat);
      body.position.y = 2.4;
      tank.add(body);
      for (const [lx, lz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        addBox(tank, 0.16, 1.1, 0.16, metalMat, lx, 0.55, lz);
      }
      group.add(tank);
    }
    // Antenna mast + mission tripod (the relay you must reach).
    const mast = new THREE.Group();
    mast.position.set(6, y, 2);
    addBox(mast, 0.18, 9, 0.18, metalMat, 0, 4.5, 0);
    for (let i = 0; i < 4; i++) {
      addBox(mast, 1.6 - i * 0.28, 0.08, 0.08, metalMat, 0, 2 + i * 1.6, 0);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff4d4d }));
    beacon.position.set(0, 9.1, 0);
    mast.add(beacon);
    group.add(mast);
    lights.push({ level: 'roof', x: 6, y: y + 3, z: 2, color: 0x8899aa, intensity: 0.4, mesh: mast, seed: 0.7 });
    // Vent boxes.
    for (let i = 0; i < 4; i++) {
      addBox(group, 1.2, 0.9, 1.2, rustMat, -26 + i * 4, y + 0.45, 14);
    }
  }

  // ---------------- Basement extras ----------------
  if (active.has('basement')) {
    const group = perLevel.get('basement')!;
    const y = LEVEL_BY_ID.basement.y;
    // Generator block with exhaust and control panel.
    const gen = new THREE.Group();
    gen.name = 'generator';
    gen.position.set(-14, y, -10);
    addBox(gen, 3.2, 1.6, 1.8, rustMat, 0, 0.8, 0);
    addBox(gen, 0.8, 1.2, 0.5, metalMat, 1.4, 0.9, 0.6);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.4, 8), metalMat);
    pipe.position.set(-1.2, 2.0, 0.4);
    gen.add(pipe);
    group.add(gen);
    lights.push({ level: 'basement', x: -14, y: y + 2.2, z: -10, color: 0xc8a86a, intensity: 0.55, mesh: gen, seed: 0.42 });
    // Pump room pipework.
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.4, 8), rustMat);
      p.position.set(-20 + i * 3.4, y + 1.6, 6);
      group.add(p);
      addBox(group, 1.6, 1.0, 1.0, metalMat, -20 + i * 3.4, y + 0.5, 8.4);
    }
    // Tunnel lighting chain.
    for (let i = 0; i < 5; i++) {
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.14), new THREE.MeshBasicMaterial({ color: 0xcfc3a0 }));
      bulb.position.set(11, y + 2.6, 14 + i * 4);
      group.add(bulb);
      lights.push({ level: 'basement', x: 11, y: y + 2.5, z: 14 + i * 4, color: 0xcfc3a0, intensity: 0.3, mesh: bulb, seed: i * 0.17 });
    }
  }

  for(const level of perLevel.values())bake(level);
  return { root, perLevel, doors, lights, searchables, hidingSpots, cameras, roomGroups };
}

// ---------------------------------------------------------------------------
// Stairs
// ---------------------------------------------------------------------------

function buildStair(
  parent: THREE.Object3D,
  stair: StairDef,
  stepMat: THREE.Material,
  railMat: THREE.Material,
  addBox: (p: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, r?: number) => THREE.Mesh,
): void {
  const rise = stair.toY - stair.fromY;
  const horizontal = (stair.axis ?? 'x') === 'x';
  const runLength = horizontal ? stair.rect.maxX - stair.rect.minX : stair.rect.maxZ - stair.rect.minZ;
  const steps = Math.max(8, Math.round(Math.abs(rise) / 0.18));
  const stepRise = rise / steps;
  const stepRun = runLength / steps;
  const width = horizontal ? stair.rect.maxZ - stair.rect.minZ : stair.rect.maxX - stair.rect.minX;
  const ascending = stair.ascending !== false;

  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const along = ascending ? t : 1 - t;
    const x = horizontal ? stair.rect.minX + along * runLength : (stair.rect.minX + stair.rect.maxX) / 2;
    const z = horizontal ? (stair.rect.minZ + stair.rect.maxZ) / 2 : stair.rect.minZ + along * runLength;
    const y = stair.fromY + stepRise * (i + 1) - stepRise / 2;
    addBox(
      parent,
      horizontal ? stepRun + 0.02 : width,
      Math.abs(stepRise),
      horizontal ? width : stepRun + 0.02,
      stepMat,
      x,
      y,
      z,
    );
  }
  // Railings along both edges.
  for (const side of [-1, 1]) {
    const offset = side * (width / 2 - 0.06);
    const cx = horizontal ? (stair.rect.minX + stair.rect.maxX) / 2 : (stair.rect.minX + stair.rect.maxX) / 2 + offset;
    const cz = horizontal ? (stair.rect.minZ + stair.rect.maxZ) / 2 + offset : (stair.rect.minZ + stair.rect.maxZ) / 2;
    // Open rails, never mutate the shared material.
    for(let i=0;i<=6;i++){
      const t=i/6, dist=(ascending?1:-1)*(t-.5)*runLength;
      addBox(parent,.065,1.05,.065,railMat,cx+(horizontal?dist:0),stair.fromY+t*rise+.45,cz+(horizontal?0:dist));
    }
    const length=Math.hypot(runLength,rise);
    const bar=addBox(parent,horizontal?length:.09,.09,horizontal?.09:length,railMat,cx,stair.fromY+rise/2+.95,cz);
    const tilt=Math.atan2(rise,runLength)*(ascending?1:-1);
    if(horizontal)bar.rotation.z=tilt;else bar.rotation.x=-tilt;
  }
}

// ---------------------------------------------------------------------------
// Room furniture
// ---------------------------------------------------------------------------

interface PropCtx {
  addBox: (p: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, r?: number) => THREE.Mesh;
  woodMat: THREE.Material;
  woodDarkMat: THREE.Material;
  metalMat: THREE.Material;
  rustMat: THREE.Material;
  boardMat: THREE.Material;screenMat: THREE.Material;fabricMat: THREE.Material;
  tileMat: THREE.Material;
  tex: TextureSet;
  searchables: Map<string, { mesh: THREE.Object3D; level: LevelId }>;
  hidingSpots: Map<string, { mesh: THREE.Object3D; level: LevelId }>;
}

function buildRoomProps(group: THREE.Group, room: LevelRoomDef, y: number, level: LevelId, ctx: PropCtx): void {
  const { addBox } = ctx;
  const minX = room.rect.minX;
  const maxX = room.rect.maxX;
  const minZ = room.rect.minZ;
  const maxZ = room.rect.maxZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const id = room.id;

  // Lab benches / classroom desks in neat rows.
  if (id.includes('lab') || id.includes('classroom') || id==='f_physics_hall') {
    const rows = Math.max(2, Math.floor((maxZ - minZ) / 3));
    const cols = Math.max(2, Math.floor((maxX - minX) / 2.6));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const dx = minX + 1.4 + c * ((maxX - minX - 2.4) / Math.max(1, cols - 1));
        const dz = minZ + 1.6 + r * ((maxZ - minZ - 2.6) / Math.max(1, rows - 1));
        if([...LEVEL_SEARCHABLES,...LEVEL_HIDING_SPOTS].some(q=>q.room===id&&Math.abs(q.x-dx)<1.49&&Math.abs(q.z-dz)<.99))continue;
        addBox(group, 1.5, 0.06, 0.7, ctx.woodMat, dx, y + METRES.desk, dz);
        if(id.includes('computer')){
          addBox(group,.12,.32,.12,ctx.metalMat,dx,y+METRES.desk+.18,dz-.2);
          addBox(group,.62,.4,.07,ctx.screenMat,dx,y+METRES.desk+.48,dz-.2);
          addBox(group,.5,.035,.17,ctx.metalMat,dx,y+METRES.desk+.047,dz+.14);
        }else if(c%2===0){
          addBox(group,.42,.07,.34,ctx.woodDarkMat,dx,y+METRES.desk+.065,dz);
          addBox(group,.08,.48,.08,ctx.metalMat,dx,y+METRES.desk+.34,dz);
          addBox(group,.28,.08,.1,ctx.rustMat,dx+.1,y+METRES.desk+.54,dz);
        }
        for (const lx of [-0.6, 0.6]) {
          for (const lz of [-0.25, 0.25]) {
            addBox(group, 0.06, METRES.desk, 0.06, ctx.metalMat, dx + lx, y + METRES.desk / 2, dz + lz);
          }
        }
      }
    }
    // Blackboard on a long wall.
    addBox(group, Math.min(6, (maxX - minX) * 0.6), 1.4, 0.08, ctx.boardMat, cx, y + 1.9, minZ + 0.14);
  }

  if (id.includes('library') || id.includes('records')) {
    for(const x of [minX+.65,maxX-.65])for(const z of [minZ+1.75,maxZ-1.75]){
      const side=x<cx?1:-1;
      addBox(group,.1,2.2,2.9,ctx.woodDarkMat,x-side*.25,y+1.1,z);
      for(let k=0;k<5;k++){
        addBox(group,.56,.06,2.9,ctx.woodMat,x,y+.12+k*.43,z);
        for(let i=0;i<9;i++){
          const h=.24+.055*((i+k)%3);
          addBox(group,.35,h,.27,(i+k)%3?ctx.fabricMat:ctx.rustMat,x+side*.04,y+.15+k*.43+h/2,z+(i-4)*.31);
        }
      }
    }
    for(const z of [cz-2,cz+2]){
      addBox(group,1.8,.06,.9,ctx.woodMat,cx,y+METRES.desk,z);
      for(const x of [cx-.78,cx+.78])addBox(group,.09,METRES.desk,.77,ctx.woodDarkMat,x,y+METRES.desk/2,z);
    }
  }
  if(id==='f_staff_lounge'||id==='f_landing'||id==='r_utility'){
    for(const x of id==='r_utility'?[26.5]:[cx-3,cx+3]){
      const z=maxZ-1;
      addBox(group,2.55,.34,.85,ctx.woodDarkMat,x,y+.17,z);
      addBox(group,2.55,.17,.88,ctx.fabricMat,x,y+.425,z);
      addBox(group,2.55,.67,.16,ctx.fabricMat,x,y+.74,z+.36);
      for(const dx of [-1.23,1.23])addBox(group,.12,.38,.85,ctx.woodMat,x+dx,y+.6,z);
      addBox(group,1.95,1.07,.08,ctx.woodMat,x,y+1.94,maxZ-.2);
      addBox(group,1.8,.94,.05,ctx.fabricMat,x,y+1.94,maxZ-.28);
    }
  }
  if(room.corridor&&id!=='b_tunnel'&&level!=='outdoor'){
    for(const d of [-.36,.36]) addBox(group,maxX-minX-1,.12,.14,ctx.metalMat,cx,y+3.25,cz+d);
  }

  if (id.includes('cctv')) {
    // Monitor wall + operator desk (the CCTV feed is rendered live here).
    for (let i = 0; i < 6; i++) {
      const m = addBox(group, 0.9, 0.6, 0.08, ctx.screenMat, minX + 1.8 + (i % 3) * 1.1, y + 1.9 - Math.floor(i / 3) * 0.75, minZ + 0.2);
    }
    for(const x of [cx-1,cx+1])addBox(group,.1,METRES.desk,.78,ctx.woodDarkMat,x,y+METRES.desk/2,cz);
    addBox(group, 2.4, 0.07, 0.9, ctx.woodDarkMat, cx, y + METRES.desk, cz);
  }

  if (id.includes('music') || id.includes('art')) {
    addBox(group, 1.8, 0.9, 0.7, ctx.woodDarkMat, cx - 3, y + 0.45, cz - 3); // piano body
    addBox(group, 1.6, 0.06, 0.34, ctx.woodMat, cx - 3, y + 0.92, cz - 2.7);
    for (let i = 0; i < 3; i++) {
      addBox(group, 1.2, 0.06, 0.8, ctx.woodMat, cx + 1 + i * 2.2, y + 0.8, cz + 2);
      for (const lz of [-0.3, 0.3]) addBox(group, 0.06, 0.8, 0.06, ctx.metalMat, cx + 1 + i * 2.2, y + 0.4, cz + 2 + lz);
    }
  }

  if (id.includes('washroom')) {
    for (let i = 0; i < 3; i++) {
      addBox(group, 1.0, 2.0, 0.1, ctx.tileMat, minX + 1.5 + i * 1.6, y + 1.0, maxZ - 0.3);
    }
    addBox(group, 2.4, 0.1, 0.5, ctx.tileMat, cx, y + 0.85, minZ + 1.2);
  }

  if (id.includes('generator') || id.includes('pump') || id.includes('storage')) {
    for (let i = 0; i < 3; i++) {
      addBox(group, 1.6, 1.9, 0.7, ctx.rustMat, minX + 2 + i * 1.9, y + 0.95, maxZ - 1.2);
    }
    for (let i = 0; i < 2; i++) {
      addBox(group, 1.2, 0.9, 1.2, ctx.rustMat, maxX - 2.4, y + 0.45, minZ + 2 + i * 2.2);
    }
  }

  if (id.includes('security') || id.includes('maintenance')) {
    addBox(group, 1.6, 0.06, 0.8, ctx.woodDarkMat, cx, y + METRES.desk, cz);
    addBox(group, 0.6, 1.9, 0.6, ctx.metalMat, minX + 1, y + 0.95, maxZ - 1);
    addBox(group, 0.4, 0.3, 0.06, ctx.metalMat, cx + 1.2, y + 1.3, minZ + 0.2);
  }

  if (id==='b_tunnel'){
    for(const x of [minX+.4,maxX-.4])addBox(group,.19,.18,maxZ-minZ,ctx.rustMat,x,y+2.65,cz);
  }
  if (id.includes('tunnel')) {
    for (let i = 0; minZ+2+i*4<maxZ; i++) {
      addBox(group, 0.1, 2.6, 0.1, ctx.rustMat, minX + 0.4, y + 1.3, minZ + 2 + i * 4);
      addBox(group, 0.1, 2.6, 0.1, ctx.rustMat, maxX - 0.4, y + 1.3, minZ + 2 + i * 4);
    }
  }

  if (id.includes('playground') || id.includes('yard') || id.includes('approach')) {
    // Scattered benches and bins: landmarks instead of an empty field.
    addBox(group, 1.8, 0.45, 0.6, ctx.woodDarkMat, cx + 4, y + 0.22, cz + 4);
    addBox(group, 1.8, 0.45, 0.6, ctx.woodDarkMat, cx - 6, y + 0.22, cz - 6);
    addBox(group, 0.5, 0.9, 0.5, ctx.rustMat, cx - 2, y + 0.45, cz + 2);
  }

  void METRES.bench;
  void LEVEL_WALL_THICKNESS;
}

// ---------------------------------------------------------------------------
// Prop placement for the interactive tables
// ---------------------------------------------------------------------------

/** Visual shells for every searchable and hiding spot on a level. */
export function buildInteractiveProps(
  tex: TextureSet,
  levels: readonly LevelId[],
): { root: THREE.Group; searchables: Map<string, THREE.Object3D>; hiding: Map<string, THREE.Object3D> } {
  const root = new THREE.Group();
  root.name = 'interactive';
  const searchables = new Map<string, THREE.Object3D>();
  const hiding = new Map<string, THREE.Object3D>();
  const active = new Set(levels);
  const wood = mat(tex.wood, 0xffffff);
  const metal = mat(tex.metal, 0xffffff, { rough: 0.55, metal: 0.5 });
  const rust = mat(tex.metalRust, 0xffffff);

  for (const s of LEVEL_SEARCHABLES) {
    if (!active.has(s.level)) continue;
    const y = LEVEL_BY_ID[s.level].y;
    const g = new THREE.Group();
    g.position.set(s.x, y, s.z);
    g.name = `searchable-${s.id}`;
    if (['locker','cabinet','drawer','desk'].includes(s.kind)) {
      // The root is retained so interaction and animation handles stay stable.
    } else if (s.kind === 'compartment') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.7), rust);
      m.position.y = 0.3;
      g.add(m);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), wood);
      m.position.y = 0.4;
      g.add(m);
    }
    root.add(g);
    searchables.set(s.id, g);
  }

  for (const h of LEVEL_HIDING_SPOTS) {
    if (!active.has(h.level)) continue;
    const y = LEVEL_BY_ID[h.level].y;
    const g = new THREE.Group();
    g.position.set(h.x, y, h.z);
    g.rotation.y = h.yaw;
    g.name = `hiding-${h.id}`;
    if(['cabinet','cupboard','desk'].includes(h.kind)){
      root.add(g);hiding.set(h.id,g);continue;
    }
    const size =
      h.kind === 'cupboard'
        ? [0.9, 1.9, 0.55]
        : h.kind === 'desk'
          ? [1.3, 0.78, 0.7]
          : h.kind === 'bus'
            ? [2.4, 2.2, 9.4]
            : h.kind === 'shelter'
              ? [1.6, 1.9, 1.2]
              : [1.1, 1.7, 0.7];
    const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), h.kind === 'cupboard' ? metal : wood);
    m.position.y = size[1] / 2;
    g.add(m);
    root.add(g);
    hiding.set(h.id, g);
  }

  return { root, searchables, hiding };
}
