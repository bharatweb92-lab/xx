/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * Ghost visual effects: shared materials/geometries, pooled particles and the
 * per-ghost aura. Everything is allocated once and gated by quality presets so
 * a 2 GB Android phone never pays for a desktop's particle count.
 *
 * No effect here is authoritative: nothing in this file can move, hide, injure
 * or reveal a player. It is decoration on top of server state.
 */
import * as THREE from 'three';
import type { GhostId } from '../../../shared/ghosts/GhostTypes.js';
import { disposeObject } from '../rendering/Renderer.js';

export type FxQuality = 'low' | 'medium' | 'high';

export interface GhostFxConfig {
  /** Aura colour of the figure. */
  color: number;
  /** Emissive colour of the eyes. */
  eye: number;
  /** Particle budget (already quality-scaled by the caller). */
  particles: number;
  /** Whether this ghost leaves a trail smear. */
  trail: boolean;
}

const FX: Record<GhostId, GhostFxConfig> = {
  headmaster: { color: 0x2b2f38, eye: 0xff6a3d, particles: 18, trail: false },
  hollow: { color: 0x14161c, eye: 0x9ff5d8, particles: 34, trail: true },
  echo: { color: 0x22262f, eye: 0x8fd4ff, particles: 26, trail: true },
  observer: { color: 0x1a1d24, eye: 0xffe9a8, particles: 14, trail: false },
  imitator: { color: 0x24222a, eye: 0xd8c8ff, particles: 12, trail: false },
};

export function ghostFxConfig(ghost: GhostId): GhostFxConfig {
  return FX[ghost] ?? FX.headmaster;
}

/**
 * Shared material cache. Two ghosts of different types never share a material
 * (they must look different) but repeated instances of the SAME type in the
 * renderer's lifetime reuse one — the practical win, since a match has one
 * ghost and a lobby preview builds at most a handful.
 */
export class FxMaterials {
  private cache = new Map<string, THREE.Material>();
  private geos = new Map<string, THREE.BufferGeometry>();

  material(key: string, make: () => THREE.Material): THREE.Material {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const m = make();
    this.cache.set(key, m);
    return m;
  }

  geometry(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    const hit = this.geos.get(key);
    if (hit) return hit;
    const g = make();
    this.geos.set(key, g);
    return g;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    for (const g of this.geos.values()) g.dispose();
    this.cache.clear();
    this.geos.clear();
  }
}

interface Mote {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * A small, pooled mote field that follows the ghost: ash for the Hollow,
 * signal specks for the Echo, dust for the rest. Never more than `budget`.
 */
export class GhostAura {
  group = new THREE.Group();
  private motes: Mote[] = [];
  private budget: number;
  private color: THREE.Color;

  constructor(parent: THREE.Object3D, tex: THREE.Texture, cfg: GhostFxConfig, budget: number) {
    this.budget = Math.max(0, Math.min(48, Math.round(budget)));
    this.color = new THREE.Color(cfg.eye);
    for (let i = 0; i < this.budget; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: cfg.eye,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const s = new THREE.Sprite(mat);
      s.scale.setScalar(0.1 + Math.random() * 0.12);
      s.visible = false;
      this.group.add(s);
      this.motes.push({
        sprite: s,
        life: Math.random() * 2,
        maxLife: 1.4 + Math.random() * 1.6,
        vx: (Math.random() - 0.5) * 0.3,
        vy: 0.05 + Math.random() * 0.25,
        vz: (Math.random() - 0.5) * 0.3,
      });
    }
    parent.add(this.group);
  }

  update(dt: number, intensity: number): void {
    const k = Math.max(0, Math.min(1, intensity));
    for (const m of this.motes) {
      m.life -= dt;
      if (m.life <= 0) {
        m.life = m.maxLife;
        m.sprite.position.set((Math.random() - 0.5) * 0.9, 0.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.9);
      }
      m.sprite.position.x += m.vx * dt;
      m.sprite.position.y += m.vy * dt;
      m.sprite.position.z += m.vz * dt;
      const t = m.life / m.maxLife;
      const mat = m.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.sin(Math.PI * t) * 0.5 * k;
      m.sprite.visible = k > 0.02;
    }
    this.color.setScalar(1); // keep the cached colour object warm; no realloc
  }

  setBudget(budget: number): void {
    this.budget = Math.round(budget);
    this.motes.forEach((m, i) => {
      m.sprite.visible = i < this.budget;
    });
  }

  dispose(): void {
    for (const m of this.motes) {
      (m.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.motes = [];
    this.group.parent?.remove(this.group);
    disposeObject(this.group);
  }
}

/** Per-type trail smear left behind a moving ghost (Hollow/Echo only). */
export class GhostTrail {
  group = new THREE.Group();
  private marks: { sprite: THREE.Sprite; life: number }[] = [];
  private timer = 0;
  private budget: number;

  constructor(parent: THREE.Object3D, tex: THREE.Texture, color: number, budget: number) {
    this.budget = Math.max(0, Math.min(12, Math.round(budget)));
    for (let i = 0; i < this.budget; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const s = new THREE.Sprite(mat);
      s.scale.setScalar(0.9);
      s.visible = false;
      this.group.add(s);
      this.marks.push({ sprite: s, life: 0 });
    }
    parent.add(this.group);
  }

  update(dt: number, active: boolean, x: number, y: number, z: number): void {
    this.timer -= dt;
    if (active && this.timer <= 0 && this.budget > 0) {
      this.timer = 0.22;
      const slot = this.marks.reduce((a, b) => (a.life <= b.life ? a : b));
      slot.life = 1.6;
      slot.sprite.position.set(x, y + 0.9, z);
    }
    for (const m of this.marks) {
      if (m.life <= 0) {
        m.sprite.visible = false;
        continue;
      }
      m.life -= dt;
      const t = Math.max(0, m.life / 1.6);
      (m.sprite.material as THREE.SpriteMaterial).opacity = t * 0.16;
      m.sprite.visible = t > 0.02;
    }
  }

  dispose(): void {
    for (const m of this.marks) (m.sprite.material as THREE.SpriteMaterial).dispose();
    this.marks = [];
    this.group.parent?.remove(this.group);
    disposeObject(this.group);
  }
}

/** Quality → particle budget. Low-end phones get a whisper, not a cloud. */
export function particleBudget(quality: FxQuality, base: number): number {
  if (quality === 'low') return Math.round(base * 0.4);
  if (quality === 'medium') return Math.round(base * 0.7);
  return base;
}
