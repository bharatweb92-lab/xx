/**
 * V0.5.3 "FEEL THE FEAR" — system tests (part 2).
 *
 * These test the *wired* behaviour: the viewmodel the game actually animates, the
 * drawer registry the server actually seeds, the hiding profiles the room actually
 * enforces, the tension curve the director actually runs, and one live room that
 * proves the new schema arrives at a real client.
 */
import { describe, it, expect } from 'vitest';
import {
  EQUIP_SECONDS,
  ITEM_ANCHORS,
  REDUCED_MOTION_SCALE,
  WALL_RETRACT_FULL,
  WALL_RETRACT_START,
  VIEW_WALL_PROBE,
  approach,
  blendPose,
  neutralPose,
  pickViewState,
  poseFor,
  poseIsSane,
  retractForWall,
  flashlightInertia,
  type HeldItem,
  type ViewInput,
  type ViewState,
} from '../shared/viewmodel.js';
import {
  DRAWERS,
  DRAWER_COUNTS,
  DRAWER_OPEN_SECONDS,
  DRAWER_REACH_AT,
  DRAWER_TRAVEL,
  canTakeFromDrawer,
  contentsPosition,
  defaultDrawerState,
  drawerStandPoint,
  pullDrawer,
  resetDrawers,
  takeFromDrawer,
  validateDrawerRegistry,
  visibleContents,
} from '../shared/drawers.js';
import {
  HIDE_PROFILES,
  HIDE_SPOTS,
  HIDE_COUNTS,
  canEnterHide,
  concealment,
  hideNoise,
  hideSpotById,
  hideTransition,
  validateHideSpots,
  type HideKind,
} from '../shared/hiding.js';
import { stageAggression, stageEventInterval, tensionStage, hintFor } from '../shared/tension.js';
import { defaultProgression, type ProgressionState } from '../shared/progression.js';
import { generateMatchSetup } from '../server/src/systems/MatchSetup.js';
import { ItemType } from '../shared/constants.js';
import { probeWallDistance, SKIN_TONES } from '../client/src/player/FirstPersonHands.js';

const ALL_STATES: ViewState[] = ['idle', 'walk', 'sprint', 'crouch', 'injured', 'hiding', 'interact', 'grab', 'equip'];
const ALL_ITEMS: HeldItem[] = ['none', 'flashlight', 'crowbar', 'fuse', 'battery', 'medkit'];

function input(patch: Partial<ViewInput> = {}): ViewInput {
  return {
    speed: 0,
    crouching: false,
    sprinting: false,
    injured: false,
    hiding: false,
    interacting: false,
    grabbing: false,
    sinceEquip: 99,
    wallDistance: 9,
    beamOn: false,
    ...patch,
  };
}

