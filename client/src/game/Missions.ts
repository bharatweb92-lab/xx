import * as BABYLON from '@babylonjs/core';
import { POIS, groundHeight } from './World';

export type MissionType = 'delivery' | 'race' | 'taxi' | 'recovery' | 'patrol' | 'escape';
export interface MissionStage { x: number; z: number; label: string; }
export interface Mission {
  id: number; type: MissionType; title: string; desc: string;
  stages: MissionStage[]; stage: number;
  reward: number; xp: number; timeLimit: number; elapsed: number;
  vehicleRecommended: boolean;
  crewRaceId?: string;
}
export interface MissionEvent { kind: 'stage' | 'complete' | 'fail'; mission: Mission; message: string; }

let nextId = 1;
function roadPointNear(x: number, z: number, minD: number, maxD: number): { x: number; z: number } {
  for (let tries = 0; tries < 24; tries++) {
    const a = Math.random() * Math.PI * 2;
    const d = minD + Math.random() * (maxD - minD);
    let px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    px = Math.round(px / 48) * 48 + 5; pz = Math.round(pz / 48) * 48 + 5;
    if (Math.abs(px) > 1500 || Math.abs(pz) > 1500) continue;
    if (groundHeight(px, pz) < -0.5) continue; // not in the sea
    if (px < -340) continue; // keep jobs on land near city roads mostly
    return { x: px, z: pz };
  }
  const poi = POIS[Math.floor(Math.random() * 6)];
  return { x: poi.x + 14, z: poi.z + 14 };
}
function poiPoint(): { x: number; z: number; name: string } {
  const p = POIS[Math.floor(Math.random() * 10)];
  return { x: p.x + 18, z: p.z + 18, name: p.name };
}

