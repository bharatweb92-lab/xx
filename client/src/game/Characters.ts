import * as BABYLON from '@babylonjs/core';
import { groundHeight } from './World';

export interface CharOptions {
  skin: string; shirt: string; pants: string; hair: string; shoes: string;
  hairStyle: string; glasses?: boolean; jacket?: boolean; helmet?: boolean; female?: boolean;
}
export type AnimState = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'drive' | 'punch' | 'kick' | 'block' | 'crouch' | 'down' | 'dance' | 'wave';
export interface Humanoid {
  root: BABYLON.TransformNode;
  parts: { head: BABYLON.Mesh; torso: BABYLON.Mesh; armL: BABYLON.Mesh; armR: BABYLON.Mesh; legL: BABYLON.Mesh; legR: BABYLON.Mesh; hairMesh?: BABYLON.Mesh };
  opts: Required<CharOptions>;
  phase: number;
  actionT: number;      // punch/kick timer
  action: string;
  emoteT: number; currentEmote: string;
  applyOptions(o: CharOptions): void;
  setAction(a: string): void;
  emote(e: string): void;
  update(dt: number, state: AnimState, speed01: number, crouchAmt: number): void;
  attachToVehicle(vehRoot: BABYLON.TransformNode, seatLocal: BABYLON.Vector3, heading: number): void;
  detach(): void;
  dispose(): void;
}