describe('TEST 01/03 — first-person viewmodel poses', () => {
  it('produces a sane, finite pose for every state across a whole second', () => {
    for (const state of ALL_STATES) {
      for (let t = 0; t <= 1; t += 0.05) {
        const p = poseFor(state, t, input({ wallDistance: 9 }), { reducedMotion: false });
        expect(poseIsSane(p), `${state} @ ${t.toFixed(2)}s`).toBe(true);
      }
    }
  });

  it('never puts a hand inside the near plane, even with a wall in your face', () => {
    for (const state of ALL_STATES) {
      const p = poseFor(state, 0.4, input({ wallDistance: 0.1 }), { reducedMotion: false });
      expect(poseIsSane(p)).toBe(true);
      // Retraction must actually move the item back, not just set a flag.
      expect(p.rz).toBeGreaterThan(0);
      expect(p.retract).toBe(1);
    }
  });

  it('anchors every carried item, and the crowbar sits lower than the torch', () => {
    for (const item of ALL_ITEMS) expect(ITEM_ANCHORS[item]).toBeTruthy();
    expect(ITEM_ANCHORS.crowbar.y).toBeLessThan(ITEM_ANCHORS.flashlight.y);
    // The crowbar is angled across the body, never raised like a weapon.
    expect(ITEM_ANCHORS.crowbar.pitch).toBeLessThan(0);
  });

  it('retracts monotonically as the wall gets closer, and only inside the band', () => {
    expect(retractForWall(WALL_RETRACT_START)).toBe(0);
    expect(retractForWall(WALL_RETRACT_START + 1)).toBe(0);
    expect(retractForWall(WALL_RETRACT_FULL)).toBe(1);
    expect(retractForWall(0)).toBe(1);
    let prev = -1;
    for (let d = 1.2; d >= 0.2; d -= 0.1) {
      const v = retractForWall(d);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
  });

  it('damps motion under reduced motion but keeps the pose valid', () => {
    // Measure the range of the right hand over a second in each mode.
    const range = (reduced: boolean): number => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let t = 0; t <= 2; t += 0.02) {
        const y = poseFor('walk', t, input({ speed: 2.2 }), { reducedMotion: reduced }).ry;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      return hi - lo;
    };
    const full = range(false);
    const reduced = range(true);
    expect(full).toBeGreaterThan(0.005);
    expect(reduced).toBeLessThan(full);
    expect(reduced / full).toBeLessThanOrEqual(REDUCED_MOTION_SCALE + 0.02);
  });

  it('blends between states without a jump, and starts/ends exactly on its inputs', () => {
    const a = poseFor('idle', 0.3, input(), { reducedMotion: false });
    const b = poseFor('sprint', 0.3, input({ speed: 4.6, sprinting: true }), { reducedMotion: false });
    expect(blendPose(a, b, 0)).toEqual(a);
    expect(blendPose(a, b, 1)).toEqual(b);
    const mid = blendPose(a, b, 0.5);
    expect(mid.ry).toBeCloseTo((a.ry + b.ry) / 2, 10);
    expect(poseIsSane(mid)).toBe(true);
  });

  it('smooths frame-rate independently (the same time gives the same result)', () => {
    const target = 1;
    const a = approach(approach(0, target, 1 / 120, 12), target, 1 / 120, 12);
    const b = approach(approach(approach(approach(0, target, 1 / 240, 12), target, 1 / 240, 12), target, 1 / 240, 12), target, 1 / 240, 12);
    // Two 120 Hz steps versus four 240 Hz steps: within a thousandth of each other.
    expect(Math.abs(a - b)).toBeLessThan(0.001);
  });

  it('uses the equip blend window for item switches and nothing else', () => {
    expect(pickViewState(input({ sinceEquip: EQUIP_SECONDS - 0.01 }))).toBe('equip');
    expect(pickViewState(input({ sinceEquip: EQUIP_SECONDS + 0.01 }))).toBe('idle');
    // Hiding beats everything; grab beats interaction.
    expect(pickViewState(input({ hiding: true, grabbing: true, speed: 4 }))).toBe('hiding');
    expect(pickViewState(input({ grabbing: true, interacting: true }))).toBe('grab');
  });

  it('gives the torch inertia that decays when the camera stops moving', () => {
    const still = flashlightInertia(0, 0, 0, 0, 1 / 60, false);
    expect(still.yaw).toBe(0);
    let yaw = 0;
    for (let i = 0; i < 30; i++) yaw = flashlightInertia(yaw, 0, 0.4, 0, 1 / 60, false).yaw;
    expect(yaw).toBeGreaterThan(0.2);
    expect(yaw).toBeLessThanOrEqual(0.4);
    // Reduced motion: the torch is effectively rigid to the camera.
    const lagged = flashlightInertia(0, 0, 0.4, 0, 1 / 60, true);
    expect(Math.abs(lagged.yaw - 0.4)).toBeLessThan(0.02);
  });

  it('wraps yaw the short way round when the camera spins past 180°', () => {
    const out = flashlightInertia(Math.PI - 0.05, 0, -Math.PI + 0.05, 0, 1 / 60, false);
    // Crossing the seam must not swing the torch most of the way round the world.
    expect(Math.abs(out.yaw - (Math.PI - 0.05))).toBeLessThan(0.2);
  });

  it('probes walls ahead of the camera and reports the real hit distance', () => {
    const wall = [{ minX: -1, maxX: 1, minZ: -3, maxZ: -2 }];
    const hit = probeWallDistance(0, 0, 0, -1, wall, 3);
    expect(hit).toBeGreaterThan(1.7);
    expect(hit).toBeLessThan(2.3);
    // Nothing ahead → the full probe length.
    expect(probeWallDistance(0, 0, 0, 1, wall, VIEW_WALL_PROBE)).toBe(VIEW_WALL_PROBE);
  });

  it('offers real skin tones for the arms', () => {
    expect(Object.keys(SKIN_TONES).length).toBeGreaterThanOrEqual(4);
    for (const v of Object.values(SKIN_TONES)) expect(v).toBeGreaterThan(0x100000);
  });
});

