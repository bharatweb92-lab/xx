/**
 * V0.5.3 "FEEL THE FEAR" — the first-person viewmodel.
 *
 * Everything the survivor sees of themselves: two arms with sleeves in their own
 * colour, wrists, palms, thumbs and four fingers with three joints each, plus the
 * physical flashlight, crowbar, fuse, battery and medkit they are carrying.
 *
 * Design rules this file obeys:
 *  - The pose maths lives in `shared/viewmodel.ts`. This file only applies it, so
 *    the animation is testable without a GPU and cannot drift from the model.
 *  - The rig is rendered in its own tiny scene, over the world, after a depth
 *    clear. That is what guarantees "no clipping into walls": a wall can never
 *    intersect an arm because the arm is not in the same depth buffer. The
 *    proximity retraction from the shared model then pulls the item back so it
 *    also reads correctly against a surface.
 *  - Geometry is procedural and low-poly (8-sided cylinders, boxes). No textures,
 *    no files, no network, nothing to load. The whole rig is a few hundred
 *    triangles, so it runs on a low-end phone.
 *  - No melee: the crowbar is carried and used through the existing chain
 *    interaction only. There is no swing, and nothing here damages anything.
 */
import * as THREE from 'three';
import type { AABB } from '../../../shared/physics.js';
import {
  ITEM_ANCHORS,
  approach,
  blendPose,
  flashlightInertia,
  neutralPose,
  pickViewState,
  poseFor,
  type HandPose,
  type HeldItem,
  type ViewInput,
  type ViewState,
} from '../../../shared/viewmodel.js';

/** Skin tone choices; the default matches the remote-player avatar so bodies agree. */
export const SKIN_TONES = {
  warm: 0xa8836a,
  deep: 0x6e4a34,
  light: 0xd6b49b,
  olive: 0x9a7552,
} as const;
export type SkinToneId = keyof typeof SKIN_TONES;

/** Sleeve length in metres, measured from the wrist back towards the elbow. */
const FOREARM_LENGTH = 0.26;
const FINGER_SEGMENTS: [number, number, number] = [0.032, 0.026, 0.02];
const FINGER_RADIUS = 0.0105;

/** Where an arm's wrist sits in view space at rest (before any pose offsets). */
const HAND_BASE = {
  right: new THREE.Vector3(0.185, -0.30, -0.44),
  left: new THREE.Vector3(-0.17, -0.34, -0.40),
};

interface HandRig {
  /** Wrist pivot: rotations here move the whole arm. */
  wrist: THREE.Group;
  /** Palm/finger pivots, curled by `fingerCurl`. */
  fingers: THREE.Group[];
  thumb: THREE.Group;
  sleeve: THREE.Mesh;
  skin: THREE.MeshLambertMaterial;
}

export interface HandsOptions {
  /** Sleeve colour, as a CSS hex string from the player profile. */
  playerColor: string;
  skinTone?: SkinToneId;
  lowQuality?: boolean;
}

export interface HandsFrame {
  /** Battery charge 0..1, drives the indicator on the torch body. */
  battery?: number;
  /** True when the beam is lit (normal or emergency). */
  beamOn?: boolean;
  /** True while the emergency reserve is the only light left. */
  emergency?: boolean;
  /** Seconds the current state has been held (grab/interact timing). */
  stateSeconds?: number;
  /** Horizontal speed in m/s. */
  speed?: number;
  crouching?: boolean;
  sprinting?: boolean;
  injured?: boolean;
  hiding?: boolean;
  interacting?: boolean;
  grabbing?: boolean;
  /** Seconds since the held item changed. */
  sinceEquip?: number;
  /** Camera yaw/pitch in radians, for the torch's inertia. */
  yaw?: number;
  pitch?: number;
  reducedMotion?: boolean;
}

/**
 * Distance in front of the eye to the nearest static wall, for the retraction.
 * A coarse 0.12 m march over the shared wall AABBs — it runs once per frame over a
 * handful of boxes, so it is far cheaper than a general raycast, and because it is
 * only ever used for animation it cannot leak information the player does not have.
 */
export function probeWallDistance(
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  walls: readonly AABB[],
  maxDistance = 1.6,
): number {
  const nx = dirX;
  const nz = dirZ;
  const len = Math.hypot(nx, nz) || 1;
  for (let d = 0.2; d <= maxDistance; d += 0.12) {
    const px = x + (nx / len) * d;
    const pz = z + (nz / len) * d;
    for (const w of walls) {
      if (px >= w.minX && px <= w.maxX && pz >= w.minZ && pz <= w.maxZ) return d;
    }
  }
  return maxDistance;
}

