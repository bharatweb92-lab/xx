/**
 * V0.5.3 "FEEL THE FEAR" — first-person, drawers, hiding and tension.
 *
 * These are the numbers behind the new hands, the sliding drawers, the ten kinds of
 * hiding place and the six-stage horror curve. All pure: no browser, no server.
 */
import { describe, it, expect } from 'vitest';
import {
  pickViewState,
  poseFor,
  blendPose,
  approach,
  retractForWall,
  poseIsSane,
  flashlightInertia,
  neutralPose,
  ITEM_ANCHORS,
  REDUCED_MOTION_SCALE,
  WALL_RETRACT_START,
  EQUIP_SECONDS,
  type ViewInput,
} from '../shared/viewmodel.js';
import {
  DRAWERS,
  DRAWER_COUNTS,
  validateDrawerRegistry,
  drawerById,
  drawerStandPoint,
  defaultDrawerState,
  pullDrawer,
  canTakeFromDrawer,
  takeFromDrawer,
  visibleContents,
  contentsPosition,
  resetDrawers,
  DRAWER_REACH_AT,
} from '../shared/drawers.js';
import {
  HIDE_SPOTS,
  HIDE_COUNTS,
  HIDE_PROFILES,
  validateHideSpots,
  hideSpotById,
  canEnterHide,
  hideTransition,
  concealment,
  hideNoise,
} from '../shared/hiding.js';
import { defaultProgression, installFuse, tickRepair, tickStart, activatePower, takeCrowbar, tickChain, activateGate, pickupFuse } from '../shared/progression.js';
import { tensionStage, stageAggression, stageEventInterval, hintFor } from '../shared/tension.js';

const baseInput: ViewInput = {
  speed: 0,
  crouching: false,
  sprinting: false,
  injured: false,
  hiding: false,
  interacting: false,
  grabbing: false,
  sinceEquip: 10,
  wallDistance: 5,
  beamOn: true,
};

const opts = { reducedMotion: false };

