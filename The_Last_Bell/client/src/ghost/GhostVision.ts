/**
 * V0.2 — supernatural vision for the human ghost.
 *
 * A deliberately lightweight effect stack (Android-first):
 *  - CSS colour-grade + dark vignette over the canvas (zero GPU cost);
 *  - a single THREE.Points cloud of drifting spectral motes (one draw call);
 *  - sprite markers for teleport anchors, noise pings and trap locations;
 *  - interaction-point highlight pulses (cursed doors, blackout zones).
 * Reduced-motion / reduced-flashing settings are respected.
 */
import * as THREE from 'three';
import { GHOST_PLAYER, GhostForm } from '../../../shared/constants.js';
import { TELEPORT_ANCHORS } from '../../../shared/map.js';

interface Marker {
  sprite: THREE.Sprite;
  ttl: number;
  kind: 'noise' | 'trap' | 'anchor' | 'ping';
}

export class GhostVision {
  private overlay: HTMLDivElement;
  private scene: THREE.Scene;
  private particles: THREE.Points;
  private particleGeo: THREE.BufferGeometry;
  private markers: Marker[] = [];
  private anchorSprites: THREE.Sprite[] = [];
  private active = false;
  private reducedMotion = false;
  private flickerPhase = 0;
  private particleBase: Float32Array;

  constructor(scene: THREE.Scene, reducedMotion: boolean) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;

    // CSS layer: desaturated pale-blue grade + vignette (cheap on every GPU).
    this.overlay = document.createElement('div');
    this.overlay.id = 'ghost-vision';
    this.overlay.className = 'ghost-vision';
    this.overlay.style.display = 'none';
    document.getElementById('ui-root')!.appendChild(this.overlay);

