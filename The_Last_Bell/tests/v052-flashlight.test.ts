/**
 * V0.5.2 — flashlight modes and the emergency reserve, exercised through the
 * exact pure function the server calls every tick (`shared/flashlight.ts`).
 * Fast, deterministic, and it covers the full five-minute drain that an
 * integration test cannot afford to sit through.
 */
import { describe, it, expect } from 'vitest';
import { PLAYER } from '../shared/constants.js';
import {
  batteryLifeSeconds,
  beamProfile,
  coerceMode,
  stepFlashlight,
  type FlashlightState,
} from '../shared/flashlight.js';

const fresh = (): FlashlightState => ({ battery: 100, reserve: PLAYER.EMERGENCY_RESERVE_SECONDS, on: false, emergency: false });
const DT = 0.05;
const run = (state: FlashlightState, seconds: number, requested: boolean, mode: number) => {
  let s = state;
  let last = stepFlashlight(s, { requested, mode }, 0);
  for (let t = 0; t < seconds; t += DT) {
    last = stepFlashlight(s, { requested, mode }, DT);
    s = { battery: last.battery, reserve: last.reserve, on: last.on, emergency: last.emergency };
  }
  return { state: s, last };
};

describe('V0.5.2 flashlight: beam modes', () => {
  it('has the published battery lives for LOW / NORMAL / BOOST', () => {
    const low = batteryLifeSeconds(0) / 60;
    const normal = batteryLifeSeconds(1) / 60;
    const boost = batteryLifeSeconds(2) / 60;
    expect(low).toBeGreaterThanOrEqual(18);
    expect(low).toBeLessThanOrEqual(21);
    expect(normal).toBeGreaterThanOrEqual(10);
    expect(normal).toBeLessThanOrEqual(12);
    expect(boost).toBeGreaterThanOrEqual(5);
    expect(boost).toBeLessThanOrEqual(6.5);
  });

  it('drains strictly faster for each brighter mode over the same time', () => {
    const a = run(fresh(), 30, true, 0).state.battery;
    const b = run(fresh(), 30, true, 1).state.battery;
    const c = run(fresh(), 30, true, 2).state.battery;
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
  });

  it('coerces junk modes to NORMAL instead of trusting them', () => {
    expect(coerceMode(undefined)).toBe(1);
    expect(coerceMode('banana')).toBe(1);
    expect(coerceMode(-5)).toBe(0);
    expect(coerceMode(99)).toBe(2);
  });

  it('does not drain while the switch is off, and keeps the battery where it was', () => {
    const r = run(fresh(), 60, false, 2);
    expect(r.state.battery).toBe(100);
    expect(r.state.on).toBe(false);
  });
});

describe('V0.5.2 flashlight: emergency reserve', () => {
  it('starts at 45 s and stays there in a fresh match', () => {
    expect(PLAYER.EMERGENCY_RESERVE_SECONDS).toBe(45);
    expect(fresh().reserve).toBe(45);
  });

  it('lights a dim emergency beam once the battery is gone, with the switch still on', () => {
    const empty: FlashlightState = { battery: 0, reserve: 45, on: false, emergency: false };
    const step = stepFlashlight(empty, { requested: true, mode: 1 }, DT);
    expect(step.on).toBe(true);
    expect(step.emergency).toBe(true);
    expect(step.reserve).toBeLessThan(45);
    expect(step.battery).toBe(0);
  });

  it('slides from the normal beam straight into the emergency beam when the battery dies', () => {
    const about: FlashlightState = { battery: 0.4, reserve: 45, on: true, emergency: false };
    const r = run(about, 5, true, 2);
    expect(r.state.battery).toBe(0);
    expect(r.state.on).toBe(true);
    expect(r.state.emergency).toBe(true);
    expect(r.state.reserve).toBeLessThan(45);
  });

  it('drains the reserve to nothing after 45 s of emergency light and then goes dark', () => {
    const empty: FlashlightState = { battery: 0, reserve: 45, on: true, emergency: true };
    const r = run(empty, 50, true, 1);
    expect(r.state.reserve).toBe(0);
    expect(r.state.on).toBe(false);
    expect(r.last.event === 'reserve-empty' || r.last.event === 'none').toBe(true);
  });

  it('recovers the reserve while the flashlight is switched off (no manual charging)', () => {
    const drained: FlashlightState = { battery: 0, reserve: 5, on: false, emergency: false };
    const r = run(drained, 10, false, 1);
    expect(r.state.reserve).toBeGreaterThan(5);
    expect(r.state.reserve).toBeLessThanOrEqual(PLAYER.EMERGENCY_RESERVE_SECONDS);
  });

  it('never recharges past the maximum, however long it is left off', () => {
    const r = run({ battery: 0, reserve: 0, on: false, emergency: false }, 400, false, 1);
    expect(r.state.reserve).toBe(PLAYER.EMERGENCY_RESERVE_SECONDS);
  });

  it('refuses to burn a beam when both the battery and the reserve are gone', () => {
    const dead: FlashlightState = { battery: 0, reserve: 0, on: false, emergency: false };
    const step = stepFlashlight(dead, { requested: true, mode: 2 }, DT);
    expect(step.on).toBe(false);
    expect(step.emergency).toBe(false);
  });

  it('recharges the normal battery without touching the reserve when a battery item is fitted', () => {
    // Fitting a battery is handled by the room; the model must simply obey a
    // restored battery and keep the reserve as it was.
    const restored: FlashlightState = { battery: 100, reserve: 12, on: false, emergency: false };
    const step = stepFlashlight(restored, { requested: true, mode: 1 }, DT);
    expect(step.on).toBe(true);
    expect(step.emergency).toBe(false);
    expect(step.reserve).toBe(12);
  });

  it('gives a short, dim emergency beam (3-4 m, ~20-30 % brightness)', () => {
    const normal = beamProfile(false);
    const emergency = beamProfile(true);
    expect(emergency.range).toBeGreaterThanOrEqual(3);
    expect(emergency.range).toBeLessThanOrEqual(4);
    expect(emergency.brightness / normal.brightness).toBeGreaterThanOrEqual(0.2);
    expect(emergency.brightness / normal.brightness).toBeLessThanOrEqual(0.3);
    expect(emergency.range).toBeLessThan(normal.range);
  });
});
