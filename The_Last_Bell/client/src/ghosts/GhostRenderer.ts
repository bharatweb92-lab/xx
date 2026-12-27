/**
 * V0.4 — THE INTELLIGENCE OF FEAR
 * GhostRenderer — one renderer, five genuinely different figures.
 *
 * The five ghosts are built procedurally from primitives (no external assets,
 * no paid models) but they are NOT recolours of each other: silhouettes, part
 * counts, heights, proportions, eye shapes, limb rigs and effects all differ.
 *
 *   HEADMASTER  tall, rigid, long coat, wide shoulders, hooked cane arm
 *   HOLLOW      gaunt, folding, ribbon limbs, hollow chest cavity
 *   ECHO       thin, glitched, split into offset shards with a broken jaw
 *   OBSERVER    floating torso, no legs, a ring of small eyes, hanging arms
 *   IMITATOR    deliberately human: proportions of a student, wrong joints
 *
 * The renderer is a *view*: it reads server state (x/z/yaw/state/visible) and
 * never decides perception. Ghosts out of perception are simply not drawn.
 */
import { HeadmasterView } from './HeadmasterView.js';
import * as THREE from 'three';
import { GhostState } from '../../../shared/constants.js';
import { isGhostId, type GhostId } from '../../../shared/ghosts/GhostTypes.js';
import type { GhostHumanLike, GhostLike } from '../multiplayer/NetClient.js';
import { disposeObject } from '../rendering/Renderer.js';
import { auraStrength, ghostAnim } from './GhostAnimations.js';
import { FxMaterials, GhostAura, GhostTrail, ghostFxConfig, particleBudget, type FxQuality } from './GhostEffects.js';

interface Figure {
  root: THREE.Group;
  /** Parts animated by the profile. */
  body: THREE.Object3D;
  head: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  extra: THREE.Object3D[];
  eyeMat: THREE.MeshStandardMaterial;
  bodyMat: THREE.MeshStandardMaterial;
}

const GHOST_HEIGHT: Record<GhostId, number> = {
  headmaster: 2.05,
  hollow: 1.95,
  echo: 1.75,
  observer: 1.6,
  imitator: 1.8,
};

export class GhostRenderer {
  root = new THREE.Group();
  private scene: THREE.Scene;
  private headmaster = new HeadmasterView(this.root);
  private mats = new FxMaterials();
  private figures = new Map<GhostId, Figure>();
  private active: GhostId = 'headmaster';
  private aura: GhostAura | null = null;
  private trail: GhostTrail | null = null;
  private glow: THREE.PointLight;
  private quality: FxQuality = 'medium';
  private opacity = 0;
  private faceYaw = 0;
  private stride=0;
  stepped=false;
  private lastX = Infinity;
  private lastZ = Infinity;
  private eyeWorld: THREE.Vector3[] = [];
  private uniformTex: THREE.Texture;
  private spotTex: THREE.Texture;

  constructor(scene: THREE.Scene, uniformTex: THREE.Texture, spotTex: THREE.Texture, quality: FxQuality = 'medium') {
    this.scene = scene;
    this.uniformTex = uniformTex;
    this.spotTex = spotTex;
    this.quality = quality;
    this.glow = new THREE.PointLight(0xffd9b0, 0, 7, 2);
    this.root.add(this.glow);
    this.scene.add(this.root);
    this.setGhost('headmaster');
  }

  /** Swap the visible figure. Safe to call every frame — it early-outs. */
  setGhost(ghost: string | undefined): void {
    const id: GhostId = isGhostId(ghost) ? ghost : 'headmaster';
    if (id === this.active && this.figures.has(id)) return;
    this.active = id;
    this.headmaster.variant(id);
    for (const [key, f] of this.figures) f.root.visible = key === id;
    const fig = this.figures.get(id) ?? this.build(id);
    fig.root.visible = true;
    this.aura?.dispose();
    this.trail?.dispose();
    const cfg = ghostFxConfig(id);
    this.aura = new GhostAura(this.root, this.spotTex, cfg, particleBudget(this.quality, cfg.particles));
    this.trail = cfg.trail ? new GhostTrail(this.root, this.spotTex, cfg.color, particleBudget(this.quality, 10)) : null;
    this.glow.color.setHex(cfg.eye);
  }

  setQuality(q: FxQuality): void {
    if (q === this.quality) return;
    this.quality = q;
    const cfg = ghostFxConfig(this.active);
    this.aura?.setBudget(particleBudget(q, cfg.particles));
  }

  ghostType(): GhostId {
    return this.active;
  }

