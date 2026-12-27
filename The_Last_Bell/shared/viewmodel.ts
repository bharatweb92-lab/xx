/**
 * V0.5.3 "FEEL THE FEAR" — the first-person viewmodel model.
 *
 * Every pose the arms, hands, flashlight and crowbar can take is computed here,
 * in pure functions, and the renderer (`client/src/player/FirstPersonHands.ts`)
 * only applies the numbers. That split matters:
 *
 *  - the animation can be unit-tested (state priority, blending, amplitude,
 *    reduced-motion damping, wall retraction) without a browser or a GPU;
 *  - the renderer stays dumb, so it can never invent a pose the model did not
 *    describe;
 *  - a reconnecting or spectating client can reproduce exactly the same pose from
 *    the same inputs.
 *
 * Units: metres and radians, in *view space* — +x right, +y up, +z towards the
 * viewer. A pose is what gets added to the rig's rest transform.
 */

export type ViewState =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'crouch'
  | 'injured'
  | 'hiding'
  | 'interact'
  | 'grab'
  | 'equip';

/** What the survivor is currently holding in the right hand. */
export type HeldItem = 'ward' | 'none' | 'flashlight' | 'crowbar' | 'fuse' | 'battery' | 'medkit';

export interface ViewInput {
  /** Horizontal speed in m/s (server-authoritative). */
  speed: number;
  crouching: boolean;
  sprinting: boolean;
  injured: boolean;
  hiding: boolean;
  /** A hold interaction is in progress (repair, chain, search…). */
  interacting: boolean;
  /** A pickup/grab animation is playing. */
  grabbing: boolean;
  /** Seconds since the held item changed (drives the lower/raise blend). */
  sinceEquip: number;
  /** Distance to the wall in front of the eye, metres (raycast). */
  wallDistance: number;
  /** True while the flashlight beam is actually on (normal or emergency). */
  beamOn: boolean;
}

export interface ViewOptions {
  /** Accessibility: reduced motion clamps every amplitude to {@link REDUCED_MOTION_SCALE}. */
  reducedMotion: boolean;
  /** Low graphics still animates, just with fewer sampled details. */
  lowQuality?: boolean;
}

/** Amplitude multiplier applied to all motion when reduced motion is on. */
export const REDUCED_MOTION_SCALE = 0.25;
/** Below this many metres the held item is pulled back towards the body. */
export const WALL_RETRACT_START = 0.85;
/** At or below this distance the item is fully retracted. */
export const WALL_RETRACT_FULL = 0.35;
/** Seconds the lower/raise blend takes when switching items. */
export const EQUIP_SECONDS = 0.28;
/** How far ahead the viewmodel probes for a wall, in metres. */
export const VIEW_WALL_PROBE = 1.6;
/** Walk speed threshold that counts as "walking" rather than idle. */
export const WALK_EPSILON = 0.25;

/**
 * One pose. Right hand holds the primary item, the left hand either steadies it
 * or hangs relaxed. `flashlight*` values are separate because the torch keeps its
 * own inertia (it lags the camera slightly, which is what makes it feel held).
 */
export interface HandPose {
  /** Right hand / item offsets. */
  rx: number;
  ry: number;
  rz: number;
  rPitch: number;
  rYaw: number;
  rRoll: number;
  /** Left hand offsets. */
  lx: number;
  ly: number;
  lz: number;
  lPitch: number;
  lYaw: number;
  lRoll: number;
  /** 0 = open hand, 1 = closed around a grip. */
  fingerCurl: number;
  /** 0 = hands at rest, 1 = fully lowered out of frame (hiding / sprint drop). */
  lowered: number;
  /** How far the item is pulled back from a wall, 0..1. */
  retract: number;
}

const NEUTRAL: HandPose = {
  rx: 0,
  ry: 0,
  rz: 0,
  rPitch: 0,
  rYaw: 0,
  rRoll: 0,
  lx: 0,
  ly: 0,
  lz: 0,
  lPitch: 0,
  lYaw: 0,
  lRoll: 0,
  fingerCurl: 0.35,
  lowered: 0,
  retract: 0,
};

export function neutralPose(): HandPose {
  return { ...NEUTRAL };
}

/**
 * Which animation state wins. Priority is deliberate and matches what a player
 * expects: hiding beats everything (you are not walking while you hide), a grab
 * beats interaction, and injury modulates walking rather than replacing it.
 */
export function pickViewState(i: ViewInput): ViewState {
  if (i.hiding) return 'hiding';
  if (i.grabbing) return 'grab';
  if (i.interacting) return 'interact';
  if (i.sinceEquip < EQUIP_SECONDS) return 'equip';
  if (i.crouching) return 'crouch';
  if (i.sprinting && i.speed > WALK_EPSILON * 2) return 'sprint';
  if (i.speed > WALK_EPSILON) return i.injured ? 'injured' : 'walk';
  return 'idle';
}