export class FirstPersonHands {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private root = new THREE.Group();
  private right: HandRig;
  private left: HandRig;
  private items: Record<Exclude<HeldItem, 'none'>, THREE.Group>;
  private flashlightLag = new THREE.Group();
  private batteryLed: THREE.MeshBasicMaterial;
  private lensMat: THREE.MeshBasicMaterial;
  private held: HeldItem = 'flashlight';
  private pose: HandPose = neutralPose();
  private target: HandPose = neutralPose();
  private state: ViewState = 'idle';
  private stateSeconds = 0;
  private sinceEquip = 99;
  private prevYaw = 0;
  private prevPitch = 0;
  private lagYaw = 0;
  private lagPitch = 0;
  private visible = true;
  private reducedMotion = false;
  private lowQuality = false;
  private time = 0;
  private readonly sleeveMat: THREE.MeshLambertMaterial;
  private readonly skinMats: Record<'right' | 'left', THREE.MeshLambertMaterial>;

  constructor(opts: HandsOptions) {
    this.lowQuality = opts.lowQuality ?? false;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.01, 8);

    // The viewmodel lives in its own world: one hemisphere light, no shadows,
    // no fog. Cheap, and it never inherits the level's darkness (which would make
    // the arms invisible in the basement, a classic first-person bug).
    this.scene.add(new THREE.HemisphereLight(0xdfe8f2, 0x2a2620, 1.55));
    const key = new THREE.DirectionalLight(0xfff2dd, 0.75);
    key.position.set(-0.6, 1, 0.4);
    this.scene.add(key);
    this.scene.add(this.root);

