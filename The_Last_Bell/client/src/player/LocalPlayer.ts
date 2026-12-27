import {walk} from '../../../shared/campus.js';
/**
 * First-person local player: client-side prediction of movement (the exact
 * shared physics code the server runs) with gentle server reconciliation,
 * head bob, crouch eye-height smoothing and interaction targeting.
 */
import * as THREE from 'three';
import { PLAYER,GHOST_PLAYER } from '../../../shared/constants.js';
import { DOORS } from '../../../shared/map.js';
import { buildColliders3, floorInfo, moveBody3, type Box3 } from '../../../shared/physics3.js';
import { LEVEL_BY_ID, STAIRS, type LevelId } from '../../../shared/levels.js';
import type { DoorLike, GameStateLike } from '../multiplayer/NetClient.js';

export class LocalPlayer {
  campus=false;snared=false;
  // Predicted transform (matches server conventions: yaw 0 = facing -z).
  x = 0;
  z = 0;
  /** V0.3 — feet height and the level being stood on (server-authoritative). */
  y = 0;
  level: LevelId = 'ground';
  onStair = false;
  /** Damped eye height while on a staircase (V0.3 stair camera smoothing). */
  private stairCamY: number | null = null;
  /** Current camera roll while climbing. */
  private stairRoll = 0;
  /** Last rendered eye height, used to seed the stair damping. */
  private lastCamY: number | null = null;
  /** -1..1 — how much the active stair runs across the view (roll source). */
  stairLateral = 0;
  /** Run axis of the staircase currently under the player, if any. */
  private stairAxis: 'x' | 'z' | null = null;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  exhausted=false;
  stamina:number = PLAYER.MAX_STAMINA;
  battery = 100;
  flashlightOn = false;
  crouching = false;
  sprinting = false;
  moving = false;
  speed = 0;
  eyeHeight = PLAYER.EYE_HEIGHT;
  private bobPhase = 0;
  private bobAmount = 0;
  private bobEnabled = true;
  private reducedMotion = false;
  /** Smoothed correction offset (prediction error decay). */
  private stoppedFor=1;
  private corrX = 0;
  private corrZ = 0;
  private colliderKey = '';
  /** V0.3 height-aware colliders for the active play area. */
  private colliders3: Box3[] = [];
  private levels: LevelId[] = ['ground'];
  private levelKey = '';
  private knockPulse = 0;

  applyAccessibility(opts: { headBob: boolean; reducedMotion: boolean }): void {
    this.bobEnabled = opts.headBob;
    this.reducedMotion = opts.reducedMotion;
  }

  /** Rebuild colliders when door states change. */
  syncColliders(state: GameStateLike): void {
    let key = '';
    const open: Record<string, boolean> = {};
    state.doors.forEach((d: DoorLike, id: string) => {
      open[id] = d.open;
      key += d.open ? '1' : '0';
    });
    if (key !== this.colliderKey) {
      this.colliderKey = key;
      this.colliders3 = buildColliders3(this.levels, open);
    }
  }

  /** V0.3 — the server publishes the play area; rebuild the 3D colliders. */
  setActiveLevels(levels: LevelId[]): void {
    const key = levels.join(',');
    if (key === this.levelKey) return;
    this.levelKey = key;
    this.levels = levels.length ? levels : ['ground'];
    const open: Record<string, boolean> = {};
    this.colliders3 = buildColliders3(this.levels, open);
    this.colliderKey = '';
  }

  /** Snap to the server position (spawn, respawn, hide enter/exit). */
  snapTo(x: number, z: number, yaw?: number, y?: number): void {
    this.x = x;
    this.z = z;
    if (typeof y === 'number') {
      this.y = y;
      this.level = this.campus?'ground':levelOfY(y);
    }
    this.corrX = 0;
    this.corrZ = 0;
    if (yaw !== undefined) this.yaw = yaw;
    this.vx = 0;
    this.vz = 0;
  }