describe('V0.5.3 first-person viewmodel', () => {
  it('picks the right animation state, with hiding and grabbing winning', () => {
    expect(pickViewState(baseInput)).toBe('idle');
    expect(pickViewState({ ...baseInput, speed: 1.6 })).toBe('walk');
    expect(pickViewState({ ...baseInput, speed: 4.5, sprinting: true })).toBe('sprint');
    expect(pickViewState({ ...baseInput, speed: 1.2, crouching: true })).toBe('crouch');
    expect(pickViewState({ ...baseInput, speed: 1.6, injured: true })).toBe('injured');
    expect(pickViewState({ ...baseInput, hiding: true, speed: 4.5, sprinting: true })).toBe('hiding');
    expect(pickViewState({ ...baseInput, grabbing: true, interacting: true })).toBe('grab');
    expect(pickViewState({ ...baseInput, sinceEquip: EQUIP_SECONDS / 2 })).toBe('equip');
  });

  it('never produces a pose that could cut into the camera or contain NaN', () => {
    const states = ['idle', 'walk', 'sprint', 'crouch', 'injured', 'hiding', 'interact', 'grab', 'equip'] as const;
    for (const state of states) {
      for (let t = 0; t < 3; t += 0.13) {
        for (const wallDistance of [5, 0.7, 0.2]) {
          const p = poseFor(state, t, { ...baseInput, wallDistance }, opts);
          expect(poseIsSane(p)).toBe(true);
        }
      }
    }
  });

  it('is deterministic for the same state, time and input', () => {
    const a = poseFor('walk', 1.234, baseInput, opts);
    const b = poseFor('walk', 1.234, baseInput, opts);
    expect(a).toEqual(b);
    expect(Object.values(a).every((v) => Number.isFinite(v))).toBe(true);
  });

  it('moves less when reduced motion is enabled (TEST 48)', () => {
    const t = 0.8;
    const full = poseFor('sprint', t, baseInput, { reducedMotion: false });
    const calm = poseFor('sprint', t, baseInput, { reducedMotion: true });
    expect(Math.abs(calm.ry)).toBeLessThan(Math.abs(full.ry));
    expect(Math.abs(calm.rPitch)).toBeLessThan(Math.abs(full.rPitch));
    expect(REDUCED_MOTION_SCALE).toBeLessThan(0.5);
    // …but the pose is still alive, not frozen.
    expect(Math.abs(calm.ry) + Math.abs(calm.rx)).toBeGreaterThan(0);
  });

  it('retracts the held item as the player faces a wall (TEST 02)', () => {
    expect(retractForWall(4)).toBe(0);
    expect(retractForWall(WALL_RETRACT_START)).toBe(0);
    expect(retractForWall(0.2)).toBe(1);
    const near = poseFor('idle', 0.5, { ...baseInput, wallDistance: 0.3 }, opts);
    expect(near.retract).toBe(1);
    // The hand is pulled towards the body (larger z = closer to the camera).
    const far = poseFor('idle', 0.5, baseInput, opts);
    expect(near.rz).toBeGreaterThan(far.rz);
  });

  it('blends two poses smoothly and clamps the mix factor', () => {
    const a = poseFor('idle', 0, baseInput, opts);
    const b = poseFor('sprint', 0, baseInput, opts);
    const mid = blendPose(a, b, 0.5);
    expect(mid.ry).toBeCloseTo((a.ry + b.ry) / 2, 10);
    expect(blendPose(a, b, -1)).toEqual(a);
    expect(blendPose(a, b, 5)).toEqual(b);
    // Exponential smoothing converges without overshoot.
    let v = 0;
    for (let i = 0; i < 120; i++) v = approach(v, 1, 1 / 60, 12);
    expect(v).toBeGreaterThan(0.99);
    expect(v).toBeLessThanOrEqual(1);
  });

  it('gives the flashlight inertia but keeps it usable, and kills it for reduced motion', () => {
    const lagged = flashlightInertia(0, 0, Math.PI / 2, 0, 1 / 60, false);
    expect(lagged.yaw).toBeGreaterThan(0);
    expect(lagged.yaw).toBeLessThan(Math.PI / 2); // it lags…
    let y = 0;
    for (let i = 0; i < 90; i++) y = flashlightInertia(y, 0, Math.PI / 2, 0, 1 / 60, false).yaw;
    expect(y).toBeCloseTo(Math.PI / 2, 2); // …and catches up
    const snapped = flashlightInertia(0, 0, Math.PI / 2, 0, 1 / 60, true);
    expect(snapped.yaw).toBeGreaterThan(Math.PI / 2 - 0.01); // effectively instant
  });

  it('has an anchor for every holdable item, in front of and below the eye', () => {
    for (const [item, a] of Object.entries(ITEM_ANCHORS)) {
      expect(a.z, item).toBeLessThan(0); // in front of the camera
      expect(a.y, item).toBeLessThan(0.1); // below the eye line
      expect(Math.abs(a.x), item).toBeLessThanOrEqual(0.3);
    }
  });
});

describe('V0.5.3 drawers', () => {
  it('registers real, reachable drawers and validates cleanly (TEST 11)', () => {
    expect(validateDrawerRegistry()).toEqual([]);
    expect(DRAWER_COUNTS.total).toBeGreaterThanOrEqual(8);
    expect(new Set(DRAWERS.map((d) => d.id)).size).toBe(DRAWERS.length);
    for (const d of DRAWERS) {
      expect(drawerById(d.id)).toBe(d);
      const stand = drawerStandPoint(d);
      expect(Number.isFinite(stand.x)).toBe(true);
    }
  });

  it('slides out, and its contents come with it (TEST 12)', () => {
    const d = DRAWERS[0];
    let s = defaultDrawerState('fuse');
    const closedPos = contentsPosition(d, s);
    for (let i = 0; i < 40; i++) s = pullDrawer(s, 1 / 60, 1);
    expect(s.pull).toBe(1);
    const openPos = contentsPosition(d, s);
    expect(Math.hypot(openPos.x - closedPos.x, openPos.z - closedPos.z)).toBeGreaterThan(d.travel * 0.7);
  });

  it('cannot be looted through a closed drawer, and never twice (TEST 13)', () => {
    const d = DRAWERS[0];
    let s = defaultDrawerState('fuse');
    expect(canTakeFromDrawer(s)).toBe(false);
    expect(takeFromDrawer(s).took).toBe('');
    expect(visibleContents(s)).toBe(''); // nothing visible while shut
    for (let i = 0; i < 20; i++) s = pullDrawer(s, 1 / 60, 1);
    expect(s.pull).toBeGreaterThan(DRAWER_REACH_AT);
    expect(visibleContents(s)).toBe('fuse');
    const first = takeFromDrawer(s);
    expect(first.took).toBe('fuse');
    const second = takeFromDrawer(first.state);
    expect(second.took).toBe('');
    expect(visibleContents(first.state)).toBe('');
  });

  it('closes again, and cannot be pulled past its stops', () => {
    let s = defaultDrawerState('battery');
    for (let i = 0; i < 60; i++) s = pullDrawer(s, 1 / 60, 1);
    expect(s.pull).toBe(1);
    for (let i = 0; i < 60; i++) s = pullDrawer(s, 1 / 60, -1);
    expect(s.pull).toBe(0);
  });

  it('resets every drawer on a rematch but keeps each one’s contents (TEST 51)', () => {
    const live: Record<string, ReturnType<typeof defaultDrawerState>> = {};
    for (const d of DRAWERS) live[d.id] = { ...defaultDrawerState('battery'), pull: 1, taken: true };
    const fresh = resetDrawers(live);
    expect(Object.keys(fresh)).toHaveLength(DRAWERS.length);
    for (const id of Object.keys(fresh)) {
      expect(fresh[id].pull).toBe(0);
      expect(fresh[id].taken).toBe(false);
      expect(fresh[id].loot).toBe('battery');
    }
  });
});