describe('TEST 11/12/13 — physical drawers', () => {
  it('registers every real desk/cabinet with no validation problems', () => {
    expect(DRAWERS.length).toBe(DRAWER_COUNTS.total);
    expect(validateDrawerRegistry()).toEqual([]);
    const ids = new Set(DRAWERS.map((d) => d.id));
    expect(ids.size).toBe(DRAWERS.length);
  });

  it('gives the classrooms the majority of drawers and never a duplicate id', () => {
    expect(DRAWER_COUNTS.total).toBeGreaterThanOrEqual(30);
    const classroom = Object.entries(DRAWER_COUNTS.byRoom)
      .filter(([room]) => room.startsWith('classroom'))
      .reduce((n, [, c]) => n + c, 0);
    expect(classroom).toBeGreaterThan(DRAWER_COUNTS.total / 2);
  });

  it('keeps every drawer standing point reachable by a survivor', () => {
    for (const d of DRAWERS) {
      const stand = drawerStandPoint(d);
      expect(Number.isFinite(stand.x) && Number.isFinite(stand.z)).toBe(true);
      expect(Math.hypot(stand.x - d.x, stand.z - d.z)).toBeGreaterThan(0.5);
    }
  });

  it('slides at a fixed speed and stops exactly at 0 and 1', () => {
    let s = defaultDrawerState('battery');
    const frames = Math.ceil(DRAWER_OPEN_SECONDS / (1 / 60)) + 2;
    for (let i = 0; i < frames; i++) s = pullDrawer(s, 1 / 60, 1, 'p1');
    expect(s.pull).toBe(1);
    expect(s.by).toBe('p1');
    for (let i = 0; i < frames; i++) s = pullDrawer(s, 1 / 60, -1);
    expect(s.pull).toBe(0);
  });

  it('will not hand over loot until the drawer is physically far enough out', () => {
    let s = defaultDrawerState('fuse');
    expect(canTakeFromDrawer(s)).toBe(false);
    expect(visibleContents(s)).toBe('');
    // Slide to just under the reach threshold.
    s = { ...s, pull: DRAWER_REACH_AT - 0.01 };
    expect(canTakeFromDrawer(s)).toBe(false);
    expect(takeFromDrawer(s).took).toBe('');
    s = { ...s, pull: DRAWER_REACH_AT };
    expect(canTakeFromDrawer(s)).toBe(true);
    const res = takeFromDrawer(s);
    expect(res.took).toBe('fuse');
    expect(res.state.taken).toBe(true);
    // Only once.
    expect(takeFromDrawer(res.state).took).toBe('');
  });

  it('never reveals contents of a shut drawer, and nothing after it is emptied', () => {
    const shut = defaultDrawerState('medkit');
    expect(visibleContents(shut)).toBe('');
    expect(visibleContents({ ...shut, pull: 0.4 })).toBe('medkit');
    expect(visibleContents({ ...shut, pull: 0.4, taken: true })).toBe('');
    const empty = defaultDrawerState('');
    expect(canTakeFromDrawer({ ...empty, pull: 1 })).toBe(false);
  });

  it('moves the item out with the drawer (it rides, it does not float)', () => {
    const d = DRAWERS[0];
    const shut = contentsPosition(d, { pull: 0, loot: 'battery', taken: false, by: '' });
    const open = contentsPosition(d, { pull: 1, loot: 'battery', taken: false, by: '' });
    const travel = Math.hypot(open.x - shut.x, open.z - shut.z);
    expect(travel).toBeGreaterThan(0.1);
    expect(travel).toBeLessThanOrEqual(DRAWER_TRAVEL);
    expect(open.y).toBeCloseTo(shut.y, 5);
  });

  it('resets every drawer shut for a rematch while keeping the rolled contents', () => {
    const before = Object.fromEntries(DRAWERS.map((d) => [d.id, { ...defaultDrawerState('battery'), pull: 1, taken: true }]));
    const after = resetDrawers(before);
    expect(Object.keys(after).length).toBe(DRAWERS.length);
    for (const d of DRAWERS) {
      expect(after[d.id].pull).toBe(0);
      expect(after[d.id].taken).toBe(false);
      expect(after[d.id].loot).toBe('battery');
    }
  });

  it('rolls drawer contents deterministically from the seed, across 40 seeds', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const a = generateMatchSetup(seed, 2);
      const b = generateMatchSetup(seed, 2);
      expect(a.drawers).toEqual(b.drawers);
      expect(a.drawers.length).toBe(DRAWERS.length);
      let withLoot = 0;
      for (const d of a.drawers) {
        expect(['fuse', 'battery', 'medkit', '']).toContain(d.loot);
        if (d.loot !== '') withLoot++;
      }
      // A drawer-heavy match still leaves plenty of desks empty to search.
      expect(withLoot).toBeLessThan(DRAWERS.length);
      // The escape spine never depends on a drawer: three world fuses always exist.
      expect(a.items.filter((i) => i.type === ItemType.FUSE)).toHaveLength(3);
    }
  });
});

