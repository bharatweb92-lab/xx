import * as BABYLON from '@babylonjs/core';
import { World, groundHeight, POIS, SPAWN, CHUNK, ROAD, isUrban } from './World';
import { buildHumanoid, Humanoid, Pedestrian, PED_OUTFITS } from './Characters';
import { buildVehicleMesh, ArcadeVehicle, TRAFFIC_KINDS, TRAFFIC_COLORS, specFor } from './Vehicles';
import { Controls } from './Controls';
import { NetClient, RemotePlayer } from './Net';
import { MissionManager, Mission } from './Missions';
import { Profile, VEHICLE_CATALOG, addXp, saveProfile, fmtCash } from './Profile';
import { GameAudio } from './Audio';

export interface GameCallbacks {
  toast: (msg: string) => void;
  bigMsg: (text: string, kind: 'gold' | 'bad' | 'good') => void;
  nova: (msg: string) => void;
  chat: (from: string, text: string, id: string) => void;
  onRoom: () => void;
}
export interface HudState {
  health: number; armor: number; stamina: number; cash: number; level: number; xp01: number;
  stars: number; clock: string; weatherLabel: string;
  objective: { title: string; sub: string; timer: string } | null;
  wantedMsg: string; chaos: string;
  prompt: { key: string; text: string } | null;
  driving: boolean; speedKmh: number; gear: string; vehHealth: number;
  aiming: boolean; wheelOpen: boolean; equipment: string;
}
export interface ScreenMarker { x: number; y: number; label: string; kind: string; }
export interface MapBlip { x: number; z: number; kind: string; color: string; label: string; }

interface WorldVehicleEntry { veh: ArcadeVehicle; kind: string; traffic?: TrafficCar; parked: boolean; }
interface TrafficCar {
  entry: WorldVehicleEntry; route: BABYLON.Vector3[]; seg: number; speed: number; cruise: number; stopped: number;
}
interface PoliceUnit { veh: ArcadeVehicle; entry: WorldVehicleEntry; stuckT: number; reverseT: number; }
interface Projectile { mesh: BABYLON.Mesh; vel: BABYLON.Vector3; life: number; active: boolean; }

const CHAOS_LIST = ['low-gravity', 'super-speed', 'giant-jump', 'slippery-roads', 'vehicle-boost', 'moon-gravity', 'super-punch', 'invisible-friends'];
const WEATHER_LABEL: Record<string, string> = { clear: '☀ Clear', cloudy: '☁ Cloudy', rain: '🌧 Rain', storm: '⛈ Storm', fog: '🌫 Fog', sandstorm: '🌪 Sandstorm' };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function angleLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return a + d * clamp(t, 0, 1);
}
function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function softDotTexture(scene: BABYLON.Scene, name: string): BABYLON.Texture {
  const tex = new BABYLON.DynamicTexture(name, { width: 64, height: 64 }, scene, false);
  const g = tex.getContext() as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  tex.update(false); tex.hasAlpha = true;
  return tex;
}

