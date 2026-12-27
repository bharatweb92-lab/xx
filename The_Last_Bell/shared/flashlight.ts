/**
 * V0.5.2 — the flashlight state machine, in one pure function.
 *
 * V0.5.1 conflated four different ideas into one boolean: "the player pressed the
 * switch", "the battery can serve the beam", "the emergency reserve can serve the
 * beam" and "a beam is burning". Because the client cleared `flashlightOn` the
 * moment the battery hit zero, the emergency branch could never be reached — the
 * reserve existed in the code but never lit up in the game.
 *
 * The server calls `stepFlashlight()` once per tick, so the rules are testable
 * without a WebSocket, and the client simply renders whatever comes back.
 */
import { PLAYER } from './constants.js';

export type BeamMode = 0 | 1 | 2; // LOW / NORMAL / BOOST

export interface FlashlightState {
  /** Main battery, 0-100. */
  battery: number;
  /** Emergency reserve, in seconds of dim light. */
  reserve: number;
  /** A beam is burning (normal or emergency). */
  on: boolean;
  /** The burning beam is the emergency one. */
  emergency: boolean;
}

export interface FlashlightInput {
  /** The player's switch position — intent, not capability. */
  requested: boolean;
  /** 0 LOW, 1 NORMAL, 2 BOOST. */
  mode: number;
}

export interface FlashlightResult extends FlashlightState {
  /** Seconds of mission time the beam lasted this tick (for HUD/tests). */
  burned: number;
  /** Why the state ended where it did. */
  event: 'none' | 'battery-died-to-reserve' | 'battery-died' | 'reserve-empty' | 'recharging';
}

export function coerceMode(mode: unknown): BeamMode {
  const n = Math.round(Number(mode ?? 1));
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(2, n)) as BeamMode;
}

export function clampBattery(v: number): number {
  return Math.max(0, Math.min(100, v));
}

export function clampReserve(v: number): number {
  return Math.max(0, Math.min(PLAYER.EMERGENCY_RESERVE_SECONDS, v));
}

/**
 * Advance the flashlight by `dt` seconds.
 *
 * Rules:
 *  - battery > 0 and the switch is on  → normal beam, battery drains at the
 *    selected mode's rate (`FLASHLIGHT_MODE_DRAIN`).
 *  - battery == 0, reserve > 0, switch on → emergency beam, reserve drains.
 *  - switch off → both beams off, reserve recovers slowly (never a manual charge).
 *  - battery == 0 and reserve == 0, switch on → nothing burns.
 */
export function stepFlashlight(
  state: FlashlightState,
  input: FlashlightInput,
  dt: number,
  opts: { drainMul?: number } = {},
): FlashlightResult {
  const battery = clampBattery(state.battery);
  let reserve = clampReserve(state.reserve);
  const mode = coerceMode(input.mode);
  const drainMul = opts.drainMul ?? 1;
  const requested = input.requested === true;

  if (!requested) {
    reserve = clampReserve(reserve + PLAYER.EMERGENCY_RECHARGE * dt);
    return { battery, reserve, on: false, emergency: false, burned: 0, event: 'recharging' };
  }

  // Normal beam.
  if (battery > 0) {
    const modeMul = PLAYER.FLASHLIGHT_MODE_DRAIN[mode] ?? 1;
    const next = clampBattery(battery - PLAYER.FLASHLIGHT_BATTERY_DRAIN * drainMul * modeMul * dt);
    if (next > 0) {
      return { battery: next, reserve, on: true, emergency: false, burned: dt, event: 'none' };
    }
    if (reserve > 0) {
      // Battery just died with reserve left: slide straight into the dim beam.
      return { battery: 0, reserve, on: true, emergency: true, burned: dt, event: 'battery-died-to-reserve' };
    }
    return { battery: 0, reserve, on: false, emergency: false, burned: 0, event: 'battery-died' };
  }

  // Emergency beam.
  if (reserve > 0) {
    const next = clampReserve(reserve - PLAYER.EMERGENCY_DRAIN * dt);
    if (next > 0) {
      return { battery: 0, reserve: next, on: true, emergency: true, burned: dt, event: 'none' };
    }
    return { battery: 0, reserve: 0, on: false, emergency: false, burned: dt, event: 'reserve-empty' };
  }

  return { battery: 0, reserve: 0, on: false, emergency: false, burned: 0, event: 'reserve-empty' };
}

/** Seconds of continuous light a full battery gives in one mode. */
export function batteryLifeSeconds(mode: number, drainMul = 1): number {
  const modeMul = PLAYER.FLASHLIGHT_MODE_DRAIN[coerceMode(mode)] ?? 1;
  return 100 / (PLAYER.FLASHLIGHT_BATTERY_DRAIN * drainMul * modeMul);
}

/** Beam reach/brightness for the renderer, including the emergency beam. */
export function beamProfile(emergency: boolean): { range: number; brightness: number } {
  return emergency
    ? { range: PLAYER.EMERGENCY_RANGE, brightness: PLAYER.EMERGENCY_BRIGHTNESS }
    : { range: 26, brightness: 1 };
}