describe('V0.5.3 hiding', () => {
  it('registers every hiding place with a validated way in and out (TEST 15/16)', () => {
    expect(validateHideSpots()).toEqual([]);
    expect(HIDE_COUNTS.total).toBeGreaterThanOrEqual(20);
    expect(HIDE_COUNTS.enclosed).toBeGreaterThan(5);
    expect(Object.keys(HIDE_COUNTS.byKind).length).toBeGreaterThanOrEqual(8);
    for (const s of HIDE_SPOTS) {
      expect(hideSpotById(s.id)).toBe(s);
      expect(s.profile.eyeHeight).toBeGreaterThan(0.4);
      expect(s.profile.eyeHeight).toBeLessThan(1.7);
    }
  });

  it('declares all ten hiding behaviours with distinct feels', () => {
    const kinds = Object.keys(HIDE_PROFILES);
    expect(kinds).toHaveLength(10);
    for (const [kind, p] of Object.entries(HIDE_PROFILES)) {
      expect(p.enterSeconds, kind).toBeGreaterThanOrEqual(0.4);
      expect(p.enterSeconds, kind).toBeLessThanOrEqual(1.0);
      expect(p.exitSeconds, kind).toBeGreaterThanOrEqual(0.3);
      expect(p.headRoom, kind).toBeGreaterThan(0.3);
    }
    // A metal cupboard hides you far better than a curtain does.
    expect(HIDE_PROFILES['metal-cupboard'].cover).toBeGreaterThan(HIDE_PROFILES.curtains.cover);
  });

  it('refuses a second body in a one-person cupboard (TEST 15)', () => {
    const spot = HIDE_SPOTS.find((s) => s.capacity === 1)!;
    const at = { x: spot.standX, z: spot.standZ, level: spot.level, hiding: false };
    expect(canEnterHide(spot, at, 0)).toBe('ok');
    expect(canEnterHide(spot, at, 1)).toBe('occupied');
    expect(canEnterHide(spot, { ...at, level: 'roof' }, 0)).toBe('wrong-floor');
    expect(canEnterHide(spot, { ...at, hiding: true }, 0)).toBe('already-hidden');
    expect(canEnterHide(spot, { ...at, x: at.x + 40 }, 0)).toBe('too-far');
  });

  it('eases in and out instead of teleporting (TEST 16)', () => {
    const desk = HIDE_SPOTS.find((s) => s.profile.eyeHeight < 0.8)!;
    const start = hideTransition(desk, 0, 1);
    expect(start.eyeHeight).toBeCloseTo(1.65, 5);
    const mid = hideTransition(desk, desk.profile.enterSeconds / 2, 1);
    expect(mid.eyeHeight).toBeLessThan(1.65);
    expect(mid.eyeHeight).toBeGreaterThan(desk.profile.eyeHeight);
    const end = hideTransition(desk, desk.profile.enterSeconds, 1);
    expect(end.eyeHeight).toBeCloseTo(desk.profile.eyeHeight, 5);
    // Exiting retraces the same path.
    expect(hideTransition(desk, 0, -1).eyeHeight).toBeCloseTo(desk.profile.eyeHeight, 5);
    expect(hideTransition(desk, desk.profile.exitSeconds, -1).eyeHeight).toBeCloseTo(1.65, 5);
  });

  it('conceals without granting arbitrary invisibility (TEST 18)', () => {
    const cupboard = HIDE_SPOTS.find((s) => s.kind === 'metal-cupboard')!;
    const curtain = HIDE_SPOTS.find((s) => s.kind === 'curtains') ?? HIDE_SPOTS.find((s) => s.kind === 'shelves')!;
    expect(concealment(cupboard, 6, false)).toBeGreaterThan(0.8);
    expect(concealment(curtain, 6, false)).toBeLessThan(concealment(cupboard, 6, false));
    // Moving inside cover gives you away.
    expect(concealment(cupboard, 6, true)).toBeLessThan(concealment(cupboard, 6, false));
    // Nothing is ever 100 % invisible.
    for (const s of HIDE_SPOTS) expect(concealment(s, 1, false)).toBeLessThan(1);
  });

  it('muffles the noise a hidden player makes', () => {
    const cupboard = HIDE_SPOTS.find((s) => s.kind === 'metal-cupboard')!;
    expect(hideNoise(cupboard, 1)).toBeLessThan(0.6);
    expect(hideNoise(cupboard, 0)).toBe(0);
  });
});

