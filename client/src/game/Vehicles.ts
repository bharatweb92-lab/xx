import * as BABYLON from '@babylonjs/core';
import { groundHeight } from './World';

export interface VehicleSpec { topSpeed: number; accel: number; brake: number; grip: number; w: number; l: number; h: number; wheelR: number; kind: string; }
export const VEHICLE_SPECS: Record<string, VehicleSpec> = {
  hatch:    { topSpeed: 38, accel: 11, brake: 22, grip: 9,  w: 1.8, l: 4.0, h: 1.45, wheelR: 0.34, kind: 'hatch' },
  sedan:    { topSpeed: 47, accel: 12, brake: 24, grip: 9.5, w: 1.85, l: 4.7, h: 1.45, wheelR: 0.36, kind: 'sedan' },
  suv:      { topSpeed: 45, accel: 11, brake: 24, grip: 8.5, w: 1.95, l: 4.9, h: 1.9, wheelR: 0.42, kind: 'suv' },
  auto:     { topSpeed: 27, accel: 8,  brake: 16, grip: 10, w: 1.45, l: 3.0, h: 1.85, wheelR: 0.3, kind: 'auto' },
  moto:     { topSpeed: 54, accel: 17, brake: 24, grip: 7.5, w: 0.7, l: 2.2, h: 1.15, wheelR: 0.33, kind: 'moto' },
  sports:   { topSpeed: 68, accel: 19, brake: 28, grip: 11, w: 1.9, l: 4.4, h: 1.15, wheelR: 0.36, kind: 'sports' },
  pickup:   { topSpeed: 43, accel: 11, brake: 22, grip: 8.5, w: 1.95, l: 5.2, h: 1.9, wheelR: 0.4, kind: 'pickup' },
  taxi:     { topSpeed: 41, accel: 10, brake: 22, grip: 9, w: 1.9, l: 5.0, h: 2.0, wheelR: 0.38, kind: 'taxi' },
  truck:    { topSpeed: 35, accel: 7,  brake: 18, grip: 7,  w: 2.3, l: 8.5, h: 3.0, wheelR: 0.5, kind: 'truck' },
  supercar: { topSpeed: 84, accel: 26, brake: 32, grip: 12, w: 2.0, l: 4.6, h: 1.05, wheelR: 0.37, kind: 'supercar' },
  police:   { topSpeed: 56, accel: 16, brake: 27, grip: 10.5, w: 1.85, l: 4.8, h: 1.5, wheelR: 0.37, kind: 'police' },
  bus:      { topSpeed: 32, accel: 7,  brake: 18, grip: 7,  w: 2.4, l: 10.5, h: 3.1, wheelR: 0.5, kind: 'bus' },
  boat:     { topSpeed: 17, accel: 5.5, brake: 9, grip: 3,  w: 2.6, l: 6.4, h: 1.7, wheelR: 0.5, kind: 'boat' },
};

