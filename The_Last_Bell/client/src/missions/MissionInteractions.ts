/**
 * V0.5 — world interaction layer for missions.
 *
 * Draws a beacon at every live mission point (only for the tracked objective by
 * default, so the world does not fill with markers), shows the hold prompt, and
 * binds the crate to its carriers visually. The client NEVER decides whether a
 * point is usable — it asks the server (`missionHold`) and the server checks the
 * distance against its own copy of the player position.
 */
import * as THREE from 'three';
import type { MissionHudPoint } from './MissionHUD.js';

export interface CrateView {
  id: string;
  x: number;
  y: number;
  z: number;
  level: string;
  targetX: number;
  targetZ: number;
  targetLevel: string;
  carriers: string[];
  delivered: boolean;
}

const LEVEL_Y: Record<string, number> = { basement: -4, ground: 0, first: 4.2, roof: 8.4, outdoor: 0 };

export interface NearestPoint {
  point: MissionHudPoint;
  distance: number;
}

export class MissionInteractions {
  private scene: THREE.Scene;
  private group = new THREE.Group();
  private beacons = new Map<string, THREE.Mesh>();
  private crateMeshes = new Map<string, THREE.Mesh>();
  private points: MissionHudPoint[] = [];
  private trackedUid = '';
  private active = false;
  private mat: THREE.MeshBasicMaterial;
  private crateMat: THREE.MeshStandardMaterial;
  private targetMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group.name = 'mission-markers';
    this.scene.add(this.group);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.5, depthWrite: false });
    this.targetMat = new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.42, depthWrite: false });
    this.crateMat = new THREE.MeshStandardMaterial({ color: 0x6b5540, roughness: 0.85, metalness: 0.05 });
  }

  setActive(active: boolean): void {
    this.active = active;
    this.group.visible = active;
    if (!active) this.clear();
  }

  setTracked(uid: string): void {
    this.trackedUid = uid;
  }

  setPoints(points: MissionHudPoint[]): void {
    this.points = points;
    if (!this.active) return;
    const wanted = new Set<string>();
    for (const point of points) {
      // Draw the tracked objective plus anything within 14 m, and nothing else.
      const keep = this.trackedUid ? point.uid === this.trackedUid : true;
      if (!keep) continue;
      wanted.add(point.uid + point.stepId);
    }
    for (const [key, mesh] of this.beacons) {
      if (!wanted.has(key)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        this.beacons.delete(key);
      }
    }
    for (const point of points) {
      const keep = this.trackedUid ? point.uid === this.trackedUid : true;
      if (!keep) continue;
      const key = point.uid + point.stepId;
      if (this.beacons.has(key)) continue;
      const geo = new THREE.CylinderGeometry(0.32, 0.32, 2.6, 10, 1, true);
      const mesh = new THREE.Mesh(geo, point.kind === 'puzzle' ? this.targetMat : this.mat);
      mesh.position.set(point.x, (LEVEL_Y[point.level] ?? 0) + 1.3, point.z);
      mesh.name = `mission-${key}`;
      this.group.add(mesh);
      this.beacons.set(key, mesh);
    }
  }

  /** Nearest mission point the player could act on right now. */
  nearest(player: { x: number; z: number; level: string }, maxDistance = 4.2): NearestPoint | null {
    let best: NearestPoint | null = null;
    for (const point of this.points) {
      if (point.level !== player.level) continue;
      const distance = Math.hypot(point.x - player.x, point.z - player.z);
      if (distance > maxDistance) continue;
      if (!best || distance < best.distance) best = { point, distance };
    }
    return best;
  }

  setCrates(crates: CrateView[]): void {
    if (!this.active) return;
    const seen = new Set<string>();
    for (const crate of crates) {
      seen.add(crate.id);
      let mesh = this.crateMeshes.get(crate.id);
      if (!mesh) {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.8), this.crateMat);
        mesh.name = `mission-crate-${crate.id}`;
        this.group.add(mesh);
        this.crateMeshes.set(crate.id, mesh);
      }
      mesh.position.set(crate.x, (LEVEL_Y[crate.level] ?? 0) + 0.45, crate.z);
      mesh.visible = !crate.delivered;
      const carried = crate.carriers.length > 0;
      (mesh.material as THREE.MeshStandardMaterial).emissive = new THREE.Color(carried ? 0x2a2114 : 0x000000);
    }
    for (const [id, mesh] of this.crateMeshes) {
      if (seen.has(id)) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
      this.crateMeshes.delete(id);
    }
  }

  animate(time: number): void {
    if (!this.active) return;
    const pulse = 0.35 + Math.sin(time * 3) * 0.15;
    this.mat.opacity = pulse;
    this.targetMat.opacity = 0.3 + Math.sin(time * 2.2 + 1) * 0.12;
    for (const mesh of this.beacons.values()) {
      mesh.rotation.y = time * 0.6;
    }
  }

  clear(): void {
    for (const mesh of this.beacons.values()) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.beacons.clear();
    for (const mesh of this.crateMeshes.values()) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.crateMeshes.clear();
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
    this.mat.dispose();
    this.targetMat.dispose();
    this.crateMat.dispose();
  }
}