  /**
   * Predict one movement step. Mirrors the server's updatePlayer math so
   * prediction and authority agree except for latency.
   */
  predict(dt: number, mx: number, mz: number, sprint: boolean, crouch: boolean, state: number, hiding: boolean): void {
    if (hiding || state === 2 /* ELIMINATED */ || state === 3 /* ESCAPED */) {
      this.moving = false;
      this.sprinting = false;
      this.speed = 0;
      return;
    }
    const downed = state === 1;
    this.crouching = crouch && !downed;

    let target: number = PLAYER.WALK_SPEED;
    const wantSprint = sprint && !crouch && !downed;
    if (this.crouching) target = PLAYER.CROUCH_SPEED;
    else if (wantSprint && !this.exhausted && this.stamina > 0) target = PLAYER.SPRINT_SPEED;
    if (downed) target = PLAYER.DOWNED_SPEED;
    if(state===4 /* INJURED */)target*=.92;

    if(this.snared)target*=GHOST_PLAYER.TRAP_SLOW_MUL;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let dx = fx * mz + rx * mx;
    let dz = fz * mz + rz * mx;
    const len = Math.hypot(dx, dz);
    this.moving = len > 0.05;
    if (len > 1) {
      dx /= len;
      dz /= len;
    }

    // Apply the same velocity as the server on the first input frame.
    this.stoppedFor=this.moving?0:this.stoppedFor+dt;
    this.vx=this.moving?dx*target:0;
    this.vz=this.moving?dz*target:0;

    if (this.moving || Math.abs(this.vx) > 0.01 || Math.abs(this.vz) > 0.01) {
      {
        // Multi-floor: height-aware sweep + stair stepping, same code the
        // server runs, so prediction matches authority on every level.
        const res = this.campus?walk(this.x,this.z,this.vx*dt,this.vz*dt):moveBody3(
          { x: this.x, y: this.y, z: this.z, level: this.level },
          this.vx * dt,
          this.vz * dt,
          this.colliders3,
          this.levels,
          PLAYER.RADIUS,
        );
        this.x = res.x;
        this.z = res.z;
        this.y = res.y;
        this.level = res.level;
        let stairAxis: 'x' | 'z' | null = null;
        if(!this.campus)for (const st of STAIRS) {
          if (this.levels.includes(st.from) && this.levels.includes(st.to) && this.x >= st.rect.minX && this.x <= st.rect.maxX && this.z >= st.rect.minZ && this.z <= st.rect.maxZ) {
            stairAxis = st.axis === 'x' ? 'x' : 'z';
            break;
          }
        }
        this.onStair = this.campus?this.y>0&&this.y<4.4:stairAxis !== null;
        this.stairAxis = stairAxis ?? null;
      }
      this.speed = Math.hypot(this.vx, this.vz);
    } else {
      this.speed = 0;
    }
    this.sprinting = wantSprint && this.moving && !this.exhausted && this.stamina > 0;
  }

  /** Reconcile against the authoritative server state. */
  reconcile(
    serverX: number,
    serverZ: number,
    dt: number,
    serverStamina: number,
    serverBattery: number,
    serverY?: number, pingMs=0,
  ): void {
    if (typeof serverY === 'number') {
      // Vertical authority is absolute: stairs are a smooth ramp, so a fast
      // lerp reads as walking up steps rather than teleporting.
      const dy = serverY - this.y;
      if (Math.abs(dy) > 2.5) this.y = serverY;
      else if(!this.moving||Math.abs(dy)>.45)this.y+=dy*(1-Math.exp(-dt*14));
      this.level = this.campus?'ground':levelOfY(this.y);
    }
    let ex = serverX - this.x;
    let ez = serverZ - this.z;
    // Only discount the expected network delay along the direction of travel.
    if(this.moving && this.speed>.2 && Math.hypot(ex,ez)<2.5){
      const ux=this.vx/this.speed, uz=this.vz/this.speed;
      const lag=Math.min(Math.max(0,-ex*ux-ez*uz), this.speed*(.085+Math.min(180,Math.max(0,pingMs))/1000));
      ex+=ux*lag; ez+=uz*lag;
    }
    const err = Math.hypot(ex, ez);
    if (err > 2.5) {
      // Way off (teleport/hide/revive) — snap.
      this.x = serverX;
      this.z = serverZ;
      this.corrX = 0;
      this.corrZ = 0;
    } else if (!this.moving && err<.9 && this.stoppedFor<.06+Math.min(.16,pingMs/1000)) {
      // A pre-release position patch should not pull a stopped player backwards.
    } else if (err > (this.moving?.085:.025)) {
      // Gentle pull toward the server position.
      const pull = 1-Math.exp(-dt*(err>.55?8:3.2));
      this.x += ex * pull;
      this.z += ez * pull;
    }
    this.stamina = serverStamina;
    this.battery += (serverBattery - this.battery) * Math.min(1, dt * 8);
  }

