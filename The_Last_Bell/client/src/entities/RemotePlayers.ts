import {TeamLights} from './TeamLights.js';
import type {GameStateLike} from '../multiplayer/NetClient.js';
import {KITS} from '../../../shared/constants.js';
/**
 * Remote player avatars: original low-poly human characters built from
 * boxes with visible school clothing tinted by the player's colour.
 * Animation states: idle, walk, run, crouch, injured (downed crawl),
 * interact/revive motion. Snapshot interpolation smooths network updates.
 */
import * as THREE from 'three';
import { PLAYER } from '../../../shared/constants.js';
import type { PlayerLike } from '../multiplayer/NetClient.js';
import { disposeObject } from '../rendering/Renderer.js';

interface Snapshot {
  t: number;
  x: number;
  z: number;
  /** V0.3 — feet height, so players on stairs and upper floors sit correctly. */
  y?: number;
  yaw: number;
  speed: number;
}

export class HumanModel {
  root = new THREE.Group();
  private body = new THREE.Group();
  private torso: THREE.Mesh;
  private head: THREE.Mesh;
  private armL: THREE.Mesh;
  private armR: THREE.Mesh;
  private legL: THREE.Mesh;
  private legR: THREE.Mesh;
  private lamp: THREE.Mesh;
  private lampCone: THREE.Mesh;
  nameplate: THREE.Sprite;
  private plateCanvas: HTMLCanvasElement;
  private plateTex: THREE.CanvasTexture;
  phase = 0;
  private lastName = '';
  private lastStateKey = '';