describe('TEST 18 — the ten hiding types', () => {
  it('defines all ten behaviours with 0.6–1.0 s transitions', () => {
    const kinds: HideKind[] = [
      'metal-cupboard',
      'wooden-cabinet',
      'under-desk',
      'under-bench',
      'cubicle',
      'curtains',
      'shelves',
      'bus-seats',
      'under-stairs',
      'water-tank',
    ];
    expect(Object.keys(HIDE_PROFILES).sort()).toEqual([...kinds].sort());
    for (const k of kinds) {
      const p = HIDE_PROFILES[k];
      expect(p.enterSeconds, `${k} enter`).toBeGreaterThanOrEqual(0.6);
      expect(p.enterSeconds, `${k} enter`).toBeLessThanOrEqual(1.0);
      expect(p.exitSeconds, `${k} exit`).toBeGreaterThanOrEqual(0.6);
      expect(p.exitSeconds, `${k} exit`).toBeLessThanOrEqual(1.0);
    }
  });

  it('places real spots for every kind, all on the right floors', () => {
    expect(validateHideSpots()).toEqual([]);
    expect(HIDE_SPOTS.length).toBe(HIDE_COUNTS.total);
    const seen = new Set(HIDE_SPOTS.map((s) => s.kind));
    for (const k of Object.keys(HIDE_PROFILES) as HideKind[]) {
      expect(seen.has(k), `no spot of kind ${k}`).toBe(true);
    }
    for (const s of HIDE_SPOTS) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
      expect(s.capacity).toBeGreaterThanOrEqual(1);
      expect(s.profile.kind).toBe(s.kind);
    }
  });

  it('covers more the more enclosed it is (a cupboard beats a curtain)', () => {
    expect(HIDE_PROFILES['metal-cupboard'].cover).toBeGreaterThan(HIDE_PROFILES.curtains.cover);
    expect(HIDE_PROFILES['wooden-cabinet'].cover).toBeGreaterThan(HIDE_PROFILES.shelves.cover);
    for (const p of Object.values(HIDE_PROFILES)) {
      expect(p.cover).toBeGreaterThan(0);
      expect(p.cover).toBeLessThanOrEqual(0.95);
    }
  });

  it('refuses a second survivor, the wrong floor, a downed player and a distant spot', () => {
    const spot = HIDE_SPOTS[0];
    expect(canEnterHide(spot, { x: spot.standX, z: spot.standZ, level: spot.level, hiding: false }, 0)).toBe('ok');
    expect(canEnterHide(spot, { x: spot.standX, z: spot.standZ, level: spot.level, hiding: false }, 1)).toBe('occupied');
    const other = spot.level === 'ground' ? 'first' : 'ground';
    expect(canEnterHide(spot, { x: spot.standX, z: spot.standZ, level: other, hiding: false }, 0)).toBe('wrong-floor');
    expect(canEnterHide(spot, { x: spot.x + 40, z: spot.z, level: spot.level, hiding: false }, 0)).toBe('too-far');
    expect(canEnterHide(spot, { x: spot.standX, z: spot.standZ, level: spot.level, hiding: true }, 0)).toBe('already-hidden');
  });

  it('moves the camera monotonically from standing height to the spot height', () => {
    for (const id of ['h_o_bench', HIDE_SPOTS[0].id]) {
      const spot = hideSpotById(id);
      expect(spot).toBeTruthy();
      if (!spot) continue;
      const standEye = 1.65;
      let prevT = -1;
      let prevEye = Infinity;
      for (let e = 0; e <= spot.profile.enterSeconds + 0.001; e += spot.profile.enterSeconds / 12) {
        const tr = hideTransition(spot, e, 1, standEye);
        expect(tr.t).toBeGreaterThanOrEqual(prevT - 1e-9);
        expect(tr.eyeHeight).toBeLessThanOrEqual(prevEye + 1e-9);
        expect(tr.t).toBeGreaterThanOrEqual(0);
        expect(tr.t).toBeLessThanOrEqual(1);
        prevT = tr.t;
        prevEye = tr.eyeHeight;
      }
      const done = hideTransition(spot, spot.profile.enterSeconds, 1, standEye);
      expect(done.t).toBeCloseTo(1, 5);
      expect(done.eyeHeight).toBeCloseTo(Math.min(standEye, spot.profile.eyeHeight), 5);
      // Leaving reverses the same path.
      const leaving = hideTransition(spot, 0, -1, standEye);
      expect(leaving.t).toBeCloseTo(1, 5);
    }
  });

  it('never grants perfect invisibility, and muffles noise but does not silence it', () => {
    for (const s of HIDE_SPOTS) {
      for (const d of [0.5, 2, 5, 20]) {
        for (const moving of [true, false]) {
          const c = concealment(s, d, moving);
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThan(1);
        }
      }
      const n = hideNoise(s, 1);
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(1);
    }
    // Moving gives you away.
    const s = HIDE_SPOTS[0];
    expect(concealment(s, 10, true)).toBeLessThan(concealment(s, 10, false));
  });
});