  // ------------------------------------------------------------------
  // Construction — five different bodies
  // ------------------------------------------------------------------

  private build(id: GhostId): Figure {
    const cfg = ghostFxConfig(id);
    const root = new THREE.Group();
    root.name = `ghost_${id}`;

    const bodyMat = this.mats.material(`body_${id}`, () => {
      const m = new THREE.MeshStandardMaterial({
        color: cfg.color,
        map: id === 'headmaster' ? this.uniformTex : null,
        roughness: 0.85,
        metalness: 0.05,
        transparent: true,
        opacity: 1,
        emissive: new THREE.Color(cfg.color).multiplyScalar(0.12),
      });
      return m;
    }) as THREE.MeshStandardMaterial;

    const eyeMat = this.mats.material(`eye_${id}`, () => {
      return new THREE.MeshStandardMaterial({
        color: cfg.eye,
        emissive: new THREE.Color(cfg.eye),
        emissiveIntensity: 1.6,
        roughness: 0.3,
        transparent: true,
        opacity: 1,
      });
    }) as THREE.MeshStandardMaterial;

    const body = new THREE.Group();
    const head = new THREE.Group();
    const armL = new THREE.Group();
    const armR = new THREE.Group();
    const extra: THREE.Object3D[] = [];

    const box = (key: string, w: number, h: number, d: number) =>
      this.mats.geometry(key, () => new THREE.BoxGeometry(w, h, d));

    switch (id) {
      case 'headmaster': {
        // Tall, formal, buttoned coat with a high collar and a cane arm.
        const coat = new THREE.Mesh(box('hm_coat', 0.62, 1.15, 0.4), bodyMat);
        coat.position.y = 0.72;
        const skirt = new THREE.Mesh(box('hm_skirt', 0.7, 0.55, 0.45), bodyMat);
        skirt.position.y = 0.16;
        const collar = new THREE.Mesh(box('hm_collar', 0.5, 0.14, 0.34), bodyMat);
        collar.position.y = 1.36;
        const shoulders = new THREE.Mesh(box('hm_sh', 0.82, 0.12, 0.34), bodyMat);
        shoulders.position.y = 1.3;
        const skull = new THREE.Mesh(box('hm_head', 0.28, 0.34, 0.28), bodyMat);
        skull.position.y = 0.02;
        head.add(skull);
        head.position.y = 1.58;
        const eyeGeo = box('hm_eye', 0.06, 0.035, 0.02);
        const eL = new THREE.Mesh(eyeGeo, eyeMat);
        eL.position.set(-0.08, 0.06, -0.15);
        const eR = new THREE.Mesh(eyeGeo, eyeMat);
        eR.position.set(0.08, 0.06, -0.15);
        head.add(eL, eR);
        const armGeo = box('hm_arm', 0.14, 0.62, 0.16);
        const aL = new THREE.Mesh(armGeo, bodyMat);
        aL.position.y = -0.3;
        armL.add(aL);
        armL.position.set(-0.42, 1.28, 0);
        const aR = new THREE.Mesh(armGeo, bodyMat);
        aR.position.y = -0.3;
        armR.add(aR);
        armR.position.set(0.42, 1.28, 0);
        const cane = new THREE.Mesh(box('hm_cane', 0.05, 1.05, 0.05), bodyMat);
        cane.position.set(0.06, -0.85, -0.05);
        armR.add(cane);
        body.add(coat, skirt, collar, shoulders);
        break;
      }
      case 'hollow': {
        // Gaunt: a spine, a hollow chest cavity, ribbon limbs and long fingers.
        const spine = new THREE.Mesh(box('ho_spine', 0.1, 1.25, 0.1), bodyMat);
        spine.position.y = 0.78;
        const ribGeo = box('ho_rib', 0.44, 0.05, 0.24);
        for (let i = 0; i < 5; i++) {
          const rib = new THREE.Mesh(ribGeo, bodyMat);
          rib.position.set(0, 1.06 - i * 0.16, 0);
          rib.rotation.z = (i % 2 ? 1 : -1) * 0.05;
          body.add(rib);
        }
        const drape = new THREE.Mesh(box('ho_drape', 0.5, 1.15, 0.36), bodyMat);
        drape.position.y = 0.42;
        body.add(spine, drape);
        const skull = new THREE.Mesh(this.mats.geometry('ho_head', () => new THREE.SphereGeometry(0.16, 10, 8)), bodyMat);
        skull.scale.set(0.85, 1.15, 0.9);
        head.add(skull);
        head.position.y = 1.52;
        const socketGeo = this.mats.geometry('ho_eye', () => new THREE.SphereGeometry(0.045, 8, 6));
        const sL = new THREE.Mesh(socketGeo, eyeMat);
        sL.position.set(-0.07, 0.03, -0.13);
        const sR = new THREE.Mesh(socketGeo, eyeMat);
        sR.position.set(0.07, 0.03, -0.13);
        head.add(sL, sR);
        const ribbon = (x: number, len: number) => {
          const seg = new THREE.Group();
          for (let i = 0; i < 4; i++) {
            const piece = new THREE.Mesh(box('ho_seg', 0.055, len / 4, 0.055), bodyMat);
            piece.position.y = -(i * len) / 4;
            piece.rotation.x = 0.06 * i;
            seg.add(piece);
          }
          seg.position.set(x, 1.28, 0);
          return seg;
        };
        armL.add(ribbon(0, 0.7 - 1.28));
        armL.position.set(-0.26, 0, 0);
        armR.add(ribbon(0, 0.7 - 1.28));
        armR.position.set(0.26, 0, 0);
        break;
      }
      case 'echo': {
        // Thin and glitched: three offset shards of the same body.
        const shard = (key: string, off: number, scale: number) => {
          const m = new THREE.Mesh(box(key, 0.3 * scale, 1.2 * scale, 0.2 * scale), bodyMat);
          m.position.set(off, 0.7, off * 0.5);
          return m;
        };
        body.add(shard('ec_a', 0, 1), shard('ec_b', 0.06, 0.92), shard('ec_c', -0.05, 0.85));
        const skull = new THREE.Mesh(box('ec_head', 0.22, 0.3, 0.22), bodyMat);
        head.add(skull);
        head.position.y = 1.44;
        // Broken jaw hangs a little loose.
        const jaw = new THREE.Mesh(box('ec_jaw', 0.18, 0.06, 0.16), bodyMat);
        jaw.position.set(0, -0.2, -0.02);
        jaw.rotation.x = 0.3;
        head.add(jaw);
        extra.push(jaw);
        const eyeGeo = box('ec_eye', 0.05, 0.28, 0.02);
        for (const sx of [-0.06, 0.06]) {
          const e = new THREE.Mesh(eyeGeo, eyeMat);
          e.position.set(sx, 0.05, -0.12);
          head.add(e);
        }
        const thinArm = box('ec_arm', 0.06, 0.72, 0.06);
        const aL = new THREE.Mesh(thinArm, bodyMat);
        aL.position.y = -0.32;
        armL.add(aL);
        armL.position.set(-0.22, 1.24, 0);
        const aR = new THREE.Mesh(thinArm, bodyMat);
        aR.position.y = -0.32;
        armR.add(aR);
        armR.position.set(0.22, 1.24, 0);
        break;
      }
      case 'observer': {
        // No legs: a hanging torso, a skirt of threads, and a ring of eyes.
        const torso = new THREE.Mesh(box('ob_torso', 0.54, 0.85, 0.34), bodyMat);
        torso.position.y = 1.05;
        const skirt = new THREE.Mesh(box('ob_skirt', 0.62, 0.5, 0.4), bodyMat);
        skirt.position.y = 0.5;
        const threadGeo = box('ob_thread', 0.03, 0.5, 0.03);
        for (let i = 0; i < 6; i++) {
          const t = new THREE.Mesh(threadGeo, bodyMat);
          const a = (i / 6) * Math.PI * 2;
          t.position.set(Math.cos(a) * 0.22, 0.18, Math.sin(a) * 0.16);
          body.add(t);
        }
        body.add(torso, skirt);
        const headMesh = new THREE.Mesh(this.mats.geometry('ob_head', () => new THREE.SphereGeometry(0.18, 12, 10)), bodyMat);
        head.add(headMesh);
        head.position.y = 1.62;
        const ringMat = eyeMat;
        const eyeGeo = this.mats.geometry('ob_eye', () => new THREE.SphereGeometry(0.028, 6, 5));
        for (let ring = 0; ring < 2; ring++) {
          const count = ring === 0 ? 6 : 4;
          const radius = ring === 0 ? 0.15 : 0.09;
          for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + ring * 0.4;
            const e = new THREE.Mesh(eyeGeo, ringMat);
            e.position.set(Math.cos(a) * radius, 0.02 + ring * 0.1, Math.sin(a) * radius - 0.05);
            head.add(e);
            extra.push(e);
          }
        }
        const armGeo = box('ob_arm', 0.08, 0.8, 0.08);
        for (const [grp, sx] of [
          [armL, -0.32],
          [armR, 0.32],
        ] as [THREE.Group, number][]) {
          const a = new THREE.Mesh(armGeo, bodyMat);
          a.position.y = -0.42;
          grp.add(a);
          grp.position.set(sx, 1.42, 0);
        }
        break;
      }
      case 'imitator':
      default: {
        // Looks like a student: torso, belt, straight trousers, human head.
        const torso = new THREE.Mesh(box('im_torso', 0.44, 0.62, 0.24), bodyMat);
        torso.position.y = 1.12;
        const belt = new THREE.Mesh(box('im_belt', 0.46, 0.07, 0.26), bodyMat);
        belt.position.y = 0.8;
        const legGeo = box('im_leg', 0.16, 0.76, 0.18);
        for (const sx of [-0.12, 0.12]) {
          const leg = new THREE.Mesh(legGeo, bodyMat);
          leg.position.set(sx, 0.38, 0);
          body.add(leg);
        }
        body.add(torso, belt);
        const skull = new THREE.Mesh(this.mats.geometry('im_head', () => new THREE.SphereGeometry(0.13, 12, 10)), bodyMat);
        skull.scale.set(0.95, 1.1, 1);
        head.add(skull);
        head.position.y = 1.58;
        const eyeGeo = box('im_eye', 0.045, 0.03, 0.02);
        for (const sx of [-0.05, 0.05]) {
          const e = new THREE.Mesh(eyeGeo, eyeMat);
          e.position.set(sx, 0.02, -0.11);
          head.add(e);
        }
        const armGeo = box('im_arm', 0.11, 0.58, 0.13);
        for (const [grp, sx] of [
          [armL, -0.27],
          [armR, 0.27],
        ] as [THREE.Group, number][]) {
          const a = new THREE.Mesh(armGeo, bodyMat);
          a.position.y = -0.28;
          grp.add(a);
          grp.position.set(sx, 1.4, 0);
        }
        break;
      }
    }