  private kitId=-1;
  wear(id:number){
    if(this.kitId===id)return;
    this.kitId=id;
    const k=KITS[id]??KITS[0];
    const bag=this.body.getObjectByName('rucksack') as THREE.Mesh;
    (bag.material as THREE.MeshLambertMaterial).color.setHex(k.bag);
    (this.lampCone.material as THREE.MeshBasicMaterial).color.setHex(k.beam);
  }
  constructor(color: string, nameplateBg: THREE.Texture) {
    const shirt = new THREE.MeshLambertMaterial({ color });
    const pants = new THREE.MeshLambertMaterial({ color: 0x23262e });
    const skin = new THREE.MeshLambertMaterial({ color: 0xc4997e, emissive: 0x39221a });
    const hair = new THREE.MeshLambertMaterial({ color: 0x15110d });

    this.torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.24), shirt);
    this.torso.position.y = 1.12;
    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.22), pants);
    hips.position.y = 0.78;
    this.head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skin);
    this.head.position.y = 1.6;
    const hairMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.26), hair);
    hairMesh.position.y = 1.76;
    hairMesh.position.z = 0.02;
    this.armL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.58, 0.14), shirt);
    this.armL.position.set(-0.3, 1.1, 0);
    this.armR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.58, 0.14), shirt);
    this.armR.position.set(0.3, 1.1, 0);
    const handL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.12), skin);
    handL.position.y = -0.34;
    this.armL.add(handL);
    const handR = handL.clone();
    this.armR.add(handR);
    this.legL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.72, 0.17), pants);
    this.legL.position.set(-0.12, 0.37, 0);
    this.legR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.72, 0.17), pants);
    this.legR.position.set(0.12, 0.37, 0);
    const shoeL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.26), hair);
    shoeL.position.set(0, -0.38, 0.04);
    this.legL.add(shoeL);
    this.legR.add(shoeL.clone());

    // Hand-held flashlight (cheap visual for remote flashlights).
    this.lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.16), new THREE.MeshBasicMaterial({ color: 0xdfe8f2 }));
    this.lamp.position.set(0.3, 0.85, -0.16);
    this.lampCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 2.2, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xdfe8f2, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.lampCone.rotation.x = -Math.PI / 2;
    this.lampCone.position.set(0.3, 0.85, -1.2);
    this.lamp.visible = false;
    this.lampCone.visible = false;

    // Simple bag for the school look.
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.14), new THREE.MeshLambertMaterial({ color: 0x3a2f22 }));
    bag.name="rucksack";
    bag.position.set(0, 1.2, 0.19);

    this.body.add(this.torso, hips, this.head, hairMesh, this.armL, this.armR, this.legL, this.legR, this.lamp, this.lampCone, bag);
    this.root.add(this.body);

    // Blob shadow.
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    this.root.add(blob);

    // Nameplate sprite.
    this.plateCanvas = document.createElement('canvas');
    this.plateCanvas.width = 256;
    this.plateCanvas.height = 64;
    this.plateTex = new THREE.CanvasTexture(this.plateCanvas);
    this.plateTex.colorSpace = THREE.SRGBColorSpace;
    this.nameplate = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.plateTex, depthTest: false, transparent: true }));
    this.nameplate.position.y = 2.05;
    this.nameplate.scale.set(1.15, 0.3, 1);
    void nameplateBg;
    this.root.add(this.nameplate);
  }

  dressForLobby(){
    const detail=(parent:THREE.Object3D,x:number,y:number,z:number,w:number,h:number,d:number,c:number,angle=0)=>{
      const part=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshLambertMaterial({color:c}));
      part.position.set(x,y,z);part.rotation.z=angle;parent.add(part);
    };
    for(const side of [-1,1]){
      detail(this.head,side*.053,.005,-.124,.028,.019,.009,0x201b1a);
      detail(this.head,side*.055,.038,-.125,.052,.012,.009,0x30221a,side*.09);
      detail(this.head,side*.127,.047,0,.02,.11,.195,0x1c1616);
      detail(this.torso,side*.135,.065,-.128,.045,.46,.018,0x242b30,side*.08);
      detail(this.torso,side*.047,.255,-.138,.086,.076,.021,0xe9ded0,side*.55);
      detail(this.torso,side*.14,.09,-.141,.044,.03,.009,0xb6b6a3);
    }
    detail(this.head,0,-.065,-.126,.051,.01,.009,0x764636);
    detail(this.head,-.046,.102,-.126,.148,.065,.027,0x201b1b,-.15);
    detail(this.torso,0,.105,-.143,.048,.265,.012,0x27374d);
    detail(this.torso,-.075,.005,-.14,.086,.061,.011,0xefdcad);
    detail(this.torso,0,-.26,-.126,.43,.06,.027,0x24242b);
    detail(this.torso,0,-.26,-.142,.073,.048,.012,0xbb9e6c);
  }
  aimLamp(pitch:number,crouch:boolean){
    this.lamp.position.y=1.19;
    this.lamp.rotation.x=pitch;
    this.lampCone.rotation.x=Math.PI/2+pitch;
    this.lampCone.position.copy(this.lamp.position);
    this.lampCone.position.y+=1.1*Math.sin(pitch);
    this.lampCone.position.z-=1.1*Math.cos(pitch);
  }
  fallen(){
    this.lamp.visible=this.lampCone.visible=this.nameplate.visible=false;
    this.body.position.set(0,.265,-.79);
    this.body.rotation.set(Math.PI/2,0,0);
    this.body.scale.y=1;
    this.armL.rotation.set(.07,0,-.65);this.armR.rotation.set(-.07,0,.31);
    this.legL.rotation.set(.04,0,-.14);this.legR.rotation.set(-.04,0,.18);
    this.head.rotation.y=.56;
  }

  setLabel(name: string, state: 'ok' | 'downed' | 'escaped' | 'injured' | 'fake', hidden: boolean): void {
    const key = `${name}|${state}|${hidden}`;
    if (key === this.lastStateKey) return;
    this.lastStateKey = key;
    this.lastName = name;
    const ctx = this.plateCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(8,10,13,0.66)';
    ctx.fillRect(0, 8, 256, 48);
    ctx.strokeStyle = state === 'downed' ? '#b52227' : state === 'injured' ? '#c77b2a' : state === 'fake' ? '#6b5b95' : '#8B9D91';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 10, 252, 44);
    ctx.font = 'bold 26px Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = state === 'downed' ? '#e8a0a2' : state === 'escaped' ? '#8B9D91' : state === 'injured' ? '#e8c9a0' : '#D9D5CA';
    const prefix = state === 'downed' ? '✚ ' : state === 'escaped' ? '✓ ' : state === 'injured' ? '🩹 ' : '';
    ctx.fillText(prefix + name + (hidden ? ' (hiding)' : ''), 128, 42);
    this.plateTex.needsUpdate = true;
  }

  animate(dt: number, opts: { moving: boolean; sprinting: boolean; crouching: boolean; downed: boolean; interacting: boolean; flashlight: boolean; speed: number; injured?: boolean; glitch?: boolean }): void {
    const { moving, sprinting, crouching, downed, interacting, flashlight, speed, injured, glitch } = opts;
    this.lamp.visible = flashlight;
    this.lampCone.visible = flashlight;

    this.armL.rotation.z=this.armR.rotation.z=this.legL.rotation.z=this.legR.rotation.z=0;
    this.body.position.z+=((downed?-.72:0)-this.body.position.z)*Math.min(1,dt*8);
    // Posture.
    let bodyY = 0;
    let tilt = 0;
    if (downed) {
      bodyY = .235;
      tilt = 1.48; // lying/crawling
    } else if (crouching) {
      bodyY = .08;
      tilt = 0.28;
    }
    this.body.scale.y+=((crouching&&!downed?.71:1)-this.body.scale.y)*Math.min(1,dt*9);
    this.body.position.y += (bodyY - this.body.position.y) * Math.min(1, dt * 8);
    this.body.rotation.x += (tilt - this.body.rotation.x) * Math.min(1, dt * 8);

    // Limb swing.
    const swingAmp = downed ? 0.35 : sprinting ? 0.9 : crouching ? 0.35 : 0.55;
    const rate = downed ? 4 : Math.max(4, speed * 3.2);
    if (moving) this.phase += dt * rate;
    const s = Math.sin(this.phase) * (moving ? swingAmp : 0);
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    if (interacting) {
      // Revive / interact motion: both arms forward.
      this.armL.rotation.x += (-1.2 - this.armL.rotation.x) * Math.min(1, dt * 6);
      this.armR.rotation.x += (-1.2 - this.armR.rotation.x) * Math.min(1, dt * 6);
    } else {
      this.armL.rotation.x = -s * 0.8;
      this.armR.rotation.x = s * 0.8 - (flashlight ? 0.5 : 0);
    }
    if (sprinting) this.body.rotation.x += (0.12 - this.body.rotation.x) * Math.min(1, dt * 4);
    // V0.2: injured limp — uneven gait.
    if (injured && moving) {
      this.body.rotation.z = Math.sin(this.phase) * 0.08;
    } else {
      this.body.rotation.z *= 0.9;
    }
    // V0.2: subtle detection clues on the imitation double — an unnatural
    // head rotation and occasional visual twitch (kept subtle by design).
    if (glitch) {
      this.head.rotation.y = Math.sin(this.phase * 0.7) * 0.35 + Math.sin(this.phase * 3.1) * 0.08;
      this.root.visible = Math.random() > 0.03 ? this.root.visible : false;
    } else {
      this.head.rotation.y *= 0.9;
    }
  }

  dispose(): void {
    disposeObject(this.root);
    this.plateTex.dispose();
  }

  get lastLabel(): string {
    return this.lastName;
  }
}