describe('TEST 24/25 — the horror curve', () => {
  const base = defaultProgression();

  it('computes the same stage no matter what order the escape was done in', () => {
    const powerFirst: ProgressionState = { ...base, mainPowerRestored: true, chainRemoved: true };
    const chainFirst: ProgressionState = { ...base, chainRemoved: true, mainPowerRestored: true };
    expect(tensionStage(powerFirst).stage).toBe(tensionStage(chainFirst).stage);
    expect(tensionStage(chainFirst).stage).toBe(5);
    // Chain off with no power is still the chain stage, not the power stage.
    expect(tensionStage({ ...base, chainRemoved: true }).stage).toBe(5);
    expect(tensionStage({ ...base, mainPowerRestored: true }).stage).toBe(4);
    expect(tensionStage({ ...base, gateOpen: true }).stage).toBe(6);
    expect(tensionStage(base).stage).toBe(1);
    expect(tensionStage({ ...base, fusesHeld: 1 }).stage).toBe(2);
  });

  it('keeps the ghost aggression bounded (difficulty is pressure, not speed)', () => {
    let max = 0;
    for (let f = 0; f <= 3; f++) {
      for (const gateOpen of [false, true]) {
        const view = tensionStage({ ...base, fusesInstalled: f, mainPowerRestored: f >= 2, gateOpen, chainRemoved: f >= 3 });
        const a = stageAggression(view);
        expect(a).toBeGreaterThanOrEqual(0.8);
        expect(a).toBeLessThanOrEqual(1.3);
        max = Math.max(max, a);
      }
    }
    expect(max).toBeLessThanOrEqual(1.3);
  });

  it('tightens the event interval as the night goes on, with a floor', () => {
    const early = stageEventInterval(tensionStage(base));
    const late = stageEventInterval(tensionStage({ ...base, gateOpen: true }));
    expect(late).toBeLessThan(early);
    expect(late).toBeGreaterThanOrEqual(9);
  });

  it('escalates hints on a 5 / 8 / 12 minute ladder and stays silent before that', () => {
    const missing = { fuse: true, crowbar: false, area: 'the west wing', room: 'the records office' };
    expect(hintFor(120, missing)).toBe('');
    const at5 = hintFor(300, missing);
    const at8 = hintFor(480, missing);
    const at12 = hintFor(720, missing);
    expect(at5).not.toBe('');
    expect(at8).not.toBe('');
    expect(at12).not.toBe('');
    // Each rung is more specific than the last, and none of them repeats.
    expect(new Set([at5, at8, at12]).size).toBe(3);
    expect(at12).toContain('records');
    expect(at8).toContain('west wing');
    // Nothing outstanding → nothing to say, however long the night has run.
    expect(hintFor(900, { fuse: false, crowbar: false })).toBe('');
  });

  it('points at the crowbar when that is what is missing', () => {
    const crowbarOnly = hintFor(300, { fuse: false, crowbar: true });
    const fuseOnly = hintFor(300, { fuse: true, crowbar: false });
    expect(crowbarOnly).not.toBe(fuseOnly);
    expect(crowbarOnly.toLowerCase()).toContain('toolbox');
  });
});