/** 0..1 pull-back for a given wall distance. */
export function retractForWall(distance: number): number {
  if (!Number.isFinite(distance) || distance >= WALL_RETRACT_START) return 0;
  if (distance <= WALL_RETRACT_FULL) return 1;
  return (WALL_RETRACT_START - distance) / (WALL_RETRACT_START - WALL_RETRACT_FULL);
}

function scale(p: HandPose, k: number): HandPose {
  return {
    rx: p.rx * k,
    ry: p.ry * k,
    rz: p.rz * k,
    rPitch: p.rPitch * k,
    rYaw: p.rYaw * k,
    rRoll: p.rRoll * k,
    lx: p.lx * k,
    ly: p.ly * k,
    lz: p.lz * k,
    lPitch: p.lPitch * k,
    lYaw: p.lYaw * k,
    lRoll: p.lRoll * k,
    fingerCurl: p.fingerCurl,
    lowered: p.lowered * k,
    retract: p.retract,
  };
}

/** Linear blend between two poses (k = 0 → a, 1 → b). */
export function blendPose(a: HandPose, b: HandPose, k: number): HandPose {
  const t = Math.max(0, Math.min(1, k));
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    rx: mix(a.rx, b.rx),
    ry: mix(a.ry, b.ry),
    rz: mix(a.rz, b.rz),
    rPitch: mix(a.rPitch, b.rPitch),
    rYaw: mix(a.rYaw, b.rYaw),
    rRoll: mix(a.rRoll, b.rRoll),
    lx: mix(a.lx, b.lx),
    ly: mix(a.ly, b.ly),
    lz: mix(a.lz, b.lz),
    lPitch: mix(a.lPitch, b.lPitch),
    lYaw: mix(a.lYaw, b.lYaw),
    lRoll: mix(a.lRoll, b.lRoll),
    fingerCurl: mix(a.fingerCurl, b.fingerCurl),
    lowered: mix(a.lowered, b.lowered),
    retract: mix(a.retract, b.retract),
  };
}

/** Frame-rate independent smoothing towards a target (exponential). */
export function approach(current: number, target: number, dt: number, rate = 12): number {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return current + (target - current) * k;
}

/**
 * The pose for a state at time `t` (seconds). Breathing, sway and bob are all
 * analytic, so the animation is deterministic and costs no allocations beyond the
 * returned object.
 */