export class RemotePlayers {
  private scene: THREE.Scene;
  private models = new Map<string, HumanModel>();
  private snapshots = new Map<string, Snapshot[]>();
  private nameplateBg: THREE.Texture;
  localSessionId = '';
  /** V0.2: players the local client is currently allowed to perceive.
   *  The ghost client only receives detectable survivors — meshes for the
   *  others are hidden the moment the server revokes their visibility. */
  private perceptionHidden = new Set<string>();
  /** V0.2: the imitation double (ghost wearing a survivor's face). */
  private imitation: HumanModel | null = null;
  private imitationKey = '';

  private team?:TeamLights;
  illuminate(state:GameStateLike,pos:THREE.Vector3,level:string,brightness:number){
    this.team?.update(state,pos,this.models,this.localSessionId,level,brightness);
  }
  constructor(scene: THREE.Scene, nameplateBg: THREE.Texture,lights=0) {
    if(lights)this.team=new TeamLights(scene,lights);
    this.scene = scene;
    this.nameplateBg = nameplateBg;
  }

  /** Feed the latest authoritative state; models are created/updated/removed. */
  sync(players: { forEach(cb: (p: PlayerLike, id: string) => void): void }, localId: string): void {
    this.localSessionId = localId;
    const seen = new Set<string>();
    players.forEach((p, id) => {
      if ((id === localId && p.state!==2) || !p.connected) return;
      // V0.2: the human ghost is rendered through the ghost entity, never
      // as a survivor avatar (and its transform fields may be absent).
      if (p.role === 'ghost') return;
      seen.add(id);
      let model = this.models.get(id);
      if (!model) {
        model = new HumanModel(p.color || '#B03A2E', this.nameplateBg);
        model.dressForLobby();
        this.models.set(id, model);
        this.scene.add(model.root);
        model.root.position.set(p.x, p.y ?? 0, p.z);
        model.root.rotation.y = p.yaw;
      }
      let buf = this.snapshots.get(id);
      if (!buf) {
        buf = [];
        this.snapshots.set(id, buf);
      }
      buf.push({ t: performance.now(), x: p.x, z: p.z, y: p.y ?? 0, yaw: p.yaw, speed: p.speed });
      if (buf.length > 12) buf.splice(0, buf.length - 12);
    });
    // Remove players that left.
    for (const [id, model] of this.models) {
      if (!seen.has(id)) {
        this.scene.remove(model.root);
        model.dispose();
        this.models.delete(id);
        this.snapshots.delete(id);
      }
    }
  }