    body.add(head, armL, armR);
    root.add(body);
    const scale = GHOST_HEIGHT[id] / 1.7;
    body.scale.setScalar(scale);
    root.visible = false;
    this.root.add(root);

    const fig: Figure = { root, body, head, armL, armR, extra, eyeMat, bodyMat };
    this.figures.set(id, fig);
    return fig;
  }

  // ------------------------------------------------------------------
  // Per-frame
  // ------------------------------------------------------------------

  /** AI or human ghost driven by server state. */
  update(dt: number, time: number, ghost: GhostLike, playerPos: THREE.Vector3, spectating: boolean,matchTime=time): void {
    this.setGhost((ghost as unknown as { ghostType?: string }).ghostType);
    const fig = this.figures.get(this.active);
    if (!fig) return;

    const dx = ghost.x - playerPos.x;
    const dz = ghost.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    const hunting =
      ghost.state === GhostState.CHASE ||
      ghost.state === GhostState.ATTACK ||
      ghost.state === GhostState.HUNT ||
      ghost.state === GhostState.HUNT_WARNING;
    const speed = typeof ghost.speed === 'number' ? ghost.speed : 0;
    const speed01 = Math.min(1, Math.abs(speed) / 4.5);

    // Perceivable only when the server says so, when hunting nearby, or as a
    // close-range shimmer. Spectators never get hidden information.
    const fullyVisible = ghost.visible || (hunting && dist < 22);
    const shimmerOnly = !fullyVisible && !spectating && dist < 7;

    const drift=hunting?.018:.052;
    const smooth=this.opacity<.05||Math.hypot(ghost.x-this.lastX,ghost.z-this.lastZ)>2.5?1:1-Math.exp(-dt*(dist<4?38:21));
    this.root.position.x+=(ghost.x-this.root.position.x)*smooth;
    this.root.position.z+=(ghost.z-this.root.position.z)*smooth;
    this.root.position.y=(ghost.y??0)+drift*(1+Math.sin(time*2.1+Math.sin(time*.91)));
    this.root.rotation.z=(hunting?.018:.053)*Math.sin(time*1.58+Math.sin(time*.73));
    // Smooth wrapped yaw between server updates, snapping on teleport.
    const yaw=ghost.yaw+Math.PI;
    const delta=yaw-this.faceYaw;
    if(this.opacity<.05 || Math.hypot(ghost.x-this.lastX,ghost.z-this.lastZ)>2.5) this.faceYaw=yaw;
    else this.faceYaw+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-dt*(hunting?22:10)));
    this.root.rotation.y=this.faceYaw;
    // Phase comes from actual displacement. Network corrections never play a footfall.
    const moved=Math.hypot(ghost.x-this.lastX,ghost.z-this.lastZ);
    const previous=this.stride;
    if(moved<1.6&&fullyVisible)this.stride+=moved/(hunting?1.23:.96);
    this.stepped=Math.floor(previous)!==Math.floor(this.stride);
    this.lastX=ghost.x; this.lastZ=ghost.z;

    this.opacity += ((fullyVisible ? 1 : 0) - this.opacity) * Math.min(1, dt * 5);
    const op = Math.max(0, Math.min(1, this.opacity));

    const sample = ghostAnim(this.active, { time, speed01, hidden: 1 - op, hunting });
    const pose=(end:number|undefined,duration:number)=>Math.sin(Math.PI*Math.min(1,Math.max(0,((end??0)-matchTime)/duration)));
    const bend=hunting?0:pose(ghost.bendUntil,.85),reach=pose(ghost.reachUntil,.47);
    const listening=ghost.state===GhostState.LISTEN;
    const swing=Math.sin(Math.PI*this.stride);
    sample.armSwing=swing*.29*speed01-.62*reach-.55*bend;
    sample.bob=Math.abs(swing)*.052;
    sample.lean-=.62*bend+.23*reach;
    sample.headTilt+=listening?.44:ghost.state===GhostState.SEARCH?.17*Math.sin(time*2.3):0;
    sample.sway+=.03*swing*speed01;
    const fade = fullyVisible ? (hunting ? 1 : 0.72 + sample.stability * 0.28) : 0;
    const alpha = Math.min(1, op * fade);
    fig.bodyMat.opacity = alpha;
    fig.eyeMat.opacity = Math.max(0, alpha);
    (fig.eyeMat as THREE.MeshStandardMaterial).emissiveIntensity = 0.9 + sample.pulse * 1.2;
    const usingModel = this.headmaster.update(true, alpha, dt, speed01, sample, ghost.state === GhostState.ATTACK, ghost.state===GhostState.HUNT_WARNING,Math.max(1.92,GHOST_HEIGHT[this.active]));
    fig.root.visible = !usingModel && (alpha > 0.02 || shimmerOnly);

    // Pose
    fig.body.position.y = sample.bob * (1 + speed01);
    fig.body.rotation.z = sample.sway;
    fig.body.rotation.x = sample.lean;
    fig.body.scale.setScalar((GHOST_HEIGHT[this.active] / 1.7) * sample.pulse);
    fig.head.rotation.z = sample.headTilt;
    fig.head.rotation.x = -sample.lean * 0.4;
    fig.armL.rotation.x = sample.armSwing;
    fig.armR.rotation.x = -sample.armSwing;
    fig.armL.rotation.z = sample.flare * 0.4;
    fig.armR.rotation.z = -sample.flare * 0.4;
    for (const x of fig.extra) x.rotation.z = Math.sin(time * 2.1 + x.id) * 0.05;

    this.glow.intensity = (auraStrength(this.active, hunting) * 1.4 + .32) * alpha;
    this.glow.position.set(.27, 1.88, -.78);
    this.aura?.update(dt, alpha);
    this.aura?.group.position.set(0, 0, 0);
    this.trail?.update(dt, hunting && speed01 > 0.25 && alpha > 0.3, ghost.x, ghost.y ?? 0, ghost.z);
  }

  strike(intensity:number,glimpse=false){this.headmaster.strike(intensity,glimpse);}
  renderStrike(renderer:THREE.WebGLRenderer,aspect:number){this.headmaster.renderStrike(renderer,aspect);}

  /** Human-controlled ghost: same bodies, driven by the human's own state. */
  updateHumanGhost(dt: number, time: number, gh: GhostHumanLike & { ghostType?: string }, playerPos: THREE.Vector3, local: boolean): void {
    if (!local) {
      this.update(dt, time, gh as unknown as GhostLike, playerPos, false);
      return;
    }
    // The local ghost does not render its own body in first person.
    const fig = this.figures.get(this.active);
    if (fig) fig.root.visible = false;
    this.glow.intensity = 0;
  }

  dispose(): void {
    this.headmaster.dispose();
    this.aura?.dispose();
    this.trail?.dispose();
    this.aura = null;
    this.trail = null;
    for (const f of this.figures.values()) f.root.parent?.remove(f.root);
    this.figures.clear();
    this.scene.remove(this.root);
    disposeObject(this.root);
    this.mats.dispose();
    this.glow.dispose();
  }
}