export class Game {
  engine: BABYLON.Engine;
  scene: BABYLON.Scene;
  camera!: BABYLON.UniversalCamera;
  world: World;
  player: Humanoid;
  missions: MissionManager;
  net = new NetClient();
  mode: 'menu' | 'playing' = 'menu';
  paused = false;
  // player state
  pos = SPAWN.clone();
  heading = 0;
  velY = 0;
  onGround = true;
  health = 100; armor = 0; stamina = 100;
  inVehicle: ArcadeVehicle | null = null;
  inVehicleKind = '';
  camYaw = Math.PI; camPitch = 0.28; camMode = 0; // 0 third, 1 close, 2 first-person/hood
  crouchAmt = 0;
  attackCd = 0; blockHeld = false;
  equipment: 'fists' | 'blaster' = 'fists';
  ammo = 12; reloading = 0;
  wheelOpen = false;
  // world state
  timeOfDay = 17.8;
  weather = 'clear';
  chaos = '';
  chaosT = 0;
  superJump = false; invincible = false;
  wantedHeat = 0; stars = 0;
  private bustProgress = 0;
  private hideT = 0;
  private crimeCd: Record<string, number> = {};
  // entities
  private vehicles: WorldVehicleEntry[] = [];
  private traffic: TrafficCar[] = [];
  private peds: Pedestrian[] = [];
  private police: PoliceUnit[] = [];
  private remotes = new Map<string, { human: Humanoid; veh: ArcadeVehicle | null; kind: string; lastKind: string }>();
  private projectiles: Projectile[] = [];
  private remotePlayers: RemotePlayer[] = [];
  private serverSync = { timeOfDay: 12.5, weather: 'clear', chaos: '', mode: 'freeroam' };
  private garageVehicle: ArcadeVehicle | null = null;
  private markers: ScreenMarker[] = [];
  private hudT = 0;
  private menuAngle = 0;
  private netStateT = 0;
  private saveT = 0;
  private fpsEma = 60;
  private dynScale = 1;
  private lastFpsAdj = 0;
  private crimeSpeedCd = 0;
  private novaCd = new Map<string, number>();
  private engineOn = false;
  private hornCd = 0;
  private stuckWaterT = 0;
  passengerOf: { remoteId: string; kind: string; seat: number } | null = null;
  private lastUiUnlock = 0;
  private chaosHostT = 58;
  private teleportFxT = 0;
  private boatBeachCd = 0;
  currentRaceId = '';
  private raceWinnerShown = false;
  private rainPS: BABYLON.ParticleSystem | null = null;
  private smokePS: BABYLON.ParticleSystem | null = null;
  private dustPS: BABYLON.ParticleSystem | null = null;
  private camShake = 0;
  private disposed = false;
  lastPromptVehicle: WorldVehicleEntry | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    public profile: Profile,
    private controls: Controls,
    public audio: GameAudio,
    private cb: GameCallbacks,
  ) {
    this.engine = new BABYLON.Engine(canvas, true, { stencil: true }, true);
    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.55, 0.7, 0.95, 1);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.0022;
    this.scene.fogColor = new BABYLON.Color3(0.62, 0.74, 0.94);
    this.world = new World(this.scene);
    this.camera = new BABYLON.UniversalCamera('aowCam', new BABYLON.Vector3(0, 40, 140), this.scene);
    this.camera.setEnabled(true);
    this.camera.minZ = 0.1; this.camera.maxZ = 4500;
    this.scene.activeCamera = this.camera;
    this.missions = new MissionManager(this.scene);
    this.player = buildHumanoid(this.scene, profile.character);
    this.player.root.position.copyFrom(this.pos);
    this.armor = profile.armor || 0;
    this.initParticles();
    this.initProjectiles();
    this.seedTrafficAndPeds();
    this.seedBoats();
    for (let i = 0; i < 8; i++) this.spawnParkedCar(new BABYLON.Vector3(0, 0, 0), true);
    this.missions.generateOffers(this.pos);
    this.wireNet();
    this.applyQuality();
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyB' && this.mode === 'playing') this.toggleEquipment(); });
    document.addEventListener('pointerlockchange', () => {
      if (this.mode === 'playing' && !this.paused && !document.pointerLockElement && performance.now() - this.lastUiUnlock > 400 && !('ontouchstart' in window)) {
        (window as unknown as { __aowPause?: boolean }).__aowPause = true;
      }
    });
    this.scene.registerBeforeRender(() => { if (!this.disposed) this.frame(); });
    this.engine.runRenderLoop(() => { if (!this.disposed) this.scene.render(); });
    window.addEventListener('resize', () => this.engine.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.persist(); });
  }

  private initParticles() {
    const s = this.scene;
    const dot = softDotTexture(s, 'softDot');
    // rain
    this.rainPS = new BABYLON.ParticleSystem('rain', 900, s);
    this.rainPS.particleTexture = dot;
    this.rainPS.emitter = new BABYLON.Vector3(0, 30, 0);
    this.rainPS.minEmitBox = new BABYLON.Vector3(-38, 0, -38);
    this.rainPS.maxEmitBox = new BABYLON.Vector3(38, 6, 38);
    this.rainPS.direction1 = new BABYLON.Vector3(-1.5, -26, -0.5);
    this.rainPS.direction2 = new BABYLON.Vector3(1.5, -20, 0.5);
    this.rainPS.minLifeTime = 0.5; this.rainPS.maxLifeTime = 0.75;
    this.rainPS.minSize = 0.25; this.rainPS.maxSize = 0.5;
    this.rainPS.color1 = new BABYLON.Color4(0.65, 0.78, 0.95, 0.55);
    this.rainPS.color2 = new BABYLON.Color4(0.8, 0.9, 1, 0.4);
    this.rainPS.colorDead = new BABYLON.Color4(0.6, 0.7, 0.9, 0);
    this.rainPS.emitRate = 0; this.rainPS
    this.rainPS.start();
    // vehicle smoke (damage)
    this.smokePS = new BABYLON.ParticleSystem('vehSmoke', 220, s);
    this.smokePS.particleTexture = dot;
    this.smokePS.emitter = new BABYLON.Vector3(0, 1.2, 0);
    this.smokePS.minEmitBox = new BABYLON.Vector3(-0.2, 0, -0.2);
    this.smokePS.maxEmitBox = new BABYLON.Vector3(0.2, 0.3, 0.2);
    this.smokePS.direction1 = new BABYLON.Vector3(-0.4, 1.6, -0.4);
    this.smokePS.direction2 = new BABYLON.Vector3(0.4, 2.6, 0.4);
    this.smokePS.minLifeTime = 0.5; this.smokePS.maxLifeTime = 1.4;
    this.smokePS.minSize = 0.4; this.smokePS.maxSize = 1.5;
    this.smokePS.color1 = new BABYLON.Color4(0.25, 0.25, 0.27, 0.7);
    this.smokePS.color2 = new BABYLON.Color4(0.45, 0.45, 0.48, 0.5);
    this.smokePS.colorDead = new BABYLON.Color4(0.6, 0.6, 0.62, 0);
    this.smokePS.emitRate = 0; this.smokePS
    this.smokePS.start();
    // dust / tire smoke
    this.dustPS = new BABYLON.ParticleSystem('dust', 300, s);
    this.dustPS.particleTexture = dot;
    this.dustPS.emitter = new BABYLON.Vector3(0, 0.4, 0);
    this.dustPS.minEmitBox = new BABYLON.Vector3(-0.8, 0, -0.6);
    this.dustPS.maxEmitBox = new BABYLON.Vector3(0.8, 0.3, 0.6);
    this.dustPS.direction1 = new BABYLON.Vector3(-0.6, 0.7, -1.2);
    this.dustPS.direction2 = new BABYLON.Vector3(0.6, 1.3, -0.4);
    this.dustPS.minLifeTime = 0.35; this.dustPS.maxLifeTime = 0.9;
    this.dustPS.minSize = 0.5; this.dustPS.maxSize = 1.8;
    this.dustPS.color1 = new BABYLON.Color4(0.75, 0.7, 0.6, 0.5);
    this.dustPS.color2 = new BABYLON.Color4(0.6, 0.58, 0.52, 0.4);
    this.dustPS.colorDead = new BABYLON.Color4(0.7, 0.68, 0.62, 0);
    this.dustPS.emitRate = 0; this.dustPS
    this.dustPS.start();
  }
  private initProjectiles() {
    const mat = new BABYLON.StandardMaterial('boltMat', this.scene);
    mat.emissiveColor = new BABYLON.Color3(0.4, 1.6, 2.2); mat.diffuseColor = new BABYLON.Color3(0.1, 0.4, 0.6);
    mat.disableLighting = true;
    for (let i = 0; i < 10; i++) {
      const m = BABYLON.MeshBuilder.CreateSphere('bolt', { diameter: 0.22, segments: 8 }, this.scene);
      m.material = mat; m.isPickable = false; m.setEnabled(false);
      this.projectiles.push({ mesh: m, vel: BABYLON.Vector3.Zero(), life: 0, active: false });
    }
  }

  // ---------------- net wiring ----------------
  private wireNet() {
    this.net.events.onSnapshot = (players, server) => {
      this.remotePlayers = players;
      this.serverSync = server;
      const now = performance.now();
      for (const rp of players) {
        rp.tx = rp.px; rp.ty = rp.py; rp.tz = rp.pz; rp.theading = rp.heading;
        rp.lastSeen = now;
        this.ensureRemote(rp);
      }
      // remove departed remotes
      const ids = new Set(players.map(p => p.id));
      for (const [id, r] of [...this.remotes.entries()]) if (!ids.has(id)) {
        r.human.dispose(); r.veh?.dispose(); this.remotes.delete(id);
      }
    };
    this.net.events.onChat = (from, text, id) => this.cb.chat(from, text, id);
    this.net.events.onRoom = () => this.cb.onRoom();
    this.net.events.onError = (m) => this.cb.toast(m);
    this.net.events.onStatus = (st) => { if (st === 'disconnected' && this.mode === 'playing') this.cb.toast('Connection lost — reconnecting… your progress is safe.'); };
    this.net.events.onAdmin = (cmd, arg) => this.applyAdmin(cmd, arg, false);
    this.net.events.onEvent = (kind, payload) => this.applyNetEvent(kind, payload as Record<string, unknown>);
  }
  private applyNetEvent(kind: string, payload: Record<string, unknown>) {
    if (kind === 'race-start' && payload && Array.isArray(payload.checkpoints)) {
      const pts = payload.checkpoints as { x: number; z: number }[];
      if (!pts.length) return;
      if (this.missions.current) this.missions.abandon();
      this.currentRaceId = String(payload.raceId || '');
      this.raceWinnerShown = false;
      const m: Mission = {
        id: -Math.floor(Math.random() * 1e6), type: 'race', crewRaceId: this.currentRaceId,
        title: 'Crew Race 🏁',
        desc: `Hosted by ${String(payload.name || 'your host')} — first to the finish wins the bragging rights (and +$${Number(payload.reward || 2500)}).`,
        stages: pts.map((p, i) => ({ x: p.x, z: p.z, label: `Checkpoint ${i + 1}/${pts.length}` })),
        stage: 0, elapsed: 0, reward: Number(payload.reward || 2500), xp: 70, timeLimit: 600, vehicleRecommended: true,
      };
      this.missions.accept(m);
      this.cb.bigMsg('🏁 CREW RACE!', 'gold');
      this.novaSay('race', 'Crew race started. Follow the orange beacon — checkpoints are synced for everyone.');
      this.audio.wanted();
    } else if (kind === 'race-finish' && payload && typeof payload.name === 'string') {
      const t = Math.round(Number(payload.timeSec || 0));
      this.cb.toast(`🏁 ${payload.name} finished the crew race in ${t}s!`);
      if (!this.raceWinnerShown) { this.raceWinnerShown = true; this.cb.bigMsg(`🏆 ${payload.name} WINS THE CREW RACE!`, 'gold'); this.audio.missionWin(); }
    } else if (kind === 'teleport-to-host' && payload && typeof payload.x === 'number') {
      this.teleportPlayer(new BABYLON.Vector3(payload.x as number, 0, payload.z as number), payload.heading as number);
      this.cb.toast('📍 Teleported to the host.');
    }
  }
  private ensureRemote(rp: RemotePlayer) {
    let r = this.remotes.get(rp.id);
    if (!r) {
      const human = buildHumanoid(this.scene, { skin: rp.skin, shirt: rp.shirt, pants: rp.pants, hair: rp.hair, shoes: '#dddddd', hairStyle: rp.hairStyle, glasses: rp.glasses, jacket: rp.jacket, helmet: rp.helmet });
      r = { human, veh: null, kind: '', lastKind: '' };
      this.remotes.set(rp.id, r);
    }
    // refresh outfit if changed
    const o = r.human.opts;
    if (o.shirt !== rp.shirt || o.skin !== rp.skin || o.pants !== rp.pants || o.hair !== rp.hair || o.hairStyle !== rp.hairStyle || o.glasses !== rp.glasses || o.helmet !== rp.helmet || o.jacket !== rp.jacket) {
      r.human.applyOptions({ skin: rp.skin, shirt: rp.shirt, pants: rp.pants, hair: rp.hair, shoes: '#dddddd', hairStyle: rp.hairStyle, glasses: rp.glasses, jacket: rp.jacket, helmet: rp.helmet });
    }
    const wantKind = rp.seat > 0 ? '' : (rp.vehicle || '');
    if (wantKind && wantKind !== r.lastKind) {
      r.veh?.dispose();
      r.veh = new ArcadeVehicle(buildVehicleMesh(this.scene, wantKind, rp.color || '#888888'));
      r.lastKind = wantKind;
    }
    if (!wantKind && r.lastKind !== '') { /* keep parked vehicle visible where they left it */ r.lastKind = ''; }
  }
  isHost(): boolean { return !!this.net.room && this.net.myId === this.net.room.hostId; }
  roomCode(): string { return this.net.room?.code || ''; }

  // ---------------- quality ----------------
  applyQuality() {
    const st = this.profile.settings;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (st.quality === 'low') { this.engine.setHardwareScalingLevel(dpr * 1.6); this.world.radiusChunks = 1; }
    else if (st.quality === 'medium') { this.engine.setHardwareScalingLevel(dpr * 1.15); this.world.radiusChunks = 2; }
    else if (st.quality === 'high') { this.engine.setHardwareScalingLevel(1); this.world.radiusChunks = 2; }
    else { this.engine.setHardwareScalingLevel(dpr * 1.25); this.world.radiusChunks = 2; } // auto starts medium, adapts
    if (st.battery) { this.engine.setHardwareScalingLevel(Math.max(this.engine.getHardwareScalingLevel(), dpr * 1.8)); this.world.radiusChunks = 1; }
    this.world.enableShadows(st.shadows !== 'off' && !st.battery);
    this.dynScale = this.engine.getHardwareScalingLevel();
  }
  private adaptiveQuality(dt: number) {
    if (this.profile.settings.quality !== 'auto') return;
    this.lastFpsAdj += dt;
    if (this.lastFpsAdj < 2.5) return;
    this.lastFpsAdj = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const maxScale = this.profile.settings.battery ? dpr * 2.2 : dpr * 1.9;
    if (this.fpsEma < 42 && this.dynScale < maxScale) this.dynScale = Math.min(maxScale, this.dynScale + 0.18);
    else if (this.fpsEma > 57 && this.dynScale > 1) this.dynScale = Math.max(1, this.dynScale - 0.12);
    else return;
    this.engine.setHardwareScalingLevel(this.dynScale);
    this.world.radiusChunks = this.fpsEma < 38 ? 1 : 2;
  }

  // ---------------- public actions (UI) ----------------
  startPlay() {
    this.mode = 'playing';
    this.paused = false;
    this.controls.lockPointer();
    this.audio.init();
    this.audio.open();
    this.cb.nova(`Welcome back, ${this.profile.character.name}. Your crew is ready — open the phone (P) for jobs.`);
    this.persist();
  }
  quitToMenu() {
    if (this.inVehicle) this.exitVehicle(true);
    this.mode = 'menu';
    this.controls.unlockPointer();
    this.persist();
  }
  setPaused(p: boolean) {
    this.paused = p;
    if (p) { this.controls.unlockPointer(); this.audio.engine(false, 0); }
    else if (this.mode === 'playing') this.controls.lockPointer();
  }
  cycleCamera() {
    this.camMode = (this.camMode + 1) % 3;
    this.cb.toast(['🎥 Third-person camera', '🎥 Close camera', '🎥 First-person camera'][this.camMode]);
  }
  toggleEquipment() {
    this.equipment = this.equipment === 'fists' ? 'blaster' : 'fists';
    if (this.equipment === 'blaster') this.ammo = Math.max(this.ammo, 12);
    this.cb.toast(this.equipment === 'blaster' ? '🔫 Stunt blaster equipped (foam bolts — non-graphic!)' : '👊 Fists equipped');
  }
  setEquipment(eq: 'fists' | 'blaster') {
    if (this.equipment !== eq) this.toggleEquipment();
    this.wheelOpen = false;
  }
  doEmote(name: string) {
    this.player.emote(name);
    if (this.net.connected) this.net.sendState({ emote: name });
    this.audio.click();
  }
  refreshPlayerAppearance() { this.player.applyOptions(this.profile.character); }
  healPlayer() { this.health = 100; this.armor = Math.max(this.armor, 50); }
  private persist() {
    this.profile.armor = Math.round(this.armor);
    saveProfile(this.profile);
  }

  spawnGarageVehicle() {
    const kind = this.profile.selectedVehicle;
    const color = this.profile.vehiclePaints[kind] || '#1677FF';
    const fwd = new BABYLON.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const at = this.pos.add(fwd.scale(6));
    at.y = groundHeight(at.x, at.z);
    if (this.garageVehicle) {
      this.garageVehicle.setPos(at, this.heading);
      this.garageVehicle.health = Math.max(this.garageVehicle.health, 0.85);
    } else {
      const veh = new ArcadeVehicle(buildVehicleMesh(this.scene, kind, color));
      veh.setPos(at, this.heading);
      this.garageVehicle = veh;
      this.vehicles.push({ veh, kind, parked: true });
    }
    this.cb.toast(`🚗 Your ${VEHICLE_CATALOG[kind]?.name || kind} is here. Press F to drive.`);
    this.audio.horn();
  }
  /** Spawn any catalog vehicle near the player (garage spawn / missions). Returns the vehicle. */
  spawnVehicleAt(kind: string, color: string, at: BABYLON.Vector3, heading: number): ArcadeVehicle {
    const veh = new ArcadeVehicle(buildVehicleMesh(this.scene, kind, color));
    const p = at.clone(); p.y = groundHeight(p.x, p.z);
    veh.setPos(p, heading);
    this.vehicles.push({ veh, kind, parked: true });
    return veh;
  }
  acceptMission(m: Mission) {
    if (this.missions.current) { this.cb.toast('Finish your current job first — or abandon it from the phone.'); return; }
    this.missions.accept(m);
    this.cb.toast(`🎯 ${m.title}: ${m.desc}`);
    this.cb.nova(`Job accepted: ${m.title}. ${m.vehicleRecommended ? 'Grab a vehicle.' : 'On foot is fine.'}`);
    if (m.type === 'recovery') {
      const st = m.stages[0];
      this.spawnVehicleAt(['sports', 'sedan', 'suv', 'supercar'][Math.floor(Math.random() * 4)], ['#FF7433', '#00E5FF', '#ffd32a', '#ff4757'][Math.floor(Math.random() * 4)], new BABYLON.Vector3(st.x, 0, st.z), Math.random() * Math.PI * 2);
      this.cb.nova('Recovery vehicle located. Bring it back to AOW Garage — and yes, you can keep the memories.');
    }
    this.audio.open();
  }
  abandonMission() {
    if (!this.missions.current) return;
    this.missions.abandon();
    this.cb.toast('Job abandoned. NOVA has lined up new work.');
  }
  private completeMission(m: Mission) {
    const reward = m.reward;
    this.profile.cash += reward;
    this.profile.stats.earned += reward;
    if (m.type === 'race') this.profile.stats.races++;
    else this.profile.stats.missions++;
    const leveled = addXp(this.profile, m.xp);
    this.cb.bigMsg(`✓ ${m.title.toUpperCase()}\n+${fmtCash(reward)}`, 'gold');
    this.audio.missionWin(); this.audio.cash();
    if (leveled) { this.cb.bigMsg(`LEVEL UP! LV ${this.profile.level}`, 'good'); this.audio.levelUp(); }
    this.cb.nova(`Mission completed successfully. +${fmtCash(reward)} banked.`);
    this.missions.suggest(this.pos);
    this.persist();
  }

  // ---------------- founder / host admin ----------------
  applyAdmin(cmd: string, arg: string, fromLocal: boolean) {
    const [c, a] = cmd.includes(':') ? cmd.split(':') : [cmd, arg];
    const v = a || arg;
    switch (c) {
      case 'weather': this.setWeather(v || 'clear', fromLocal); break;
      case 'time': { const h = parseFloat(v); if (Number.isFinite(h)) this.timeOfDay = ((h % 24) + 24) % 24; this.cb.toast(`🕐 Time set to ${String(Math.floor(this.timeOfDay)).padStart(2, '0')}:00`); break; }
      case 'chaos': this.setChaos(v && CHAOS_LIST.includes(v) ? v : CHAOS_LIST[Math.floor(Math.random() * CHAOS_LIST.length)]); break;
      case 'chaosset': this.setChaos(v); break;
      case 'heal': this.healPlayer(); this.cb.toast('✚ Health restored'); break;
      case 'repair': if (this.inVehicle) { this.inVehicle.health = 1; this.cb.toast('🔧 Vehicle repaired'); } else this.cb.toast('Get in a vehicle first.'); break;
      case 'money': this.profile.sandboxCash += 50000; this.cb.toast(`💰 Sandbox +$50,000 (sandbox balance $${this.profile.sandboxCash.toLocaleString()})`); break;
      case 'wanted0': this.wantedHeat = 0; this.stars = 0; this.cb.toast('🕊 Wanted cleared (sandbox)'); break;
      case 'wanted6': this.setWanted(6); this.cb.toast('🚓 MAXIMUM WANTED — good luck, founder.'); break;
      case 'traffic': for (let i = 0; i < 6; i++) this.spawnTrafficNear(true); this.cb.toast('🚗 Traffic burst spawned'); break;
      case 'superjump': this.superJump = !this.superJump; this.cb.toast(`🦘 Super jump ${this.superJump ? 'ON' : 'OFF'}`); break;
      case 'invincible': this.invincible = !this.invincible; this.cb.toast(`🛡 Invincible ${this.invincible ? 'ON' : 'OFF'}`); break;
      case 'race': {
        if (this.net.connected && this.net.room) {
          if (!this.isHost()) { this.cb.toast('Only the host can start a crew race.'); break; }
          this.net.sendEvent('race-start', {
            raceId: Math.random().toString(36).slice(2, 8),
            name: this.profile.character.name,
            checkpoints: this.raceCheckpoints(),
            reward: 2500,
          });
          this.cb.toast('🏁 Crew race sent to the room!');
        } else {
          this.applyNetEvent('race-start', { raceId: 'local1', name: this.profile.character.name, checkpoints: this.raceCheckpoints(), reward: 2500 });
        }
        break;
      }
      case 'teleportcrew': {
        this.net.sendEvent('teleport-to-host', { x: this.pos.x, z: this.pos.z, heading: this.heading });
        this.cb.toast('📍 Crew teleport sent.');
        break;
      }
    }
    void fromLocal;
  }
  founderAction(cmd: string) {
    // Hosts broadcast through the server so the whole room shares weather/time/chaos etc.
    const [c, a] = cmd.includes(':') ? cmd.split(':') : [cmd, ''];
    if (this.net.connected && this.net.room && (c === 'weather' || c === 'time' || c === 'chaos' || c === 'teleportcrew' || c === 'chaosset')) {
      if (this.isHost()) {
        if (c === 'weather') this.net.sendAdmin('weather', a);
        else if (c === 'time') this.net.sendAdmin('time', a);
        else if (c === 'chaos') this.net.sendAdmin('chaos', '');
        else if (c === 'teleportcrew') this.applyAdmin(cmd, '', true);
        return; // server echo applies it everywhere incl. us
      }
      this.cb.toast('Only the room host can run shared controls. Local sandbox tools still work.');
    }
    this.applyAdmin(cmd, a, true);
    if (c === 'chaos' && this.net.connected && this.isHost()) this.net.sendAdmin('chaos', '');
  }
  setWeather(w: string, announce = true) {
    if (!['clear', 'cloudy', 'rain', 'storm', 'fog', 'sandstorm'].includes(w)) w = 'clear';
    this.weather = w;
    if (announce) this.cb.toast(`${WEATHER_LABEL[w]} — weather updated`);
  }
  setChaos(name: string) {
    this.chaos = name;
    this.chaosT = 45;
    const label = name.replace(/-/g, ' ').toUpperCase();
    this.cb.bigMsg(`🎲 CHAOS: ${label}!`, 'gold');
    this.cb.nova(`Chaos modifier active: ${label}. Hold on to your crew!`);
    this.audio.wanted();
  }
  private setWanted(stars: number) {
    const thresholds = [0, 30, 80, 150, 250, 400, 600];
    this.wantedHeat = Math.max(thresholds[stars] + 1, this.wantedHeat + (stars === 0 ? -9999 : 0));
    if (stars === 0) this.wantedHeat = 0;
    this.stars = stars;
  }
  getStars(): number { return this.stars; }
  addCrime(kind: string, points: number) {
    if (this.invincible && kind === 'speeding') return;
    const now = performance.now() / 1000;
    if (this.crimeCd[kind] && now - this.crimeCd[kind] < 4) return;
    this.crimeCd[kind] = now;
    const before = this.stars;
    this.wantedHeat += points;
    const thresholds = [30, 80, 150, 250, 400, 600];
    this.stars = thresholds.filter(t => this.wantedHeat >= t).length;
    if (this.stars > before) {
      this.audio.wanted();
      if (this.stars >= 3) this.novaSay('police', 'Police activity detected. Lose them — break line of sight and stay calm.');
      else this.novaSay('police1', 'The police are taking interest. Ease off.');
    }
  }
  private novaSay(key: string, msg: string) {
    const now = performance.now() / 1000;
    if (this.novaCd.get(key) && now - this.novaCd.get(key)! < 25) return;
    this.novaCd.set(key, now);
    this.cb.nova(msg);
  }
  damagePlayer(amount: number, cause = '') {
    if (this.invincible || this.mode !== 'playing') return;
    let amt = amount;
    if (this.blockHeld) amt *= 0.3;
    if (this.armor > 0) { const absorbed = Math.min(this.armor, amt * 0.6); this.armor -= absorbed; amt -= absorbed; }
    this.health -= amt;
    this.camShake = Math.min(0.5, this.camShake + amt * 0.008);
    if (this.health <= 30 && this.health > 0) this.novaSay('health', 'Health warning: find a hospital or rest a moment — health regenerates slowly.');
    if (cause === 'crash') this.novaSay('veh', 'Vehicle condition critical. Repair it at AOW Garage.');
    if (this.health <= 0) this.wasted();
  }
  private wasted() {
    this.audio.missionFail();
    this.cb.bigMsg('WASTED', 'bad');
    const fine = 300;
    this.profile.cash = Math.max(0, this.profile.cash - fine);
    this.health = 100; this.armor = 0;
    const h = POIS.find(p => p.id === 'hospital')!;
    if (this.inVehicle) this.exitVehicle(true);
    this.teleportPlayer(new BABYLON.Vector3(h.x + 16, 0, h.z + 16), Math.PI);
    this.wantedHeat = Math.max(0, this.wantedHeat - 120);
    this.recomputeStars();
    this.cb.toast(`You were patched up at City Hospital. -$${fine} medical bill.`);
    this.persist();
  }
  private busted() {
    this.profile.stats.arrests++;
    const fine = 500 + this.stars * 250;
    this.profile.cash = Math.max(0, this.profile.cash - fine);
    const h = POIS.find(p => p.id === 'police')!;
    this.audio.missionFail();
    this.cb.bigMsg('BUSTED', 'bad');
    if (this.inVehicle) this.exitVehicle(true);
    this.teleportPlayer(new BABYLON.Vector3(h.x + 20, 0, h.z + 16), 0);
    this.health = 100;
    this.wantedHeat = 0; this.stars = 0; this.bustProgress = 0;
    this.cb.toast(`Released after paying $${fine} bail. The crew stayed quiet.`);
    this.persist();
  }
  private recomputeStars() {
    const thresholds = [30, 80, 150, 250, 400, 600];
    this.stars = thresholds.filter(t => this.wantedHeat >= t).length;
  }
  teleportPlayer(at: BABYLON.Vector3, heading: number) {
    this.pos.set(at.x, groundHeight(at.x, at.z), at.z);
    this.heading = heading;
    this.velY = 0;
    this.player.root.position.copyFrom(this.pos);
    this.world.update(this.pos, 0);
  }

  // ---------------- spawning ----------------
  private seedTrafficAndPeds() {
    for (let i = 0; i < 14; i++) this.spawnTrafficNear(false, true);
    for (let i = 0; i < 14; i++) this.spawnPedNear(true);
  }
  private randomBlockNear(): { x: number; z: number } {
    const p = this.pos;
    const bx = Math.round(p.x / ROAD) * ROAD + 24 + (Math.random() < 0.5 ? -48 : 48) * Math.floor(Math.random() * 4 + 1);
    for (let tries = 0; tries < 10; tries++) {
      const x = p.x + (Math.random() - 0.5) * 380;
      const z = p.z + (Math.random() - 0.5) * 380;
      if (Math.abs(x) < 440 && Math.abs(z) < 440 && groundHeight(x, z) > -0.5) return { x: Math.round(x / ROAD) * ROAD + 24, z: Math.round(z / ROAD) * ROAD + 24 };
    }
    return { x: bx, z: p.z };
  }
  private seedBoats() {
    const spots: [number, number, number][] = [
      [-585, 120, -Math.PI / 2],   // end of Sunset Pier, heading out to sea
      [-480, -60, -Math.PI / 2],
      [-480, 260, -Math.PI / 2],
      [-665, 640, 2.4],            // AOW Island approach
      [-855, 800, 0.8],
    ];
    const cols = ['#FF7433', '#00B8D9', '#eef2f6', '#ffd32a', '#ff4757'];
    spots.forEach(([x, z, h], i) => {
      const veh = new ArcadeVehicle(buildVehicleMesh(this.scene, 'boat', cols[i % cols.length]));
      veh.setPos(new BABYLON.Vector3(x, 0, z), h);
      veh.pos.y = -1.42;
      veh.syncMesh();
      veh.mesh.root.rotation.x = 0; veh.mesh.root.rotation.z = 0;
      this.vehicles.push({ veh, kind: 'boat', parked: true });
    });
  }
  private spawnParkedCar(focus: BABYLON.Vector3, initial = false): boolean {
    for (let tries = 0; tries < 8; tries++) {
      const a = Math.random() * Math.PI * 2;
      const d = initial ? 40 + Math.random() * 200 : 70 + Math.random() * 220;
      const tx = focus.x + Math.cos(a) * d, tz = focus.z + Math.sin(a) * d;
      let x = 0, z = 0, heading = 0;
      if (Math.random() < 0.5) { // parked along a N-S road
        x = Math.round(tx / ROAD) * ROAD + (Math.random() < 0.5 ? -3.7 : 3.7);
        z = tz; heading = Math.random() < 0.5 ? 0 : Math.PI;
      } else { // parked along an E-W road
        z = Math.round(tz / ROAD) * ROAD + (Math.random() < 0.5 ? -3.7 : 3.7);
        x = tx; heading = Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2;
      }
      if (Math.abs(x) > 430 || Math.abs(z) > 430) continue;
      if (groundHeight(x, z) < -0.4) continue;
      const distFocus = Math.hypot(x - focus.x, z - focus.z);
      if (!initial && distFocus < 55) continue;
      if (this.vehicles.some(v => BABYLON.Vector3.DistanceSquared(v.veh.pos, new BABYLON.Vector3(x, 0, z)) < 36)) continue;
      const kinds = ['hatch', 'sedan', 'sedan', 'suv', 'auto', 'pickup', 'hatch'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const color = TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)];
      const veh = new ArcadeVehicle(buildVehicleMesh(this.scene, kind, color));
      veh.setPos(new BABYLON.Vector3(x, 0, z), heading);
      this.vehicles.push({ veh, kind, parked: true });
      return true;
    }
    return false;
  }
  private maintainParkedCars(dt: number, focus: BABYLON.Vector3) {
    const want = clamp(this.profile.settings.traffic, 6, 12);
    let count = 0;
    for (const e of [...this.vehicles]) {
      if (!e.parked || e.kind === 'boat' || e.veh === this.garageVehicle || e.veh === this.inVehicle) continue;
      count++;
      if (BABYLON.Vector3.DistanceSquared(e.veh.pos, focus) > 400 * 400) {
        e.veh.dispose();
        this.vehicles = this.vehicles.filter(v => v !== e);
        count--;
      }
    }
    if (count < want && Math.random() < dt * 2.2) this.spawnParkedCar(focus);
  }
  private raceCheckpoints(): { x: number; z: number }[] {
    const pts: { x: number; z: number }[] = [];
    let cx = this.pos.x, cz = this.pos.z;
    for (let i = 0; i < 4; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const a = Math.random() * Math.PI * 2;
        const d = 260 + Math.random() * 240;
        const px = Math.round((cx + Math.cos(a) * d) / ROAD) * ROAD + 5;
        const pz = Math.round((cz + Math.sin(a) * d) / ROAD) * ROAD + 5;
        if (Math.abs(px) > 900 || Math.abs(pz) > 900 || px < -320) continue;
        if (groundHeight(px, pz) < -0.5) continue;
        pts.push({ x: px, z: pz }); cx = px; cz = pz; break;
      }
    }
    return pts;
  }
  private spawnTrafficNear(burst = false, initial = false): boolean {
    const { x: cx, z: cz } = this.randomBlockNear();
    if (Math.hypot(cx - this.pos.x, cz - this.pos.z) < 25 && !initial) return false;
    const kind = TRAFFIC_KINDS[Math.floor(Math.random() * TRAFFIC_KINDS.length)];
    const color = TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)];
    const isTaxi = kind === 'taxi';
    const mesh = buildVehicleMesh(this.scene, kind, color, false, isTaxi);
    const veh = new ArcadeVehicle(mesh);
    const half = 24;
    const start = new BABYLON.Vector3(cx - half, groundHeight(cx - half, cz - half), cz - half);
    veh.setPos(start, Math.PI / 2);
    const entry: WorldVehicleEntry = { veh, kind, parked: false };
    const tc: TrafficCar = {
      entry, seg: 0, speed: 0, cruise: 6.5 + Math.random() * 3.5, stopped: 0,
      route: [
        new BABYLON.Vector3(cx - half, 0, cz - half), new BABYLON.Vector3(cx + half, 0, cz - half),
        new BABYLON.Vector3(cx + half, 0, cz + half), new BABYLON.Vector3(cx - half, 0, cz + half),
      ],
    };
    entry.traffic = tc;
    veh.pos.copyFrom(tc.route[0]); veh.pos.y = groundHeight(veh.pos.x, veh.pos.z); veh.syncMesh();
    this.vehicles.push(entry);
    this.traffic.push(tc);
    void burst;
    return true;
  }
  private spawnPedNear(initial = false): boolean {
    const { x: cx, z: cz } = this.randomBlockNear();
    if (Math.hypot(cx - this.pos.x, cz - this.pos.z) < 18 && !initial) return false;
    const outfit = PED_OUTFITS[Math.floor(Math.random() * PED_OUTFITS.length)];
    const human = buildHumanoid(this.scene, outfit);
    const ped = new Pedestrian(human);
    ped.speed = 1.15 + Math.random() * 0.7;
    ped.setRoute(cx, cz, 17.5);
    // start halfway along a random segment
    ped.pos.copyFrom(ped.route[ped.seg]).add(ped.route[(ped.seg + 1) % 4].subtract(ped.route[ped.seg]).scale(Math.random()));
    this.peds.push(ped);
    return true;
  }
  private removeTraffic(tc: TrafficCar) {
    tc.entry.veh.dispose();
    this.vehicles = this.vehicles.filter(v => v !== tc.entry);
    this.traffic = this.traffic.filter(t => t !== tc);
  }
  private removePed(ped: Pedestrian) {
    ped.dispose();
    this.peds = this.peds.filter(p => p !== ped);
  }

  // ---------------- main frame ----------------
  private lastT = performance.now();
  private frame() {
    const now = performance.now();
    let dt = (now - this.lastT) / 1000;
    this.lastT = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0) return;
    this.fpsEma = lerp(this.fpsEma, 1 / Math.max(dt, 0.001), 0.05);
    this.adaptiveQuality(dt);
    // stream the world around the camera focus
    const focus = this.mode === 'playing' ? (this.inVehicle ? this.inVehicle.pos : this.pos) : new BABYLON.Vector3(Math.cos(this.menuAngle) * 60, 0, Math.sin(this.menuAngle) * 60);
    this.world.update(focus, dt);

    if (this.mode === 'menu') this.updateMenu(dt);
    else if (!this.paused) this.updatePlaying(dt);

    this.updateEnvironment(dt);
    this.updateRemotes(dt);
    this.computeMarkers();
    this.hudT += dt;
    if (this.hudT > 0.08) { this.hudT = 0; this.pendingHud = this.buildHud(); }
    this.controls.clearEdges();
  }
  pendingHud: HudState | null = null;
  getHud(): HudState | null { return this.pendingHud; }
  getMarkers(): ScreenMarker[] { return this.markers; }
  getPerfText(): string {
    const lat = this.net.connected ? `${Math.round(this.net.latencyMs)}ms` : 'offline';
    return [
      `FPS ${this.fpsEma.toFixed(0)}  FRAME ${(1000 / Math.max(1, this.fpsEma)).toFixed(1)}ms`,
      `MESHES ${this.scene.meshes.length}  CHUNKS ${this.world.loadedCount()}`,
      `VEHICLES ${this.vehicles.length}  NPCs ${this.peds.length}  POLICE ${this.police.length}`,
      `NET ${lat}  SCALE ×${this.engine.getHardwareScalingLevel().toFixed(2)}`,
      `MODE ${this.weather} ${Math.floor(this.timeOfDay)}:${String(Math.floor((this.timeOfDay % 1) * 60)).padStart(2, '0')}${this.chaos ? '  CHAOS:' + this.chaos : ''}`,
    ].join('\n');
  }
  getMapBlips(forPhone: boolean): MapBlip[] {
    const blips: MapBlip[] = [];
    const t = this.missions.currentTarget();
    if (t) blips.push({ x: t.x, z: t.z, kind: 'mission', color: '#FF7433', label: 'Job' });
    for (const u of this.police) blips.push({ x: u.veh.pos.x, z: u.veh.pos.z, kind: 'police', color: '#ff5348', label: 'Police' });
    for (const rp of this.remotePlayers) blips.push({ x: rp.px, z: rp.pz, kind: 'crew', color: '#00E5FF', label: rp.name });
    if (forPhone) for (const p of POIS) blips.push({ x: p.x, z: p.z, kind: 'poi', color: p.color, label: p.name });
    return blips;
  }
  getPlayerList(): { id: string; name: string; host: boolean; online: boolean }[] {
    const list = [{ id: this.net.myId || 'you', name: this.profile.character.name + ' (you)', host: this.isHost(), online: true }];
    if (this.net.room) for (const p of this.net.room.players) if (p.id !== this.net.myId) list.push({ id: p.id, name: p.name, host: p.host, online: true });
    else for (const rp of this.remotePlayers) list.push({ id: rp.id, name: rp.name, host: false, online: true });
    return list;
  }

  private updateMenu(dt: number) {
    this.menuAngle += dt * 0.05;
        const cx = Math.cos(this.menuAngle) * 130, cz = Math.sin(this.menuAngle) * 130;
    const camPos = new BABYLON.Vector3(cx, 42 + Math.sin(this.menuAngle * 0.7) * 10, cz);
    this.placeCamera(camPos, new BABYLON.Vector3(0, 6, 0));
    this.player.update(dt, 'idle', 0, 0);
    this.simulateAmbient(dt, true);
    this.audio.siren(dt, 999, 0);
    this.audio.engine(false, 0);
  }
  private aimCamera(target: BABYLON.Vector3) {
    const view = BABYLON.Matrix.LookAtLH(this.camera.position, target, new BABYLON.Vector3(0, 1, 0));
    const world = view.clone().invert();
    const rot = world.getRotationMatrix();
    if (!this.camera.rotationQuaternion) this.camera.rotationQuaternion = BABYLON.Quaternion.Identity();
    BABYLON.Quaternion.FromRotationMatrixToRef(rot, this.camera.rotationQuaternion);
  }
  private placeCamera(pos: BABYLON.Vector3, target: BABYLON.Vector3) {
    this.camera.position.copyFrom(pos);
    this.aimCamera(target);
  }

  private updatePlaying(dt: number) {
    this.profile.stats.playSec += dt;
    this.saveT += dt;
    if (this.saveT > 12) { this.saveT = 0; this.persist(); }
    // time advances (48-minute in-game day) unless a synced server clock drives it
    const onlineSyncClock = this.net.connected && this.net.room && !this.isHost();
    if (!onlineSyncClock) this.timeOfDay = (this.timeOfDay + dt * (24 / 2880)) % 24;
    if (this.net.connected && this.net.room) {
      // host is source of truth for clock/weather/chaos via snapshots
      this.serverSync.timeOfDay = this.net.room ? this.serverSync.timeOfDay : this.timeOfDay;
      if (!this.isHost()) {
        this.timeOfDay = lerp(this.timeOfDay, this.serverSync.timeOfDay, 0.02);
        if (this.weather !== this.serverSync.weather) this.setWeather(this.serverSync.weather, false);
        if (this.chaos !== this.serverSync.chaos) { if (this.serverSync.chaos) this.setChaos(this.serverSync.chaos); else this.chaos = ''; }
      }
    }
    // host chaos timer (mode-gated)
    if (this.isHost() && this.net.room?.mode === 'chaos') {
      this.chaosHostT -= dt;
      if (this.chaosHostT <= 0) { this.chaosHostT = 60; this.net.sendAdmin('chaos', ''); }
    } else if (!this.net.connected && this.net.room?.mode === 'chaos') {
      this.chaosHostT -= dt;
      if (this.chaosHostT <= 0) { this.chaosHostT = 60; this.setChaos(CHAOS_LIST[Math.floor(Math.random() * CHAOS_LIST.length)]); }
    }
    if (this.chaos) {
      this.chaosT -= dt;
      if (this.chaosT <= 0) { this.chaos = ''; this.cb.toast('Chaos modifier ended.'); }
      if (this.chaos === 'random-teleport') {
        this.teleportFxT += dt;
        if (this.teleportFxT > 18) {
          this.teleportFxT = 0;
          const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 160;
          const nx = this.pos.x + Math.cos(a) * d, nz = this.pos.z + Math.sin(a) * d;
          if (groundHeight(nx, nz) > -0.5) { this.teleportPlayer(new BABYLON.Vector3(nx, 0, nz), Math.random() * Math.PI * 2); this.cb.toast('🌀 Chaos teleport!'); }
        }
      }
    }

    const input = this.controls.update();
    const camDelta = this.controls.consumeCamera();
    const invY = this.profile.settings.invertY ? -1 : 1;
    // vehicle camera hands yaw back to heading when moving
    this.camYaw -= camDelta.dx * 0.0026;
    this.camPitch = clamp(this.camPitch + camDelta.dy * 0.0024 * invY, -0.15, 1.25);
    void input;
    if (this.controls.s.phonePressed) (window as unknown as { __aowPhone?: boolean }).__aowPhone = true;
    if (this.controls.s.pausePressed) (window as unknown as { __aowPause?: boolean }).__aowPause = true;
    if (this.controls.s.chatPressed) (window as unknown as { __aowChat?: boolean }).__aowChat = true;
    if (this.controls.s.mapPressed) (window as unknown as { __aowMap?: boolean }).__aowMap = true;
    if ((window as unknown as { __aowTab?: boolean }).__aowTab) { this.wheelOpen = !this.wheelOpen; }
    if (this.controls.s.cameraPressed) this.cycleCamera();
    if (this.controls.s.emoteIndex >= 0) this.doEmote(['wave', 'dance', 'point', 'salute', 'dance'][this.controls.s.emoteIndex]);
    if (this.controls.s.lightsPressed && this.inVehicle) { this.inVehicle.lightsOn = !this.inVehicle.lightsOn; this.cb.toast(this.inVehicle.lightsOn ? '💡 Headlights on' : '💡 Headlights off'); }

    this.attackCd = Math.max(0, this.attackCd - dt);
    this.reloading = Math.max(0, this.reloading - dt);
    if (this.reloading === 0 && this.equipment === 'blaster' && this.ammo === 0) this.ammo = 12;
    if (this.controls.s.reloadPressed && this.equipment === 'blaster') { this.reloading = 1.2; this.cb.toast('Reloading stunt blaster…'); this.audio.click(); }
    this.hornCd = Math.max(0, this.hornCd - dt);
    this.crimeSpeedCd = Math.max(0, this.crimeSpeedCd - dt);
    this.camShake = Math.max(0, this.camShake - dt * 1.4);

    if (this.inVehicle) this.updateDriving(dt);
    else if (this.passengerOf) this.updatePassengerFollow(dt);
    else this.updateOnFoot(dt);
    if (this.controls.s.enterPressed || this.controls.s.interactPressed) this.toggleEnterVehicle();
    // Tab handling for wheel must not leak into clearEdges ordering — consumed above.

    this.simulateAmbient(dt, false);
    this.updatePolice(dt);
    this.updateProjectiles(dt);
    this.updateMissions(dt);
    this.updateParticlesFx(dt);
    this.sendNetState(dt);
    this.net.ping(dt * 1000);
    this.audio.engine(!!this.inVehicle, this.inVehicle ? clamp(Math.abs(this.inVehicle.speed) / this.inVehicle.spec.topSpeed, 0, 1) : 0);
  }

  private gravityScale(): number {
    if (this.chaos === 'low-gravity') return 0.35;
    if (this.chaos === 'moon-gravity') return 0.18;
    return 1;
  }
  private jumpVel(): number {
    let v = 8.4;
    if (this.superJump || this.chaos === 'giant-jump') v *= 1.9;
    if (this.gravityScale() < 0.5) v *= 1.25;
    return v;
  }

  private updateOnFoot(dt: number) {
    const s = this.controls.s;
    const speedBoost = this.chaos === 'super-speed' ? 1.8 : 1;
    const sprinting = s.sprint && this.stamina > 1 && s.moveY > 0.1;
    if (sprinting) this.stamina = Math.max(0, this.stamina - dt * 22);
    else this.stamina = Math.min(100, this.stamina + dt * 14);
    this.crouchAmt = lerp(this.crouchAmt, s.crouch ? 1 : 0, Math.min(1, dt * 9));
    const maxSpeed = (sprinting ? 8.4 : 4.7) * (1 - this.crouchAmt * 0.55) * speedBoost;
    // camera-relative move
    const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
    // camera looks toward -forward from yaw; forward vector:
    const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw), rightZ = -Math.sin(this.camYaw);
    void sin; void cos;
    let mx = rightX * s.moveX + fwdX * s.moveY;
    let mz = rightZ * s.moveX + fwdZ * s.moveY;
    const ml = Math.hypot(mx, mz);
    const swimming = groundHeight(this.pos.x, this.pos.z) < -1.05 && this.pos.y < -0.4;
    const effMax = swimming ? maxSpeed * 0.5 : maxSpeed;
    if (ml > 0.01) {
      mx = mx / Math.max(1, ml) * Math.min(1, ml); mz = mz / Math.max(1, ml) * Math.min(1, ml);
      const targetHeading = Math.atan2(mx, mz);
      this.heading = angleLerp(this.heading, targetHeading, dt * 11);
      const stepX = mx * effMax * dt, stepZ = mz * effMax * dt;
      const oldX = this.pos.x, oldZ = this.pos.z;
      const oldGround = groundHeight(this.pos.x, this.pos.z);
      this.pos.x += stepX; this.pos.z += stepZ;
      const newGround = groundHeight(this.pos.x, this.pos.z);
      // too-steep climb = blocked (mountainsides, quays)
      if (newGround - oldGround > 1.15 && this.onGround && !swimming) { this.pos.x = oldX; this.pos.z = oldZ; }
      const corrected = this.world.collideCircle(this.pos, 0.42);
      this.pos.x = corrected.x; this.pos.z = corrected.z;
    }
    // aim overrides heading to camera direction
    this.blockHeld = s.aimHeld && this.equipment === 'fists';
    const aiming = s.aimHeld;
    if (aiming && this.camMode !== 2) this.heading = this.camYaw + Math.PI;
    // gravity / jumping / swimming
    const groundY = groundHeight(this.pos.x, this.pos.z);
    if (swimming) {
      this.pos.y = lerp(this.pos.y, -1.18 + Math.sin(performance.now() * 0.002) * 0.06, dt * 6);
      this.velY = 0; this.onGround = false;
      if (s.jumpPressed) { this.velY = 4.2; }
    } else {
      this.velY -= 23 * this.gravityScale() * dt;
      this.pos.y += this.velY * dt;
      const floorY = Math.max(groundY, -1.25);
      if (this.pos.y <= floorY) {
        if (!this.onGround && this.velY < -15) this.damagePlayer(clamp((-this.velY - 14) * 3.2, 0, 45), 'fall');
        this.pos.y = floorY; this.velY = 0; this.onGround = true;
      } else this.onGround = false;
      if (s.jumpPressed && this.onGround) { this.velY = this.jumpVel(); this.pos.y += 0.05; this.onGround = false; this.audio.jump(); }
      if (this.crouchAmt > 0.5 && s.jumpPressed && this.onGround) { /* crouch-jump still allowed via above */ }
    }
    // slow health regen when calm
    if (this.health > 0 && this.health < 100) this.health = Math.min(100, this.health + dt * 0.7);
    // ---- combat ----
    if (this.attackCd <= 0) {
      if (aiming && this.equipment === 'blaster') {
        if (s.attackPressed || s.attackHeld) this.fireBlaster();
      } else if (s.attackPressed || (s.attackHeld && this.equipment === 'fists')) {
        this.meleeAttack();
      }
    }
    // pose
    const moveLen = Math.hypot(s.moveX, s.moveY);
    let anim: 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'crouch' = 'idle';
    if (swimming) anim = 'swim';
    else if (!this.onGround) anim = this.velY > 1 ? 'jump' : 'fall';
    else if (this.crouchAmt > 0.4) anim = 'crouch';
    else if (moveLen > 0.08) anim = sprinting ? 'run' : 'walk';
    if (this.blockHeld && this.onGround) this.player.setAction('block');
    this.player.root.position.copyFrom(this.pos);
    this.player.root.rotation.set(0, this.heading, 0);
    this.player.update(dt, anim, sprinting ? 1 : 0.5, this.crouchAmt);
    // pedestrians vs player vehicle handled elsewhere; on-foot vehicle taps:
    this.playerOnFootVehicleTaps(dt);
    this.updatePlayerCamera(dt, false);
  }

  private meleeAttack() {
    this.attackCd = 0.38;
    const kick = Math.random() < 0.3;
    this.player.setAction(kick ? 'kick' : 'punch');
    if (this.net.connected) this.net.events.onEvent?.('__self', undefined);
    const range = kick ? 2.0 : 1.8;
    const power = this.chaos === 'super-punch' ? 3 : 1;
    let hitSomething = false;
    const fwd = new BABYLON.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    for (const ped of this.peds) {
      if (ped.down) continue;
      const to = ped.pos.subtract(this.pos); to.y = 0;
      if (to.length() < range && to.normalize().dot(fwd) > 0.35) {
        ped.knockDown(); ped.fleeT = 0;
        hitSomething = true;
        this.addCrime('assault', 22);
        this.cb.toast('👊 Knocked out! That draws police attention…');
        if (Math.random() < 0.4) { const loot = 10 + Math.floor(Math.random() * 40); this.profile.cash += loot; this.cb.toast(`💵 Picked up $${loot}`); this.audio.cash(); }
        break;
      }
    }
    this.audio.punch(hitSomething);
    if (power > 1 && hitSomething) this.cb.toast('💥 SUPER PUNCH!');
  }
  private fireBlaster() {
    if (this.reloading > 0) return;
    if (this.ammo <= 0) { this.audio.click(); this.reloading = 1.1; return; }
    this.attackCd = 0.16;
    this.ammo--;
    this.player.setAction('punch');
    const p = this.projectiles.find(x => !x.active); if (!p) return;
    const from = this.pos.add(new BABYLON.Vector3(0, 1.45, 0));
    const dir = new BABYLON.Vector3(-Math.sin(this.camYaw) * Math.cos(this.camPitch), -Math.sin(this.camPitch) + 0.12, -Math.cos(this.camYaw) * Math.cos(this.camPitch));
    if (this.camMode === 2) dir.set(Math.sin(this.heading), 0.02, Math.cos(this.heading));
    p.mesh.position.copyFrom(from);
    p.vel.copyFrom(dir.normalize().scale(46));
    p.life = 1.6; p.active = true; p.mesh.setEnabled(true);
    this.audio.punch(false);
    if (this.ammo === 0) this.reloading = 1.1;
  }
  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= dt;
      p.mesh.position.addInPlace(p.vel.scale(dt));
      p.vel.y -= 4 * dt;
      const mp = p.mesh.position;
      let dead = p.life <= 0 || mp.y < groundHeight(mp.x, mp.z);
      if (!dead) for (const ped of this.peds) {
        if (ped.down) continue;
        const c = ped.pos.add(new BABYLON.Vector3(0, 1, 0));
        if (BABYLON.Vector3.DistanceSquared(mp, c) < 1.1) {
          ped.knockDown(); this.addCrime('assault', 16);
          this.cb.toast('💥 Bolt hit — non-graphic takedown.');
          dead = true; break;
        }
      }
      if (dead) { p.active = false; p.mesh.setEnabled(false); }
    }
  }

  private playerOnFootVehicleTaps(_dt: number) {
    // being clipped by a moving vehicle hurts
    for (const e of this.vehicles) {
      if (e === this.lastPromptVehicle) continue;
      const v = e.veh;
      const d2 = BABYLON.Vector3.DistanceSquared(this.pos, v.pos);
      const r = v.spec.l * 0.55;
      if (d2 < r * r && Math.abs(v.speed) > 6) {
        this.damagePlayer(clamp(Math.abs(v.speed) * 0.9, 6, 40), 'crash');
        const away = this.pos.subtract(v.pos); away.y = 0; away.normalize();
        this.pos.addInPlace(away.scale(2.2));
        this.velY = 5;
        this.audio.crash(0.5);
        this.addCrime('reckless', 6);
      }
    }
  }

  private nearestEnterable(): WorldVehicleEntry | null {
    const p = this.inVehicle ? this.inVehicle.pos : this.pos;
    let best: WorldVehicleEntry | null = null; let bd = 4.6;
    for (const e of this.vehicles) {
      const d = BABYLON.Vector3.Distance(p, e.veh.pos);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  private seatLocal(seat: number, spec: { wheelR: number; l: number; kind?: string }): BABYLON.Vector3 {
    if (spec.kind === 'moto') return new BABYLON.Vector3(0, spec.wheelR + 0.8, -0.55);
    if (spec.kind === 'boat') return new BABYLON.Vector3(0, 1.05, -0.85);
    const spots = [
      new BABYLON.Vector3(-0.42, spec.wheelR + 0.55, spec.l * 0.12),
      new BABYLON.Vector3(0.42, spec.wheelR + 0.55, spec.l * 0.12),
      new BABYLON.Vector3(-0.45, spec.wheelR + 0.55, -spec.l * 0.18),
      new BABYLON.Vector3(0.45, spec.wheelR + 0.55, -spec.l * 0.18),
    ];
    return spots[seat] || spots[1];
  }
  private driverVehicleFor(remoteId: string): ArcadeVehicle | null {
    if (remoteId === 'me' || remoteId === this.net.myId) return this.inVehicle;
    return this.remotes.get(remoteId)?.veh || null;
  }
  private nearestRemoteDriven(): { id: string; veh: ArcadeVehicle; kind: string } | null {
    let best: { id: string; veh: ArcadeVehicle; kind: string } | null = null; let bd = 5.2;
    for (const rp of this.remotePlayers) {
      if (rp.state !== 'drive' || rp.seat !== 0) continue;
      const veh = this.remotes.get(rp.id)?.veh;
      if (!veh) continue;
      const d = BABYLON.Vector3.Distance(this.pos, veh.pos);
      if (d < bd) { bd = d; best = { id: rp.id, veh, kind: rp.vehicle || '' }; }
    }
    return best;
  }
  private freeSeat(driverId: string, kind: string): number {
    const taken = new Set(this.remotePlayers.filter(p => p.vehId === driverId && p.seat > 0).map(p => p.seat));
    if (kind === 'moto') return taken.has(1) ? -1 : 1;
    for (const s of [1, 2, 3]) if (!taken.has(s)) return s;
    return -1;
  }
  private enterPassenger(remoteId: string, kind: string) {
    const veh = this.driverVehicleFor(remoteId);
    if (!veh) return;
    const seat = this.freeSeat(remoteId, kind);
    if (seat < 0) { this.cb.toast('This vehicle is full (4 seats).'); return; }
    this.passengerOf = { remoteId, kind, seat };
    this.player.root.parent = veh.mesh.root;
    const local = this.seatLocal(seat, { ...veh.spec, kind });
    this.player.root.position.copyFrom(local);
    this.player.root.rotation.set(0, 0, 0);
    this.heading = veh.heading;
    this.audio.door();
    this.cb.toast(kind === 'moto' ? '🏍 Riding on the back!' : '🚗 Riding as passenger — 4 seats for the crew!');
  }
  private exitPassenger(silent = false) {
    if (!this.passengerOf) return;
    const veh = this.driverVehicleFor(this.passengerOf.remoteId);
    this.player.root.parent = null;
    if (veh) {
      const right = veh.rightVec().scale(-1);
      const at = veh.pos.add(right.scale(veh.spec.w * 0.5 + 0.9));
      const corrected = this.world.collideCircle(new BABYLON.Vector3(at.x, 0, at.z), 0.42);
      this.pos.set(corrected.x, groundHeight(corrected.x, corrected.z), corrected.z);
      this.heading = veh.heading - Math.PI / 2;
    }
    this.player.root.position.copyFrom(this.pos);
    this.player.root.rotation.set(0, this.heading, 0);
    this.passengerOf = null;
    if (!silent) this.audio.door();
  }
  private updatePassengerFollow(dt: number) {
    if (!this.passengerOf) return;
    const veh = this.driverVehicleFor(this.passengerOf.remoteId);
    const driverStillDriving = this.passengerOf.remoteId === 'me' || this.passengerOf.remoteId === this.net.myId
      ? !!this.inVehicle
      : this.remotePlayers.some(p => p.id === this.passengerOf!.remoteId && p.state === 'drive');
    if (!veh || !driverStillDriving) { this.exitPassenger(true); this.updateOnFoot(dt); return; }
    this.pos.copyFrom(veh.pos);
    this.heading = veh.heading;
    if (this.player.root.parent !== veh.mesh.root) {
      this.player.root.parent = veh.mesh.root;
      this.player.root.position.copyFrom(this.seatLocal(this.passengerOf.seat, { ...veh.spec, kind: this.passengerOf.kind }));
      this.player.root.rotation.set(0, 0, 0);
    }
    this.player.update(dt, 'drive', 0, 0);
    this.updatePlayerCamera(dt, false);
  }
  private toggleEnterVehicle() {
    if (this.inVehicle) { this.exitVehicle(false); return; }
    if (this.passengerOf) { this.exitPassenger(false); return; }
    const e = this.nearestEnterable();
    if (!e) {
      const rd = this.nearestRemoteDriven();
      if (rd) { this.enterPassenger(rd.id, rd.kind); return; }
      this.cb.toast('No vehicle nearby. Spawn yours from the Garage (phone).'); return;
    }
    if (e.traffic && Math.abs(e.traffic.entry.veh.speed) > 1.5) { this.cb.toast('That vehicle is moving — stop it first (or just wait for it to pause).'); return; }
    this.enterVehicle(e);
  }
  private enterVehicle(e: WorldVehicleEntry) {
    if (e.traffic) {
      // hijack: it stops being AI traffic
      this.traffic = this.traffic.filter(t => t !== e.traffic);
      e.traffic = undefined; e.parked = true;
      this.addCrime('vehicle-theft', 30);
      this.cb.toast('🚗 Vehicle taken! Police may notice…');
    }
    if (e.kind === 'police') this.addCrime('impersonation', 45);
    this.inVehicle = e.veh;
    this.inVehicleKind = e.kind;
    this.lastPromptVehicle = e;
    e.veh.speed = 0; e.veh.latSpeed = 0;
    // seat the player
    this.player.root.parent = e.veh.mesh.root;
    this.player.root.position.set(e.kind === 'moto' ? 0 : -0.42, e.veh.spec.wheelR + 0.55, e.veh.spec.l * 0.12);
    this.player.root.rotation.set(0, 0, 0);
    this.heading = e.veh.heading;
    this.camYaw = e.veh.heading + Math.PI;
    this.audio.door();
    if (e.kind === 'moto') this.player.root.position.set(0, e.veh.spec.wheelR + 0.75, -0.15);
    this.novaSay('drive', 'Vehicle occupied. Four seats sync for your crew when they climb in.');
  }
  private exitVehicle(silent: boolean) {
    if (!this.inVehicle) return;
    const veh = this.inVehicle;
    const right = veh.rightVec().scale(-1); // left side
    const at = veh.pos.add(right.scale(veh.spec.w * 0.5 + 0.9));
    const corrected = this.world.collideCircle(new BABYLON.Vector3(at.x, 0, at.z), 0.42);
    this.player.root.parent = null;
    this.pos.set(corrected.x, groundHeight(corrected.x, corrected.z), corrected.z);
    this.heading = veh.heading - Math.PI / 2;
    this.player.root.position.copyFrom(this.pos);
    this.player.root.rotation.set(0, this.heading, 0);
    this.inVehicle = null; this.inVehicleKind = '';
    if (this.passengerOf?.remoteId === this.net.myId) this.passengerOf = null;
    this.lastPromptVehicle = null;
    this.audio.door();
    if (!silent) this.audio.engine(false, 0);
  }

  private updateBoatDriving(dt: number) {
    const veh = this.inVehicle!;
    const s = this.controls.s;
    this.boatBeachCd = Math.max(0, this.boatBeachCd - dt);
    const gy = groundHeight(veh.pos.x, veh.pos.z);
    const shallow = gy > -2.3;
    const throttle = s.throttle;
    if (throttle > 0) veh.speed += 5.2 * dt * (1 - Math.max(0, veh.speed) / 18);
    else if (throttle < 0) veh.speed -= (veh.speed > 0.5 ? 7 : 3.2) * dt;
    veh.speed -= veh.speed * (shallow ? 2.6 : 0.55) * dt;
    veh.speed = clamp(veh.speed, -5, 17.5);
    const throttleFac = clamp(Math.abs(veh.speed) / 3, 0.25, 1) * Math.sign(throttle || veh.speed || 1);
    veh.heading += -s.steer * 0.62 * throttleFac * dt * (this.chaos === 'super-speed' ? 1.3 : 1);
    const prevX = veh.pos.x, prevZ = veh.pos.z;
    const f = veh.forwardVec();
    veh.pos.addInPlace(f.scale(veh.speed * dt));
    const ngy = groundHeight(veh.pos.x, veh.pos.z);
    if (ngy > 0.55) { // beached
      veh.pos.x = prevX; veh.pos.z = prevZ;
      veh.speed *= 0.25;
      veh.heading = angleLerp(veh.heading, veh.heading + Math.PI, 0.2);
      if (this.boatBeachCd <= 0) { this.boatBeachCd = 5; this.cb.toast('🏖 Beached! Reverse (S) back into deeper water.'); }
    }
    if (shallow && Math.abs(veh.speed) > 5 && this.boatBeachCd <= 0) { this.boatBeachCd = 5; this.cb.toast('⚠ Shallow water — slow down!'); }
    const t = performance.now() / 1000;
    veh.pos.y = -1.42 + Math.sin(t * 1.4 + veh.pos.x * 0.02) * 0.07;
    veh.syncMesh(dt);
    veh.mesh.root.rotation.x = Math.sin(t * 1.1) * 0.03;
    veh.mesh.root.rotation.z = Math.sin(t * 0.9 + 1.3) * 0.035;
    veh.setBrake(false);
    veh.setLights(veh.lightsOn, this.isNight());
    if (this.controls.s.hornHeld && this.hornCd <= 0) { this.hornCd = 0.4; this.audio.horn(); }
    this.pos.copyFrom(veh.pos);
    this.heading = veh.heading;
    this.player.update(dt, 'drive', 0, 0);
    this.updatePlayerCamera(dt, true);
  }
  private updateDriving(dt: number) {
    const veh = this.inVehicle!;
    if (this.inVehicleKind === 'boat') { this.updateBoatDriving(dt); return; }
    const s = this.controls.s;
    const slippery = (this.chaos === 'slippery-roads' ? 3 : 1) * (this.weather === 'rain' || this.weather === 'storm' ? 1.7 : 1) * (this.weather === 'sandstorm' ? 1.3 : 1);
    const boost = (this.chaos === 'vehicle-boost' || this.chaos === 'super-speed') ? 1.5 : 1;
    const handbrake = s.handbrake || this.controls.touch.hand || (s.sprint && Math.abs(veh.speed) > 3);
    const prevSpeed = veh.speed;
    const prevPos = veh.pos.clone();
    veh.update(dt, s.throttle, -s.steer, handbrake, slippery, boost);
    // steering sign: steer +1 (D key) should turn right (heading decreases? heading measured atan2(x,z): right turn = heading decrease handled by -s.steer above)
    // building collision (two probes -> use shrunk circle then impact)
    const colliders = this.world.allColliders();
    const hit = this.world.collideCircle(veh.pos, veh.spec.w * 0.72, colliders);
    const slide = BABYLON.Vector3.DistanceSquared(hit, veh.pos);
    if (slide > 0.0001) {
      veh.pos.x = hit.x; veh.pos.z = hit.z;
      const impact = Math.abs(prevSpeed);
      if (impact > 4) {
        veh.health -= clamp((impact - 3) * 0.012, 0, 0.4);
        this.audio.crash(clamp(impact / 30, 0.2, 1));
        this.camShake = Math.min(0.6, impact * 0.014);
        veh.speed *= 0.35; veh.latSpeed = -veh.latSpeed * 0.3;
        this.damagePlayer(clamp((impact - 6) * 0.25, 0, 22), 'crash');
        if (impact > 10) this.addCrime('reckless', 10);
      } else veh.speed *= 0.7;
    }
    veh.pos.y = groundHeight(veh.pos.x, veh.pos.z);
    // water trap recovery
    if (veh.pos.y < -2.4 && Math.abs(veh.speed) < 1.2) {
      this.stuckWaterT += dt;
      if (this.stuckWaterT > 2.5) {
        this.stuckWaterT = 0;
        const rx = Math.round(veh.pos.x / ROAD) * ROAD + 5, rz = Math.round(veh.pos.z / ROAD) * ROAD + 5;
        veh.setPos(new BABYLON.Vector3(rx, 0, rz), veh.heading);
        this.cb.toast('🚑 Vehicle recovered to the nearest road.');
      }
    } else this.stuckWaterT = 0;
    veh.health = clamp(veh.health, 0, 1);
    if (veh.health <= 0.02 && Math.abs(veh.speed) > 0.5) { veh.speed *= 0.9; }
    // brake lights + headlights
    veh.setBrake(s.throttle < 0 || handbrake);
    const night = this.isNight();
    veh.setLights(veh.lightsOn, night);
    if (this.controls.s.hornHeld && this.hornCd <= 0) { this.hornCd = 0.4; this.audio.horn(); }
    // player follows vehicle
    this.pos.copyFrom(veh.pos);
    this.heading = veh.heading;
    this.player.update(dt, 'drive', 0, 0);
    // speeding crime near police
    if (Math.abs(veh.speed) > 24 && this.crimeSpeedCd <= 0) {
      const nearCop = this.police.some(u => BABYLON.Vector3.DistanceSquared(u.veh.pos, veh.pos) < 55 * 55);
      if (nearCop) { this.crimeSpeedCd = 6; this.addCrime('speeding', 14); this.cb.toast('🚓 An officer clocked your speed!'); }
    }
    // vehicle-vs-vehicle bumps
    this.vehicleCollisions(dt, veh);
    this.updatePlayerCamera(dt, true);
    void prevPos;
  }
  private vehicleCollisions(_dt: number, mine: ArcadeVehicle) {
    const f = mine.forwardVec();
    const myCircles = [mine.pos.add(f.scale(mine.spec.l * 0.3)), mine.pos.subtract(f.scale(mine.spec.l * 0.3))];
    for (const e of this.vehicles) {
      if (e.veh === mine) continue;
      const v = e.veh;
      const theirF = v.forwardVec();
      const theirCircles = [v.pos.add(theirF.scale(v.spec.l * 0.3)), v.pos.subtract(theirF.scale(v.spec.l * 0.3))];
      const rSum = (mine.spec.w + v.spec.w) * 0.62;
      for (const a of myCircles) for (const b of theirCircles) {
        const d = BABYLON.Vector3.Distance(a, b);
        if (d > 0.01 && d < rSum) {
          const push = (rSum - d) * 0.5;
          const dir = a.subtract(b).normalize();
          mine.pos.addInPlace(dir.scale(push));
          v.pos.addInPlace(dir.scale(-push * 0.7));
          const rel = Math.abs(mine.speed - v.speed) + Math.abs(mine.speed) * 0.3;
          if (rel > 5) {
            mine.health -= clamp(rel * 0.008, 0, 0.25);
            v.health -= clamp(rel * 0.01, 0, 0.3);
            this.audio.crash(clamp(rel / 26, 0.25, 1));
            this.camShake = Math.min(0.5, rel * 0.012);
            this.damagePlayer(clamp((rel - 6) * 0.2, 0, 16), 'crash');
            if (e.traffic) { this.addCrime('reckless', 11); e.traffic.stopped = 1.2; }
            if (this.police.some(u => u.entry === e)) this.addCrime('ramming', 10);
          }
          mine.speed *= 0.72; v.speed *= 0.8;
          mine.syncMesh(); v.syncMesh();
        }
      }
    }
    // struck pedestrians
    if (Math.abs(mine.speed) > 4) {
      for (const ped of this.peds) {
        if (ped.down) continue;
        const d = BABYLON.Vector3.DistanceSquared(mine.pos, ped.pos);
        const rr = mine.spec.l * 0.52;
        if (d < rr * rr * 0.55) {
          ped.knockDown();
          this.addCrime('hit-and-run', 34);
          this.audio.crash(0.6);
          this.cb.toast('⚠ You struck a pedestrian! Police alerted.');
          this.damagePlayer(3, 'crash');
        }
      }
    }
  }
  private isNight(): boolean { return this.timeOfDay < 6.4 || this.timeOfDay > 18.6; }

  private updatePlayerCamera(dt: number, driving: boolean) {
    const cam = this.camera;
    // when driving fast, ease the camera behind the vehicle unless the player is looking around
    if (driving && this.inVehicle && Math.abs(this.inVehicle.speed) > 4 && this.controls.s.camDX === 0) {
      const wantYaw = this.inVehicle.heading + Math.PI;
      this.camYaw = angleLerp(this.camYaw, wantYaw, dt * 1.6);
    }
    const targetPos = driving && this.inVehicle ? this.inVehicle.pos.clone() : this.pos.clone();
    const headY = driving ? 1.1 : 1.62;
    const target = targetPos.add(new BABYLON.Vector3(0, headY, 0));
    if (this.camMode === 2 && !driving) {
      // first person — hide the model so you don't see inside it
      this.player.root.setEnabled(false);
      const fwd = new BABYLON.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
      const eye = this.pos.add(new BABYLON.Vector3(0, 1.62, 0)).add(fwd.scale(0.25));
      if (eye.y < groundHeight(eye.x, eye.z) + 0.4) eye.y = groundHeight(eye.x, eye.z) + 0.4;
      this.placeCamera(eye, eye.add(new BABYLON.Vector3(-Math.sin(this.camYaw), -Math.sin(this.camPitch) * 0.9, -Math.cos(this.camYaw))));
      return;
    }
    this.player.root.setEnabled(true);
    const distBase = this.camMode === 1 ? (driving ? 6 : 3.4) : (driving ? 10.5 : 6.8);
    const dist = driving && this.inVehicle ? distBase + Math.abs(this.inVehicle.speed) * 0.09 : distBase;
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const desired = new BABYLON.Vector3(
      target.x + Math.sin(this.camYaw) * cp * dist,
      target.y + sp * dist,
      target.z + Math.cos(this.camYaw) * cp * dist,
    );
    // camera collision: shorten if segment hits a building AABB or the ground
    const colliders = this.world.allColliders();
    let t = 1;
    const dir = desired.subtract(target);
    for (const c of colliders) {
      const hitT = this.segmentAabbT(target, dir, c.minX, c.maxX, c.minZ, c.maxZ, 14);
      if (hitT !== null && hitT < t) t = Math.max(0.12, hitT - 0.06);
    }
    const camPos = target.add(dir.scale(t));
    const minY = groundHeight(camPos.x, camPos.z) + 0.45;
    if (camPos.y < minY) camPos.y = minY;
    if (this.camShake > 0.01) {
      camPos.x += (Math.random() - 0.5) * this.camShake * 0.5;
      camPos.y += (Math.random() - 0.5) * this.camShake * 0.4;
    }
    // smooth follow (keep camera inside collision result without lag spikes)
    const cur = cam.position;
    const k = t < 1 ? 1 : Math.min(1, dt * 14);
    cam.position.set(lerp(cur.x, camPos.x, k), lerp(cur.y, camPos.y, k), lerp(cur.z, camPos.z, k));
    this.aimCamera(target);
  }
  private segmentAabbT(origin: BABYLON.Vector3, dir: BABYLON.Vector3, minX: number, maxX: number, minZ: number, maxZ: number, topY: number): number | null {
    let tmin = 0, tmax = 1;
    const axes: [number, number, number, number][] = [
      [origin.x, dir.x, minX, maxX], [origin.z, dir.z, minZ, maxZ], [origin.y, dir.y, 0, topY],
    ];
    for (const [o, d, lo, hi] of axes) {
      if (Math.abs(d) < 1e-8) { if (o < lo || o > hi) return null; continue; }
      let t1 = (lo - o) / d, t2 = (hi - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    return tmin > 0.001 ? tmin : null;
  }

  // ---------------- ambient simulation ----------------
  private simulateAmbient(dt: number, menuMode: boolean) {
    const focus = menuMode ? new BABYLON.Vector3(0, 0, 0) : (this.inVehicle ? this.inVehicle.pos : this.pos);
    // maintain traffic population near the player
    const wantTraffic = this.profile.settings.traffic;
    this.traffic = this.traffic.filter(tc => {
      const d = BABYLON.Vector3.DistanceSquared(tc.entry.veh.pos, focus);
      if (d > 480 * 480 && (menuMode ? Math.hypot(tc.entry.veh.pos.x, tc.entry.veh.pos.z) > 420 : true)) { this.removeTrafficVeh(tc); return false; }
      return true;
    });
    if (this.traffic.length < wantTraffic && Math.random() < dt * 1.5) this.spawnTrafficNear();
    const wantPeds = this.profile.settings.peds;
    this.peds = this.peds.filter(ped => {
      const d = BABYLON.Vector3.DistanceSquared(ped.pos, focus);
      if (d > 380 * 380) { ped.dispose(); return false; }
      return true;
    });
    if (this.peds.length < wantPeds && Math.random() < dt * 1.5) this.spawnPedNear();
    this.maintainParkedCars(dt, focus);
    // traffic driving
    for (const tc of this.traffic) this.updateTrafficCar(tc, dt, focus);
    // pedestrians
    const threatBase = this.inVehicle && Math.abs(this.inVehicle.speed) > 9 ? this.inVehicle.pos : null;
    for (const ped of this.peds) {
      if (threatBase && BABYLON.Vector3.DistanceSquared(ped.pos, threatBase) < 16 * 16 && !ped.down) ped.fleeT = 1.4;
      ped.update(dt, threatBase, dt);
    }
  }
  private removeTrafficVeh(tc: TrafficCar) {
    tc.entry.veh.dispose();
    this.vehicles = this.vehicles.filter(v => v !== tc.entry);
  }
  private updateTrafficCar(tc: TrafficCar, dt: number, _focus: BABYLON.Vector3) {
    const veh = tc.entry.veh;
    const target = tc.route[(tc.seg + 1) % 4];
    const to = target.subtract(veh.pos); to.y = 0;
    const dist = to.length();
    if (dist < 3) { tc.seg = (tc.seg + 1) % 4; return; }
    const wantH = Math.atan2(to.x, to.z);
    const dh = angleDiff(wantH, veh.heading);
    veh.heading = angleLerp(veh.heading, wantH, Math.min(1, dt * 2.2));
    // obstacle check ahead
    let obstacle = false;
    const fwd = veh.forwardVec();
    const ahead = veh.pos.add(fwd.scale(7));
    if (!this.inVehicle && BABYLON.Vector3.DistanceSquared(ahead, this.pos) < 36) obstacle = true;
    if (this.inVehicle && veh !== this.inVehicle && BABYLON.Vector3.DistanceSquared(ahead, this.inVehicle.pos) < 49) obstacle = true;
    for (const ped of this.peds) if (!ped.down && BABYLON.Vector3.DistanceSquared(ahead, ped.pos) < 13) { obstacle = true; break; }
    if (tc.stopped > 0) { tc.stopped -= dt; obstacle = true; }
    const targetSpeed = obstacle ? 0 : tc.cruise * (1 - Math.min(0.65, Math.abs(dh) * 0.5));
    tc.speed += (targetSpeed - tc.speed) * Math.min(1, dt * (targetSpeed < tc.speed ? 4 : 1.2));
    veh.speed = tc.speed;
    const step = fwd.scale(tc.speed * dt);
    veh.pos.addInPlace(step);
    const corrected = this.world.collideCircle(veh.pos, veh.spec.w * 0.65);
    veh.pos.x = corrected.x; veh.pos.z = corrected.z;
    veh.pos.y = groundHeight(veh.pos.x, veh.pos.z);
    veh.setBrake(obstacle);
    veh.syncMesh(dt);
  }

  // ---------------- police ----------------
  private updatePolice(dt: number) {
    this.recomputeStars();
    const playerSpeed = this.inVehicle ? Math.abs(this.inVehicle.speed) : Math.hypot(this.controls.s.moveX, this.controls.s.moveY) * 5;
    const targetPos = this.inVehicle ? this.inVehicle.pos : this.pos;
    const desired = [0, 1, 2, 3, 4, 5, 7][this.stars];
    // spawn / despawn
    if (this.police.length < desired && Math.random() < dt * 1.4) this.spawnPolice();
    if (this.stars === 0) {
      for (const u of [...this.police]) {
        const d = BABYLON.Vector3.DistanceSquared(u.veh.pos, targetPos);
        if (d > 130 * 130) { u.veh.dispose(); this.vehicles = this.vehicles.filter(v => v !== u.entry); this.police = this.police.filter(x => x !== u); }
      }
    }
    let nearest = Infinity;
    let anyClose = false;
    for (const u of this.police) {
      const d = BABYLON.Vector3.Distance(u.veh.pos, targetPos);
      nearest = Math.min(nearest, d);
      if (d < 50) anyClose = true;
      this.drivePoliceUnit(u, dt, targetPos, playerSpeed);
      u.veh.flashBeacons(performance.now() / 1000);
    }
    // bust meter: cornered & slow near police
    const slow = playerSpeed < 2.6;
    const nearCop = this.police.some(u => BABYLON.Vector3.DistanceSquared(u.veh.pos, targetPos) < 10 * 10);
    if (nearCop && slow && this.stars > 0) {
      this.bustProgress += dt / clamp(4.2 - this.stars * 0.35, 1.6, 4.2);
      if (this.bustProgress >= 1) { this.busted(); return; }
    } else this.bustProgress = Math.max(0, this.bustProgress - dt * 0.35);
    // escape / heat decay when unseen
    if (this.stars > 0 && !anyClose) {
      this.hideT += dt;
      if (this.hideT > 7) {
        this.hideT = 0;
        this.wantedHeat = Math.max(0, this.wantedHeat - 55);
        const before = this.stars;
        this.recomputeStars();
        if (this.stars < before) {
          this.cb.toast(this.stars === 0 ? '🕊 You lost the police!' : `Wanted down to ${this.stars}★`);
          if (this.stars === 0) { this.profile.stats.escapes++; this.audio.cash(); }
        }
        if (this.stars === 0) this.wantedHeat = 0;
      }
    } else this.hideT = 0;
    if (this.stars > 0 && this.police.length === 0 && this.hideT === 0) this.spawnPolice();
    // siren audio
    const nearestCop = this.police.length ? Math.min(...this.police.map(u => BABYLON.Vector3.Distance(u.veh.pos, targetPos))) : 999;
    this.audio.siren(dt, nearestCop, this.stars);
    void nearest;
  }
  private spawnPolice() {
    const targetPos = this.inVehicle ? this.inVehicle.pos : this.pos;
    const a = Math.random() * Math.PI * 2;
    let x = targetPos.x + Math.cos(a) * (70 + Math.random() * 40);
    let z = targetPos.z + Math.sin(a) * (70 + Math.random() * 40);
    x = Math.round(x / ROAD) * ROAD + 5; z = Math.round(z / ROAD) * ROAD + 5;
    if (groundHeight(x, z) < -0.5) { x = Math.round(targetPos.x / ROAD) * ROAD + 5; z = Math.round(targetPos.z / ROAD) * ROAD + 5; }
    const mesh = buildVehicleMesh(this.scene, 'police', '#e8ecf2', true);
    const veh = new ArcadeVehicle(mesh);
    veh.setPos(new BABYLON.Vector3(x, 0, z), Math.atan2(targetPos.x - x, targetPos.z - z));
    const entry: WorldVehicleEntry = { veh, kind: 'police', parked: false };
    this.vehicles.push(entry);
    this.police.push({ veh, entry, stuckT: 0, reverseT: 0 });
  }
  private drivePoliceUnit(u: PoliceUnit, dt: number, targetPos: BABYLON.Vector3, playerSpeed: number) {
    const veh = u.veh;
    const topByStars = 30 + this.stars * 4.5;
    const spec = specFor('police');
    const lead = this.inVehicle ? this.inVehicle.forwardVec().scale(this.inVehicle.speed * 0.55) : BABYLON.Vector3.Zero();
    const aim = targetPos.add(lead);
    const to = aim.subtract(veh.pos); to.y = 0;
    const dist = to.length();
    const wantH = Math.atan2(to.x, to.z);
    const dh = angleDiff(wantH, veh.heading);
    let throttle = 0, steer = 0;
    if (u.reverseT > 0) {
      u.reverseT -= dt; throttle = -0.7; steer = -Math.sign(dh || 0.1);
    } else {
      throttle = dist > 6 ? 1 : scaleByDist(dist, playerSpeed);
      steer = clamp(dh * 1.6, -1, 1) * (veh.heading === wantH ? 1 : 1);
      steer = clamp(-angleDiff(veh.heading, wantH) * 1.8, -1, 1);
    }
    const before = veh.pos.clone();
    veh.update(dt, throttle, steer, Math.abs(dh) > 1.9 && veh.speed > 8, this.chaos === 'slippery-roads' ? 2.4 : 1, clamp(topByStars / spec.topSpeed, 0.8, 1.15));
    const moved = BABYLON.Vector3.Distance(before, veh.pos);
    const corrected = this.world.collideCircle(veh.pos, veh.spec.w * 0.72);
    veh.pos.x = corrected.x; veh.pos.z = corrected.z;
    veh.pos.y = groundHeight(veh.pos.x, veh.pos.z);
    veh.setBrake(throttle < 0.4);
    veh.setLights(false, this.isNight());
    veh.syncMesh(dt);
    // stuck detection -> reverse out
    if (Math.abs(throttle) > 0.5 && moved < dt * 0.7) {
      u.stuckT += dt;
      if (u.stuckT > 1.1) { u.stuckT = 0; u.reverseT = 0.9; }
    } else u.stuckT = Math.max(0, u.stuckT - dt);
    function scaleByDist(d: number, ps: number) { return clamp(0.25 + d * 0.06 + ps * 0.04, 0.2, 1); }
  }

  // ---------------- missions / fx / net state ----------------
  private updateMissions(dt: number) {
    const speedKmh = this.inVehicle ? Math.abs(this.inVehicle.speed) * 3.6 : 0;
    const ev = this.missions.update(dt, this.inVehicle ? this.inVehicle.pos : this.pos, speedKmh);
    if (!ev) return;
    if (ev.kind === 'complete') {
      if (ev.mission.crewRaceId) this.net.sendEvent('race-finish', { raceId: ev.mission.crewRaceId, name: this.profile.character.name, timeSec: Math.round(ev.mission.elapsed) });
      this.completeMission(ev.mission);
    }
    else if (ev.kind === 'fail') { this.cb.bigMsg('MISSION FAILED', 'bad'); this.audio.missionFail(); this.cb.toast(ev.message); this.missions.suggest(this.pos); }
    else { this.cb.toast(`🎯 ${ev.message}`); this.audio.click(); }
  }
  private updateParticlesFx(dt: number) {
    void dt;
    const cam = this.scene.activeCamera;
    const focus = this.inVehicle ? this.inVehicle.pos : this.pos;
    if (this.rainPS) {
      const active = this.weather === 'rain' || this.weather === 'storm';
      this.rainPS.emitRate = active ? (this.weather === 'storm' ? 850 : 420) : 0;
      if (active) this.rainPS.emitter = new BABYLON.Vector3(focus.x, focus.y + 26, focus.z);
    }
    if (this.smokePS) {
      if (this.inVehicle && this.inVehicle.health < 0.45) {
        const f = this.inVehicle.forwardVec();
        this.smokePS.emitter = this.inVehicle.pos.add(f.scale(this.inVehicle.spec.l * 0.32)).add(new BABYLON.Vector3(0, 1.1, 0));
        this.smokePS.emitRate = this.inVehicle.health < 0.2 ? 160 : 80;
      } else this.smokePS.emitRate = 0;
    }
    if (this.dustPS) {
      let rate = 0;
      if (this.inVehicle && Math.abs(this.inVehicle.speed) > 5) {
        const onRoad = isUrban(this.inVehicle.pos.x, this.inVehicle.pos.z) && this.roadDist(this.inVehicle.pos.x, this.inVehicle.pos.z) < 7.5;
        const drifting = Math.abs(this.inVehicle.latSpeed) > 2.4;
        if (!onRoad || drifting) {
          const back = this.inVehicle.forwardVec().scale(-this.inVehicle.spec.l * 0.4);
          this.dustPS.emitter = this.inVehicle.pos.add(back).add(new BABYLON.Vector3(0, 0.35, 0));
          rate = drifting ? 240 : 110;
        }
      }
      this.dustPS.emitRate = rate;
    }
    void cam;
  }
  private roadDist(x: number, z: number): number {
    const rx = ((x % ROAD) + ROAD) % ROAD, rz = ((z % ROAD) + ROAD) % ROAD;
    return Math.min(rx, ROAD - rx, rz, ROAD - rz);
  }
  private sendNetState(dt: number) {
    if (!this.net.connected || !this.net.room) return;
    this.netStateT += dt;
    if (this.netStateT < 1 / 15) return;
    this.netStateT = 0;
    const c = this.profile.character;
    const veh = this.inVehicle;
    const pass = this.passengerOf;
    let anim = 'idle';
    if (veh || pass) anim = 'drive';
    else {
      const s = this.controls.s;
      if (!this.onGround) anim = this.velY > 1 ? 'jump' : 'fall';
      else if (groundHeight(this.pos.x, this.pos.z) < -1.05) anim = 'swim';
      else if (Math.hypot(s.moveX, s.moveY) > 0.08) anim = s.sprint ? 'run' : 'walk';
      else if (s.crouch) anim = 'crouch';
    }
    this.net.sendState({
      px: +this.pos.x.toFixed(2), py: +this.pos.y.toFixed(2), pz: +this.pos.z.toFixed(2),
      heading: +this.heading.toFixed(3),
      state: veh || pass ? 'drive' : 'walk',
      vehicle: veh ? this.inVehicleKind : pass ? pass.kind : null,
      vehId: veh ? (this.net.myId || 'me') : pass ? pass.remoteId : null,
      seat: veh ? 0 : pass ? pass.seat : -1,
      health: Math.round(this.health),
      anim, emote: this.player.emoteT > 0 ? this.player.currentEmote : '',
      action: this.player.actionT > 0 ? this.player.action : '',
      speedKmh: veh ? Math.round(Math.abs(veh.speed) * 3.6) : pass ? Math.round(Math.abs(this.driverVehicleFor(pass.remoteId)?.speed || 0) * 3.6) : 0,
      skin: c.skin, shirt: c.shirt, pants: c.pants, hair: c.hair, hairStyle: c.hairStyle,
      glasses: c.glasses, jacket: c.jacket, helmet: c.helmet, color: this.profile.vehiclePaints[this.inVehicleKind] || '#1677FF',
      vehPx: veh ? +veh.pos.x.toFixed(2) : 0, vehPy: veh ? +veh.pos.y.toFixed(2) : 0, vehPz: veh ? +veh.pos.z.toFixed(2) : 0,
      vehHeading: veh ? +veh.heading.toFixed(3) : 0, vehSpeed: veh ? +veh.speed.toFixed(2) : 0,
    });
  }

  private updateRemotes(dt: number) {
    if (!this.remotes.size) return;
    const invisible = this.chaos === 'invisible-friends';
    for (const [id, r] of this.remotes) {
      const rp = this.remotePlayers.find(p => p.id === id);
      if (!rp) continue;
      const driving = rp.state === 'drive' && !!rp.vehicle;
      // vehicle mesh follows driver snapshot (or stays parked after exit)
      if (r.veh && (driving || rp.vehPx !== 0 || rp.vehHeading !== 0)) {
        const k = driving ? Math.min(1, dt * 9) : 1;
        const isBoat = (rp.vehicle || r.lastKind) === 'boat';
        const wy = isBoat ? -1.42 : groundHeight(rp.vehPx, rp.vehPz);
        const targetPos = new BABYLON.Vector3(rp.vehPx, wy, rp.vehPz);
        if (BABYLON.Vector3.DistanceSquared(r.veh.pos, targetPos) > 160 * 160) { r.veh.setPos(targetPos, rp.vehHeading); if (isBoat) { r.veh.pos.y = -1.42; r.veh.syncMesh(dt); r.veh.mesh.root.rotation.x = 0; r.veh.mesh.root.rotation.z = 0; } }
        else {
          r.veh.pos.x = lerp(r.veh.pos.x, targetPos.x, k);
          r.veh.pos.z = lerp(r.veh.pos.z, targetPos.z, k);
          r.veh.pos.y = isBoat ? -1.42 : groundHeight(r.veh.pos.x, r.veh.pos.z);
          r.veh.heading = angleLerp(r.veh.heading, rp.vehHeading, k);
          r.veh.speed = rp.vehSpeed;
          r.veh.syncMesh(dt);
          if (isBoat) { r.veh.mesh.root.rotation.x = 0; r.veh.mesh.root.rotation.z = 0; }
        }
        r.veh.mesh.root.setEnabled(!invisible);
        if (driving) r.veh.setLights(true, this.isNight());
      }
      // humanoid placement / passenger seating
      r.human.root.setEnabled(!invisible);
      if (driving && r.veh) {
        const spec = r.veh.spec;
        r.human.root.parent = null;
        const local = new BABYLON.Vector3(rp.seat === 0 ? -0.42 : rp.seat === 1 ? 0.42 : rp.seat === 2 ? -0.45 : 0.45, spec.wheelR + 0.55, spec.l * 0.1);
        const cos = Math.cos(rp.vehHeading), sin = Math.sin(rp.vehHeading);
        const wx = r.veh.pos.x + local.x * cos + local.z * sin;
        const wz = r.veh.pos.z - local.x * sin + local.z * cos;
        r.human.root.position.set(wx, r.veh.pos.y + local.y, wz);
        r.human.root.rotation.set(0, rp.vehHeading, 0);
        r.human.update(dt, 'drive', Math.abs(rp.vehSpeed) / 40, 0);
      } else if (rp.seat > 0 && rp.vehId) {
        // passenger: seated inside the driver's vehicle (mine or a remote's)
        const drvVeh = this.driverVehicleFor(rp.vehId);
        r.human.root.parent = null;
        if (drvVeh) {
          const local = this.seatLocal(rp.seat, { ...drvVeh.spec, kind: rp.vehicle || '' });
          const cos = Math.cos(drvVeh.heading), sin = Math.sin(drvVeh.heading);
          const wx = drvVeh.pos.x + local.x * cos + local.z * sin;
          const wz = drvVeh.pos.z - local.x * sin + local.z * cos;
          r.human.root.position.set(wx, drvVeh.pos.y + local.y, wz);
          r.human.root.rotation.set(0, drvVeh.heading, 0);
        } else {
          r.human.root.position.set(rp.tx, rp.ty, rp.tz);
          r.human.root.rotation.set(0, rp.theading, 0);
        }
        r.human.update(dt, 'drive', 0, 0);
      } else {
        r.human.root.parent = null;
        const k = Math.min(1, dt * 10);
        const cur = r.human.root.position;
        if (Math.hypot(rp.tx - cur.x, rp.tz - cur.z) > 120) cur.set(rp.tx, groundHeight(rp.tx, rp.tz), rp.tz);
        else {
          cur.x = lerp(cur.x, rp.tx, k); cur.z = lerp(cur.z, rp.tz, k);
          cur.y = rp.ty > -900 ? lerp(cur.y, rp.ty, k) : groundHeight(cur.x, cur.z);
        }
        r.human.root.rotation.set(0, angleLerp(r.human.root.rotation.y, rp.theading, k), 0);
        const moving = Math.hypot(rp.tx - cur.x, rp.tz - cur.z) > 0.4;
        const st = (!moving ? 'idle' : rp.anim === 'run' ? 'run' : rp.anim === 'jump' || rp.anim === 'fall' ? rp.anim : rp.anim === 'swim' ? 'swim' : rp.anim === 'crouch' ? 'crouch' : 'walk') as 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'crouch';
        if (rp.emote) r.human.emote(rp.emote);
        if (rp.action && rp.action !== r.human.action) r.human.setAction(rp.action);
        r.human.update(dt, st, rp.anim === 'run' ? 1 : 0.5, st === 'crouch' ? 1 : 0);
      }
    }
  }

  // ---------------- environment ----------------
  private updateEnvironment(dt: number) {
    const h = this.timeOfDay;
    const sunElev = Math.sin(((h - 6) / 12) * Math.PI); // peak at noon, negative at night
    const dayF = clamp(sunElev * 1.6 + 0.25, 0, 1);
    const duskF = clamp(1 - Math.abs(sunElev) * 2.6, 0, 1) * (h > 4 && h < 21 ? 1 : 0);
    const skyDay = new BABYLON.Color3(0.45, 0.68, 0.95);
    const skyNight = new BABYLON.Color3(0.03, 0.05, 0.1);
    const skyDusk = new BABYLON.Color3(0.98, 0.52, 0.3);
    let sky = BABYLON.Color3.Lerp(skyNight, skyDay, dayF);
    sky = BABYLON.Color3.Lerp(sky, skyDusk, duskF * 0.55);
    const weatherDim = this.weather === 'storm' ? 0.45 : this.weather === 'rain' ? 0.6 : this.weather === 'cloudy' ? 0.78 : this.weather === 'fog' ? 0.7 : this.weather === 'sandstorm' ? 0.65 : 1;
    const focus = this.mode === 'playing' ? (this.inVehicle ? this.inVehicle.pos : this.pos) : new BABYLON.Vector3(0, 0, 0);
    // sun direction rotates east->west
    const az = ((h - 6) / 12) * Math.PI; // 0..pi across the sky
    const sunDir = new BABYLON.Vector3(Math.cos(az) * 0.9, Math.max(sunElev, -0.4), 0.45).normalize();
    const sunPos = focus.add(sunDir.scale(-320));
    this.world.sun.position.copyFrom(sunPos);
    this.world.sun.setDirectionToTarget(focus);
    this.world.sun.intensity = clamp(sunElev, 0, 1) * 1.25 * weatherDim;
    this.world.sun.diffuse = new BABYLON.Color3(1, 0.95 - duskF * 0.25, 0.85 - duskF * 0.45);
    this.world.hemi.intensity = 0.22 + dayF * 0.6 * weatherDim;
    this.world.hemi.diffuse = sky;
    this.world.hemi.groundColor = new BABYLON.Color3(0.25, 0.22, 0.18).scale(0.4 + dayF * 0.6);
    this.scene.clearColor = new BABYLON.Color4(sky.r, sky.g, sky.b, 1);
    // fog by weather
    const fogByWeather: Record<string, { density: number; color: BABYLON.Color3 }> = {
      clear: { density: 0.0016, color: sky },
      cloudy: { density: 0.0024, color: sky.scale(0.9) },
      rain: { density: 0.0038, color: sky.scale(0.75) },
      storm: { density: 0.005, color: sky.scale(0.6) },
      fog: { density: 0.011, color: new BABYLON.Color3(0.72, 0.76, 0.8) },
      sandstorm: { density: 0.007, color: new BABYLON.Color3(0.85, 0.66, 0.4) },
    };
    const fw = fogByWeather[this.weather] || fogByWeather.clear;
    const chunkFogBoost = this.world.radiusChunks === 1 ? 1.35 : 1;
    this.scene.fogDensity = fw.density * chunkFogBoost;
    this.scene.fogColor = fw.color;
    // sun disc follows camera focus far away
    if (this.world.sunDisc) {
      this.world.sunDisc.position.copyFrom(focus).add(sunDir.scale(-1900));
      this.world.sunDisc.setEnabled(sunElev > -0.05 && this.weather !== 'storm' && this.weather !== 'rain');
      this.world.sunDisc.scaling.set(1, 1, 1);
    }
    // nights: windows glow, lamps on
    const nightF = clamp(1 - dayF * 1.6, 0, 1);
    for (const m of this.world.windowMats) m.emissiveColor = new BABYLON.Color3(0.55 * nightF, 0.5 * nightF, 0.42 * nightF);
    this.world.lampHeadMat.emissiveColor = new BABYLON.Color3(1.5 * nightF, 1.2 * nightF, 0.65 * nightF);
    void dt;
  }

  // ---------------- HUD / markers ----------------
  private buildHud(): HudState {
    const m = this.missions.current;
    let objective: HudState['objective'] = null;
    if (m) {
      const st = this.missions.currentTarget();
      const p = this.inVehicle ? this.inVehicle.pos : this.pos;
      const d = st ? Math.round(Math.hypot(st.x - p.x, st.z - p.z)) : 0;
      const remain = Math.max(0, m.timeLimit - m.elapsed);
      objective = {
        title: `🎯 ${m.title}`,
        sub: st ? `${st.label} • ${d}m` : '',
        timer: m.type === 'race' || m.type === 'taxi' ? `⏱ ${Math.floor(remain / 60)}:${String(Math.floor(remain % 60)).padStart(2, '0')}` : '',
      };
    }
    let prompt: HudState['prompt'] = null;
    if (this.mode === 'playing' && !this.paused) {
      if (this.inVehicle) prompt = { key: 'F', text: `Exit ${VEHICLE_CATALOG[this.inVehicleKind]?.name || 'vehicle'}` };
      else if (this.passengerOf) prompt = { key: 'F', text: 'Get out (passenger)' };
      else {
        const e = this.nearestEnterable();
        this.lastPromptVehicle = e;
        if (e) prompt = { key: 'F', text: e.kind === 'boat' ? 'Board the boat 🚤' : `Enter ${VEHICLE_CATALOG[e.kind]?.name || e.kind}` };
        else {
          const rd = this.nearestRemoteDriven();
          if (rd) prompt = { key: 'F', text: `Ride as passenger (${VEHICLE_CATALOG[rd.kind]?.name || rd.kind})` };
        }
      }
    }
    const hh = Math.floor(this.timeOfDay), mm = String(Math.floor((this.timeOfDay % 1) * 60)).padStart(2, '0');
    let wantedMsg = '';
    if (this.bustProgress > 0.03) wantedMsg = '🚓 GET MOVING — THEY’RE ABOUT TO BUST YOU!';
    else if (this.stars >= 6) wantedMsg = '⚠ MAXIMUM ALERT ⚠';
    else if (this.stars >= 4) wantedMsg = '⚠ CITY LOCKDOWN — POLICE INBOUND';
    return {
      health: clamp(this.health, 0, 100), armor: clamp(this.armor, 0, 100), stamina: clamp(this.stamina, 0, 100),
      cash: this.profile.cash, level: this.profile.level, xp01: clamp(this.profile.xp / (100 * this.profile.level), 0, 1),
      stars: this.stars, clock: `${String(hh).padStart(2, '0')}:${mm}`, weatherLabel: WEATHER_LABEL[this.weather] || this.weather,
      objective, wantedMsg, chaos: this.chaos,
      prompt,
      driving: !!this.inVehicle,
      speedKmh: this.inVehicle ? Math.round(Math.abs(this.inVehicle.speed) * 3.6) : 0,
      gear: this.inVehicle ? (this.inVehicle.speed < -0.5 ? 'R' : Math.abs(this.inVehicle.speed) < 0.5 ? 'P' : 'D') : '',
      vehHealth: this.inVehicle ? clamp(this.inVehicle.health, 0, 1) : 1,
      aiming: this.controls.s.aimHeld,
      wheelOpen: this.wheelOpen,
      equipment: this.equipment + (this.equipment === 'blaster' ? ` • ${this.ammo}` : ''),
    };
  }
  getPromptAction(): boolean { return !!this.lastPromptVehicle && !this.inVehicle; }
  private computeMarkers() {
    this.markers = [];
    if (this.mode !== 'playing') return;
    const cam = this.camera;
    const mats = this.scene.getTransformMatrix();
    const add = (world: BABYLON.Vector3, label: string, kind: string) => {
      const s = BABYLON.Vector3.Project(world, BABYLON.Matrix.Identity(), mats, new BABYLON.Viewport(0, 0, this.canvas.width, this.canvas.height));
      if (s.z > 1 || s.z < 0) return;
      const x = s.x, y = s.y;
      if (x < -40 || y < -40 || x > window.innerWidth + 40 || y > window.innerHeight + 40) return;
      this.markers.push({ x, y, label, kind });
    };
    for (const rp of this.remotePlayers) {
      const r = this.remotes.get(rp.id);
      if (!r) continue;
      const p = r.human.root.getAbsolutePosition();
      const d = BABYLON.Vector3.Distance(p, this.pos);
      if (d < 260) add(p.add(new BABYLON.Vector3(0, 2.3, 0)), rp.name, 'crew');
    }
    for (const u of this.police) add(u.veh.pos.add(new BABYLON.Vector3(0, 3.2, 0)), 'POLICE', 'police');
    const t = this.missions.currentTarget();
    if (t) add(new BABYLON.Vector3(t.x, groundHeight(t.x, t.z) + 6, t.z), '◆', 'mission');
    const near = this.nearestEnterable();
    if (!this.inVehicle && near) add(near.veh.pos.add(new BABYLON.Vector3(0, 2.4, 0)), '🚗', 'vehicle');
  }

  resize() { this.engine.resize(); }
  controlsUnlockForUi() { this.lastUiUnlock = performance.now(); this.controls.unlockPointer(); }
  controlsLockAgain() { if (this.mode === 'playing' && !this.paused) this.controls.lockPointer(); }
  dispose() {
    this.disposed = true;
    this.persist();
    this.engine.dispose();
  }
}
