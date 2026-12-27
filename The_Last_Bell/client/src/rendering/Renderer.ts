import {effectivePixelRatio} from '../../../shared/resolution.js';
/**
 * Three.js renderer wrapper: quality presets, dynamic resolution scaling,
 * resize handling and GPU resource disposal.
 */
import * as THREE from 'three';
import type { GameSettings, GraphicsSettings } from '../../../shared/configuration.js';

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private settings: GameSettings;
  /** Current dynamic resolution multiplier (adapted from frame times). */
  private touch=typeof matchMedia==='function' && (matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0);
  private dynScale = 1;
  private frameAcc = 0;
  private frameCount = 0;
  private stableWindows=0;
  private shadowEnabled = false;
  /** Effective FPS limit (0 = uncapped). */
  fpsLimit = 0;

  constructor(canvas: HTMLCanvasElement, settings: GameSettings) {
    this.canvas = canvas;
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.graphics.antialias && settings.graphics.preset!=='low',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = Math.max(0.55, (.29+.9*settings.accessibility.brightness) * (settings.accessibility.exposure ?? 1));
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = true;
    this.applySettings(settings);
  }

  applySettings(settings: GameSettings): void {
    this.settings = settings;
    const g = settings.graphics;
    this.fpsLimit = g.fpsLimit;
    this.shadowEnabled = g.shadows;
    this.renderer.shadowMap.enabled = g.shadows;
    this.renderer.toneMappingExposure = Math.max(0.55, (.29+.9*settings.accessibility.brightness) * (settings.accessibility.exposure ?? 1));
    this.dynScale = 1;
    this.frameCount=this.frameAcc=this.stableWindows=0;
    this.resize();
  }

  get graphics(): GraphicsSettings {
    return this.settings.graphics;
  }

  /** Call once per frame with the frame duration in ms. */
  trackFrame(dtMs: number): void {
    // Dynamic resolution scaling: shrink when frames are slow, recover when fast.
    // Severe frames used to be discarded at >=100 ms, so a phone that was already
    // struggling could never reduce its resolution. Cap only the sample window,
    // not the signal that tells us the renderer is under pressure.
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    this.frameAcc += Math.min(dtMs, 250);
    this.frameCount++;
    if (this.frameAcc >= 1200) {
      const avg = this.frameAcc / this.frameCount;
      const budget = this.fpsLimit > 0 ? 1000 / this.fpsLimit : 22;
      let next = this.dynScale;
      if (avg > budget * 1.18) {this.stableWindows=0;next = Math.max(0.6, this.dynScale - 0.08);}
      else if (avg < budget * 1.035 && this.dynScale < 1 && ++this.stableWindows>=3){next = Math.min(1, this.dynScale + 0.04);this.stableWindows=0;}
      if (next !== this.dynScale) {
        this.dynScale = next;
        this.resize();
      }
      this.frameAcc = 0;
      this.frameCount = 0;
    }
  }

  resize(): void {
    const g = this.settings.graphics;
    const dpr = Math.min(window.devicePixelRatio || 1, g.dprCap);
    
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    // Bound fill cost on high-resolution phones even at the first frame.
    const pixels=g.preset==='low'?520000:this.touch&&g.preset==='medium'?800000:Infinity;
    this.renderer.setPixelRatio(effectivePixelRatio(dpr,g.resolutionScale,pixels,w,h,this.dynScale));
    this.renderer.setSize(w, h, false);
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }

  get triangles(): number {
    return this.renderer.info.render.triangles;
  }

  get shadowsOn(): boolean {
    return this.shadowEnabled;
  }

  dispose(): void {
    this.renderer.dispose();
  }
}

/** Recursively dispose geometries/materials/textures of an object tree. */
export function disposeObject(root: THREE.Object3D): void {
  root.userData.retired=true;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if(obj instanceof THREE.InstancedMesh)obj.dispose();
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (mat) {
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        m.dispose();
      }
    }
  });
}
