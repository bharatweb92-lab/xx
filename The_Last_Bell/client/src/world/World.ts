import {fitSchool,fitSearchables} from './Furnishings.js';
import {ALL_DOORS} from '../../../shared/doors.js';
import {canBrace,VENT_ENDS} from '../../../shared/pursuit.js';
import {KITS} from '../../../shared/constants.js';
/**
 * World scene management: assembles the school, drives lighting (moon,
 * fluorescent flicker, emergency lights, lightning, generator glow),
 * room-based visibility culling and dynamic elements (doors, fans,
 * generator state, dust particles). Also builds the lightweight corridor
 * used behind the main menu.
 */
import * as THREE from 'three';
import { buildSchool, type BuiltSchool } from './SchoolBuilder.js';
import { buildTextures, type TextureSet } from './Textures.js';
import { WALL_HEIGHT } from '../../../shared/map.js';
import { buildLevels, buildInteractiveProps, type BuiltLevels } from './LevelBuilder.js';
import { LEVEL_BY_ID, LEVEL_ROOMS, STAIRS, type LevelId } from '../../../shared/levels.js';
import { navGraph } from '../../../shared/navigation.js';
import type { GameSettings } from '../../../shared/configuration.js';
import { disposeObject } from '../rendering/Renderer.js';

export class World {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  school: BuiltSchool | null = null;
  tex: TextureSet;
  private settings: GameSettings;
  private braces=new Map<string,THREE.Group>();
  private buildSurvivalProps(){
    if(!this.school)return;
    const group=new THREE.Group();
    group.name='Door reinforcement and service vents';
    this.school.root.add(group);
    const wood=new THREE.MeshStandardMaterial({color:0x473726,roughness:.96});
    const iron=new THREE.MeshStandardMaterial({color:0x444b49,metalness:.54,roughness:.72});
    const hole=new THREE.MeshStandardMaterial({color:0x0a1012,roughness:1});
    for(const d of ALL_DOORS){
      if(!canBrace(d))continue;
      const brace=new THREE.Group();
      brace.position.set(d.x,d.y,d.z);brace.rotation.y=d.axis==='v'?Math.PI/2:0;
      for(const z of [-.24,.24]){
        const beam=new THREE.Mesh(new THREE.BoxGeometry(d.width+.28,.17,.11),wood);
        beam.position.set(0,1.15,z);beam.rotation.z=.10;brace.add(beam);
        const wedge=new THREE.Mesh(new THREE.BoxGeometry(.17,.48,.17),iron);
        wedge.position.set(d.width*.33,1.15,z);brace.add(wedge);
      }
      brace.visible=false;group.add(brace);this.braces.set(d.id,brace);
    }
    for(const v of VENT_ENDS){
      const grate=new THREE.Group();
      grate.position.set(v.wallX+v.face*.173,.58,v.z);
      grate.rotation.y=v.face*Math.PI/2;
      const back=new THREE.Mesh(new THREE.BoxGeometry(1.25,.98,.06),hole);
      grate.add(back);
      for(const x of [-.59,.59]){
        const edge=new THREE.Mesh(new THREE.BoxGeometry(.09,1,.13),iron);
        edge.position.set(x,0,.06);grate.add(edge);
      }
      for(let i=0;i<6;i++){
        const slat=new THREE.Mesh(new THREE.BoxGeometry(1.08,.085,.11),iron);
        slat.position.set(0,-.41+i*.164,.06);grate.add(slat);
      }
      group.add(grate);
    }
  }

  // Lighting.
  private ambient: THREE.HemisphereLight;
  /** V0.5.3 — the unmodified ambient/fill levels, so the hiding view can dim and restore. */
  private baseAmbient = 2.2;
  private baseMoonFill = 0.85;
  /** V0.5.1 — boxed-in bounce fill that follows the player (layer 5). */
  private playerBounce!: THREE.PointLight;
  private moonLight: THREE.DirectionalLight;
  private moonFill: THREE.DirectionalLight;
  /** 0..1 dark adaptation (0 = just stepped out of light, 1 = fully adapted). */
  private adaptation = 0;
  private flashLight: THREE.SpotLight;
  private flashTarget = new THREE.Object3D();
  private fixtureFrame=0;
  private tubePointLights: THREE.PointLight[] = [];
  private generatorLight: THREE.PointLight;
  private lightningTimer = 8;
  private lightningFlash = 0;

  // Dynamic state.
  powerOn = false;
  flickerLevel = 0; // 0..1 global flicker (paranormal events)
  /** V0.2: zoneId -> true while the ghost's blackout ability disables it. */
  blackoutZones = new Map<string, boolean>();
  /** V0.2: fan slowdown factor per zone during blackouts. */
  private zoneFanSpeed = new Map<string, number>();
  private fanSpeedTarget = 0;
  private flickerSeeds: number[] = [];
  private dust: THREE.Points | null = null;
  private dustVel: Float32Array | null = null;

  // V0.3 — extra levels (first floor, basement, roof, campus).
  levels: BuiltLevels | null = null;
  private levelPointLights: THREE.PointLight[] = [];
  private levelLightBudget = 6;
  /** V0.3 room-portal culling: one entry per built room volume. */
  private roomPortals: { group: THREE.Group; level: LevelId; cx: number; cz: number; radius: number }[] = [];
  private portalFrame = 0;
  private activeLevels: LevelId[] = ['ground'];
  private rain: THREE.Points | null = null;
  weatherKind = 'overcast';
  rainIntensity = 0;

  // Menu corridor mode.
  private menuMode = false;
  private menuCorridor: THREE.Group | null = null;
  private menuLights: { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; seed: number }[] = [];
  private menuSilhouette: THREE.Mesh | null = null;
  private menuSilhouetteTimer = 12;