describe('V0.5.3 tension stages', () => {
  it('follows the real progression, in any order (5.2)', () => {
    let s = defaultProgression();
    expect(tensionStage(s).stage).toBe(1);
    s = pickupFuse(s).state;
    expect(tensionStage(s).stage).toBe(2);

    // ORDER A: power first.
    let a = defaultProgression();
    a = installFuse(pickupFuse(pickupFuse(pickupFuse(a).state).state).state).state;
    a = installFuse(installFuse(a).state).state;
    a = tickRepair(a, 7, 1).state;
    expect(tensionStage(a).stage).toBe(3); // repaired, not running
    a = tickStart(a, 2).state;
    expect(tensionStage(a).stage).toBe(3);
    a = activatePower(a).state;
    expect(tensionStage(a).stage).toBe(4);
    a = takeCrowbar(a).state;
    a = tickChain(a, 6, true).state;
    expect(tensionStage(a).stage).toBe(5);
    a = activateGate(a).state;
    expect(tensionStage(a).stage).toBe(6);

    // ORDER B: the chain comes off before any power at all.
    let b = takeCrowbar(defaultProgression()).state;
    b = tickChain(b, 6, true).state;
    expect(tensionStage(b).stage).toBe(5); // chain stage, NOT escape
    expect(tensionStage(b).because.join(' ')).toContain('chain');
  });

  it('escalates intelligence and event frequency, not raw speed', () => {
    const early = tensionStage(defaultProgression());
    const late = tensionStage(activatePower(tickStart(tickRepair((() => {
      let x = defaultProgression();
      for (let i = 0; i < 3; i++) x = installFuse(pickupFuse(x).state).state;
      return x;
    })(), 7, 1).state, 2).state).state);
    expect(stageAggression(late)).toBeGreaterThan(stageAggression(early));
    expect(stageAggression(late)).toBeLessThan(1.5); // never a speed multiplier
    expect(stageEventInterval(late)).toBeLessThan(stageEventInterval(early));
    expect(stageEventInterval(late)).toBeGreaterThanOrEqual(9);
  });

  it('offers hints on the 5 / 8 / 12 minute ladder only when something is missing', () => {
    expect(hintFor(120, { fuse: true, crowbar: true })).toBe('');
    expect(hintFor(310, { fuse: true, crowbar: true })).not.toBe('');
    expect(hintFor(500, { fuse: true, crowbar: true, area: 'upstairs' })).toContain('upstairs');
    expect(hintFor(800, { fuse: true, crowbar: true, area: 'upstairs', room: 'the library' })).toContain('library');
    expect(hintFor(800, { fuse: false, crowbar: false })).toBe('');
  });
});