const charMatCache = new Map<string, BABYLON.StandardMaterial>();
function cmat(scene: BABYLON.Scene, color: string, rough = 0.75): BABYLON.StandardMaterial {
  const k = color + '_' + rough;
  let m = charMatCache.get(k);
  if (!m) {
    m = new BABYLON.StandardMaterial('ch_' + color.replace('#', ''), scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(color.startsWith('#') ? color : '#aaaaaa');
    m.specularColor = new BABYLON.Color3(0.12, 0.12, 0.12);
    m.roughness = rough;
    charMatCache.set(k, m);
  }
  return m;
}

export function buildHumanoid(scene: BABYLON.Scene, opts: CharOptions): Humanoid {
  const o: Required<CharOptions> = {
    skin: opts.skin, shirt: opts.shirt, pants: opts.pants, hair: opts.hair, shoes: opts.shoes,
    hairStyle: opts.hairStyle || 'short', glasses: !!opts.glasses, jacket: !!opts.jacket,
    helmet: !!opts.helmet, female: !!opts.female,
  };
  const root = new BABYLON.TransformNode('humanoid', scene);
  const skinM = cmat(scene, o.skin, 0.6);
  const shirtM = cmat(scene, o.shirt);
  const pantsM = cmat(scene, o.pants);
  const hairM = cmat(scene, o.hair, 0.95);
  const shoeM = cmat(scene, o.shoes, 0.5);

  const mk = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: BABYLON.Material): BABYLON.Mesh => {
    const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z); m.material = mat; m.isPickable = false; m.parent = root;
    return m;
  };
  // dimensions (total ~1.78m). Legs pivot at hip (y=0.95), arms pivot at shoulder (y=1.45).
  const hipsY = 0.95;
  const torso = mk('torso', o.female ? 0.4 : 0.46, 0.56, 0.26, 0, hipsY + 0.28, 0, o.jacket ? cmat(scene, '#22262e') : shirtM);
  const head = BABYLON.MeshBuilder.CreateSphere('head', { diameter: 0.3, segments: 12 }, scene);
  head.scaling.y = 1.18;
  head.position.set(0, hipsY + 0.56 + 0.17, 0); head.material = skinM; head.isPickable = false; head.parent = root;
  // eyes hint
  const eyeM = cmat(scene, '#14100c', 0.4);
  mk('eyeL', 0.045, 0.045, 0.02, -0.06, hipsY + 0.75, 0.145, eyeM);
  mk('eyeR', 0.045, 0.045, 0.02, 0.06, hipsY + 0.75, 0.145, eyeM);

  const armGeoH = 0.62;
  const armL = BABYLON.MeshBuilder.CreateBox('armL', { width: 0.13, height: armGeoH, depth: 0.13 }, scene);
  armL.position.set(-0.32, hipsY + 0.5 - armGeoH / 2, 0); armL.material = o.jacket ? cmat(scene, '#22262e') : shirtM; armL.isPickable = false; armL.parent = root;
  // skin forearm hint via small second box parented at lower arm
  const armR = BABYLON.MeshBuilder.CreateBox('armR', { width: 0.13, height: armGeoH, depth: 0.13 }, scene);
  armR.position.set(0.32, hipsY + 0.5 - armGeoH / 2, 0); armR.material = armL.material; armR.isPickable = false; armR.parent = root;
  // hands
  const handL = BABYLON.MeshBuilder.CreateBox('handL', { width: 0.12, height: 0.14, depth: 0.12 }, scene);
  handL.position.set(0, -armGeoH / 2 - 0.05, 0); handL.material = skinM; handL.isPickable = false; handL.parent = armL;
  const handR = handL.clone('handR'); handR.parent = armR; handR.material = skinM;

  const legGeoH = 0.88;
  const legL = BABYLON.MeshBuilder.CreateBox('legL', { width: 0.17, height: legGeoH, depth: 0.17 }, scene);
  legL.position.set(-0.12, hipsY - legGeoH / 2, 0); legL.material = pantsM; legL.isPickable = false; legL.parent = root;
  const legR = BABYLON.MeshBuilder.CreateBox('legR', { width: 0.17, height: legGeoH, depth: 0.17 }, scene);
  legR.position.set(0.12, hipsY - legGeoH / 2, 0); legR.material = pantsM; legR.isPickable = false; legR.parent = root;
  for (const leg of [legL, legR]) {
    const shoe = BABYLON.MeshBuilder.CreateBox('shoe', { width: 0.17, height: 0.1, depth: 0.27 }, scene);
    shoe.position.set(0, -legGeoH / 2 + 0.02, 0.045); shoe.material = shoeM; shoe.isPickable = false; shoe.parent = leg;
  }
  // pivot correction: rotate around shoulder/hip points by offsetting geometry via position of mesh parent trick:
  // We keep meshes centered but adjust rotations around their centers — visually acceptable with small angles,
  // and we compensate swing by also translating slightly. (Stylized low-poly rig.)

  const humanoid: Humanoid = {
    root, opts: o, phase: Math.random() * 6, actionT: 0, action: '', emoteT: 0, currentEmote: '',
    parts: { head, torso, armL, armR, legL, legR },
    applyOptions(no: CharOptions) {
      Object.assign(o, { skin: no.skin ?? o.skin, shirt: no.shirt ?? o.shirt, pants: no.pants ?? o.pants, hair: no.hair ?? o.hair, shoes: no.shoes ?? o.shoes, hairStyle: no.hairStyle ?? o.hairStyle, glasses: no.glasses ?? o.glasses, jacket: no.jacket ?? o.jacket, helmet: no.helmet ?? o.helmet });
      torso.material = cmat(scene, o.jacket ? '#22262e' : o.shirt);
      armL.material = torso.material; armR.material = torso.material;
      legL.material = cmat(scene, o.pants); legR.material = legL.material;
      head.material = cmat(scene, o.skin, 0.6);
      handL.material = head.material; handR.material = head.material;
      humanoid.parts.hairMesh?.dispose();
      humanoid.parts.hairMesh = makeHair(scene, o, head, root, hairM);
      // glasses / helmet toggles are rebuilt via accessory group
      rebuildAccessories(scene, o, root, head);
    },
    setAction(a: string) { humanoid.action = a; humanoid.actionT = 0.38; },
    emote(e: string) { humanoid.currentEmote = e; humanoid.emoteT = e === 'dance' ? 3.2 : 1.6; },
    update(dt: number, state: AnimState, speed01: number, crouchAmt: number) {
      humanoid.actionT = Math.max(0, humanoid.actionT - dt);
      humanoid.emoteT = Math.max(0, humanoid.emoteT - dt);
      const freq = state === 'run' ? 11 : 7.5;
      if (state === 'walk' || state === 'run') humanoid.phase += dt * freq * (0.5 + speed01 * 0.7);
      const ph = humanoid.phase;
      const amp = state === 'run' ? 0.95 : state === 'walk' ? 0.55 : 0.05;
      const s = Math.sin(ph), c = Math.cos(ph);
      // base resets
      let aLx = 0, aRx = 0, lLx = 0, lRx = 0, bobY = 0, rootPitch = 0;
      if (state === 'walk' || state === 'run') {
        lLx = s * amp; lRx = -s * amp;
        aLx = -s * amp * 0.8; aRx = s * amp * 0.8;
        bobY = Math.abs(c) * (state === 'run' ? 0.09 : 0.05);
        rootPitch = state === 'run' ? 0.16 : 0.05;
      } else if (state === 'idle') {
        aLx = Math.sin(ph * 0.3) * 0.04; aRx = -aLx; bobY = Math.sin(ph * 0.6) * 0.012;
      } else if (state === 'jump') {
        lLx = -0.5; lRx = 0.35; aLx = -0.7; aRx = -0.9;
      } else if (state === 'fall') {
        lLx = -0.3 + s * 0.2; lRx = 0.3 - s * 0.2; aLx = -2.4; aRx = -2.4;
      } else if (state === 'swim') {
        aLx = s * 1.3 - 0.6; aRx = -s * 1.3 - 0.6; lLx = s * 0.5; lRx = -s * 0.5; rootPitch = 1.15;
      } else if (state === 'drive') {
        lLx = -1.35; lRx = -1.35; aLx = -0.85; aRx = -0.85;
      } else if (state === 'crouch') {
        lLx = -0.7; lRx = -0.5; aLx = 0.3; aRx = 0.3; bobY = -0.38 * Math.max(0.2, crouchAmt); rootPitch = 0.35;
      } else if (state === 'down') {
        rootPitch = -Math.PI / 2 + 0.12; bobY = -0.75; aLx = -0.4; aRx = 0.5; lLx = 0.15; lRx = -0.2;
      }
      // combat actions overlay
      if (humanoid.actionT > 0) {
        const t = 1 - humanoid.actionT / 0.38; // 0..1
        const strike = Math.sin(Math.min(1, t * 1.15) * Math.PI);
        if (humanoid.action === 'punch') { aRx = -1.5 * strike; lRx = -0.3 * strike; }
        else if (humanoid.action === 'kick') { lRx = -1.6 * strike; aRx = 0.4 * strike; rootPitch += 0.1 * strike; }
        else if (humanoid.action === 'block') { aLx = -1.1; aRx = -1.1; }
      }
      // emotes overlay
      if (humanoid.emoteT > 0) {
        if (humanoid.currentEmote === 'wave') { aRx = -2.6; armR.rotation.z = Math.sin(ph * 3) * 0.5; }
        else if (humanoid.currentEmote === 'dance') {
          const b = Math.sin(ph * 2.2);
          aLx = -2.6 + b * 0.4; aRx = -2.6 - b * 0.4; bobY = Math.abs(Math.sin(ph * 2.2)) * 0.08;
          lLx = b * 0.3; lRx = -b * 0.3; root.rotation.z = b * 0.08;
        } else if (humanoid.currentEmote === 'point') { aRx = -1.5; }
        else if (humanoid.currentEmote === 'salute') { aRx = -2.9; armR.rotation.z = 0.5; }
      } else { armR.rotation.z = 0; root.rotation.z = 0; }
      armL.rotation.x = aLx; armR.rotation.x = aRx;
      legL.rotation.x = lLx; legR.rotation.x = lRx;
      torso.rotation.x += (rootPitch - torso.rotation.x) * Math.min(1, dt * 10);
      torso.position.y = hipsY + 0.28 + bobY;
      head.position.y = hipsY + 0.73 + bobY + (state === 'crouch' ? -0.06 : 0);
      if (humanoid.parts.hairMesh) humanoid.parts.hairMesh.position.y = head.position.y + 0.1;
      // crouch whole-body sink
      root.position.y += 0; // (world placement handled by owner; bob applied to parts above)
      if (state === 'crouch') { torso.position.y -= 0.12 * crouchAmt; }
    },
    attachToVehicle(_v: BABYLON.TransformNode, _seat: BABYLON.Vector3, _h: number) { /* owner sets parenting */ },
    detach() { root.parent = null; },
    dispose() {
      root.getChildMeshes(false).forEach(m => m.dispose(false, false));
      root.dispose(false, false);
    },
  };
  humanoid.parts.hairMesh = makeHair(scene, o, head, root, hairM);
  rebuildAccessories(scene, o, root, head);
  return humanoid;
}
function makeHair(scene: BABYLON.Scene, o: Required<CharOptions>, head: BABYLON.Mesh, root: BABYLON.TransformNode, hairM: BABYLON.StandardMaterial): BABYLON.Mesh | undefined {
  const old = root.getChildMeshes().find(m => m.name === 'hairCap'); old?.dispose();
  const y = head.position.y + 0.09;
  if (o.hairStyle === 'bald' && !o.helmet) return undefined;
  if (o.helmet) {
    const h = BABYLON.MeshBuilder.CreateSphere('hairCap', { diameter: 0.4, segments: 12 }, scene);
    h.scaling.y = 0.75; h.position.set(0, y + 0.04, 0); h.material = cmat(scene, '#1677FF', 0.4);
    h.isPickable = false; h.parent = root; return h;
  }
  if (o.hairStyle === 'cap') {
    const cap = BABYLON.MeshBuilder.CreateSphere('hairCap', { diameter: 0.38, segments: 12 }, scene);
    cap.scaling.y = 0.55; cap.position.set(0, y + 0.05, 0); cap.material = cmat(scene, '#FF7433'); cap.isPickable = false; cap.parent = root;
    const brim = BABYLON.MeshBuilder.CreateBox('capBrim', { width: 0.3, height: 0.04, depth: 0.24 }, scene);
    brim.position.set(0, y + 0.03, 0.24); brim.material = cap.material; brim.isPickable = false; brim.parent = root;
    return cap;
  }
  const hair = BABYLON.MeshBuilder.CreateSphere('hairCap', { diameter: 0.35, segments: 12 }, scene);
  hair.scaling.set(1, o.hairStyle === 'long' ? 1.5 : o.hairStyle === 'spiky' ? 0.75 : 1.0, 1);
  hair.position.set(0, y + (o.hairStyle === 'long' ? -0.03 : 0.03), o.hairStyle === 'long' ? -0.04 : -0.015);
  hair.material = hairM; hair.isPickable = false; hair.parent = root;
  if (o.hairStyle === 'spiky') hair.scaling.x = 0.9;
  return hair;
}
const accGroups = new WeakMap<BABYLON.TransformNode, BABYLON.Mesh[]>();
function rebuildAccessories(scene: BABYLON.Scene, o: Required<CharOptions>, root: BABYLON.TransformNode, head: BABYLON.Mesh) {
  const prev = accGroups.get(root) || [];
  prev.forEach(m => m.dispose(false, false));
  const list: BABYLON.Mesh[] = [];
  if (o.glasses) {
    const gm = cmat(scene, '#0a0d12', 0.2);
    const lens = BABYLON.MeshBuilder.CreateBox('glasses', { width: 0.3, height: 0.09, depth: 0.05 }, scene);
    lens.position.set(0, head.position.y + 0.02, 0.16); lens.material = gm; lens.isPickable = false; lens.parent = root;
    list.push(lens);
  }
  accGroups.set(root, list);
}

