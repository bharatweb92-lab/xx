/**
 * V0.3 — client camera behaviour: stair smoothing (damped eye height + roll)
 * and the multi-floor light/portal bookkeeping that keeps five floors cheap.
 *
 * These tests import the real client classes and run them headless: no WebGL,
 * no DOM — just THREE math and the same code the browser runs.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalPlayer } from '../client/src/player/LocalPlayer.js';
import { PLAYER } from '../shared/constants.js';

function makePlayer(): LocalPlayer {
  const p = new LocalPlayer();
  p.x = 0;
  p.z = 0;
  p.y = 0;
  p.eyeHeight = PLAYER.EYE_HEIGHT;
  return p;
}

function update(p: LocalPlayer, cam: THREE.PerspectiveCamera, frames: number, dt = 1 / 60): void {
  for (let i = 0; i < frames; i++) p.updateCamera(cam, dt);
}

describe('V0.3 stair camera smoothing', () => {
  it('damps the eye instead of snapping when the floor height jumps', () => {
    const p = makePlayer();
    const cam = new THREE.PerspectiveCamera();
    p.y = 0;
    update(p, cam, 2);
    const flat = cam.position.y;

    // Step 1.4 m up a staircase in a single frame (a whole flight).
    (p as unknown as { onStair: boolean }).onStair = true;
    p.y = 1.4;
    update(p, cam, 1);
    expect(cam.position.y).toBeGreaterThan(flat + 0.1); // it moved...
    expect(cam.position.y).toBeLessThan(p.y + p.eyeHeight - 0.1); // ...but not all the way

    // A moment later the eye has caught up with the ramp.
    update(p, cam, 40);
    expect(cam.position.y).toBeCloseTo(p.y + p.eyeHeight, 2);
  });

  it('snaps back to a rigid eye height once the ramp ends', () => {
    const p = makePlayer();
    const cam = new THREE.PerspectiveCamera();
    (p as unknown as { onStair: boolean }).onStair = true;
    p.y = 2.1;
    update(p, cam, 3);
    (p as unknown as { onStair: boolean }).onStair = false;
    p.y = 4.2; // top landing
    update(p, cam, 1);
    expect(cam.position.y).toBeCloseTo(4.2 + p.eyeHeight, 5);
  });

  it('rolls the horizon on a staircase and levels it off the stairs', () => {
    const p = makePlayer();
    const cam = new THREE.PerspectiveCamera();
    p.yaw = 0; // looking down -z, stair runs along z
    (p as unknown as { onStair: boolean }).onStair = true;
    (p as unknown as { stairAxis: 'x' | 'z' | null }).stairAxis = 'z';
    update(p, cam, 60);
    expect(Math.abs(cam.rotation.z)).toBeGreaterThan(0.005);
    expect(Math.abs(cam.rotation.z)).toBeLessThan(0.05);

    (p as unknown as { onStair: boolean }).onStair = false;
    update(p, cam, 90);
    expect(Math.abs(cam.rotation.z)).toBeLessThan(0.002);
  });

  it('keeps the camera level when reduced motion is on', () => {
    const p = makePlayer();
    p.applyAccessibility({ headBob: false, reducedMotion: true });
    const cam = new THREE.PerspectiveCamera();
    (p as unknown as { onStair: boolean }).onStair = true;
    p.y = 1.2;
    update(p, cam, 30);
    expect(cam.rotation.z).toBe(0);
    expect(cam.position.y).toBeCloseTo(1.2 + p.eyeHeight, 5);
  });
});