    this.sleeveMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(opts.playerColor || '#B03A2E') });
    const skinColor = SKIN_TONES[opts.skinTone ?? 'warm'];
    this.skinMats = {
      right: new THREE.MeshLambertMaterial({ color: skinColor }),
      left: new THREE.MeshLambertMaterial({ color: skinColor }),
    };

    this.right = this.buildHand('right');
    this.left = this.buildHand('left');
    this.root.add(this.right.wrist, this.left.wrist);

    this.batteryLed = new THREE.MeshBasicMaterial({ color: 0x63d471 });
    this.lensMat = new THREE.MeshBasicMaterial({ color: 0xfff4d0 });
    this.items = {
      ward:this.buildWard(),
      flashlight: this.buildFlashlight(),
      crowbar: this.buildCrowbar(),
      fuse: this.buildFuse(),
      battery: this.buildBatteryPack(),
      medkit: this.buildMedkit(),
    };
    // The torch hangs off the lag pivot so it can trail the camera.
    this.flashlightLag.add(this.items.flashlight);
    this.right.wrist.add(this.items.ward,this.flashlightLag, this.items.crowbar, this.items.fuse, this.items.battery, this.items.medkit);
    this.held='none';this.setHeld('flashlight');
  }

  // ------------------------------------------------------------------
  // Geometry
  // ------------------------------------------------------------------

  private radial(segments: number): number {
    return this.lowQuality ? Math.max(5, Math.round(segments * 0.6)) : segments;
  }

  /** Forearm + wrist + palm + thumb + four three-jointed fingers. */
  private buildHand(side: 'right' | 'left'): HandRig {
    const sign = side === 'right' ? 1 : -1;
    const wrist = new THREE.Group();
    wrist.position.copy(HAND_BASE[side]);

    // Forearm: a tapered sleeve running back to the elbow, below the frame.
    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.052, FOREARM_LENGTH, this.radial(8), 1, false),
      this.sleeveMat,
    );
    forearm.position.set(0, -FOREARM_LENGTH / 2 + 0.012, 0.028);
    forearm.rotation.x = -0.34;
    wrist.add(forearm);

    // Cuff: a slightly wider band where the sleeve ends, so the sleeve reads as cloth.
    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.026, this.radial(8)),
      this.sleeveMat,
    );
    cuff.position.set(0, -0.004, 0.016);
    cuff.rotation.x = -0.26;
    wrist.add(cuff);

    // Wrist (skin) — visible between cuff and palm.
    const wristSkin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.031, 0.034, 0.045, this.radial(8)),
      this.skinMats[side],
    );
    wristSkin.position.set(0, 0.004, -0.012);
    wristSkin.rotation.x = Math.PI / 2 - 0.22;
    wrist.add(wristSkin);

    // Palm: a flattened box, wider than deep, leaning away from the camera.
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.088, 0.034), this.skinMats[side]);
    palm.position.set(0, 0.004, -0.048);
    palm.rotation.set(-0.18, sign * 0.16, sign * -0.06);
    wrist.add(palm);

    // Thumb: two joints, mounted on the inner edge of the palm.
    const thumbRoot = new THREE.Group();
    thumbRoot.position.set(-sign * 0.036, -0.012, -0.046);
    thumbRoot.rotation.set(-0.35, sign * 0.5, sign * -0.5);
    const thumbBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.012, 0.030, this.radial(6)),
      this.skinMats[side],
    );
    thumbBase.position.y = -0.015;
    const thumbTip = new THREE.Group();
    thumbTip.position.y = -0.030;
    const thumbTipMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.010, 0.024, this.radial(6)),
      this.skinMats[side],
    );
    thumbTipMesh.position.y = -0.012;
    thumbTip.add(thumbTipMesh);
    thumbRoot.add(thumbBase, thumbTip);
    wrist.add(thumbRoot);

    // Four fingers, each with three joints so the curl reads as a real grip.
    const fingers: THREE.Group[] = [];
    for (let f = 0; f < 4; f++) {
      const spread = (f - 1.5) * 0.019;
      const root = new THREE.Group();
      root.position.set(sign * spread, 0.038, -0.058);
      let parent: THREE.Group = root;
      for (let s = 0; s < 3; s++) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(FINGER_RADIUS * (1 - s * 0.12), FINGER_RADIUS, FINGER_SEGMENTS[s], this.radial(6)),
          this.skinMats[side],
        );
        seg.position.y = -FINGER_SEGMENTS[s] / 2;
        parent.add(seg);
        if (s < 2) {
          const next = new THREE.Group();
          next.position.y = -FINGER_SEGMENTS[s];
          parent.add(next);
          parent = next;
        }
      }
      // Fingers curl towards the palm: rotate the whole finger at its root.
      root.rotation.x = -0.25;
      wrist.add(root);
      fingers.push(root);
    }

    return {
      wrist,
      fingers,
      thumb: thumbRoot,
      sleeve: forearm,
      skin: this.skinMats[side],
    };
  }

  private buildFlashlight(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.MeshLambertMaterial({ color: 0x2b3038 });
    const rubber = new THREE.MeshLambertMaterial({ color: 0x1a1d22 });
    const metal = new THREE.MeshLambertMaterial({ color: 0x8d949c });

    // Barrel, ribs and tail cap.
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.025, 0.15, this.radial(10)), body);
    barrel.rotation.x = Math.PI / 2;
    g.add(barrel);
    if (!this.lowQuality) {
      for (let i = 0; i < 3; i++) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0245, 0.0035, 4, this.radial(10)), rubber);
        rib.position.z = 0.035 - i * 0.028;
        g.add(rib);
      }
    }
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.022, this.radial(10)), rubber);
    tail.rotation.x = Math.PI / 2;
    tail.position.z = 0.086;
    g.add(tail);

    // Grip texture on the underside where the fingers close.
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.07), rubber);
    grip.position.set(0, -0.024, 0.01);
    g.add(grip);

    // Head: flared cone, metal rim, lens and a dark bezel ring.
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.027, 0.05, this.radial(12)), body);
    head.rotation.x = -Math.PI / 2;
    head.position.z = -0.096;
    g.add(head);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0375, 0.0045, 5, this.radial(12)), metal);
    rim.position.z = -0.121;
    g.add(rim);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.033, this.radial(12)), this.lensMat);
    lens.position.z = -0.1215;
    lens.rotation.y = Math.PI;
    g.add(lens);

    // Switch: a small rubber button on the top of the barrel.
    const button = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.009, 0.024), rubber);
    button.position.set(0, 0.025, 0.028);
    g.add(button);

    // Battery indicator: a short LED strip near the tail. It goes red as the cell dies.
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.005, 0.03), this.batteryLed);
    led.position.set(0, 0.021, 0.062);
    g.add(led);

    // Wear: a pair of thin dark scuff plates, so the torch is not a perfect cylinder.
    const wear = new THREE.MeshLambertMaterial({ color: 0x14171b, transparent: true, opacity: 0.55 });
    const scuff = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.004, 0.018), wear);
    scuff.position.set(0.004, -0.021, -0.052);
    g.add(scuff);
    const knurl = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.02, 0.05), wear);
    knurl.position.set(-0.025, 0, 0.02);
    g.add(knurl);

    g.position.set(0, -0.012, -0.03);
    return g;
  }

  private buildCrowbar(): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshLambertMaterial({ color: 0x6a5240 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.44, this.radial(8)), steel);
    shaft.rotation.z = Math.PI / 2;
    shaft.rotation.y = 0.1;
    g.add(shaft);
    // Hook end.
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 5, this.radial(8), Math.PI * 0.9), steel);
    hook.position.set(-0.22, 0.012, 0);
    hook.rotation.set(0, 0, 0.4);
    g.add(hook);
    // Flat claw end.
    const claw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.012), steel);
    claw.position.set(0.23, -0.004, 0);
    claw.rotation.z = -0.18;
    g.add(claw);
    const notch = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.014), new THREE.MeshLambertMaterial({ color: 0x2a2320 }));
    notch.position.set(0.252, 0.004, 0);
    g.add(notch);
    g.visible = false;
    return g;
  }

  private buildFuse(): THREE.Group {
    const g = new THREE.Group();
    const ceramic = new THREE.MeshLambertMaterial({ color: 0xd9d2c2 });
    const brass = new THREE.MeshLambertMaterial({ color: 0xb08d52 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.062, this.radial(8)), ceramic);
    g.add(body);
    for (const s of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.014, this.radial(8)), brass);
      cap.position.y = s * 0.032;
      g.add(cap);
    }
    g.rotation.z = 1.2;
    g.visible = false;
    return g;
  }

  private buildBatteryPack(): THREE.Group {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.052, this.radial(8)), new THREE.MeshLambertMaterial({ color: 0x2f5d3a }));
    g.add(shell);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, this.radial(6)), new THREE.MeshLambertMaterial({ color: 0xc9c2a6 }));
    cap.position.y = 0.029;
    g.add(cap);
    g.rotation.z = 1.35;
    g.visible = false;
    return g;
  }

  private buildMedkit(): THREE.Group {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.062, 0.05), new THREE.MeshLambertMaterial({ color: 0xe6e0d4 }));
    g.add(box);
    const crossMat = new THREE.MeshLambertMaterial({ color: 0xb23a2e });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.012, 0.002), crossMat);
    a.position.z = 0.026;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.036, 0.002), crossMat);
    b.position.z = 0.026;
    g.add(a, b);
    g.rotation.z = 0.2;
    g.visible = false;
    return g;
  }

  // ------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------

  /** Sleeves match the local survivor's colour (profile / lobby colour). */
  setPlayerColor(css: string): void {
    try {
      this.sleeveMat.color.set(css || '#B03A2E');
    } catch {
      this.sleeveMat.color.set('#B03A2E');
    }
  }

  setSkinTone(tone: SkinToneId): void {
    const c = SKIN_TONES[tone] ?? SKIN_TONES.warm;
    this.skinMats.right.color.setHex(c);
    this.skinMats.left.color.setHex(c);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.visible = v;
  }

  /** Which item is in the right hand. Changing it triggers the equip blend. */
  private kick=0;
  discharge(){this.kick=1}
  private buildWard(){
    const g=new THREE.Group();
    const metal=new THREE.MeshLambertMaterial({color:0x243436});
    const brass=new THREE.MeshLambertMaterial({color:0xd59e4b});
    const glow=new THREE.MeshBasicMaterial({color:0x72ede0});
    const grip=new THREE.Mesh(new THREE.BoxGeometry(.065,.14,.07),metal);
    grip.position.set(0,-.07,.105);g.add(grip);
    const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.055,.076,.4,10),metal);
    barrel.rotation.x=Math.PI/2;g.add(barrel);
    for(let i=0;i<6;i++){
      const ring=new THREE.Mesh(new THREE.TorusGeometry(.074,.009,5,14),i%2?brass:glow);
      ring.position.z=.16-i*.07;g.add(ring);
    }
    const core=new THREE.Mesh(new THREE.OctahedronGeometry(.04),glow);core.position.set(0,.077,.09);g.add(core);
    return g;
  }
  setHeld(item: HeldItem): void {
    if (item === this.held) return;
    this.held = item;
    this.sinceEquip = 0;
    // The torch is never put away: with the crowbar out it moves to the other
    // hand, so the survivor still has light while they work on the chain.
    for (const [k, g] of Object.entries(this.items)) g.visible = k === item || k === 'flashlight';
    if (item === 'none') for (const g of Object.values(this.items)) g.visible = false;
    this.attachFlashlight(item);
    this.applyItemAnchor();
  }

  /** Parent the torch to whichever hand is free, mirroring it on the left. */
  private attachFlashlight(item: HeldItem): void {
    if (item === 'flashlight') {
      if (this.flashlightLag.parent !== this.right.wrist) this.right.wrist.add(this.flashlightLag);
      this.flashlightLag.position.set(0, -0.012, -0.03);
      this.flashlightLag.scale.set(1, 1, 1);
      return;
    }
    if (this.flashlightLag.parent !== this.left.wrist) this.left.wrist.add(this.flashlightLag);
    // Mirrored, angled up so the beam still points where the survivor looks.
    this.flashlightLag.position.set(0.008, 0.01, -0.055);
    this.flashlightLag.scale.set(-1, 1, 1);
  }

  getHeld(): HeldItem {
    return this.held;
  }

  /** Current view state, for the debug overlay and the tests that read it back. */
  getState(): ViewState {
    return this.state;
  }

  getPose(): HandPose {
    return { ...this.pose };
  }

  private applyItemAnchor(): void {
    if (this.held === 'none') return;
    const a = ITEM_ANCHORS[this.held];
    const g = this.items[this.held];
    g.position.set(a.x, a.y, a.z);
    g.rotation.set(a.pitch, a.yaw, a.roll);
  }

  /**
   * One frame. All inputs are plain numbers so this can be driven from a test or a
   * replay as easily as from the live game.
   */
  update(dt: number, frame: HandsFrame): void {
    const step = Math.max(0, Math.min(0.1, dt));
    this.time += step;
    this.reducedMotion = frame.reducedMotion ?? false;
    this.sinceEquip = Math.min(99, this.sinceEquip + step);

    const input: ViewInput = {
      speed: frame.speed ?? 0,
      crouching: frame.crouching ?? false,
      sprinting: frame.sprinting ?? false,
      injured: frame.injured ?? false,
      hiding: frame.hiding ?? false,
      interacting: frame.interacting ?? false,
      grabbing: frame.grabbing ?? false,
      sinceEquip: this.sinceEquip,
      wallDistance: 9,
      beamOn: frame.beamOn ?? false,
    };

    const state = pickViewState(input);
    if (state !== this.state) {
      this.state = state;
      this.stateSeconds = 0;
    } else {
      this.stateSeconds += step;
    }

    // `grab` is timed from the moment the grab started, everything else from `t`.
    const t = state === 'grab' ? (frame.stateSeconds ?? 0) + this.stateSeconds : this.time;
    this.target = poseFor(state, t, input, { reducedMotion: this.reducedMotion, lowQuality: this.lowQuality });

    // Blend towards the target with a frame-rate independent filter, then let the
    // model's own `approach` smooth the two channels that must never snap: the
    // lowered amount and the wall retraction.
    const k = 1 - Math.exp(-18 * step);
    this.pose = blendPose(this.pose, this.target, k);
    this.pose.lowered = approach(this.pose.lowered, this.target.lowered, step, 14);
    this.pose.retract = approach(this.pose.retract, this.target.retract, step, 20);
    this.pose.fingerCurl = approach(this.pose.fingerCurl, this.target.fingerCurl, step, 16);

    this.applyPose(this.pose, step, frame);
  }

  private applyPose(p: HandPose, dt: number, frame: HandsFrame): void {
    const lowerY = -0.16 * p.lowered;
    const lowerZ = 0.05 * p.lowered;
    const retractZ = 0.07 * p.retract;

    // Right arm — holds the item.
    this.right.wrist.position.set(
      HAND_BASE.right.x + p.rx,
      HAND_BASE.right.y + p.ry + lowerY,
      HAND_BASE.right.z + p.rz + lowerZ + retractZ,
    );
    this.right.wrist.rotation.set(p.rPitch + p.retract * 0.12, p.rYaw, p.rRoll);

    // Left arm — steadying hand, never holding the item.
    this.left.wrist.position.set(
      HAND_BASE.left.x + p.lx,
      HAND_BASE.left.y + p.ly + lowerY * 0.85,
      HAND_BASE.left.z + p.lz + lowerZ * 0.8 + retractZ * 0.6,
    );
    this.left.wrist.rotation.set(p.lPitch, p.lYaw, p.lRoll);

    // Fingers: joint 1 takes most of the curl, 2 and 3 follow, so the hand closes
    // around a grip instead of folding flat.
    const curl = p.fingerCurl;
    for (const hand of [this.right, this.left]) {
      const isRight = hand === this.right;
      hand.fingers.forEach((f, i) => {
        const bias = isRight ? 0.02 : 0.0;
        f.rotation.x = -0.25 - curl * (1.35 + bias) - i * 0.015;
        const mid = f.children[f.children.length - 1] as THREE.Group;
        const tip = mid.children[mid.children.length - 1] as THREE.Group;
        if (mid?.isGroup) mid.rotation.x = -curl * 1.15;
        if (tip?.isGroup) tip.rotation.x = -curl * 0.75;
      });
      hand.thumb.rotation.x = -0.35 - curl * 0.9;
      const thumbTip = hand.thumb.children[hand.thumb.children.length - 1] as THREE.Group;
      if (thumbTip?.isGroup) thumbTip.rotation.x = -curl * 0.7;
    }

    // Item placement: retraction and lowering also move the model, not just the hand.
    if (this.held !== 'none') {
      const g = this.items[this.held];
      const a = ITEM_ANCHORS[this.held];
      const equipDip = this.sinceEquip < 0.28 ? Math.sin((this.sinceEquip / 0.28) * Math.PI) : 0;
      g.position.set(a.x, a.y + p.ry * 0.35 - equipDip * 0.05, a.z + p.rz + p.retract * 0.09);
      g.rotation.set(a.pitch + p.rPitch, a.yaw, a.roll + p.rRoll);
      if(this.held==='ward'){g.position.z+=this.kick*.065;g.rotation.x+=this.kick*.19}
      this.kick*=Math.exp(-dt*12);
    }

    // Torch inertia: it trails the camera by a frame's worth of movement.
    if (this.held === 'flashlight') {
      const yaw = frame.yaw ?? this.prevYaw;
      const pitch = frame.pitch ?? this.prevPitch;
      const lag = flashlightInertia(this.lagYaw, this.lagPitch, yaw, pitch, dt, this.reducedMotion);
      this.lagYaw = lag.yaw;
      this.lagPitch = lag.pitch;
      this.flashlightLag.rotation.set(
        Math.max(-0.35, Math.min(0.35, -(lag.pitch - pitch))),
        Math.max(-0.35, Math.min(0.35, lag.yaw - yaw)),
        0,
      );
      this.prevYaw = yaw;
      this.prevPitch = pitch;

      // Beam state: lens glows only while the light is actually burning, and the
      // indicator tracks the cell so a nearly-flat torch looks nearly flat.
      const beam = frame.beamOn ?? false;
      const level = Math.max(0, Math.min(1, frame.battery ?? 1));
      this.lensMat.color.setHex(beam ? (frame.emergency ? 0x8a6a30 : 0xfff4d0) : 0x191c20);
      this.batteryLed.color.setHex(level > 0.5 ? 0x63d471 : level > 0.18 ? 0xd9b23a : 0xc0392b);
    }
  }

  /**
   * Draws the rig over the world. Call after the world render, with the world's
   * camera so the fov and aspect always match, and depth cleared so nothing in the
   * level can ever intersect an arm.
   */
  render(renderer: THREE.WebGLRenderer, worldCamera: THREE.PerspectiveCamera): void {
    if (!this.visible) return;
    this.camera.fov = worldCamera.fov;
    this.camera.aspect = worldCamera.aspect;
    this.camera.near = 0.01;
    this.camera.far = 8;
    this.camera.updateProjectionMatrix();
    // Camera stays at the origin: pose values are already in view space.
    this.camera.position.set(0, 0, 0);
    this.camera.rotation.set(0, 0, 0);
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    this.scene.traverse((o) => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
    });
    this.sleeveMat.dispose();
    this.skinMats.right.dispose();
    this.skinMats.left.dispose();
  }
}