  constructor(settings: GameSettings, aspect: number) {
    this.settings = settings;
    const size = settings.graphics.textureSize >= 512 ? 512 : 256;
    this.tex = buildTextures(size);

    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.12, settings.graphics.renderDistance + 12);
    this.scene.add(this.camera);

    // V0.5.1 — night base is a real, readable blue rather than near-black, and
    // the fog is grey-blue so distance reads as haze instead of a void.
    this.scene.fog = new THREE.FogExp2(0x0b1119, 0.028);

    // Layer 1: hemisphere night base (#8295B3 sky / #414754 ground bounce).
    this.ambient = new THREE.HemisphereLight(0x8295b3, 0x414754, 0.62);
    this.scene.add(this.ambient);

    // Layer 2: moonlight, and layer 3: a cheap opposite-side fill that stands in
    // for indirect room light. Neither casts shadows, so both are free on mobile.
    this.moonLight = new THREE.DirectionalLight(0x9fb6d8, 0.42);
    this.moonLight.position.set(-18, 30, 24);
    this.scene.add(this.moonLight);

    this.moonFill = new THREE.DirectionalLight(0xa9bedd, 0.26);
    this.moonFill.position.set(22, 18, -26);
    this.scene.add(this.moonFill);

    // Keep camera bounce minimal in the dark and restore it with the mains.
    this.playerBounce = new THREE.PointLight(0x9fb2c8, 16, 13, 1.6);
    this.playerBounce.position.set(0, 1.6, 0);
    this.scene.add(this.playerBounce);

    this.flashLight = new THREE.SpotLight(0xdfe8f2, 0, 26, Math.PI / 4.6, 0.65, 1.35);
    this.flashLight.visible = false;
    this.scene.add(this.flashLight);
    this.scene.add(this.flashTarget);
    this.flashLight.target = this.flashTarget;