  /** Update the camera from the predicted transform. */
  updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    const targetEye = this.crouching ? 1.05 : PLAYER.EYE_HEIGHT;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 10);

    // Head bob.
    const wantBob = this.bobEnabled && !this.reducedMotion && this.moving && this.speed > 0.3;
    this.bobAmount += ((wantBob ? 1 : 0) - this.bobAmount) * Math.min(1, dt * 6);
    if (wantBob) this.bobPhase += dt * (this.sprinting ? 11 : this.crouching ? 5 : 7.5);
    const bobY = Math.sin(this.bobPhase * 2) * 0.017 * this.bobAmount * (this.sprinting ? 1.5 : 1);
    const bobX = Math.cos(this.bobPhase) * 0.009 * this.bobAmount;

    if (this.knockPulse > 0) this.knockPulse = Math.max(0, this.knockPulse - dt * 2);

    const shake = this.reducedMotion ? 0 : this.knockPulse * 0.12;

    // V0.3 stair camera smoothing: on a staircase the body rides a ramp, so the
    // eye is damped instead of snapped — steps read as footsteps, not teleports
    // — and the horizon gets a hair of roll so the climb is felt as well as
    // seen. Both effects collapse to zero the moment the ramp ends.
    const wantedY = this.y + this.eyeHeight + bobY + (Math.random() - 0.5) * shake;
    if (this.onStair && !this.reducedMotion) {
      if (this.stairCamY === null || Math.abs(wantedY - this.stairCamY) > 3) {
        // Step onto the ramp from the previous eye height so the first frame of
        // a flight is damped too; a real teleport still snaps.
        const prev = this.lastCamY;
        this.stairCamY = prev !== null && Math.abs(wantedY - prev) < 2.5 ? prev : wantedY;
      }
      // Faster going up than settling back down, so the eye never lags a step.
      const climb = wantedY > this.stairCamY ? 16 : 10;
      this.stairCamY += (wantedY - this.stairCamY) * Math.min(1, dt * climb);
      // Roll follows how much of the staircase runs across the view.
      this.stairLateral =
        this.stairAxis === 'z' ? Math.cos(this.yaw) : this.stairAxis === 'x' ? Math.sin(this.yaw) : 0;
      this.stairRoll += (this.stairLateral * 0.03 - this.stairRoll) * Math.min(1, dt * 6);
    } else {
      this.stairCamY = null;
      this.stairRoll += (0 - this.stairRoll) * Math.min(1, dt * 9);
    }
    const camY = this.stairCamY ?? wantedY;

    camera.position.set(
      this.x + Math.cos(this.yaw) * bobX + (Math.random() - 0.5) * shake,
      camY,
      this.z - Math.sin(this.yaw) * bobX + (Math.random() - 0.5) * shake,
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;
    camera.rotation.z = this.stairRoll;
    this.lastCamY = camY;
  }

  knock(): void {
    this.knockPulse = 1;
  }

  /** World-space forward direction (for interaction raycasts). */
 forwardDir(): { x: number; z: number } {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
  }
}


/** Nearest level for a given feet height (used for HUD + collider sets). */
function levelOfY(y: number): LevelId {
  let best: LevelId = 'ground';
  let bestD = Infinity;
  for (const id of Object.keys(LEVEL_BY_ID) as LevelId[]) {
    const d = Math.abs(LEVEL_BY_ID[id].y - y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

export { floorInfo };
export { DOORS };