export function poseFor(state: ViewState, t: number, input: ViewInput, opts: ViewOptions): HandPose {
  const amp = opts.reducedMotion ? REDUCED_MOTION_SCALE : 1;
  const breath = Math.sin(t * 1.9) * 0.004 * amp;
  const sway = Math.sin(t * 0.7) * 0.006 * amp;
  const bob = Math.sin(t * 7.2) * 0.012 * amp;
  const bob2 = Math.cos(t * 3.6) * 0.008 * amp;
  const p = neutralPose();

  switch (state) {
    case 'idle':
      p.ry += breath;
      p.rx += sway;
      p.lx -= sway * 0.6;
      p.fingerCurl = 0.32;
      break;
    case 'walk':
      p.ry += breath + bob * 0.6;
      p.rx += sway + bob2 * 0.4;
      p.rz += bob * 0.2;
      p.rRoll += bob2 * 0.02;
      p.lRoll -= bob2 * 0.015;
      p.fingerCurl = 0.4;
      break;
    case 'sprint':
      // The item drops towards the hip and the arms drive; forward view stays clear.
      p.ry += breath * 1.6 + bob * 1.5;
      p.rx += sway * 1.2 + bob2 * 0.6;
      p.rz += bob * 0.5;
      p.rPitch += -0.09 * amp;
      p.rRoll += bob2 * 0.05;
      p.lx -= bob2 * 0.05;
      p.fingerCurl = 0.5;
      p.lowered = 0.35;
      break;
    case 'crouch':
      p.ry += breath * 0.7 - 0.035 * amp;
      p.rx += sway * 0.7;
      p.rz += 0.02 * amp;
      p.rPitch += 0.12 * amp;
      p.lx -= 0.02 * amp;
      p.fingerCurl = 0.46;
      p.lowered = 0.12;
      break;
    case 'injured':
      // Unsteady, but never a camera shake: the hands wobble, the view does not.
      p.ry += breath * 1.4 + Math.sin(t * 3.1) * 0.006 * amp;
      p.rx += sway * 1.4 + Math.sin(t * 2.3) * 0.008 * amp;
      p.rz += bob * 0.3;
      p.rRoll += Math.sin(t * 1.7) * 0.05 * amp;
      p.fingerCurl = 0.42;
      p.lowered = 0.08;
      break;
    case 'hiding':
      p.ry += breath * 0.5 - 0.06 * amp;
      p.rx += sway * 0.3;
      p.rz += 0.03 * amp;
      p.rPitch += 0.2 * amp;
      p.lx -= 0.03 * amp;
      p.fingerCurl = 0.6;
      p.lowered = 0.75;
      break;
    case 'interact':
      // Reach towards the object: extend, then hold.
      p.rz -= 0.09 * amp;
      p.rPitch += 0.22 * amp;
      p.ry -= 0.01 * amp;
      p.fingerCurl = 0.55 + Math.sin(t * 4) * 0.06;
      break;
    case 'grab': {
      // The 0.45 s pickup: reach, close, lift. `t` is time since the grab began.
      const reach = Math.min(1, t / 0.18);
      const close = Math.min(1, Math.max(0, (t - 0.14) / 0.12));
      const lift = Math.min(1, Math.max(0, (t - 0.26) / 0.16));
      p.rz -= 0.13 * reach * amp;
      p.rPitch += 0.26 * reach * amp;
      p.ry -= 0.02 * reach * amp;
      p.fingerCurl = 0.3 + 0.65 * close;
      p.ry += 0.07 * lift * amp;
      p.rx += 0.03 * lift * amp;
      break;
    }
    case 'equip': {
      // Lower the old item, swap, raise the new one.
      const k = Math.min(1, input.sinceEquip / EQUIP_SECONDS);
      const dip = Math.sin(Math.PI * k);
      p.ry -= 0.16 * dip * amp;
      p.rPitch -= 0.35 * dip * amp;
      p.fingerCurl = 0.3 + 0.2 * dip;
      p.lowered = 0.5 * dip;
      break;
    }
  }

  if (input.wallDistance <= WALL_RETRACT_START) {
    p.retract = retractForWall(input.wallDistance);
    // Pull the whole hand back towards the chest so nothing pokes through the wall.
    p.rz += 0.14 * p.retract;
    p.rPitch -= 0.1 * p.retract;
    p.ry -= 0.03 * p.retract;
  }

  // Nothing here may ever produce a NaN pose (a single NaN detaches the rig).
  for (const k of Object.keys(p) as (keyof HandPose)[]) {
    if (!Number.isFinite(p[k])) p[k] = NEUTRAL[k];
  }
  return scale(p, 1); // amplitude already applied above
}

/** The flashlight's own lag: it follows the camera with a little inertia. */
export function flashlightInertia(prevYaw: number, prevPitch: number, yaw: number, pitch: number, dt: number, reducedMotion: boolean) {
  const rate = reducedMotion ? 400 : 22; // effectively instant when reduced motion is on
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  let dy = yaw - prevYaw;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  return {
    yaw: prevYaw + dy * k,
    pitch: prevPitch + (pitch - prevPitch) * k,
  };
}

/**
 * Where the held item sits in view space at rest, per item. This is the anchor the
 * renderer attaches the model to; the pose offsets are added on top.
 */
export const ITEM_ANCHORS: Record<HeldItem, { x: number; y: number; z: number; pitch: number; yaw: number; roll: number }> = {
  none: { x: 0.22, y: -0.26, z: -0.42, pitch: 0.1, yaw: -0.12, roll: 0 },
  flashlight: { x: 0.19, y: -0.2, z: -0.36, pitch: 0.06, yaw: -0.05, roll: 0 },
  ward:{x:0,y:.08,z:-.12,pitch:.1,yaw:.19,roll:0},
  crowbar: { x: 0.24, y: -0.24, z: -0.44, pitch: -0.35, yaw: -0.25, roll: 0.35 },
  fuse: { x: 0.2, y: -0.22, z: -0.34, pitch: 0.2, yaw: -0.1, roll: 0.2 },
  battery: { x: 0.2, y: -0.22, z: -0.34, pitch: 0.1, yaw: -0.1, roll: 0 },
  medkit: { x: 0.21, y: -0.24, z: -0.36, pitch: 0.16, yaw: -0.1, roll: 0 },
};

/** Is this pose inside the near plane (i.e. would the arm cut into the camera)? */
export function poseIsSane(p: HandPose): boolean {
  const limit = 0.6;
  return (
    Math.abs(p.rx) < limit &&
    Math.abs(p.ry) < limit &&
    Math.abs(p.rz) < limit &&
    Math.abs(p.lx) < limit &&
    Math.abs(p.ly) < limit &&
    Math.abs(p.lz) < limit &&
    p.fingerCurl >= 0 &&
    p.fingerCurl <= 1 &&
    p.lowered >= 0 &&
    p.lowered <= 1 &&
    p.retract >= 0 &&
    p.retract <= 1
  );
}
