/**
 * V0.2 — first-person controller for the human ghost.
 *
 * The ghost does NOT walk: it floats with gradual acceleration, smooth
 * turning and a subtle vertical hover. Prediction runs the exact shared
 * collision code the server uses (against the same door states the server
 * told us about), with gentle reconciliation toward the authoritative
 * position that arrives through the view-filtered `ghostHuman` state.
 *
 * The ghost can never fly: vertical position is fixed at eye height; the
 * hover is purely visual (GHOST_PLAYER.HOVER_AMPLITUDE at HOVER_FREQUENCY).
 */
import * as THREE from 'three';
import { GHOST_PLAYER, GhostForm, PLAYER } from '../../../shared/constants.js';
import { DOORS, buildColliders, doorAABB } from '../../../shared/map.js';
import { moveCircle, type AABB } from '../../../shared/physics.js';
import type { DoorLike, GameStateLike } from '../multiplayer/NetClient.js';

export class GhostController {
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  speed = 0;
  private corrX = 0;
  private corrZ = 0;
  private colliders: AABB[] = buildColliders(new Map());
  private colliderKey = '';
  /** Render-space vertical offset from the hover (visual only). */
  hoverOffset = 0;
  private hoverPhase = 0;
  /** Visual roll for supernatural drift. */
  private roll = 0;
  form: GhostForm = GhostForm.SPIRIT;
  manifestProgress = 0;
  attackWindup = 0;

  snapTo(x: number, z: number, yaw?: number): void {
    this.x = x;
    this.z = z;
    this.corrX = 0;
    this.corrZ = 0;
    this.vx = 0;
    this.vz = 0;
    if (yaw !== undefined) this.yaw = yaw;
  }

  syncColliders(state: GameStateLike): void {
    let key = '';
    const open = new Map<string, boolean>();
    state.doors.forEach((d: DoorLike, id: string) => {
      open.set(id, d.open);
      key += (d.open ? '1' : '0') + (d.cursed ? 'c' : '');
    });
    // The spirit form drifts through openable doors; manifested forms
    // collide with closed doors (matches the server exactly).
    const spiritPass = this.form === GhostForm.SPIRIT;
    if (spiritPass) key += 'spirit';
    if (key !== this.colliderKey) {
      this.colliderKey = key;
      const effective = new Map<string, boolean>();
      state.doors.forEach((d: DoorLike, id: string) => {
        effective.set(id, d.open || (spiritPass && !d.locked));
      });
      this.colliders = buildColliders(effective);
    }
  }

  /** Predict one glide step — mirrors HumanGhostSystem.move. */
  predict(dt: number, mx: number, mz: number, sprint: boolean): void {
    if (this.form === GhostForm.STUNNED) {
      this.speed = 0;
      return;
    }
    let cap: number = GHOST_PLAYER.SPIRIT_SPEED;
    if (this.form === GhostForm.MANIFESTED) cap = GHOST_PLAYER.MANIFEST_SPEED;
    else if (this.form === GhostForm.HUNTING) cap = GHOST_PLAYER.HUNT_SPEED;
    else if (this.form === GhostForm.RECOVERY) cap = 2.0;
    if (sprint && this.form === GhostForm.SPIRIT) cap *= 1.15;

    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let dx = fx * mz + rx * mx;
    let dz = fz * mz + rz * mx;
    const len = Math.hypot(dx, dz);
    let targetSpeed = 0;
    if (len > 0.05) {
      dx /= len;
      dz /= len;
      targetSpeed = cap;
    }
    const accel = GHOST_PLAYER.ACCELERATION * dt;
    if (this.speed < targetSpeed) this.speed = Math.min(targetSpeed, this.speed + accel);
    else this.speed = Math.max(targetSpeed, this.speed - accel * 1.4);

    const step = this.speed * dt;
    if (step > 0) {
      const res = moveCircle(this.x, this.z, dx * step, dz * step, GHOST_PLAYER.RADIUS, this.colliders);
      this.x = Math.max(-31.4, Math.min(31.4, res.x));
      this.z = Math.max(-21.4, Math.min(21.4, res.z));
      // Supernatural drift roll while gliding.
      this.roll += ((mx * 0.05 - this.roll) * Math.min(1, dt * 4));
    } else {
      this.roll += (0 - this.roll) * Math.min(1, dt * 4);
    }
  }

  /** Gentle reconciliation toward the authoritative ghost position. */
  reconcile(serverX: number, serverZ: number, dt: number): void {
    const ex = serverX - this.x;
    const ez = serverZ - this.z;
    const dist = Math.hypot(ex, ez);
    if (dist > 3) {
      // Teleport or major desync: snap.
      this.x = serverX;
      this.z = serverZ;
      this.corrX = 0;
      this.corrZ = 0;
    } else if (dist > 0.05) {
      // Smooth pull toward the server (no jitter).
      const pull = Math.min(1, dt * 6);
      this.x += ex * pull;
      this.z += ez * pull;
    }
    void this.corrX;
    void this.corrZ;
  }

  /** Place the camera: floating eye with subtle hover and smooth roll. */
  updateCamera(camera: THREE.PerspectiveCamera, dt: number, time: number): void {
    this.hoverPhase += dt * GHOST_PLAYER.HOVER_FREQUENCY * Math.PI * 2;
    const hover =
      Math.sin(this.hoverPhase) * GHOST_PLAYER.HOVER_AMPLITUDE +
      Math.sin(time * 0.53) * 0.012;
    this.hoverOffset = hover;
    const eye = PLAYER.EYE_HEIGHT + 0.12 + hover;
    camera.position.set(this.x, eye, this.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw; // project convention: yaw 0 = facing -z
    camera.rotation.x = this.pitch;
    // Manifested forms hover lower & heavier; the attack windup dips forward.
    const dip = this.attackWindup > 0 ? 0.06 : 0;
    camera.rotation.z = this.roll + Math.sin(time * 1.7) * 0.006 + dip;
  }
}

void DOORS;
void doorAABB;