    // Drifting supernatural particles around the camera (single draw call).
    const COUNT = 90;
    this.particleGeo = new THREE.BufferGeometry();
    this.particleBase = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      this.particleBase[i * 3] = (Math.random() - 0.5) * 14;
      this.particleBase[i * 3 + 1] = Math.random() * 3.2;
      this.particleBase[i * 3 + 2] = (Math.random() - 0.5) * 14;
    }
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particleBase.slice(), 3));
    const mat = new THREE.PointsMaterial({
      color: 0x9fc8e8,
      size: 0.05,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.particles = new THREE.Points(this.particleGeo, mat);
    this.particles.visible = false;
    this.particles.frustumCulled = false;
    scene.add(this.particles);
  }

  setActive(v: boolean): void {
    this.active = v;
    this.overlay.style.display = v ? 'block' : 'none';
    this.particles.visible = v;
    if (!v) {
      this.clearMarkers();
      this.showAnchors(false);
    }
  }

  get isActive(): boolean {
    return this.active;
  }

  setForm(form: GhostForm, manifestProgress: number): void {
    // Spirit form: strongest grade. Manifested: the world bleeds back in.
    const strength = form === GhostForm.SPIRIT ? 1 : form === GhostForm.HUNTING ? 0.55 : 1 - manifestProgress * 0.55;
    this.overlay.style.opacity = String(0.35 + strength * 0.65);
    this.overlay.classList.toggle('hunting', form === GhostForm.HUNTING);
  }

  /** Teleport-anchor wisps (shown while the teleport ability is targeting). */
  showAnchors(show: boolean): void {
    if (show && this.anchorSprites.length === 0) {
      for (const anchor of TELEPORT_ANCHORS) {
        const sprite = this.makeSprite('🌀', '#8fb8d8');
        sprite.position.set(anchor.x, 1.4, anchor.z);
        sprite.scale.set(1.4, 1.4, 1);
        sprite.visible = true;
        (sprite.material as THREE.SpriteMaterial).opacity = 0.85;
        sprite.userData.anchorId = anchor.id;
        this.scene.add(sprite);
        this.anchorSprites.push(sprite);
      }
    }
    for (const s of this.anchorSprites) s.visible = show;
  }

  /** Anchor the ghost is aiming at — brighter pulse. */
  highlightAnchor(anchorId: string | null): void {
    for (const s of this.anchorSprites) {
      const mat = s.material as THREE.SpriteMaterial;
      mat.opacity = s.userData.anchorId === anchorId ? 1 : 0.5;
      const scale = s.userData.anchorId === anchorId ? 1.9 : 1.3;
      s.scale.set(scale, scale, 1);
    }
  }

  /** Noise / trap marker with a lifetime. */
  addMarker(x: number, z: number, kind: 'noise' | 'trap' | 'ping'): void {
    const glyph = kind === 'trap' ? '🕸' : kind === 'ping' ? '❗' : '👣';
    const color = kind === 'trap' ? '#b48fd8' : '#d8c48f';
    const sprite = this.makeSprite(glyph, color);
    sprite.position.set(x, 1.1, z);
    sprite.scale.set(1, 1, 1);
    this.scene.add(sprite);
    const ttl = kind === 'noise' ? GHOST_PLAYER.NOISE_PING_DURATION : kind === 'ping' ? 4 : 90;
    this.markers.push({ sprite, ttl, kind });
  }

  private makeSprite(glyph: string, color: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '44px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.fillText(glyph, 32, 36);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    return new THREE.Sprite(mat);
  }

  clearMarkers(): void {
    for (const m of this.markers) {
      this.scene.remove(m.sprite);
      (m.sprite.material as THREE.SpriteMaterial).map?.dispose();
      (m.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.markers = [];
  }

  update(dt: number, time: number, camPos: THREE.Vector3): void {
    if (!this.active) return;
    // Particles drift around the camera.
    if (!this.reducedMotion) {
      const pos = this.particleGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const n = arr.length / 3;
      for (let i = 0; i < n; i++) {
        const bx = this.particleBase[i * 3];
        const by = this.particleBase[i * 3 + 1];
        const bz = this.particleBase[i * 3 + 2];
        arr[i * 3] = camPos.x + bx + Math.sin(time * 0.3 + i) * 0.4;
        arr[i * 3 + 1] = by + Math.sin(time * 0.5 + i * 1.7) * 0.25 + 0.2;
        arr[i * 3 + 2] = camPos.z + bz + Math.cos(time * 0.27 + i) * 0.4;
      }
      pos.needsUpdate = true;
    } else {
      this.particles.position.set(camPos.x, 0, camPos.z);
    }
    // Marker lifetime + gentle bob.
    const keep: Marker[] = [];
    for (const m of this.markers) {
      m.ttl -= dt;
      if (m.ttl <= 0) {
        this.scene.remove(m.sprite);
        (m.sprite.material as THREE.SpriteMaterial).map?.dispose();
        (m.sprite.material as THREE.SpriteMaterial).dispose();
        continue;
      }
      (m.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, m.ttl) * (0.75 + Math.sin(time * 3) * 0.25);
      m.sprite.position.y = 1.1 + Math.sin(time * 2 + m.sprite.position.x) * 0.08;
      keep.push(m);
    }
    this.markers = keep;
    // Occasional subtle vignette breathing (skipped with reduced flashing).
    if (!this.reducedMotion) {
      this.flickerPhase += dt;
      const breath = 0.92 + Math.sin(this.flickerPhase * 1.1) * 0.08;
      this.overlay.style.setProperty('--gv-breath', String(breath));
    }
  }

  dispose(): void {
    this.setActive(false);
    for (const s of this.anchorSprites) {
      this.scene.remove(s);
      (s.material as THREE.SpriteMaterial).map?.dispose();
      (s.material as THREE.SpriteMaterial).dispose();
    }
    this.anchorSprites = [];
    this.scene.remove(this.particles);
    this.particleGeo.dispose();
    (this.particles.material as THREE.Material).dispose();
    this.overlay.remove();
  }
}
