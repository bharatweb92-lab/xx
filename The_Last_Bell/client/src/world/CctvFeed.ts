/**
 * V0.3 — live CCTV feed.
 *
 * The CCTV room shows what the school's cameras actually see: the scene is
 * rendered from the camera's real transform into a 256×144 render target at
 * 6 fps and blitted into a DOM canvas. There is no prerecorded footage and no
 * fake "noise" video — if the power is out the feed simply stops.
 *
 * The extra render pass runs at 6 fps and only while the player is in (or
 * looking at) the CCTV room, so it never becomes a mobile performance problem.
 */
import * as THREE from 'three';

export interface CctvFeedState {
  active: boolean;
  cameraId: string;
  powered: boolean;
  /** Graphics preset gate: LOW skips the extra render pass entirely. */
  allowed?: boolean;
}

const WIDTH = 256;
const HEIGHT = 144;
const FPS = 6;

export class CctvFeed {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera = new THREE.PerspectiveCamera(78, WIDTH / HEIGHT, 0.2, 60);
  private target: THREE.WebGLRenderTarget;
  private pixels: Uint8Array;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private imageData: ImageData;
  private panel: HTMLDivElement;
  private label: HTMLSpanElement;
  private timer = 0;
  private running = false;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, parent: HTMLElement) {
    this.renderer = renderer;
    this.scene = scene;
    this.target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    this.canvas = document.createElement('canvas');
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.canvas.style.cssText = 'width:100%;height:100%;image-rendering:pixelated;display:block';
    this.ctx = this.canvas.getContext('2d')!;
    this.imageData = this.ctx.createImageData(WIDTH, HEIGHT);

    this.panel = document.createElement('div');
    this.panel.id = 'cctv-feed';
    this.panel.style.cssText = [
      'position:fixed',
      'right:18px',
      'top:120px',
      'width:288px',
      'padding:8px 8px 6px',
      'background:rgba(6,10,10,0.86)',
      'border:1px solid rgba(120,200,170,0.35)',
      'border-radius:8px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.6)',
      'font-family:ui-monospace,monospace',
      'font-size:11px',
      'color:#8fe0c0',
      'z-index:40',
      'display:none',
      'pointer-events:none',
    ].join(';');
    this.label = document.createElement('span');
    this.label.textContent = 'CAM — OFFLINE';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;margin-bottom:4px;letter-spacing:1px';
    const rec = document.createElement('span');
    rec.textContent = '● REC';
    rec.style.color = '#ff5555';
    head.appendChild(this.label);
    head.appendChild(rec);
    this.panel.appendChild(head);
    this.panel.appendChild(this.canvas);
    parent.appendChild(this.panel);
  }

  /**
   * Render the feed. `cameras` are the live cameras built from shared data,
   * `state.cameraId` is the one the operator selected in the CCTV room.
   */
  update(dt: number, state: CctvFeedState, cameras: { id: string; pos: THREE.Vector3; yaw: number }[]): void {
    const show = state.active && state.powered && state.allowed !== false;
    this.panel.style.display = show ? 'block' : 'none';
    if (!show) {
      this.running = false;
      return;
    }
    this.running = true;
    const cam = cameras.find((c) => c.id === state.cameraId) ?? cameras[0];
    if (!cam) return;
    this.label.textContent = cam.id.toUpperCase().replace(/_/g, ' ');
    this.timer += dt;
    if (this.timer < 1 / FPS) return;
    this.timer = 0;

    this.camera.position.copy(cam.pos);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(-0.12, cam.yaw, 0);

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.readRenderTargetPixels(this.target, 0, 0, WIDTH, HEIGHT, this.pixels);
    this.renderer.setRenderTarget(prevTarget);

    // Flip vertically (WebGL origin is bottom-left).
    const d = this.imageData.data;
    for (let y = 0; y < HEIGHT; y++) {
      const src = (HEIGHT - 1 - y) * WIDTH * 4;
      const dst = y * WIDTH * 4;
      d.set(this.pixels.subarray(src, src + WIDTH * 4), dst);
    }
    // Light scanlines + green tint so it reads as a security monitor.
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1) * 0.92;
      d[i] = Math.min(255, g * 0.55);
      d[i + 1] = Math.min(255, g);
      d[i + 2] = Math.min(255, g * 0.72);
    }
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  get isRunning(): boolean {
    return this.running;
  }

  dispose(): void {
    this.target.dispose();
    this.panel.remove();
  }
}
