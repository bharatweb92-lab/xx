import * as T from 'three';
import {HumanModel} from '../entities/RemotePlayers.js';
import type {GameStateLike} from '../multiplayer/NetClient.js';

/**
 * The lobby's live survivor lineup. The mansion is rendered as a full-screen
 * background, then the WebGL viewport/scissor is limited to the DOM stage so
 * the 3D models sit behind the lobby controls instead of covering them.
 */
export class Lineup {
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(35, 1, .05, 40);
  private models = new Map<string, HumanModel>();
  private backgroundScene = new T.Scene();
  private backgroundCamera = new T.PerspectiveCamera();
  private background: T.Texture;

  constructor() {
    this.scene.background = null;
    this.scene.fog = new T.FogExp2(0x17242b, .045);
    this.scene.add(new T.HemisphereLight(0xe1f3ff, 0xa09886, 2.2));
    const key = new T.DirectionalLight(0xffdeb1, 3.2);
    key.position.set(3, 4, 4);
    this.scene.add(key);
    const edge = new T.PointLight(0x8fe6ff, 12, 9);
    edge.position.set(-2, 2.4, -1.5);
    this.scene.add(edge);
    const glow = new T.PointLight(0xff9a5c, 5, 7);
    glow.position.set(2.5, 1.8, -1.4);
    this.scene.add(glow);

    // A subtle floor grounds the models without hiding the mansion artwork.
    const floor = new T.Mesh(
      new T.PlaneGeometry(30, 30),
      new T.MeshBasicMaterial({color: 0x070b0e, transparent: true, opacity: .24, depthWrite: false}),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -.025;
    this.scene.add(floor);

    this.background = new T.TextureLoader().load('/lobby-mansion.png');
    this.background.colorSpace = T.SRGBColorSpace;
    this.backgroundScene.background = this.background;
    this.backgroundScene.backgroundIntensity = .82;
  }

  clear() {
    for (const m of this.models.values()) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.models.clear();
  }

  draw(renderer: T.WebGLRenderer, state: GameStateLike, time: number) {
    const ids: string[] = [];
    state.players.forEach((p, id) => { if (p.connected !== false) ids.push(id); });
    for (const [id, m] of this.models) {
      if (!ids.includes(id)) {
        this.scene.remove(m.root);
        m.dispose();
        this.models.delete(id);
      }
    }

    const size = renderer.getSize(new T.Vector2());
    const canvasRect = renderer.domElement.getBoundingClientRect();
    const stage = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.lobby-stage');
    const stageRect = stage?.getBoundingClientRect();
    const hasStage = !!stageRect && stageRect.width > 1 && stageRect.height > 1 && canvasRect.width > 1 && canvasRect.height > 1;
    const sx = hasStage ? size.x / canvasRect.width : 1;
    const sy = hasStage ? size.y / canvasRect.height : 1;
    const viewport = hasStage ? {
      x: (stageRect!.left - canvasRect.left) * sx,
      y: (canvasRect.bottom - stageRect!.bottom) * sy,
      width: stageRect!.width * sx,
      height: stageRect!.height * sy,
    } : {x: 0, y: 0, width: size.x, height: size.y};

    this.camera.aspect = viewport.width / Math.max(1, viewport.height);
    const gap = 1.05;
    const distance = Math.max(4.45, (ids.length * gap + .35) / (.61 * this.camera.aspect));
    this.camera.position.set(0, 1.43, distance);
    this.camera.lookAt(0, 1.07, 0);
    this.camera.updateProjectionMatrix();

    ids.forEach((id, i) => {
      const p = state.players.get(id)!;
      let m = this.models.get(id);
      if (!m) {
        m = new HumanModel(p.color || '#688e8d', this.background);
        m.dressForLobby();
        this.models.set(id, m);
        this.scene.add(m.root);
      }
      m.wear(p.kit ?? 0);
      m.setLabel(p.name, p.ready ? 'escaped' : 'ok', false);
      const x = (i - (ids.length - 1) / 2) * gap;
      m.root.position.set(x, 0, -Math.abs(x) * .1);
      m.root.rotation.y = Math.PI - x * .084 + Math.sin(time * .85 + i) * .044;
      m.root.scale.y = 1 + .006 * Math.sin(time * 2 + i);
      m.animate(.03, {moving: false, sprinting: false, crouching: false, downed: false, interacting: false, flashlight: false, speed: 0});
    });

    // Paint the artwork first, then draw only inside the stage. In particular,
    // do not clear the colour buffer for the lineup pass or the artwork vanishes.
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.autoClear = true;
    renderer.render(this.backgroundScene, this.backgroundCamera);
    renderer.setScissorTest(true);
    renderer.setScissor(viewport.x, viewport.y, viewport.width, viewport.height);
    renderer.setViewport(viewport.x, viewport.y, viewport.width, viewport.height);
    renderer.clearDepth();
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x, size.y);
  }
}