const matCache = new Map<string, BABYLON.StandardMaterial>();
function bodyMat(scene: BABYLON.Scene, color: string): BABYLON.StandardMaterial {
  const k = 'body_' + color;
  let m = matCache.get(k);
  if (!m) {
    m = new BABYLON.StandardMaterial(k, scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(color);
    m.specularColor = new BABYLON.Color3(0.55, 0.55, 0.6);
    m.roughness = 0.35;
    matCache.set(k, m);
  }
  return m;
}
interface SharedMats { tire: BABYLON.StandardMaterial; rim: BABYLON.StandardMaterial; glass: BABYLON.StandardMaterial; dark: BABYLON.StandardMaterial; chrome: BABYLON.StandardMaterial; redLight: BABYLON.StandardMaterial; headLight: BABYLON.StandardMaterial; }
let shared: SharedMats | null = null;
function sharedMats(scene: BABYLON.Scene): SharedMats {
  if (shared) return shared;
  const mk = (n: string, c: string, spec = 0.1, rough = 0.9, emissive = '') => {
    const m = new BABYLON.StandardMaterial(n, scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(c);
    m.specularColor = new BABYLON.Color3(spec, spec, spec); m.roughness = rough;
    if (emissive) m.emissiveColor = BABYLON.Color3.FromHexString(emissive);
    return m;
  };
  shared = {
    tire: mk('tireMat', '#15181c', 0.05, 1),
    rim: mk('rimMat', '#c8ccd2', 0.8, 0.3),
    glass: mk('carGlass', '#101b28', 0.9, 0.12),
    dark: mk('trimMat', '#22262d', 0.2, 0.8),
    chrome: mk('chromeMat', '#aeb6c2', 0.9, 0.25),
    redLight: mk('brakeMat', '#660f0f', 0.2, 0.4, '#7a0000'),
    headLight: mk('headMat', '#8a8f7a', 0.3, 0.3, '#33331e'),
  };
  return shared;
}

export interface VehicleMesh {
  root: BABYLON.TransformNode;
  wheels: BABYLON.Mesh[];
  frontWheels: BABYLON.Mesh[];
  lightbarL?: BABYLON.Mesh; lightbarR?: BABYLON.Mesh;
  brakeMat: BABYLON.StandardMaterial; headMat: BABYLON.StandardMaterial;
  beaconMats: BABYLON.StandardMaterial[];
  spec: VehicleSpec; kind: string;
}
export function specFor(kind: string): VehicleSpec { return VEHICLE_SPECS[kind] || VEHICLE_SPECS.hatch; }

export function buildVehicleMesh(scene: BABYLON.Scene, kind: string, color: string, police = false, taxiSign = false): VehicleMesh {
  const spec = specFor(kind);
  const M = sharedMats(scene);
  const paint = police ? bodyMat(scene, '#e8ecf2') : bodyMat(scene, color);
  const accent = bodyMat(scene, '#1677FF');
  const root = new BABYLON.TransformNode('veh_' + kind, scene);
  const parts: BABYLON.Mesh[] = [];
  const add = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: BABYLON.Material, parent?: BABYLON.TransformNode | BABYLON.Mesh) => {
    const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z); m.material = mat; m.receiveShadows = true; m.isPickable = false;
    if (parent) m.parent = parent; else m.parent = root;
    parts.push(m); return m;
  };
  const wr = spec.wheelR;
  const groundY = wr + 0.12;

  if (kind === 'moto') {
    add('motoBody', 0.42, 0.5, 1.9, 0, groundY + 0.35, 0, paint);
    add('motoTank', 0.4, 0.3, 0.7, 0, groundY + 0.62, 0.25, paint);
    add('motoSeat', 0.36, 0.14, 0.8, 0, groundY + 0.62, -0.45, M.dark!);
    const fw = wheelMesh(scene, wr, 0, groundY, 0.95, kind); fw.parent = root; parts.push(fw);
    const bw = wheelMesh(scene, wr, 0, groundY, -0.95, kind); bw.parent = root; parts.push(bw);
    const brakeMat = M.redLight!.clone('motoBrake'); const headMat = M.headLight!.clone('motoHead');
    add('motoTail', 0.3, 0.18, 0.1, 0, groundY + 0.55, -1.0, brakeMat);
    add('motoLight', 0.28, 0.2, 0.1, 0, groundY + 0.6, 1.05, headMat);
    return finish(root, [fw, bw], [fw], undefined, undefined, brakeMat, headMat, [], spec, kind);
  }

  if (kind === 'boat') {
    const accent = bodyMat(scene, '#FF7433');
    const white = bodyMat(scene, '#eef2f6');
    add('boatHull', 2.4, 0.95, 5.4, 0, 0.42, -0.3, paint);
    // bow wedge (vertical triangular prism, apex forward +Z)
    const bow = BABYLON.MeshBuilder.CreateCylinder('boatBow', { height: 0.95, diameter: 2.2, tessellation: 3 }, scene);
    bow.scaling.set(1.05, 1, 0.85);
    bow.rotation.y = Math.PI;
    bow.position.set(0, 0.42, 2.85);
    bow.material = paint; bow.receiveShadows = true; bow.isPickable = false; bow.parent = root;
    parts.push(bow);
    add('boatStripe', 2.46, 0.3, 5.0, 0, 0.62, -0.3, accent);
    add('boatDeck', 2.15, 0.22, 3.4, 0, 0.98, -0.5, white);
    add('boatConsole', 1.25, 0.75, 0.55, 0, 1.35, 0.75, white);
    add('boatShield', 1.2, 0.55, 0.1, 0, 1.78, 0.95, M.glass!);
    add('boatBench', 1.85, 0.5, 0.65, 0, 1.15, -0.85, M.dark!);
    add('boatBench2', 1.85, 0.5, 0.6, 0, 1.15, -2.0, M.dark!);
    add('boatMotor', 0.55, 1.0, 0.45, 0, 0.85, -3.25, M.dark!);
    const brakeMat = M.redLight!.clone('boatBrake');
    const headMat = M.headLight!.clone('boatHead');
    add('boatLight', 0.5, 0.18, 0.2, 0, 1.05, 3.4, headMat);
    add('boatTail', 0.7, 0.16, 0.1, 0, 0.75, -3.05, brakeMat);
    return finish(root, [], [], undefined, undefined, brakeMat, headMat, [], spec, kind);
  }
  const bodyH = kind === 'truck' ? 1.15 : kind === 'bus' ? 2.2 : spec.h * 0.52;
  // main lower body (forward = +Z local)
  add('body', spec.w, bodyH, spec.l, 0, groundY + bodyH / 2, 0, paint);
  // hood slope suggestion + bumpers
  if (kind === 'hatch' || kind === 'sedan' || kind === 'sports' || kind === 'supercar' || kind === 'police') {
    const hoodH = bodyH * 0.55;
    add('hood', spec.w * 0.94, hoodH, spec.l * 0.24, 0, groundY + bodyH * 0.55, spec.l * 0.36, paint);
  }
  add('grille', spec.w * 0.6, 0.3, 0.1, 0, groundY + bodyH * 0.62, spec.l / 2 + 0.02, M.chrome!);

  // cabin
  if (kind === 'truck') {
    add('cab', spec.w, 1.5, 1.9, 0, groundY + bodyH + 0.75, spec.l / 2 - 1.15, paint);
    add('cabGlass', spec.w * 0.92, 0.7, 0.12, 0, groundY + bodyH + 1.05, spec.l / 2 - 0.22, M.glass!);
    add('cargo', spec.w * 1.04, 2.0, spec.l - 2.6, 0, groundY + bodyH + 0.9, -1.2, M.chrome!);
  } else if (kind === 'bus') {
    add('busGlass', spec.w * 0.94, 0.9, spec.l * 0.92, 0, groundY + bodyH * 0.72, 0, M.glass!);
    if (taxiSign) add('busSign', 1.6, 0.4, 0.2, 0, groundY + bodyH + 0.2, spec.l / 2 + 0.1, M.headLight!);
  } else if (kind === 'auto') {
    add('autoCabin', spec.w * 0.95, 0.95, spec.l * 0.55, 0, groundY + bodyH + 0.45, -0.25, paint);
    add('autoGlass', spec.w * 0.88, 0.6, 0.1, 0, groundY + bodyH + 0.5, spec.l * 0.24, M.glass!);
    add('autoRoof', spec.w * 0.98, 0.12, spec.l * 0.6, 0, groundY + bodyH + 0.98, -0.25, M.dark!);
    add('autoFront', spec.w * 0.55, 0.8, 0.8, 0, groundY + bodyH * 0.8, spec.l / 2 - 0.4, paint);
  } else if (kind === 'pickup') {
    add('pickupCab', spec.w * 0.95, 0.85, 1.9, 0, groundY + bodyH + 0.4, 0.9, paint);
    add('pickupGlass', spec.w * 0.86, 0.55, 1.7, 0, groundY + bodyH + 0.55, 0.9, M.glass!);
    add('pickupBed', spec.w * 0.98, 0.5, 2.4, 0, groundY + bodyH + 0.1, -1.55, M.dark!);
  } else {
    const cabLen = kind === 'suv' ? spec.l * 0.52 : spec.l * 0.44;
    const cabH = Math.max(0.55, spec.h - bodyH - 0.1);
    const cabZ = kind === 'suv' ? -0.2 : -spec.l * 0.04;
    add('cabin', spec.w * 0.88, cabH, cabLen, 0, groundY + bodyH + cabH / 2, cabZ, M.glass!);
    add('roof', spec.w * 0.82, 0.12, cabLen * 0.92, 0, groundY + bodyH + cabH + 0.05, cabZ, paint);
    if (kind === 'sports' || kind === 'supercar') { // rear spoiler
      add('spoiler', spec.w * 0.95, 0.09, 0.45, 0, groundY + bodyH + 0.42, -spec.l / 2 + 0.3, M.dark!);
      add('spoilerPostL', 0.08, 0.4, 0.3, -spec.w * 0.35, groundY + bodyH + 0.2, -spec.l / 2 + 0.3, M.dark!);
      add('spoilerPostR', 0.08, 0.4, 0.3, spec.w * 0.35, groundY + bodyH + 0.2, -spec.l / 2 + 0.3, M.dark!);
    }
    if (kind === 'suv') add('spare', 0.85, 0.85, 0.3, 0, groundY + bodyH * 0.8, -spec.l / 2 - 0.22, M.tire!);
  }

  // lights
  const brakeMat = M.redLight!.clone('brake_' + kind + '_' + Math.floor(Math.random() * 1e6));
  const headMat = M.headLight!.clone('head_' + kind + '_' + Math.floor(Math.random() * 1e6));
  add('tailL', spec.w * 0.3, 0.24, 0.12, -spec.w * 0.32, groundY + bodyH * 0.78, -spec.l / 2 - 0.03, brakeMat, undefined);
  add('tailR', spec.w * 0.3, 0.24, 0.12, spec.w * 0.32, groundY + bodyH * 0.78, -spec.l / 2 - 0.03, brakeMat, undefined);
  add('headL', spec.w * 0.3, 0.24, 0.12, -spec.w * 0.32, groundY + bodyH * 0.72, spec.l / 2 + 0.03, headMat);
  add('headR', spec.w * 0.3, 0.24, 0.12, spec.w * 0.32, groundY + bodyH * 0.72, spec.l / 2 + 0.03, headMat);
  if (police) {
    add('policeStripe', spec.w + 0.04, 0.4, spec.l * 0.96, 0, groundY + bodyH * 0.45, 0, accent, undefined);
  }
  if (taxiSign && kind !== 'bus') {
    const tm = M.headLight!.clone('taxiSignMat');
    add('taxiSign', 0.9, 0.3, 0.35, 0, groundY + bodyH + (spec.h - bodyH) + 0.25, 0, tm);
  }

  // wheels
  const wheels: BABYLON.Mesh[] = []; const frontWheels: BABYLON.Mesh[] = [];
  const wPos: [number, number, boolean][] = [
    [-spec.w / 2 + 0.05, spec.l * 0.32, true], [spec.w / 2 - 0.05, spec.l * 0.32, true],
    [-spec.w / 2 + 0.05, -spec.l * 0.32, false], [spec.w / 2 - 0.05, -spec.l * 0.32, false],
  ];
  if (kind === 'truck' || kind === 'bus') wPos.push([-spec.w / 2 + 0.05, -spec.l * 0.18, false], [spec.w / 2 - 0.05, -spec.l * 0.18, false]);
  for (const [x, z, front] of wPos) {
    const w = wheelMesh(scene, wr, x, groundY, z, kind);
    w.parent = root; wheels.push(w); if (front) frontWheels.push(w);
  }

  let lightbarL: BABYLON.Mesh | undefined, lightbarR: BABYLON.Mesh | undefined;
  const beaconMats: BABYLON.StandardMaterial[] = [];
  if (police) {
    const lbMat = new BABYLON.StandardMaterial('lightbarBlue', scene);
    lbMat.diffuseColor = new BABYLON.Color3(0.1, 0.1, 0.6); lbMat.emissiveColor = new BABYLON.Color3(0, 0, 1.2);
    const lrMat = new BABYLON.StandardMaterial('lightbarRed', scene);
    lrMat.diffuseColor = new BABYLON.Color3(0.6, 0.05, 0.05); lrMat.emissiveColor = new BABYLON.Color3(1.2, 0, 0);
    lightbarL = add('lightbarL', spec.w * 0.38, 0.22, 0.3, -spec.w * 0.2, groundY + spec.h + 0.18, 0, lbMat);
    lightbarR = add('lightbarR', spec.w * 0.38, 0.22, 0.3, spec.w * 0.2, groundY + spec.h + 0.18, 0, lrMat);
    beaconMats.push(lbMat, lrMat);
  }
  return finish(root, wheels, frontWheels, lightbarL, lightbarR, brakeMat, headMat, beaconMats, spec, kind);
}
function finish(root: BABYLON.TransformNode, wheels: BABYLON.Mesh[], front: BABYLON.Mesh[], ll: BABYLON.Mesh | undefined, lr: BABYLON.Mesh | undefined, brakeMat: BABYLON.StandardMaterial, headMat: BABYLON.StandardMaterial, beaconMats: BABYLON.StandardMaterial[], spec: VehicleSpec, kind: string): VehicleMesh {
  return { root, wheels, frontWheels: front, lightbarL: ll, lightbarR: lr, brakeMat, headMat, beaconMats, spec, kind };
}
const wheelGeoCache = new Map<string, BABYLON.Mesh>();
function wheelMesh(scene: BABYLON.Scene, r: number, x: number, y: number, z: number, kind: string): BABYLON.Mesh {
  const M = sharedMats(scene);
  const w = BABYLON.MeshBuilder.CreateCylinder('wheel', { height: 0.26, diameter: r * 2, tessellation: 12 }, scene);
  w.rotation.z = Math.PI / 2;
  w.position.set(x, y, z);
  w.material = M.tire; w.isPickable = false;
  const hub = BABYLON.MeshBuilder.CreateCylinder('hub', { height: 0.28, diameter: r * 0.95, tessellation: 8 }, scene);
  hub.rotation.z = Math.PI / 2; hub.material = M.rim; hub.isPickable = false;
  hub.parent = w;
  void kind; void wheelGeoCache;
  return w;
}