/** Simple wandering pedestrian built on the humanoid rig. */
export class Pedestrian {
  human: Humanoid;
  pos = BABYLON.Vector3.Zero();
  heading = 0;
  speed = 1.35;
  route: BABYLON.Vector3[] = [];
  seg = 0;
  health = 1;
  down = false;
  downT = 0;
  fleeT = 0;
  phase = Math.random() * 10;
  constructor(human: Humanoid) { this.human = human; }
  setRoute(cx: number, cz: number, half: number) {
    this.route = [
      new BABYLON.Vector3(cx - half, 0, cz - half), new BABYLON.Vector3(cx + half, 0, cz - half),
      new BABYLON.Vector3(cx + half, 0, cz + half), new BABYLON.Vector3(cx - half, 0, cz + half),
    ];
    this.seg = Math.floor(Math.random() * 4);
    this.pos.copyFrom(this.route[this.seg]);
    this.sync(0);
  }
  sync(dt: number) {
    this.human.root.position.set(this.pos.x, groundHeight(this.pos.x, this.pos.z) + (this.down ? 0.55 : 0), this.pos.z);
    this.human.root.rotation.set(0, this.heading, 0);
    void dt;
  }
  update(dt: number, threat: BABYLON.Vector3 | null, dt2: number) {
    void dt2;
    if (this.down) {
      this.downT -= dt;
      if (this.downT <= 0) { this.down = false; this.health = 1; }
      this.human.update(dt, 'down', 0, 0);
      this.sync(dt);
      return;
    }
    let target: BABYLON.Vector3 | null = null;
    let sp = this.speed;
    if (threat && this.fleeT > 0) {
      this.fleeT -= dt;
      const away = this.pos.subtract(threat); away.y = 0;
      if (away.lengthSquared() > 0.001) { away.normalize(); target = this.pos.add(away.scale(10)); sp = 3.6; }
    }
    if (!target) target = this.route[this.seg];
    const to = target.subtract(this.pos); to.y = 0;
    const dist = to.length();
    if (dist < 1.2 && (!threat || this.fleeT <= 0)) { this.seg = (this.seg + 1) % this.route.length; return; }
    if (dist > 0.01) {
      const wantH = Math.atan2(to.x, to.z);
      let dh = wantH - this.heading;
      while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
      this.heading += dh * Math.min(1, dt * 6);
      this.pos.addInPlace(to.normalize().scale(sp * dt));
    }
    this.human.root.position.set(this.pos.x, groundHeight(this.pos.x, this.pos.z), this.pos.z);
    this.human.root.rotation.set(0, this.heading, 0);
    this.human.update(dt, sp > 2 ? 'run' : 'walk', sp > 2 ? 1 : 0.5, 0);
  }
  knockDown() { this.down = true; this.downT = 6; this.health = 0; this.human.root.position.y = groundHeight(this.pos.x, this.pos.z) + 0.55; }
  dispose() { this.human.dispose(); }
}
export const PED_OUTFITS: CharOptions[] = [
  { skin: '#c6885a', shirt: '#d4820a', pants: '#3a3f4a', hair: '#1c140e', shoes: '#e8e8e8', hairStyle: 'short' },
  { skin: '#8d5a3b', shirt: '#1e8449', pants: '#5d4c39', hair: '#0d0d0d', shoes: '#333333', hairStyle: 'spiky' },
  { skin: '#e0ac82', shirt: '#c2185b', pants: '#ececec', hair: '#5a3a1a', shoes: '#ffffff', hairStyle: 'long', female: true },
  { skin: '#6e4630', shirt: '#ececec', pants: '#1677FF', hair: '#141414', shoes: '#c0392b', hairStyle: 'cap' },
  { skin: '#c6885a', shirt: '#7d3c98', pants: '#242424', hair: '#2a1c10', shoes: '#e8e8e8', hairStyle: 'short' },
  { skin: '#f0c8a0', shirt: '#17a589', pants: '#8a6d3b', hair: '#b7950b', shoes: '#6b4530', hairStyle: 'long', female: true },
  { skin: '#8d5a3b', shirt: '#b03a2e', pants: '#ececec', hair: '#0d0d0d', shoes: '#222222', hairStyle: 'short' },
  { skin: '#d9a06a', shirt: '#2e4053', pants: '#1a1a2e', hair: '#3a2612', shoes: '#ffffff', hairStyle: 'spiky' },
];