  update(dt: number, players: { get(id: string): PlayerLike | undefined; forEach(cb: (p: PlayerLike, id: string) => void): void }): void {
    const renderTime = performance.now() - 110; // interpolate ~110ms in the past
    players.forEach((p, id) => {
      const model = this.models.get(id);
      const buf = this.snapshots.get(id);
      if (!model || !buf) return;

      // Hiding players: invisible except their nameplate hint for teammates.
      const hiding = !!p.hidingSpotId;
      const perceived = !this.perceptionHidden.has(id);
      model.root.visible = p.state !== 3 /* ESCAPED */ && !hiding && p.connected && perceived;

      // Interpolate position (XZ + elevation).
      let x = p.x;
      let z = p.z;
      let y = p.y ?? 0;
      let yaw = p.yaw;
      if (buf.length > 0) {
        let a: Snapshot | null = null;
        let b: Snapshot | null = null;
        for (const s of buf) {
          if (s.t <= renderTime) a = s;
          if (s.t >= renderTime) {
            b = s;
            break;
          }
        }
        if (a && b && b.t > a.t) {
          const t = (renderTime - a.t) / (b.t - a.t);
          x = a.x + (b.x - a.x) * t;
          z = a.z + (b.z - a.z) * t;
          y = (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t;
          let dy = b.yaw - a.yaw;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          yaw = a.yaw + dy * t;
        } else {
          const last = buf[buf.length - 1];
          x = last.x;
          z = last.z;
          y = last.y ?? 0;
          yaw = last.yaw;
        }
      }
      model.root.position.set(x, y, z);
      model.root.rotation.y = yaw;

      const downed = p.state === 1;
      const escaped = p.state === 3;
      const injured = p.state === 4;
      model.wear(p.kit??0);model.aimLamp(p.pitch||0,p.crouching);
      if(p.state===2){
        model.root.visible=p.connected;
        model.fallen();return;
      }
      model.nameplate.position.y=downed?.86:2.05;
      model.setLabel(p.name, downed ? 'downed' : escaped ? 'escaped' : injured ? 'injured' : 'ok', hiding);
      model.nameplate.visible = !hiding && p.connected;

      model.animate(dt, {
        moving: p.moving,
        sprinting: p.sprinting,
        crouching: p.crouching,
        downed,
        interacting: p.interactAction !== '' || p.reviveProgress > 0,
        flashlight: p.flashlightOn,
        speed: p.speed || (p.moving ? PLAYER.WALK_SPEED : 0),
        injured: p.state === 4,
      });
    });
  }

  /** V0.2: server told us a survivor entered/left our perception (ghost). */
  setPerceived(id: string, visible: boolean): void {
    if (visible) this.perceptionHidden.delete(id);
    else this.perceptionHidden.add(id);
  }

  /**
   * V0.2: render (or update) the imitation double — a perfect-looking copy
   * of a survivor, worn by the ghost. Subtle wrongnesses are its only tell.
   */
  syncImitation(
    dt: number,
    opts: { active: boolean; name: string; color: string; x: number; z: number; yaw: number; speed: number; moving: boolean },
  ): void {
    if (!opts.active) {
      if (this.imitation) {
        this.scene.remove(this.imitation.root);
        this.imitation.dispose();
        this.imitation = null;
        this.imitationKey = '';
      }
      return;
    }
    const key = `${opts.name}|${opts.color}`;
    if (!this.imitation || this.imitationKey !== key) {
      if (this.imitation) {
        this.scene.remove(this.imitation.root);
        this.imitation.dispose();
      }
      this.imitation = new HumanModel(opts.color || '#B03A2E', this.nameplateBg);
      this.imitation.setLabel(opts.name, 'fake', false);
      this.scene.add(this.imitation.root);
      this.imitationKey = key;
    }
    const m = this.imitation;
    m.root.visible = true;
    m.root.position.set(opts.x, 0, opts.z);
    m.root.rotation.y = opts.yaw;
    m.animate(dt, {
      moving: opts.moving,
      sprinting: opts.speed > 3,
      crouching: false,
      downed: false,
      interacting: false,
      flashlight: false, // clue: the double's flashlight never behaves right
      speed: opts.speed,
      glitch: true,
    });
  }

  disposeAll(): void {
    this.team?.dispose();
    for (const [, m] of this.models) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.models.clear();
    this.snapshots.clear();
    this.perceptionHidden.clear();
    if (this.imitation) {
      this.scene.remove(this.imitation.root);
      this.imitation.dispose();
      this.imitation = null;
      this.imitationKey = '';
    }
  }
}