    // Pooled point lights, reassigned to the nearest tube lights each frame.
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xaebcb0, 0, 11, 1.8);
      pl.visible = false;
      this.scene.add(pl);
      this.tubePointLights.push(pl);
    }
    this.generatorLight = new THREE.PointLight(0x9fbf8f, 0, 14, 1.4);
    this.generatorLight.position.set(27, 2.2, 1.5);
    this.scene.add(this.generatorLight);

    this.applySettings(settings);
  }

  applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.camera.far = settings.graphics.renderDistance + 12;
    this.camera.updateProjectionMatrix();
    this.applyLighting();
    // Shadow visibility: LOW drops the flashlight shadow map entirely, NORMAL
    // keeps a 512px map, ENHANCED sharpens it to 1024px.
    const shadowMode = settings.accessibility.shadowVisibility ?? 'normal';
    this.flashLight.castShadow = settings.graphics.shadows && shadowMode !== 'low';
    if (shadowMode === 'enhanced') this.flashLight.shadow.mapSize.set(1024, 1024);
    if (settings.graphics.shadows) {
      if (shadowMode === 'normal') this.flashLight.shadow.mapSize.set(512, 512);
      this.flashLight.shadow.camera.near = 0.1;
      this.flashLight.shadow.camera.far = 24;
    }
    if (this.dust) this.dust.visible = settings.graphics.particles;
    // V0.3 graphics presets also scale the multi-floor lighting budget and the
    // rooftop rain, so LOW stays comfortable on a phone and HIGH lights more
    // of the building at once.
    const preset = settings.graphics.preset;
    this.levelLightBudget = preset === 'low' ? 3 : preset === 'medium' ? 4 : 6;
    for (let i = 0; i < this.levelPointLights.length; i++) {
      if (i >= this.levelLightBudget) {
        this.levelPointLights[i].visible = false;
        this.levelPointLights[i].intensity = 0;
      }
    }
    if (this.rain) this.rain.visible = settings.graphics.particles && this.rainIntensity > 0.02;
  }

  // ------------------------------------------------------------------
  // School (game matches)
  // ------------------------------------------------------------------

  buildGameWorld(levels: readonly LevelId[] = ['ground'],campus=false): void {
    this.disposeWorld();
    this.menuMode = false;
    this.fixtureFrame=0;
    for(const pl of [...this.tubePointLights,...this.levelPointLights]){
      pl.userData={};pl.intensity=0;pl.visible=!campus;
    }
    this.scene.background=campus?new THREE.Color(0x283a4b):null;
    if(campus){
      this.buildExtraLevels(['ground']);
      for(const l of [...this.tubePointLights,...this.levelPointLights])l.intensity=0;
      return;
    }
    this.school = buildSchool(this.tex,levels);
    fitSchool(this.school);
    this.scene.add(this.school.root);
    this.buildSurvivalProps();
    this.flickerSeeds = this.school.tubeLights.map((_, i) => (i * 0.61803398875) % 1);
    this.buildDust();
    this.buildExtraLevels(levels);
  }

  /**
   * V0.3 — build every level the match actually uses. Called at match start
   * from the server's play-area message, so a 2-player compact match never
   * pays for the campus and a 6-player match gets all five floors.
   */
  buildExtraLevels(levels: readonly LevelId[]): void {
    this.activeLevels = [...levels];
    if (this.levels) {
      const props=this.levels.root.userData.props;
      if(props){props.removeFromParent();disposeObject(props)}
      this.scene.remove(this.levels.root);
      disposeObject(this.levels.root);
      this.levels = null;
    }
    const needsExtras = levels.some((l) => l !== 'ground');
    if (!needsExtras) return;
    this.levels = buildLevels(this.tex, levels);
    this.scene.add(this.levels.root);
    this.indexRoomPortals();
    const props = buildInteractiveProps(this.tex, levels);
    fitSearchables(props.root,props.searchables,props.hiding);
    this.scene.add(props.root);
    this.levels.root.userData.props = props.root;

    // A small pool of real point lights; each frame they follow the player's
    // nearest fixtures so a 5-level building stays inside the light budget.
    if (this.levelPointLights.length === 0) {
      for (let i = 0; i < 6; i++) {
        const pl = new THREE.PointLight(0xb9c2c4, 0, 12, 1.7);
        pl.visible = false;
        this.scene.add(pl);
        this.levelPointLights.push(pl);
      }
    }
    this.buildRain();
  }

  /**
   * V0.3 room-portal culling — build a cheap volume index over the room groups
   * so `update()` can hide floors and rooms the camera cannot possibly see.
   */
  private indexRoomPortals(): void {
    this.roomPortals = [];
    if (!this.levels) return;
    for (const [roomId, group] of this.levels.roomGroups) {
      const room = LEVEL_ROOMS.find((r) => r.id === roomId);
      if (!room) continue;
      const r = room.rect;
      const cx = (r.minX + r.maxX) / 2;
      const cz = (r.minZ + r.maxZ) / 2;
      const radius = Math.hypot(r.maxX - r.minX, r.maxZ - r.minZ) / 2;
      this.roomPortals.push({ group, level: room.level, cx, cz, radius });
      group.visible = true;
    }
    this.portalFrame = 0;
  }

  /**
   * Hide rooms the player cannot see: other floors are only drawn while the
   * camera is near the stairwell that connects them, and same-floor rooms are
   * dropped past 34 m. Runs every 8th frame — visibility flips are cheap but
   * not free.
   */
  private updateRoomPortals(cameraPos: THREE.Vector3, level: LevelId): void {
    if (this.roomPortals.length === 0) return;
    this.portalFrame = (this.portalFrame + 1) % 8;
    if (this.portalFrame !== 0) return;
    const nearStair = STAIRS.some((st) => {
      const cx = (st.rect.minX + st.rect.maxX) / 2;
      const cz = (st.rect.minZ + st.rect.maxZ) / 2;
      return Math.hypot(cameraPos.x - cx, cameraPos.z - cz) < 9;
    });
    for (const portal of this.roomPortals) {
      let visible = true;
      if (portal.level !== level) {
        // Other floors leak through the stairwell and the atrium openings only.
        visible = nearStair && Math.hypot(cameraPos.x - portal.cx, cameraPos.z - portal.cz) < 20;
      } else {
        const dist = Math.hypot(cameraPos.x - portal.cx, cameraPos.z - portal.cz) - portal.radius;
        visible = dist < 34;
      }
      if (portal.group.visible !== visible) portal.group.visible = visible;
    }
  }

  /** Nearest level for an eye height (cameras sit an eye above the floor). */
  private levelAt(y: number): LevelId {
    let best: LevelId = 'ground';
    let bestD = Infinity;
    for (const l of this.activeLevels ?? ['ground']) {
      const d = Math.abs(LEVEL_BY_ID[l].y - y);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  }

  private buildRain(): void {
    if (this.rain) {
      this.scene.remove(this.rain);
      disposeObject(this.rain);
      this.rain = null;
    }
    const count = 1400;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 90;
      pos[i * 3 + 1] = Math.random() * 18;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0x9fb2c4, size: 0.07, transparent: true, opacity: 0.55 });
    this.rain = new THREE.Points(geo, m);
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  /** Weather from the server: the rooftop storm is shared by every client. */
  setWeather(kind: string, rainIntensity: number, fogDensity: number): void {
    this.weatherKind = kind;
    this.rainIntensity = rainIntensity;
    const fog = this.scene.fog as THREE.FogExp2;
    if (fog) fog.density = Math.max(0.012, 0.05 * (0.5 + fogDensity));
    if (this.rain) this.rain.visible = rainIntensity > 0.02;
    this.lightningTimer = kind === 'storm' ? 4 : 18;
  }

  private navDebug: THREE.Group | null = null;
  navDebugVisible = false;

  /**
   * V0.3 developer visualisation of the multi-floor navigation graph:
   * nodes are coloured by level, edges are drawn in the level colour, and
   * stair edges are highlighted so a tester can see the AI's only vertical
   * routes. Purely a debug view — never rendered in normal play.
   */
  toggleNavDebug(levels: readonly LevelId[]): boolean {
    if (this.navDebugVisible) {
      if (this.navDebug) {
        this.scene.remove(this.navDebug);
        disposeObject(this.navDebug);
        this.navDebug = null;
      }
      this.navDebugVisible = false;
      return false;
    }
    const g = navGraph();
    const group = new THREE.Group();
    group.name = 'nav-debug';
    const colours: Record<string, number> = {
      ground: 0x66c2ff,
      first: 0x9cf07a,
      basement: 0xffa24a,
      roof: 0xff7ad0,
      outdoor: 0xf2ee5c,
    };
    for (const level of levels) {
      const ids = g.byLevel[level] ?? [];
      const positions = new Float32Array(ids.length * 3);
      ids.forEach((id, i) => {
        const n = g.nodes[id];
        positions[i * 3] = n.x;
        positions[i * 3 + 1] = n.y + 0.12;
        positions[i * 3 + 2] = n.z;
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color: colours[level] ?? 0xffffff, size: 0.22 }),
      );
      pts.frustumCulled = false;
      group.add(pts);

      const segs: number[] = [];
      for (const id of ids) {
        const n = g.nodes[id];
        for (const nb of n.neighbors) {
          if (nb.id < id) continue;
          const m = g.nodes[nb.id];
          segs.push(n.x, n.y + 0.1, n.z, m.x, m.y + 0.1, m.z);
        }
      }
      const lgeo = new THREE.BufferGeometry();
      lgeo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
      group.add(
        new THREE.LineSegments(
          lgeo,
          new THREE.LineBasicMaterial({ color: colours[level] ?? 0xffffff, transparent: true, opacity: 0.35 }),
        ),
      );
    }
    // Stair links in bright red: the only legal level transitions.
    const stairSegs: number[] = [];
    for (const link of g.stairLinks) {
      const a = g.nodes[link.lowNode];
      const b = g.nodes[link.highNode];
      stairSegs.push(a.x, a.y + 0.2, a.z, b.x, b.y + 0.2, b.z);
    }
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.Float32BufferAttribute(stairSegs, 3));
    group.add(new THREE.LineSegments(sgeo, new THREE.LineBasicMaterial({ color: 0xff3b30 })));
    this.scene.add(group);
    this.navDebug = group;
    this.navDebugVisible = true;
    return true;
  }

  /** Live CCTV cameras built from shared data (used by the CCTV room feed). */
  cameras(): { id: string; pos: THREE.Vector3; yaw: number }[] {
    return this.levels?.cameras ?? [];
  }

  private buildDust(): void {
    if (!this.settings.graphics.particles) return;
    const count = 220;
    const positions = new Float32Array(count * 3);
    this.dustVel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = -32 + Math.random() * 64;
      positions[i * 3 + 1] = 0.3 + Math.random() * 3;
      positions[i * 3 + 2] = -22 + Math.random() * 44;
      this.dustVel[i] = 0.05 + Math.random() * 0.12;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x8b9d91,
      size: 0.035,
      transparent: true,
      opacity: 0.5,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.visible = this.settings.graphics.particles;
    this.scene.add(this.dust);
  }

  /** Apply authoritative door states (called when the state changes). */
  applyDoorStates(doors: Iterable<[string, { open: boolean; locked: boolean;brace?:number;braceDamage?:number }]>, escape?: {chainRemoved?:boolean;gateProgress?:number;generatorPhase?:string}): void {
    if (!this.school) return;
    const progress=escape?.gateProgress ?? 0;
    this.school.gateSignal.color.setHex(progress>=.6 ? 0x56efb1 : progress>0 ? 0xffac32 : 0xa52b1e);
    this.school.panelSignal.color.setHex(escape?.generatorPhase==='RUNNING' ? this.powerOn ? 0x56efb1 : 0xffac32 : 0x491f14);
    for(const [id,d] of doors){
      const reinforcement=this.braces.get(id);
      if(reinforcement){
        reinforcement.visible=d.brace===1;
        if(reinforcement.visible)reinforcement.position.y=(d.braceDamage??0)*-.08;
      }
      const dv=this.school.doors.get(id);
      if(dv){
        dv.open=d.open;
        dv.locked=d.locked;
        dv.targetAngle=dv.def.isGate ? Math.PI*.52*(escape?.gateProgress ?? Number(d.open)) : d.open ? Math.PI*.52 : 0;
        if(dv.lockMesh)dv.lockMesh.visible=dv.def.isGate && escape ? !escape.chainRemoved : d.locked;
      }
      const handle=this.levels?.doors.get(id);
      if(handle){
        handle.open=d.open;
        handle.leaf.userData.target=d.open ? (handle.axis==='h' ? -Math.PI*.5 : Math.PI*.5) : 0;
      }
    }
  }

  setGeneratorState(fusesInserted: number, powerOn: boolean): void {
    if (!this.school) return;
    this.powerOn = powerOn;
    this.fanSpeedTarget = powerOn ? 9 : 0;
    this.school.generatorLamp.color.setHex(powerOn ? 0x3f9c4f : 0x661111);
    this.school.generatorLever.rotation.x = powerOn ? 0.9 : -0.9;
    for (let i = 0; i < this.school.fuseLamps.length; i++) {
      this.school.fuseLamps[i].color.setHex(i < fusesInserted ? 0xc9b458 : 0x2a2a2a);
    }
    if (powerOn) this.generatorLight.intensity = 9;
  }

  /** Repaint the blackboard (paranormal event). */
  scribbleBlackboard(text: string): void {
    if (!this.school) return;
    const old = this.school.chalkboardMaterial.map;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const x = c.getContext('2d')!;
    x.fillStyle = '#1f2a24';
    x.fillRect(0, 0, 512, 256);
    x.fillStyle = 'rgba(230,228,214,0.9)';
    x.font = 'italic 52px Georgia, serif';
    x.textAlign = 'center';
    x.fillText(text, 256, 120);
    x.font = 'italic 30px Georgia, serif';
    x.fillText('…', 256, 190);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.school.chalkboardMaterial.map = t;
    this.school.chalkboardMaterial.needsUpdate = true;
    old?.dispose();
  }

  // ------------------------------------------------------------------
  // Menu corridor
  // ------------------------------------------------------------------

  buildMenuWorld(): void {
    this.disposeWorld();
    this.menuMode = true;
    const g = new THREE.Group();
    g.name = 'menu_corridor';
    this.menuCorridor = g;
    this.scene.add(g);

    const wallMat = new THREE.MeshLambertMaterial({ map: this.tex.plaster });
    const lowerMat = new THREE.MeshLambertMaterial({ map: this.tex.plasterLower });
    const floorMat = new THREE.MeshLambertMaterial({ map: this.tex.floorCorridor });
    const ceilMat = new THREE.MeshLambertMaterial({ map: this.tex.ceiling });
    const woodMat = new THREE.MeshLambertMaterial({ map: this.tex.wood });
    const frameMat = new THREE.MeshLambertMaterial({ map: this.tex.woodDark });
    const noticeMat = new THREE.MeshLambertMaterial({ map: this.tex.noticeBoard });
    const posterMat = new THREE.MeshLambertMaterial({ map: this.tex.posterA });

    const LEN = 34;
    const W = 3.6;
    const H = WALL_HEIGHT;
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, uvU = 1, uvV = 1): THREE.Mesh => {
      if (uvU !== 1 || uvV !== 1) {
        const uv = geo.getAttribute('uv');
        if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvU, uv.getY(i) * uvV);
      }
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    };

    add(new THREE.BoxGeometry(W, 0.12, LEN), floorMat, 0, -0.06, 0, 2, 12);
    add(new THREE.BoxGeometry(W, 0.1, LEN), ceilMat, 0, H + 0.05, 0, 2, 10);
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(0.3, 1.15, LEN), lowerMat, side * (W / 2 + 0.15), 0.575, 0, 1, 12);
      add(new THREE.BoxGeometry(0.3, H - 1.15, LEN), wallMat, side * (W / 2 + 0.15), 1.15 + (H - 1.15) / 2, 0, 1, 10);
    }
    // End wall with a closed door.
    add(new THREE.BoxGeometry(W + 0.6, H, 0.3), wallMat, 0, H / 2, -LEN / 2, 2, 1);
    add(new THREE.BoxGeometry(1.2, 2.1, 0.12), woodMat, 0, 1.05, -LEN / 2 + 0.2);
    // Classroom doors along both sides.
    for (let i = 0; i < 5; i++) {
      const z = -LEN / 2 + 4 + i * 6;
      for (const side of [-1, 1]) {
        add(new THREE.BoxGeometry(0.1, 2.1, 1.2), woodMat, side * (W / 2 - 0.01), 1.05, z);
        add(new THREE.BoxGeometry(0.14, 2.13, 0.12), frameMat, side * (W / 2 - 0.02), 1.065, z - 0.66);
        add(new THREE.BoxGeometry(0.14, 2.13, 0.12), frameMat, side * (W / 2 - 0.02), 1.065, z + 0.66);
        add(new THREE.BoxGeometry(0.14, 0.14, 1.44), frameMat, side * (W / 2 - 0.02), 2.2, z);
      }
    }
    // Notice board + poster on the walls.
    const nb = add(new THREE.PlaneGeometry(2.2, 1.3), noticeMat, -(W / 2 - 0.02), 1.8, -4);
    nb.rotation.y = Math.PI / 2;
    const po = add(new THREE.PlaneGeometry(0.9, 1.15), posterMat, W / 2 - 0.02, 1.8, 2);
    po.rotation.y = -Math.PI / 2;

    // Hanging wires.
    for (let i = 0; i < 4; i++) {
      const z = -LEN / 2 + 3 + i * 8;
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.1, 4), frameMat);
      wire.position.set(0.6 - (i % 2) * 1.2, H - 0.55, z);
      g.add(wire);
    }

    // Flickering tube lights.
    for (let i = 0; i < 4; i++) {
      const z = -LEN / 2 + 4 + i * 8.5;
      add(new THREE.BoxGeometry(1.3, 0.08, 0.24), frameMat, 0, H - 0.06, z);
      const m = new THREE.MeshBasicMaterial({ color: 0xaebcb0 });
      const tube = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 0.12), m);
      tube.position.set(0, H - 0.13, z);
      g.add(tube);
      this.menuLights.push({ mesh: tube, material: m, seed: i * 0.37 });
    }

    // Silhouette figure that appears at the far end occasionally.
    const silh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.28, 1.35, 3, 8),
      new THREE.MeshBasicMaterial({ color: 0x020304 }),
    );
    silh.position.set(0, 0.98, -LEN / 2 + 1.2);
    silh.visible = false;
    g.add(silh);
    this.menuSilhouette = silh;

    this.camera.position.set(0.4, 1.55, LEN / 2 - 2);
    this.camera.rotation.set(0, 0, 0);
  }

  /**
   * V0.5.1 lighting pipeline — the single place that decides how bright the
   * night is. Four cheap layers run on every machine, including LOW graphics:
   *
   *   1. hemisphere night base   (sky #8295B3 / ground bounce #414754)
   *   2. moonlight               (directional, no shadows)
   *   3. indirect fill           (opposite-side directional, no shadows)
   *   4. fog                    (grey-blue haze = depth cue, not a black wall)
   *
   * The flashlight is applied on top as an *enhancement*; every other light in
   * the game (tubes, emergency bulbs, generator LEDs, distant outdoor glow)
   * adds to this floor. Shadow visibility never changes these values, so LOW
   * graphics can never be darker than HIGH.
   */
  private applyLighting(): void {
    const a = this.settings.accessibility;
    const night = a.nightVisibility ?? 'balanced';
    const gain = night === 'atmospheric' ? 0.9 : night === 'enhanced' ? 1.45 : 1.15;
    const brightness = Math.max(.56, Math.min(1.8, .28+.9*(a.brightness ?? 1)));
    // Dark adaptation raises the base slightly (max +45%) so a player who has
    // stood in the dark can make out silhouettes — it never reveals clues or
    // ghosts, because those only appear through their own emitters.
    const adapt = 1 + 0.45 * this.adaptation;
    // Unpowered rooms retain enough fill for silhouettes. The torch supplies task lighting.
    const lit=this.menuMode||this.powerOn;
    const exposure=brightness*gain*(lit?1:Math.min(1.18,adapt));
    this.baseAmbient=this.ambient.intensity=(lit?2.3:.118)*exposure;
    this.moonLight.intensity=(lit?1.25:.093)*exposure;
    this.baseMoonFill=this.moonFill.intensity=(lit?.8:.035)*exposure;
    if(this.playerBounce)this.playerBounce.intensity=lit?7*brightness:.14;
    const fog = this.scene.fog as THREE.FogExp2;
    if (fog) {
      const density = Math.min(0.03, Math.max(0.012, 1.15 / this.settings.graphics.renderDistance));
      fog.density = density / Math.max(0.85, gain * 0.85);
      fog.color.setHex(!lit?0x060911:night === 'atmospheric' ? 0x1a2331 : night === 'enhanced' ? 0x28374a : 0x222c3a);
    }
  }

  /** 0..1 dark adaptation, driven by GameApp. */
  setDarkAdaptation(value: number): void {
    this.adaptation = Math.max(0, Math.min(1, value));
  }

  /**
   * V0.5.3 — dim the world for the inside of a hiding spot. 0 = normal, 1 = fully
   * enclosed. Deliberately bounded: the enclosure darkens to 62 % of the ambient
   * light, never to black, so a survivor can always make out the gap they are
   * looking through.
   */
  setHidingView(t: number): void {
    const k = Math.max(0, Math.min(1, t));
    const mul = 1 - 0.38 * k;
    this.ambient.intensity = this.baseAmbient * mul;
    this.moonFill.intensity = this.baseMoonFill * (1 - 0.3 * k);
  }

  /** Read-only view of the layered light rig (used by the live preview + tests). */
  lightState(): { ambient: number; moon: number; fill: number; fog: number; night: string } {
    return {
      ambient: this.ambient.intensity,
      moon: this.moonLight.intensity,
      fill: this.moonFill.intensity,
      fog: (this.scene.fog as THREE.FogExp2).density,
      night: this.settings.accessibility.nightVisibility ?? 'balanced',
    };
  }

  // ------------------------------------------------------------------
  // Per-frame update
  // ------------------------------------------------------------------

  update(dt: number, time: number, cameraPos: THREE.Vector3): void {
    // Lightning (distant storm).
    this.lightningTimer -= dt;
    if (this.lightningTimer <= 0) {
      this.lightningTimer = 14 + Math.random() * 26;
      this.lightningFlash = 1;
      this.onLightning?.();
    }
    // V0.5.1 — the base rig is rewritten every frame. Previously the base lights
    // were only restored inside the lightning branch, so a single flash left the
    // world permanently dimmer.
    this.applyLighting();
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.6);
      const f = this.settings.accessibility.reducedFlashing ? this.lightningFlash * 0.25 : this.lightningFlash;
      const b = this.settings.accessibility.brightness;
      this.moonLight.intensity += f * 1.5 * b;
      this.ambient.intensity += f * 0.7 * b;
    }

    if (this.playerBounce && !this.menuMode) {
      this.playerBounce.position.set(cameraPos.x, cameraPos.y + 0.15, cameraPos.z);
    }
    if (this.menuMode) {
      this.updateMenu(dt, time);
      return;
    }
    if (!this.school){
      this.baseAmbient=this.ambient.intensity*=1.38;
      this.baseMoonFill=this.moonFill.intensity*=1.35;
      if(this.scene.fog instanceof THREE.FogExp2){this.scene.fog.density=.019;this.scene.fog.color.setHex(0x080e18)}
      return;
    }

    // V0.3 — level-aware culling so five floors stay cheap to draw.
    if (this.levels) {
      this.updateRoomPortals(cameraPos, this.levelAt(cameraPos.y-1.35));
    }

    // Door animations.
    for (const dv of this.school.doors.values()) {
      const speed = 4.2;
      if (Math.abs(dv.angle - dv.targetAngle) > 0.001) {
        dv.angle += (dv.targetAngle - dv.angle) * Math.min(1, dt * speed);
        if (dv.def.isGate) {
          const second = dv.pivot.userData.secondLeaf as THREE.Group | undefined;
          dv.pivot.rotation.y = -dv.angle;
          if (second) second.rotation.y = dv.angle;
        } else {
          dv.pivot.rotation.y = (dv.def.axis==='v' ? Math.PI/2 : 0) + dv.angle;
        }
      }
    }

    // Fans.
    for (const fan of this.school.fans) {
      // V0.2: fans in blackout zones gradually spin down to a stop.
      const target = this.powerOn && !this.blackoutZones.has((fan as { zone?: string }).zone ?? '')
        ? this.fanSpeedTarget
        : this.blackoutZones.size > 0
          ? 0
          : this.fanSpeedTarget;
      fan.speed += ((this.powerOn ? target : this.fanSpeedTarget) - fan.speed) * Math.min(1, dt * 0.6);
      if (fan.speed > 0.01) fan.rotor.rotation.y += fan.speed * dt;
    }

    // Tube light flicker + power state.
    const t = time;
    const reduced = this.settings.accessibility.reducedFlashing;
    const flick = this.flickerLevel;
    // V0.2: school room id -> electrical zone id (matches shared/map.ts).
    const zoneOf = (room: string): string => {
      switch (room) {
        case 'north_corridor':
        case 'south_corridor':
          return 'zone_main_corridor';
        case 'classroom1':
        case 'classroom2':
        case 'classroom3':
        case 'classroom4':
          return 'zone_classrooms';
        case 'reception':
        case 'entrance_hall':
          return 'zone_reception';
        case 'principal':
          return 'zone_principal';
        case 'electrical':
          return 'zone_electrical';
        case 'courtyard':
          return 'zone_courtyard';
        default:
          return 'zone_storage';
      }
    };
    this.school.tubeLights.forEach((tl, i) => {
      const seed = this.flickerSeeds[i] ?? 0;
      let on = this.powerOn ? 1 : 0.12; // unpowered: faint residual glow on some tubes
      if (!this.powerOn && seed > 0.72) on = 0.55 + Math.sin(t * 30 + seed * 50) * (reduced ? 0.05 : 0.35); // dying flicker
      if (this.powerOn && seed < 0.18) on = 0.75 + Math.sin(t * 47 + seed * 90) * (reduced ? 0.06 : 0.22); // flaky tube
      // V0.2 ghost blackout: the zone's tubes stutter, then die. Emergency
      // lights and flashlights deliberately keep working.
      if (this.powerOn && this.blackoutZones.get(zoneOf(tl.zone))) {
        const dying = seed > 0.5 && Math.sin(t * 43 + seed * 60) > 0.86;
        on = dying ? 0.3 : 0.03;
      }
      if (flick > 0) {
        const dip = Math.sin(t * 55 + seed * 100) > 0.4 ? 1 - flick * (reduced ? 0.3 : 0.85) : 1;
        on *= dip;
      }
      const v = Math.max(0.02, on);
      tl.material.color.setRGB(0.62 * v, 0.68 * v, 0.63 * v);
    });
    for (const el of this.school.emergencyLights) {
      // V0.5.1 — emergency bulbs are practical lights: they are brightest during
      // a blackout, because that is exactly when the player needs a way out.
      const pulse = 0.72 + Math.sin(t * 2.2) * 0.22;
      const v = this.powerOn ? 0.4 : pulse;
      el.material.color.setRGB(0.48 * v, 0.1 * v, 0.1 * v);
    }
    if (this.powerOn && this.generatorLight.intensity < 9) this.generatorLight.intensity = Math.min(9, this.generatorLight.intensity + dt * 4);
    // Standby LEDs stay lit whether or not the generator is running.
    if (!this.powerOn && this.generatorLight.intensity < 1.6) this.generatorLight.intensity = 1.6;

    // V0.3 level doors + fixtures + weather.
    if (this.levels) {
      for (const handle of this.levels.doors.values()) {
        const target = (handle.leaf.userData.target as number | undefined) ?? 0;
        const parent = handle.leaf.parent as THREE.Group | null;
        if (parent) parent.rotation.y += (target - parent.rotation.y) * Math.min(1, dt * 5);
      }
      // Keep the same lamp in each slot across changes of distance order.
      if(this.fixtureFrame%6===0){
        const near=this.levels.lights.map(l=>({l,d:(l.x-cameraPos.x)**2+(l.z-cameraPos.z)**2+(l.y-cameraPos.y)**2}))
          .filter(o=>o.d<=260).sort((a,b)=>a.d-b.d).slice(0,this.levelLightBudget).map(o=>o.l);
        for(const [i,pl] of this.levelPointLights.entries()){
          pl.visible=i<this.levelLightBudget;
          const k=near.indexOf(pl.userData.fixture);
          pl.userData.retained=pl.visible&&k>=0;
          if(pl.userData.retained)near.splice(k,1);
        }
        for(const pl of this.levelPointLights)if(pl.visible&&!pl.userData.retained)pl.userData.next=near.shift();
      }
      const blackoutLevel = this.blackoutZones.size > 0;
      this.levelPointLights.forEach(pl=>{
        if(!pl.visible)return;
        const blend=1-Math.exp(-dt*13);
        if(!pl.userData.retained){
          pl.intensity*=1-blend;
          if(pl.intensity>.04||!pl.userData.next)return;
          const l=pl.userData.fixture=pl.userData.next;
          pl.position.set(l.x,l.y,l.z);pl.color.setHex(l.color);
          pl.userData.retained=true;
        }
        const n={l:pl.userData.fixture};
        const base=this.powerOn?n.l.intensity:n.l.intensity*.06;
        const flick=reduced?1:.98+Math.sin(time*7+n.l.seed*40)*.02;
        pl.intensity+=(base*flick*(blackoutLevel&&!this.powerOn?.5:1)*7.4-pl.intensity)*blend;
        const matl = (n.l.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (matl && matl.color) {
          const v = this.powerOn ? 1 : 0.25;
          matl.color.setRGB(
            ((n.l.color >> 16) & 255) / 255 * v,
            ((n.l.color >> 8) & 255) / 255 * v,
            (n.l.color & 255) / 255 * v,
          );
        }
      });
    }
    if (this.rain && this.rain.visible) {
      const pos = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const fall = 14 * dt * (0.6 + this.rainIntensity);
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= fall;
        if (arr[i + 1] < 0) {
          arr[i + 1] = 18;
          arr[i] = cameraPos.x + (Math.random() - 0.5) * 70;
          arr[i + 2] = cameraPos.z + (Math.random() - 0.5) * 70;
        }
      }
      pos.needsUpdate = true;
    }

    // Keep a constant shader light count. Fade old assignments out before
    // relocating fixtures so crossing a distance tie cannot flash a wall.
    if((this.fixtureFrame++%6)===0){
      const nearest=this.school.tubeLights.map(t=>({t,d:(t.x-cameraPos.x)**2+(t.z-cameraPos.z)**2}))
       .filter(o=>o.d<220).sort((a,b)=>a.d-b.d).slice(0,this.tubePointLights.length).map(o=>o.t);
      for(const pl of this.tubePointLights){
        const i=nearest.indexOf(pl.userData.fixture);
        pl.userData.retained=i>=0;
        if(i>=0)nearest.splice(i,1);
      }
      for(const pl of this.tubePointLights)if(!pl.userData.retained)pl.userData.next=nearest.shift();
    }
    for(const pl of this.tubePointLights){
      pl.visible=true;
      if(!pl.userData.retained&&pl.intensity<.06){
        const t=pl.userData.fixture=pl.userData.next;
        if(t){pl.position.set(t.x,t.y-.3,t.z);pl.userData.retained=true}
      }
      const target=pl.userData.retained?(this.powerOn?14:.24)*this.settings.accessibility.brightness:0;
      pl.intensity+=(target-pl.intensity)*(1-Math.exp(-dt*13));
    }

    // Room-based visibility culling.
    const rd = this.settings.graphics.renderDistance;
    for (const zone of this.school.zones) {
      // Distance from camera to the zone's AABB.
      const dx = Math.max(zone.minX - cameraPos.x, 0, cameraPos.x - zone.maxX);
      const dz = Math.max(zone.minZ - cameraPos.z, 0, cameraPos.z - zone.maxZ);
      const dist = Math.hypot(dx, dz);
      // The sealed roof deck occludes all ground furnishings. Keep the shell.
      zone.group.visible = zone.id==='exterior'||(cameraPos.y<8.35 && dist<rd+6);
    }

    // Dust drift.
    if (this.dust && this.dust.visible && this.dustVel) {
      const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - this.dustVel[i] * dt * 0.3;
        if (y < 0.1) y = 3.2;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
  }

  private updateMenu(dt: number, time: number): void {
    // Slow dolly down the corridor with a gentle sway.
    const cam = this.camera;
    if (!this.settings.accessibility.reducedMotion) {
      cam.position.z = 14 - ((time * 0.55) % 16);
      cam.position.x = Math.sin(time * 0.4) * 0.35;
      cam.position.y = 1.55 + Math.sin(time * 0.8) * 0.03;
      cam.rotation.y = Math.sin(time * 0.23) * 0.08;
    } else {
      cam.position.set(0, 1.55, 12);
      cam.rotation.set(0, 0, 0);
    }
    const reduced = this.settings.accessibility.reducedFlashing;
    for (const l of this.menuLights) {
      const n = Math.sin(time * 31 + l.seed * 80) * Math.sin(time * 7.3 + l.seed * 20);
      const dim = n > 0.75 ? (reduced ? 0.5 : 0.06) : 1;
      l.material.color.setRGB(0.68 * dim, 0.74 * dim, 0.69 * dim);
    }
    // Occasional silhouette at the end of the corridor.
    this.menuSilhouetteTimer -= dt;
    if (this.menuSilhouette) {
      if (this.menuSilhouetteTimer <= 0 && this.menuSilhouetteTimer > -2.2) {
        this.menuSilhouette.visible = true;
      } else if (this.menuSilhouetteTimer <= -2.2) {
        this.menuSilhouette.visible = false;
        this.menuSilhouetteTimer = 16 + Math.random() * 22;
      }
    }
    // Moonlight flicker through broken windows (lightning does global flash).
  }

  onLightning: (() => void) | null = null;

  // ------------------------------------------------------------------
  // Flashlight
  // ------------------------------------------------------------------

  /** V0.2: apply the authoritative blackout zone set. */
  setBlackoutZones(active: Iterable<string>): void {
    this.blackoutZones.clear();
    for (const z of active) this.blackoutZones.set(z, true);
  }

  /** Flashlight beam profiles. BOOST is bright but burns battery fast. */
  static readonly BEAMS = {
    low: { intensity: 13, distance: 17, angle: Math.PI / 5.6 },
    normal: { intensity: 22, distance: 26, angle: Math.PI / 4.6 },
    boost: { intensity: 34, distance: 34, angle: Math.PI / 4.1 },
    emergency: { intensity: 6, distance: 7, angle: Math.PI / 3.4 },
  } as const;

  setKit(i:number){this.flashLight.color.setHex((KITS[i]??KITS[0]).beam);}
  setFlashlight(
    on: boolean,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    mode: 'low' | 'normal' | 'boost' | 'emergency' = 'normal',
  ): void {
    const b = this.settings.accessibility.brightness;
    const beam = World.BEAMS[mode] ?? World.BEAMS.normal;
    this.flashLight.visible = true;
    this.flashLight.intensity = on ? beam.intensity * (.32+.98*b) * (mode==='emergency'?2.0:3.72) : 0;
    this.flashLight.distance = beam.distance * 1.24;
    this.flashLight.angle = beam.angle;
    if (on) {
      this.flashLight.position.copy(pos);
      this.flashLight.position.y -= 0.1;
      this.flashLight.position.x += dir.x * 0.2;
      this.flashLight.position.z += dir.z * 0.2;
      const d = dir.lengthSq() > 0.0001 ? dir.clone().normalize() : new THREE.Vector3(0, 0, -1);
      this.flashTarget.position.copy(pos).addScaledVector(d, 7);
    }
  }

  /** Scale the live beam (ghost interference, dying battery). 0..1.5. */
  scaleFlashlight(mul: number): void {
    if (this.flashLight.visible) this.flashLight.intensity *= Math.max(0, Math.min(1.5, mul));
  }

  // ------------------------------------------------------------------

  disposeWorld(): void {
    this.scene.background=null;
    this.braces.clear();
    if (this.school) {
      this.scene.remove(this.school.root);
      disposeObject(this.school.root);
      this.school = null;
    }
    if (this.menuCorridor) {
      this.scene.remove(this.menuCorridor);
      disposeObject(this.menuCorridor);
      this.menuCorridor = null;
      this.menuLights = [];
      this.menuSilhouette = null;
    }
    if (this.dust) {
      this.scene.remove(this.dust);
      disposeObject(this.dust);
      this.dust = null;
      this.dustVel = null;
    }
    this.generatorLight.intensity = 0;
    this.powerOn = false;
    this.fanSpeedTarget = 0;
    this.flickerLevel = 0;
    this.updateSilhouettes(Infinity);
    if(this.levels)this.buildExtraLevels(['ground']);
    this.roomPortals=[];
  }

  /** Temporary silhouette figures (paranormal event). */
  silhouettes = new Map<THREE.Mesh, number>();

  spawnSilhouette(x: number, z: number, duration: number): void {
    const m = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.28, 1.35, 3, 8),
      new THREE.MeshBasicMaterial({ color: 0x020304 }),
    );
    m.position.set(x, 0.98, z);
    this.scene.add(m);
    this.silhouettes.set(m, duration);
  }

  updateSilhouettes(dt: number): void {
    for (const [m, t] of this.silhouettes) {
      if (t - dt <= 0) {
        this.scene.remove(m);
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        this.silhouettes.delete(m);
      } else {
        this.silhouettes.set(m, t - dt);
      }
    }
  }
}