/** Arcade vehicle state with drift-capable velocity decomposition. */
export class ArcadeVehicle {
  mesh: VehicleMesh;
  pos = BABYLON.Vector3.Zero();
  heading = 0;            // radians, 0 = +Z
  speed = 0;              // forward speed m/s
  latSpeed = 0;           // sideways slide m/s
  steerVis = 0;
  health = 1;
  lightsOn = false;
  hasLights = false;
  private spin = 0;
  constructor(mesh: VehicleMesh) { this.mesh = mesh; }
  get spec() { return this.mesh.spec; }
  get velForward() { return this.speed; }
  forwardVec(out = new BABYLON.Vector3()): BABYLON.Vector3 {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }
  rightVec(out = new BABYLON.Vector3()): BABYLON.Vector3 {
    return out.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
  }
  /** throttle -1..1, steer -1..1 (left positive?), handbrake */
  update(dt: number, throttle: number, steer: number, handbrake: boolean, slippery = 1, boost = 1) {
    const spec = this.spec;
    const topBoost = spec.topSpeed * boost;
    if (throttle > 0) this.speed += spec.accel * boost * dt * (1 - Math.max(0, this.speed) / (topBoost * 1.15));
    else if (throttle < 0) {
      if (this.speed > 0.5) this.speed -= spec.brake * dt;
      else this.speed += spec.accel * 0.55 * dt * (1 - Math.abs(this.speed) / (spec.topSpeed * 0.4));
    }
    // rolling drag + handbrake
    this.speed -= this.speed * (handbrake ? 1.6 : 0.35) * dt;
    if (handbrake) this.latSpeed += steer * this.speed * 1.4 * dt * slippery;
    this.speed = BABYLON.Scalar.Clamp(this.speed, -spec.topSpeed * 0.45, topBoost * 1.25);
    // steering scaled by speed (less twitchy at speed, no turning when parked)
    const speedFac = BABYLON.Scalar.Clamp(Math.abs(this.speed) / 6, 0, 1) * (1 - 0.45 * BABYLON.Scalar.Clamp(Math.abs(this.speed) / spec.topSpeed, 0, 1));
    const turnRate = steer * 1.9 * speedFac * Math.sign(this.speed || 1) * (handbrake ? 1.45 : 1);
    this.heading += turnRate * dt;
    // lateral grip kills slide
    const grip = (handbrake ? spec.grip * 0.25 : spec.grip) / slippery;
    this.latSpeed -= this.latSpeed * Math.min(1, grip * dt);
    this.steerVis += (steer - this.steerVis) * Math.min(1, dt * 10);
    // integrate
    const f = this.forwardVec(), rgt = this.rightVec();
    this.pos.addInPlace(f.scale(this.speed * dt)).addInPlace(rgt.scale(this.latSpeed * dt));
    const gy = groundHeight(this.pos.x, this.pos.z);
    this.pos.y = gy;
    this.syncMesh(dt);
    return gy;
  }
  syncMesh(dt = 0) {
    const f = this.forwardVec();
    this.mesh.root.position.copyFrom(this.pos);
    this.mesh.root.rotation.set(0, this.heading, 0);
    // pitch/roll by terrain slope + accel squat
    const ahead = groundHeight(this.pos.x + f.x * 2, this.pos.z + f.z * 2);
    const behind = groundHeight(this.pos.x - f.x * 2, this.pos.z - f.z * 2);
    this.mesh.root.rotation.x = BABYLON.Scalar.Clamp(Math.atan2(behind - ahead, 4), -0.3, 0.3);
    const rgt = this.rightVec();
    const rl = groundHeight(this.pos.x - rgt.x * 1.4, this.pos.z - rgt.z * 1.4);
    const rr = groundHeight(this.pos.x + rgt.x * 1.4, this.pos.z + rgt.z * 1.4);
    this.mesh.root.rotation.z = BABYLON.Scalar.Clamp(Math.atan2(rl - rr, 2.8), -0.3, 0.3) + BABYLON.Scalar.Clamp(-this.latSpeed * 0.012, -0.08, 0.08);
    // wheels
    this.spin += (this.speed * dt) / Math.max(0.1, this.spec.wheelR);
    for (const w of this.mesh.wheels) w.rotation.x = this.spin;
    for (const fw of this.mesh.frontWheels) fw.rotation.y = -this.steerVis * 0.42;
    void f;
  }
  setPos(v: BABYLON.Vector3, heading: number) {
    this.pos.copyFrom(v); this.pos.y = groundHeight(v.x, v.z);
    this.heading = heading; this.speed = 0; this.latSpeed = 0;
    this.syncMesh();
  }
  setLights(on: boolean, night: boolean) {
    this.lightsOn = on;
    const active = on || night;
    this.mesh.headMat.emissiveColor = active ? new BABYLON.Color3(1.6, 1.5, 1.1) : new BABYLON.Color3(0.2, 0.2, 0.12);
  }
  setBrake(on: boolean) {
    this.mesh.brakeMat.emissiveColor = on ? new BABYLON.Color3(2.2, 0.15, 0.1) : new BABYLON.Color3(0.48, 0, 0);
  }
  flashBeacons(t: number) {
    if (!this.mesh.beaconMats.length) return;
    const phase = Math.floor(t * 6) % 2 === 0;
    this.mesh.beaconMats[0].emissiveColor = phase ? new BABYLON.Color3(0.3, 0.3, 3) : new BABYLON.Color3(0, 0, 0.25);
    if (this.mesh.beaconMats[1]) this.mesh.beaconMats[1].emissiveColor = phase ? new BABYLON.Color3(0.25, 0, 0) : new BABYLON.Color3(3, 0.2, 0.2);
  }
  dispose() {
    this.mesh.root.getChildMeshes(false).forEach(m => m.dispose(false, false));
    this.mesh.root.dispose(false, false);
  }
}
export const TRAFFIC_KINDS = ['hatch', 'sedan', 'hatch', 'sedan', 'suv', 'auto', 'taxi', 'pickup', 'hatch', 'sedan'];
export const TRAFFIC_COLORS = ['#c0392b', '#2471a3', '#7f8c8d', '#e8e8e8', '#1e8449', '#d4820a', '#5d6d7e', '#8e44ad', '#b7950b', '#922b21'];