export class MissionManager {
  offers: Mission[] = [];
  current: Mission | null = null;
  beacon: BABYLON.Mesh;
  beaconRing: BABYLON.Mesh;
  private beaconMat: BABYLON.StandardMaterial;
  private pulse = 0;
  constructor(scene: BABYLON.Scene) {
    this.beaconMat = new BABYLON.StandardMaterial('missionBeacon', scene);
    this.beaconMat.diffuseColor = new BABYLON.Color3(1, 0.45, 0.1);
    this.beaconMat.emissiveColor = new BABYLON.Color3(0.9, 0.4, 0.05);
    this.beaconMat.alpha = 0.28; this.beaconMat.specularColor = new BABYLON.Color3(0, 0, 0);
    this.beacon = BABYLON.MeshBuilder.CreateCylinder('missionBeaconMesh', { height: 26, diameter: 5, tessellation: 14 }, scene);
    this.beacon.material = this.beaconMat; this.beacon.isPickable = false; this.beacon.setEnabled(false);
    const ringMat = new BABYLON.StandardMaterial('missionRing', scene);
    ringMat.diffuseColor = new BABYLON.Color3(1, 0.65, 0.16); ringMat.emissiveColor = new BABYLON.Color3(0.8, 0.42, 0.05);
    this.beaconRing = BABYLON.MeshBuilder.CreateTorus('missionRingMesh', { diameter: 7, thickness: 0.35, tessellation: 28 }, scene);
    this.beaconRing.material = ringMat; this.beaconRing.isPickable = false; this.beaconRing.setEnabled(false);
  }
  generateOffers(playerPos: BABYLON.Vector3) {
    this.offers = [];
    const types: MissionType[] = ['delivery', 'race', 'taxi', 'recovery', 'patrol'];
    for (let i = 0; i < 3; i++) this.offers.push(this.makeMission(types[Math.floor(Math.random() * types.length)], playerPos));
  }
  private makeMission(type: MissionType, p: BABYLON.Vector3): Mission {
    const base = { id: nextId++, type, stage: 0, elapsed: 0 } as Mission;
    if (type === 'delivery') {
      const a = roadPointNear(p.x, p.z, 180, 520); const b = poiPoint();
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      Object.assign(base, {
        title: 'Courier Run', desc: `Pick up the parcel, then deliver it to ${b.name}.`,
        stages: [{ x: a.x, z: a.z, label: 'Pick up the parcel' }, { x: b.x, z: b.z, label: `Deliver to ${b.name}` }],
        reward: Math.round(900 + dist * 2.4), xp: 40, timeLimit: 240, vehicleRecommended: true,
      });
    } else if (type === 'race') {
      const stages: MissionStage[] = [];
      let cur = { x: p.x, z: p.z };
      const n = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) { const np = roadPointNear(cur.x, cur.z, 220, 460); stages.push({ x: np.x, z: np.z, label: `Checkpoint ${i + 1}/${n}` }); cur = np; }
      Object.assign(base, {
        title: 'Aurora Street Race', desc: 'Hit every checkpoint before time runs out. Drive!',
        stages, reward: 2200 + n * 500, xp: 70, timeLimit: 150 + n * 45, vehicleRecommended: true,
      });
    } else if (type === 'taxi') {
      const a = roadPointNear(p.x, p.z, 160, 420); const b = poiPoint();
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      Object.assign(base, {
        title: 'Taxi Fare', desc: `Pick up your passenger, drop them at ${b.name}. Smooth driving, good tips.`,
        stages: [{ x: a.x, z: a.z, label: 'Pick up the passenger' }, { x: b.x, z: b.z, label: `Drop off at ${b.name}` }],
        reward: Math.round(700 + dist * 2.1), xp: 35, timeLimit: 300, vehicleRecommended: true,
      });
    } else if (type === 'recovery') {
      const a = roadPointNear(p.x, p.z, 260, 640);
      Object.assign(base, {
        title: 'Vehicle Recovery', desc: 'A vehicle was left across the city. Reach it and bring it back to AOW Garage.',
        stages: [{ x: a.x, z: a.z, label: 'Reach the marked vehicle' }, { x: 96, z: 96, label: 'Return it to AOW Garage' }],
        reward: 2600, xp: 60, timeLimit: 300, vehicleRecommended: true,
      });
    } else {
      const stages: MissionStage[] = [];
      let cur = { x: p.x, z: p.z };
      for (let i = 0; i < 3; i++) { const np = roadPointNear(cur.x, cur.z, 90, 260); stages.push({ x: np.x, z: np.z, label: `Patrol point ${i + 1}/3` }); cur = np; }
      Object.assign(base, {
        title: 'City Patrol', desc: 'Walk the patrol route and check in at every point.',
        stages, reward: 1300, xp: 45, timeLimit: 300, vehicleRecommended: false,
      });
    }
    return base;
  }
  accept(m: Mission) {
    this.current = m;
    this.offers = this.offers.filter(o => o.id !== m.id);
    this.placeBeacon();
  }
  abandon() { this.current = null; this.beacon.setEnabled(false); this.beaconRing.setEnabled(false); }
  private placeBeacon() {
    if (!this.current) return;
    const st = this.current.stages[this.current.stage]; if (!st) return;
    const y = groundHeight(st.x, st.z);
    this.beacon.position.set(st.x, y + 13, st.z);
    this.beaconRing.position.set(st.x, y + 0.4, st.z);
    this.beaconRing.rotation.x = Math.PI / 2;
    this.beacon.setEnabled(true); this.beaconRing.setEnabled(true);
  }
  currentTarget(): MissionStage | null {
    if (!this.current) return null;
    return this.current.stages[this.current.stage] || null;
  }
  update(dt: number, pos: BABYLON.Vector3, inVehicleSpeedKmh: number): MissionEvent | null {
    this.pulse += dt;
    if (this.beacon.isEnabled()) {
      const bs = 1 + Math.sin(this.pulse * 3.2) * 0.18; this.beaconRing.scaling.set(bs, bs, bs);
      this.beaconMat.alpha = 0.22 + Math.sin(this.pulse * 3.2) * 0.07;
      this.beaconRing.rotation.z += dt * 1.4;
    }
    if (!this.current) return null;
    const m = this.current;
    m.elapsed += dt;
    if (m.elapsed > m.timeLimit) {
      this.abandon();
      return { kind: 'fail', mission: m, message: 'TIME UP — mission failed. NOVA will find you a new job.' };
    }
    const st = m.stages[m.stage];
    const d = Math.hypot(pos.x - st.x, pos.z - st.z);
    const slowEnough = m.type !== 'race' || inVehicleSpeedKmh < 90;
    const radius = m.type === 'race' ? 9 : 7;
    if (d < radius && slowEnough) {
      if (m.stage + 1 >= m.stages.length) {
        const done = m;
        this.abandon();
        return { kind: 'complete', mission: done, message: `MISSION COMPLETE — ${done.title}` };
      }
      m.stage++;
      // race bonus for speed over remaining distance
      this.placeBeacon();
      return { kind: 'stage', mission: m, message: m.stages[m.stage].label };
    }
    return null;
  }
  /** Fresh procedural offer (used after completions / from NOVA suggestions). */
  suggest(playerPos: BABYLON.Vector3): Mission {
    const types: MissionType[] = ['delivery', 'race', 'taxi', 'recovery', 'patrol'];
    const m = this.makeMission(types[Math.floor(Math.random() * types.length)], playerPos);
    this.offers.unshift(m);
    if (this.offers.length > 4) this.offers.pop();
    return m;
  }
}
