import {lures} from '../../../shared/lures.js';
import {SnareView} from '../world/SnareView.js';
import {SchoolMap} from '../ui/SchoolMap.js';
import {pad,type ExtractionMode} from '../../../shared/extraction.js';
import {pressure} from '../audio/Pursuit.js';
import {WardView} from '../world/WardView.js';
import {Campus} from '../world/Campus.js';
import {visible,sites,tasks} from '../../../shared/campus.js';
import {ASSIST_SECONDS,canAssist} from '../../../shared/teamwork.js';
import {VENT_ENDS,VENT_RANGE,VENT_SECONDS,BRACE_SECONDS,UNBRACE_SECONDS,canBrace} from '../../../shared/pursuit.js';
import {HAUNT_CUES} from '../../../shared/haunt.js';
import {Radio} from './Radio.js';
import { ServiceView } from './ServiceView.js';
import {type Stage} from '../../../shared/service.js';
import { editLayout } from '../ui/LayoutEditor.js';
import { saveSettings } from '../../../shared/configuration.js';
import { lightRequest, bearing } from './survival.js';
import { FUSE_INSTALL_SECONDS, GENERATOR_START_SECONDS, POWER_SWITCH_SECONDS, CHAIN_REMOVE_SECONDS, GATE_ACTIVATE_SECONDS, REPAIR_SECONDS, GATE_TRAVERSABLE_AT } from '../../../shared/progression.js';
import { squadObjective, squadRoleLabel, type SquadRole } from '../../../shared/squad.js';
import { roomAtLevel, LEVEL_WALLS } from '../../../shared/levels.js';
/**
 * In-match game session. Owns the world, the local player prediction,
 * remote entities, interaction targeting, server event handling,
 * spectating and the match → results lifecycle. The server remains the
 * authority for every gameplay decision; this class renders it and sends
 * input intentions.
 */
import * as THREE from 'three';
import {
  GHOST,
  GHOST_ABILITIES,
  GHOST_PLAYER,
  GhostForm,
  ITEM_NAMES,
  ItemType,
  MatchState,
  OBJECTIVES,
  PLAYER,
  PlayerState as PS,
  GhostState as GS,
  QUICK_PHRASES,
  type GhostAbilityId,
} from '../../../shared/constants.js';
import { DOORS, GATE_DOOR_ID, GATE_POS, GENERATOR_POS, HIDING_SPOTS, TELEPORT_ANCHORS, roomNameAt, WALL_AABBS, doorAABB } from '../../../shared/map.js';
import { hasLineOfSight, type AABB } from '../../../shared/physics.js';
import { ALL_DOORS, canOperateDoor, doorAABBOf } from '../../../shared/doors.js';
import {
  LEVEL_BY_ID,
  LEVEL_DOORS,
  LEVEL_SEARCHABLES,
  LEVEL_HIDING_SPOTS,
  CCTV_CAMERAS,
  type LevelId,
} from '../../../shared/levels.js';
import {
  MSG_CHAT,
  MSG_GHOST_ABILITY,
  MSG_GHOST_ATTACK,
  MSG_GHOST_INPUT,
  MSG_HOLD,
  MSG_CCTV,
  MSG_GENERATOR,
  MSG_INPUT,
  MSG_INTERACT,
  MSG_DRAWER,
  MSG_QUICK,
  MSG_REMATCH,
} from '../../../shared/events.js';
import type { ServerEvent, ParanormalKind, GhostPrivateState, RoleMessage } from '../../../shared/types.js';
import { GhostController } from '../ghost/GhostController.js';
import { GhostHud } from '../ghost/GhostHud.js';
import { GhostVision } from '../ghost/GhostVision.js';
import type { GameSettings } from '../../../shared/configuration.js';
import type { NetClient, GameStateLike, PlayerLike } from '../multiplayer/NetClient.js';
import type { World } from '../world/World.js';
import type { Hud } from '../ui/Hud.js';
import type { UI } from '../ui/UI.js';
import type { AudioEngine } from '../audio/AudioEngine.js';
import type { InputManager } from '../player/Input.js';
import type { MobileControls } from '../ui/MobileControls.js';
import type { ProfileData } from './Profile.js';
import { applyMatchToProfile } from './Profile.js';
import { LocalPlayer } from '../player/LocalPlayer.js';
import { RemotePlayers } from '../entities/RemotePlayers.js';
import { ItemModels } from '../entities/ItemModels.js';
import { GhostAudio } from './GhostAudio.js';
// ---- V0.4 — The Intelligence of Fear ----
import { GhostRenderer } from '../ghosts/GhostRenderer.js';
import { GhostVoices } from '../ghosts/GhostAudio.js';
import { applyGhostVision, visionFilter } from '../ghosts/GhostVision.js';
import { HallucinationLayer, type HallucinationEvent } from '../horror/Hallucinations.js';
import { FearFx } from '../horror/FearFx.js';
import { InvestigationUI, type JournalStateView, type ToolResult } from '../investigation/InvestigationUI.js';
// V0.5 — every night is different: missions, puzzles, cooperative mechanics.
import { MissionHUD, type MissionHudPoint } from '../missions/MissionHUD.js';
import { MissionJournal } from '../missions/MissionJournal.js';
import { MissionNotifications } from '../missions/MissionNotifications.js';
import { MissionInteractions, type CrateView } from '../missions/MissionInteractions.js';
import { PuzzleInterface } from '../missions/PuzzleInterface.js';
import type { MissionSnapshotMessage, MissionDetail } from '../../../shared/missions/MissionTypes.js';
import type { PuzzleView } from '../../../shared/puzzles/PuzzleTypes.js';
import { AiDebugOverlay } from '../dev/AiDebugOverlay.js';
// V0.5.3 — first-person presence: the survivor's own arms, torch and tools.
import { FirstPersonHands, probeWallDistance, type SkinToneId } from '../player/FirstPersonHands.js';
import { DrawerModels } from '../world/DrawerModels.js';
import { drawerById, drawerStandPoint, DRAWER_TRAVEL, DRAWER_REACH_AT } from '../../../shared/drawers.js';
import { hideSpotById, type HideSpot } from '../../../shared/hiding.js';
import { VIEW_WALL_PROBE } from '../../../shared/viewmodel.js';
import { GHOST_TYPES, type GhostId } from '../../../shared/ghosts/GhostTypes.js';

interface TargetInfo {
  kind:
    | 'free' | 'lure'
    | 'door'
    | 'item'
    | 'generator'
    | 'gate'
    | 'hide'
    | 'revive'
    | 'selfRevive'
    | 'switchboard'
    | 'search'
    | 'cctv'
    | 'powerSwitch'
    | 'ward' | 'coach' | 'service' | 'drawer' | 'vent' | 'assist';
  id: string;
  label: string;
  holdAction?:
    | 'fuse'
    | 'repair'
    | 'revive'
    | 'gate'
    | 'selfRevive'
    | 'restorePower'
    | 'chalk'
    | 'search'
    // V0.5.2 Door Escape
    | 'start'
    | 'chain'
    | 'powerSwitch' | 'brace' | 'unbrace' | 'vent' | 'assistHeal' | 'assistCharge' | 'giveItem';
  info?: boolean; // informational only, no action
}

export class GameApp {
  private ward?:WardView;
  private campus?:Campus;
  private world: World;
  private net: NetClient;
  private hud: Hud;
  private ui: UI;
  private audio: AudioEngine;
  private input: InputManager;
  private mobile: MobileControls;
  private settings: GameSettings;
  private profile: ProfileData;
  private snares?:SnareView;
  private schoolMap?:SchoolMap;
  private service?:ServiceView;
  private radio?:Radio;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  /** V0.5.3 — the first-person viewmodel (arms, torch, crowbar, carried items). */
  private hands: FirstPersonHands | null = null;
  private handsGrabStartedAt = -1;
  /** V0.5.3 — the physical drawer panels in the school. */
  private drawerModels: DrawerModels | null = null;
  /** V0.5.3 — which hiding spot the camera is inside, for the entry/exit path. */
  private hideSpotView: HideSpot | null = null;
  private hideBlend = 0;
  /** V0.5.3 — a door press is a tap (normal) or a hold (quiet); decided on release. */
  private pendingDoor: { id: string; t: number; quietSent: boolean } | null = null;

  player = new LocalPlayer();
  private remote: RemotePlayers | null = null;
  private ghostModel: GhostRenderer | null = null;
  // ---- V0.4 layers ----
  private ghostVoices: GhostVoices | null = null;
  private hallu: HallucinationLayer | null = null;
  private fearFx: FearFx | null = null;
  private invUI: InvestigationUI | null = null;
  // ---- V0.5 mission layer ----
  private missionHud: MissionHUD | null = null;
  private missionJournalUI: MissionJournal | null = null;
  private missionNotes: MissionNotifications | null = null;
  private missionWorld: MissionInteractions | null = null;
  private puzzleUI: PuzzleInterface | null = null;
  private missionSnapshot: MissionSnapshotMessage | null = null;
  private missionPoints: MissionHudPoint[] = [];
  private missionHolding: { uid: string; stepId: string } | null = null;
  private missionPointsTimer = 0;
  private missionTargetKey = '';
  private missionInput = { pressed: false, held: false, released: false };
  private aiDebug: AiDebugOverlay | null = null;
  private fearState = { fear: 0, stage: 'calm', phase: 'calm', intensity: 0.5 };
  private journalCache: JournalStateView | null = null;
  private toolCooldown = 0;
  /** Lobby config: reduced horror / investigation off are mirrored here. */
  private horrorReduced = false;
  private lastStrike=-Infinity;
  private nextScrape=0;
  private stride=new Map<string,number>();
  private scareAt=0;
  private scareRoll=-1;
  private lastArea='';
  private footfalls(state:GameStateLike,dt:number){
    state.players.forEach((p,id)=>{
      const self=id===this.localId;
      if(!p.connected||p.hidingSpotId||p.state===PS.ELIMINATED||p.state===PS.ESCAPED||(!self&&
        (p.level!==this.player.level||Math.hypot(p.x-this.player.x,p.z-this.player.z)>10)))return;
      const moving=self?this.player:p;
      if(!moving.moving||moving.speed<.2||self&&this.paused){this.stride.delete(id);return;}
      const left=(this.stride.get(id)??0)-dt;
      if(left>0){this.stride.set(id,left);return;}
      const crawl=p.state===PS.DOWNED;
      this.stride.set(id,crawl?1.1:moving.crouching?.85:moving.sprinting?.32:.5);
      this.audio.play('footstep',{...(self?{}:{x:p.x,z:p.z}),volume:crawl?.23:moving.crouching?.14:moving.sprinting?.91:.57,subtitle:false});
    });
  }
  private ambush(now:number,area:string,close:boolean){
    if(this.paused||this.horrorReduced||this.settings.accessibility.reducedFlashing||
      this.settings.accessibility.jumpscareIntensity<.34||this.service?.open||now<this.scareAt)return;
    const entered=area!==this.lastArea;
    if(!entered&&!close&&now-this.scareAt<6)return;
    this.lastArea=area;
    this.scareAt=now+17+Math.random()*30;
    const pick=(this.scareRoll+1+Math.floor(Math.random()*3))%4;
    this.scareRoll=pick;
    const x=this.player.x+Math.sin(this.player.yaw)*1.55,z=this.player.z+Math.cos(this.player.yaw)*1.55;
    if(pick===0){this.audio.play('doorSlam',{x,z,volume:.77,subtitle:false});this.scare(true);}
    if(pick===1){this.audio.play('metalDrag',{x,z,volume:.65,subtitle:false});this.audio.play('knock',{x,z,volume:.7,subtitle:false});}
    if(pick===2){this.audio.play('raggedBreath',{x,z,volume:.75,subtitle:false});this.scare(true);}
    if(pick===3){this.audio.play('ghostStep',{x,z,volume:.9,subtitle:false});this.audio.play('rattle',{volume:.6,subtitle:false});this.scare(true);}
  }
  private scare(glimpse=false){
    const a=this.settings.accessibility,now=performance.now();
    if(this.horrorReduced || a.reducedFlashing || a.jumpscareIntensity<.34 ||
       now-this.lastStrike<(glimpse?20000:550))return;
    this.lastStrike=now;
    this.ghostModel?.strike(a.jumpscareIntensity,glimpse);
    this.audio.play(glimpse?'glimpse':'jumpscare',{volume:glimpse?.68:.97,subtitle:false});
  }
  private itemModels: ItemModels | null = null;
  private ghostAudio = new GhostAudio();
  private localId = '';
  private active = false;
  private inputSendAcc = 0;
  private lastMotion = 0;
  private lastStickX=0;
  private lastStickZ=0;
  private flashlightOn = false;
  // V0.5.1 — flashlight beam mode (0 LOW, 1 NORMAL, 2 BOOST), a weak emergency
  // reserve for a dead battery, and the dark-adaptation ramp.
  private flashMode = 1;
  private emergencyReserve = 1;
  private emergencyActive = false;
  private adaptLevel = 0;
  private darkTime = 0;
  private lastBatteryWarn = -1;
  private selectedSlot = 0;
  private currentTarget: TargetInfo | null = null;
  private holdActive: { action: string; targetId: string; duration: number; t: number } | null = null;
  private spectateTargetId = '';
  private spectating = false;
  private hidingNow = false;
  private eventFlickerTimer = 0;

  private nextBreath=0;
  private lastObjectiveKey = '';
  private objectiveHudTimer = 0;
  private roundSeed=-1;
  private airExit=0;
  private resultsShown = false;
  private didEscape = false;
  private matchApplied = false;
  private pingMarkers = new Map<string, { el: HTMLDivElement; pos: THREE.Vector3; until: number }>();
  private paused = false;
  private pausePanel: HTMLDivElement;
  private stateCache: GameStateLike | null = null;
  // ---- V0.2 — Hunt Your Friends ----
  role: 'survivor' | 'ghost' = 'survivor';
  private roleInfo: RoleMessage | null = null;
  private ghostController: GhostController | null = null;
  private ghostHud: GhostHud | null = null;
  private ghostVision: GhostVision | null = null;
  private ghostPriv: GhostPrivateState | null = null;
  private ghostTargeting: GhostAbilityId | null = null;
  private survivorIdsVisibleToGhost = new Set<string>();
  private pendingTimeouts: number[] = [];
  private imitationActive = false;
  private heardDouble=false;
  private lastDangerStage = 0;
  private lastBlackoutKey = '';
  private lastWeatherKey = '';
  private lastActiveLevelsKey = '';
  private attackCuePlayed = false;
  private selfReviveHoldActive = false;
  /** Set by main.ts when the private role message arrives (reveal screen). */
  setRoleInfo(msg: RoleMessage): void {
    this.roleInfo = msg;
    this.role = msg.role;
  }

  constructor(deps: {
    world: World;
    net: NetClient;
    hud: Hud;
    ui: UI;
    audio: AudioEngine;
    input: InputManager;
    mobile: MobileControls;
    settings: GameSettings;
    profile: ProfileData;
  }) {
    this.world = deps.world;
    this.net = deps.net;
    this.hud = deps.hud;
    this.ui = deps.ui;
    this.audio = deps.audio;
    this.input = deps.input;
    this.mobile = deps.mobile;
    this.settings = deps.settings;
    this.profile = deps.profile;
    this.scene = deps.world.scene;
    this.camera = deps.world.camera;
    this.localId = deps.net.sessionId;

    // V0.5.3 — build the viewmodel once per session. Sleeve colour comes from the
    // player's own profile, so the arms you see are the survivor other players see.
    this.hands = new FirstPersonHands({
      playerColor: deps.profile.color,
      skinTone: ((deps.profile as unknown as { skinTone?: SkinToneId }).skinTone ?? 'warm') as SkinToneId,
      lowQuality: deps.settings.graphics.preset === 'low',
    });
    this.drawerModels = new DrawerModels(deps.world.scene, deps.settings.graphics.preset === 'low');

    this.audio.onSubtitle = (cue) => this.hud.subtitle(cue.label, cue.dir);

    this.pausePanel = document.createElement('div');
    this.pausePanel.className = 'center-banner';
    this.pausePanel.style.display = 'none';
    this.pausePanel.style.pointerEvents = 'auto';
    this.pausePanel.innerHTML = '<div style="letter-spacing:3px;font-size:16px;margin-bottom:12px">PAUSED</div>';
    const resume = document.createElement('button');
    resume.className = 'btn primary';
    resume.textContent = 'RESUME';
    resume.addEventListener('click', () => this.setPaused(false));
    const leave = document.createElement('button');
    leave.className = 'btn danger';
    leave.textContent = 'LEAVE MATCH';
    leave.addEventListener('click', () => {
      this.setPaused(false);
      this.onLeaveMatch();
    });
    const customize = document.createElement('button');
    customize.className = 'btn';
    customize.textContent = 'TOUCH CONTROLS';
    customize.onclick = () => editLayout(this.settings.controls, () => {
      saveSettings(this.settings);
      this.mobile.applyControls(this.settings.controls);
    });
    const voice=document.createElement('button');
    voice.className='btn';voice.textContent='VOICE';
    voice.onclick=()=>this.radio?.menu();
    this.pausePanel.append(resume,customize,voice,leave);
    document.getElementById('ui-root')!.appendChild(this.pausePanel);
  }

  onLeaveMatch: () => void = () => {};

  get isActive(): boolean {
    return this.active;
  }

  /**
   * V0.3 — the server owns the play area; the client only reads it. Every
   * client therefore builds and collides against the same level list.
   */
  private activeLevelsFrom(state: GameStateLike): LevelId[] {
    const raw = (state as unknown as { activeLevels?: string }).activeLevels ?? 'ground';
    const parts = raw.split(',').map((l) => l.trim()).filter(Boolean) as LevelId[];
    return parts.length > 0 ? parts : ['ground'];
  }

  private extractionMode(state: GameStateLike): ExtractionMode {
    const mode = state.escape?.mode;
    return mode === 'helicopter' || mode === 'combined' ? mode : 'door';
  }

  // ------------------------------------------------------------------
  // Lifecycle
  // ------------------------------------------------------------------

  start(state: GameStateLike,lobbyRadio?:Radio): void {
    if(this.active){
      const role=this.role;
      this.stop();
      this.role=role;
    }
    this.currentTarget=null;this.lastObjectiveKey='';this.objectiveHudTimer=0;this.roundSeed=state.seed;this.airExit=0;
    this.localId = this.net.sessionId;
    this.lastStrike=-Infinity;this.nextScrape=0;this.stride.clear();this.scareAt=15+Math.random()*20;this.lastArea="";this.scareRoll=-1;
    const levels = this.activeLevelsFrom(state);
    this.service?.dispose();
    this.ward?.dispose();this.ward=undefined;
    this.campus?.dispose();this.campus=undefined;
    this.player.campus=!!state.escape?.coach;
    this.schoolMap?.dispose();
    this.schoolMap=this.player.campus?undefined:new SchoolMap(levels,()=>!this.paused&&!this.resultsShown&&!this.service?.open,()=>this.input.exitLock(),()=>this.input.requestLock());
    this.drawerModels?.setCampus(this.player.campus);
    this.world.buildGameWorld(levels,this.player.campus);
    if(this.player.campus)this.campus=new Campus(this.scene,this.net,pickup=>this.audio.play(pickup?'pickup':'uiClick',{volume:.55,subtitle:false}));
    this.radio?.dispose();this.radio=undefined;
    if(!state.practice)this.radio=lobbyRadio??new Radio(this.net,this.settings.audio,msg=>this.hud.toast(msg,'warn'));
    this.radio?.enterGame();
    (this.pausePanel.children[3] as HTMLElement).style.display=this.radio?'':'none';
    this.service=state.escape?.dawn||state.escape?.coach?undefined:new ServiceView(this.audio,this.net,this.scene);
    this.net.send('kit',{id:this.profile.kit??0});
    this.world.setKit(this.profile.kit??0);
    this.player.setActiveLevels(levels);
    this.lastActiveLevelsKey = levels.join(',');
    this.world.scene.userData.activeLevels = levels;
    this.snares=new SnareView(this.scene);
    this.remote = new RemotePlayers(this.scene, this.world.tex.nameplateBg,this.settings.graphics.preset==='low'?2:this.settings.graphics.preset==='high'?5:3);
    this.ghostModel = new GhostRenderer(
      this.scene,
      this.world.tex.uniform,
      this.world.tex.spot,
      (this.settings.graphics.preset === 'low'||this.input.isTouchDevice&&this.settings.graphics.preset==='medium') ? 'low' : this.settings.graphics.preset === 'high' ? 'high' : 'medium',
    );
    // V0.4 layers. Reduced horror is a lobby setting *and* an accessibility
    // preference; either one is enough to soften the experience.
    this.horrorReduced =
      this.settings.accessibility.jumpscareIntensity < 0.34 ||
      this.settings.accessibility.reducedFlashing ||
      Boolean((state as unknown as { reducedHorror?: boolean }).reducedHorror);
    this.ghostVoices = new GhostVoices(this.audio);
    this.hallu = new HallucinationLayer(this.scene, this.audio, {
      reduced: this.horrorReduced,
      quality: (this.settings.graphics.preset === 'low'||this.input.isTouchDevice&&this.settings.graphics.preset==='medium') ? 'low' : this.settings.graphics.preset === 'high' ? 'high' : 'medium',
    });
    this.fearFx = new FearFx(this.audio, this.horrorReduced);
    this.invUI = new InvestigationUI({ reduced: this.horrorReduced, mobile: this.input.isTouchDevice });
    // ---- V0.5.2 THE FINAL EXIT: there is no mission system in Door Escape ----
    // No journal, no objective panel, no puzzle window, no mission markers: the
    // six-tick objective line in the HUD is the whole progression UI.
    this.missionHud = null;
    this.missionNotes = null;
    this.missionJournalUI = null;
    this.puzzleUI = null;
    this.missionWorld = null;
    this.invUI.setOnIdentify((ghostId) => this.net.send('identify', { ghostId }));
    this.aiDebug = new AiDebugOverlay(() => this.net.send('aiDebug', {}));
    this.fearFx.setActive(false);
    this.invUI.setActive(false);
    
    this.ward=new WardView(this.scene,this.net,(own,hit)=>{
      this.audio.wardBlast(own,hit);
      if(own&&!this.settings.accessibility.reducedMotion)this.hands?.discharge();
    },()=>this.audio.play('uiClick',{volume:.5,subtitle:false}));
    this.itemModels = new ItemModels(this.scene);
    this.ghostAudio.reset();
    this.hud.clearFeed();
    this.hud.setVisible(true);
    this.input.enabled = true;
    this.input.resetToggles();
    this.active = true;
    this.resultsShown = false;
    this.didEscape = false; this.matchApplied = false;
    this.spectating = false;
    this.hidingNow = false;
    this.selectedSlot = 0;
    this.flashlightOn = false;
    this.lastObjectiveKey = '';
    this.adaptLevel = this.darkTime = 0;
    this.lastBatteryWarn = -1;
    this.stateCache = state;
    this.imitationActive = false;
    this.lastDangerStage = 0;
    this.lastBlackoutKey = '';
    this.survivorIdsVisibleToGhost.clear();

    // ---- V0.2: resolve my role from the authoritative state ----
    const me = state.players.get(this.localId);
    const huntMode = state.mode === 'hunt';
    // The private role message is the most reliable source: the state patch
    // that flips the match to PLAYING can arrive before the role lands.
    this.role = this.roleInfo?.role ?? (huntMode && me?.role === 'ghost' ? 'ghost' : 'survivor');
    this.input.ghostMode = this.role === 'ghost';

    if (this.role === 'ghost') {
      // The ghost has its own interface — never stack the survivor HUD on it.
      this.hud.setVisible(false);
      this.mobile.setInMatch(false);
      this.startGhostMode(state);
      if (!this.input.isTouchDevice) this.input.requestLock();
      return;
    }

    this.mobile.setVisible(this.input.isTouchDevice);
    this.mobile.setInMatch(true);
    this.fearFx?.setActive(true);
    this.invUI?.setActive(false);
    
    this.pendingTimeouts.push(window.setTimeout(() => this.invUI?.setPrompt(null), 6000));
    if (me) {
      this.player.snapTo(me.x, me.z, me.yaw, (me as unknown as { y?: number }).y ?? 0);
    }
    this.player.applyAccessibility({
      headBob: this.settings.accessibility.headBob,
      reducedMotion: this.settings.accessibility.reducedMotion,
    });
    this.service?.sync(state.escape?.service??'',state.matchTime,(state.escape?.gateProgress??0)>0&&!state.gateOpen,this.settings.accessibility.reducedFlashing);

    this.applyStateSideEffects(state);
    this.audio.setPowerHum(state.powerOn);
    this.audio.setGeneratorRunning(state.escape?.generatorPhase==='RUNNING',GENERATOR_POS.x,GENERATOR_POS.z);
    if (!this.input.isTouchDevice) this.input.requestLock();
  }

  /**
   * The private role message can land after the match view has already been
   * built (state patch racing the targeted message). Re-check it each frame
   * so the ghost never accidentally plays with survivor controls.
   */
  private syncRoleFromMessages(state: GameStateLike): void {
    const want = this.roleInfo?.role;
    if (!want || want === this.role) return;
    this.role = want;
    this.input.ghostMode = want === 'ghost';
    if (want === 'ghost' && !this.ghostController) {
      this.startGhostMode(state);
      this.hud.setVisible(false);
    }
  }

  /** V0.2 — the ghost player's dedicated setup (same renderer, no duplication). */
  private startGhostMode(state: GameStateLike): void {
    // The ghost's own ref is always in its view, but a first patch frame can
    // arrive before the ref exists — fall back to the spawn origin.
    const gh = state.ghostHuman;
    this.ghostController = new GhostController();
    this.ghostController.snapTo(gh?.x ?? 0, gh?.z ?? 0, gh?.yaw ?? 0);
    this.ghostHud = new GhostHud(document.getElementById('ui-root')!, {
      onAbility: (id) => this.requestAbility(id),
      onAttack: () => this.requestGhostAttack(),
    });
    this.ghostHud.setVisible(true);
    this.ghostVision = new GhostVision(this.scene, this.settings.accessibility.reducedMotion);
    this.ghostVision.setActive(true);
    // The ghost uses the mobile joystick too (movement + ability wheel).
    this.mobile.setVisible(this.input.isTouchDevice);
    this.mobile.setGhostMode(true, {
      onAttack: () => this.requestGhostAttack(),
      onManifest: () => this.requestAbility('manifest'),
      onHunt: () => this.requestAbility('hunt'),
      onAbility: (id) => this.requestAbility(id),
    });
    this.hud.banner('YOU ARE THE HEADMASTER', 'Your school. Your rules. Prevent the survivors from escaping.', 4);
    this.audio.play('bell', { volume: 0.8, subtitle: false });
    this.hud.feed('You are invisible. Gather strength. Listen for the careless.', true);
  }

  stop(): void {
    this.ward?.dispose();this.ward=undefined;
    this.campus?.dispose();this.campus=undefined;
    this.radio?.dispose();this.radio=undefined;
    this.schoolMap?.dispose();this.schoolMap=undefined;
    this.service?.dispose();this.service=undefined;
    this.active = false;
    this.input.enabled = false;
    this.input.ghostMode = false;
    this.input.exitLock();
    this.mobile.setVisible(false);
    this.mobile.setGhostMode(false);
    this.hud.setVisible(false);
    // V0.2 cleanup — no leaked timers, entities or listeners between matches.
    for (const t of this.pendingTimeouts) window.clearTimeout(t);
    this.pendingTimeouts = [];
    this.ghostHud?.root.remove();
    this.ghostHud = null;
    this.ghostVision?.dispose();
    this.ghostVision = null;
    this.ghostController = null;
    this.ghostPriv = null;
    this.ghostTargeting = null;
    this.role = 'survivor';
    this.imitationActive = false;
    this.snares?.dispose();this.snares=undefined;
    this.remote?.disposeAll();
    this.ghostModel?.dispose();
    this.ghostVoices = null;
    this.hallu?.dispose();
    this.hallu = null;
    this.fearFx?.dispose();
    this.fearFx = null;
    this.invUI?.dispose();
    this.invUI = null;
    // ---- V0.5 mission layer ----
    this.puzzleUI?.dispose();
    this.puzzleUI = null;
    this.missionJournalUI?.dispose();
    this.missionJournalUI = null;
    this.missionHud?.dispose();
    this.missionHud = null;
    this.missionNotes?.dispose();
    this.missionNotes = null;
    this.missionWorld?.dispose();
    this.missionWorld = null;
    this.missionSnapshot = null;
    this.missionPoints = [];
    this.missionHolding = null;
    this.missionTargetKey = '';
    this.aiDebug?.dispose();
    this.aiDebug = null;
    this.journalCache = null;
    this.fearState = { fear: 0, stage: 'calm', phase: 'calm', intensity: 0.5 };
    this.itemModels?.disposeAll();
    this.remote = null;
    this.ghostModel = null;
    this.itemModels = null;
    this.audio.stopLoops();
    this.world.disposeWorld();
    for (const [, m] of this.pingMarkers) m.el.remove();
    this.pingMarkers.clear();
    this.holdActive = null;
    this.hud.setHoldProgress(null);
    this.setPaused(false);
  }

  setPaused(p: boolean): void {
    this.paused = p;
    if(p)this.audio.stopPursuit();
    this.pausePanel.style.display = p ? 'block' : 'none';
    if (p) this.input.exitLock();
    else if (this.active && !this.input.isTouchDevice) this.input.requestLock();
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  // ------------------------------------------------------------------
  // Server event handling
  // ------------------------------------------------------------------

  handleEvent(ev: ServerEvent): void {
    switch (ev.event) {
      case 'reckoning': {
        if(!this.active||this.player.level!=='ground')break;
        const {x,z}=ev;
        const soft=this.horrorReduced||this.settings.accessibility.reducedFlashing;
        this.audio.play('bell',{x,y:1.3,z,volume:soft?.35:.7,subtitle:false});
        this.audio.play('metalDrag',{x,y:1.3,z,delay:.62,volume:soft?.26:.55,subtitle:false});
        if(!soft&&Math.hypot(this.player.x-x,this.player.z-z)<7)this.eventFlickerTimer=.35;
        break;
      }
      case 'braceSound': {
        const door=ALL_DOORS.find(d=>d.id===ev.doorId);
        if(door)this.audio.play(ev.action==='break'?'doorSlam':ev.action==='hit'?'knock':'metalDrag',
          {x:door.x,y:door.y+1.15,z:door.z,volume:ev.action==='break'?.95:.62,subtitle:false});
        break;
      }
      case 'ventSound':
        this.audio.play('metalDrag',{x:ev.x,y:.6,z:ev.z,volume:.58,subtitle:false});
        if(ev.targetId===this.localId&&ev.exit){this.holdActive=null;this.hud.setHoldProgress(null);}
        break;
      case 'hauntCue': {
        const cue=HAUNT_CUES[ev.cue];
        const me=this.stateCache?.players.get(this.localId);
        if(!cue||!this.active||this.paused||!me||me.hidingSpotId||me.state===PS.ELIMINATED||me.state===PS.ESCAPED)return;
        const reduced=this.horrorReduced||this.settings.accessibility.reducedFlashing||this.settings.accessibility.jumpscareIntensity<.34;
        cue.sounds.forEach((sound,i)=>this.audio.play(sound,{x:ev.x+Math.cos(ev.yaw)*i*.55,
          y:ev.y+1.2,z:ev.z+Math.sin(ev.yaw)*i*.55,volume:cue.strength*(reduced?.52:1),
          delay:i*cue.interval,subtitle:false}));
        if(!reduced){
          if(cue.visual==='dim')this.eventFlickerTimer=.8;
          if(cue.visual==='shadow'&&Math.abs(this.player.y-ev.y)<1&&this.losClear(this.player.x,this.player.z,ev.x,ev.z))
            this.hallu?.spawn({id:cue.id,index:ev.cue,name:'',category:'figure',render:'silhouette',scope:'private',intensity:2,
              duration:1.4,x:ev.x,y:ev.y,z:ev.z,level:this.player.level,room:'',targetId:this.localId,text:'',yaw:ev.yaw,fear:this.fearState?.fear??0});
          if(cue.visual==='glimpse')this.scare(true);
        }
        break;
      }
      case 'playerJoined':
        this.hud.feed(`${ev.name} entered the school.`);
        break;
      case 'playerLeft':
        this.hud.feed(`${ev.name} left.`, true);
        break;
      case 'playerReconnected':
        this.hud.feed(`${ev.name} reconnected.`);
        break;
      case 'hostChanged':
        this.hud.feed(`${ev.name} is now the host.`);
        break;
      case 'error':
        this.hud.feed(ev.message, true);
        break;
      case 'matchStarted':
        this.audio.play('bell', { volume: 0.8, subtitle: true });
        break;
      case 'matchEnded':
        this.onMatchEnded(ev.winner);
        break;
      case 'ghostWake':
        if(this.settings.hud.environmentCaptions)this.hud.feed(ev.message,true);
        this.hud.subtitle('🔔 The bell tolls once. He is awake.', 0);
        this.audio.play('bell', { volume: 0.7, subtitle: false });
        break;
      case 'chaseStart':
        if(ev.targetId && ev.targetId!==this.localId)break;
        {
          const g=this.stateCache?.ghost;
          this.audio.play('raggedBreath',{x:g?.x,y:(g?.y??0)+1.2,z:g?.z,volume:.9,subtitle:false});
        }
        this.audio.play('chaseSting', { volume:.45,subtitle:true });
        this.hud.hurt();
        break;
      case 'playerDowned': {
        const mine = ev.targetId === this.localId;
        this.hud.feed(mine ? 'Downed · Crawl to a teammate' : `${ev.name} is down!`, true);
        if (mine) {
          this.scare();
          this.audio.play('downed', { subtitle: true });
          this.hud.hurt();
          this.player.knock();
        } else {
          this.audio.play('downed', { volume: 0.7 });
        }
        break;
      }
      case 'cupboardWarning':
        if(ev.targetId===this.localId)this.audio.play('rattle',{volume:.85,subtitle:false});
        break;
      case 'playerEliminated':
        if(ev.targetId===this.localId)this.scare();
        this.hud.feed(`${ev.name} was taken by the Headmaster.`, true);
        break;
      case 'teamAssist':
        this.audio.play('revive',{subtitle:false});
        break;
      case 'playerRevived':
        this.hud.feed(`${ev.by} revived ${ev.name}.`);
        this.audio.play('revive', { subtitle: false });
        break;
      case 'playerEscaped': {
        const mine = ev.playerId === this.localId;
        if(mine)this.didEscape=true;
        this.airExit=ev.route==='helicopter'&&this.service?performance.now():0;
        this.hud.feed(mine ? 'You escaped into the night!' : `${ev.name} escaped!`);
        this.audio.play('escape', { subtitle: mine });
        if (mine) this.hud.banner('YOU ESCAPED', 'Watch your teammates — the night is not over for them.', 4);
        break;
      }
      case 'itemPicked':
        this.hud.feed(`${ev.name} picked up: ${ev.item}.`);
        this.audio.play('pickup', { subtitle: false, volume: 0.7 });
        break;
      case 'objective':
        this.hud.feed(ev.message);
        if(ev.message.startsWith('Fuse installed'))this.audio.play('fuse',{x:GENERATOR_POS.x,z:GENERATOR_POS.z,subtitle:false});
        break;
      case 'generatorRunning':
        this.audio.play('generatorStart',{...GENERATOR_POS,subtitle:true});
        this.audio.setGeneratorRunning(true,GENERATOR_POS.x,GENERATOR_POS.z);
        break;
      case 'powerRestored':
        this.world.setGeneratorState(3,true);
        this.audio.setPowerHum(true);
        this.audio.play('powerUp',{volume:.68,subtitle:true});
        break;
      case 'chainRemoved':
        this.audio.play('chainFall',{...GATE_POS,label:'Chain falls',subtitle:true});
        break;
      case 'gateOpening':
        this.audio.play('gateMotor',{...GATE_POS,label:'Gate motor',subtitle:true});
        break;
      case 'gateOpen':
        this.audio.play('doorSlam',{...GATE_POS,label:'Gate open',subtitle:true,volume:.62});
        break;
      case 'paranormal':
        this.handleParanormal(ev.kind);
        break;
      // ---- V0.2 — Hunt Your Friends events ----
      case 'huntWarning':
        this.hud.feed('🔔 THE BELL IS RINGING — HE IS COMING!', true);
        this.hud.subtitle('🔔 A bell tolls somewhere in the school…', 0);
        this.audio.play('bell', { volume: 0.9, subtitle: true });
        this.world.flickerLevel = 1;
        break;
      case 'huntStarted':
        this.hud.feed('HE IS HUNTING — RUN!', true);
        this.hud.hurt();
        this.player.knock();
        this.audio.play('chaseSting', { subtitle: true });
        break;
      case 'huntEnded':
        this.hud.feed('The hunt is over. He is recovering…');
        this.audio.play('whisper', { volume: 0.5, subtitle: false });
        this.world.flickerLevel = 0;
        break;
      case 'ghostManifested':
        this.hud.feed('👁 The Headmaster stands before you!', true);
        this.hud.subtitle('👁 A tall figure materializes nearby', 0);
        this.audio.play('whisper', { x: ev.x, z: ev.z, volume: 0.8, subtitle: true });
        break;
      case 'ghostUnmanifested':
        this.hud.feed('He is gone… for now.');
        break;
      case 'teleportWarning':
        this.hud.subtitle('🌀 Something shifts in the shadows nearby', 0);
        this.audio.play('whisper', { x: ev.x, z: ev.z, volume: 0.6, subtitle: true });
        break;
      case 'teleportArrive':
        this.audio.play('whisper', { x: ev.x, z: ev.z, volume: 0.5, subtitle: false });
        break;
      case 'blackoutStart':
        this.hud.feed(`⚡ The lights in ${ev.name} die.`, true);
        this.hud.subtitle(`⚡ Blackout — ${ev.name}`, 0);
        this.audio.play('powerDown', { subtitle: true });
        break;
      case 'blackoutEnd':
        this.hud.feed(`⚡ Power returns to ${ev.name}.`);
        this.audio.play('powerUp', { volume: 0.6, subtitle: false });
        break;
      case 'doorCursed':
        this.hud.feed('🔒 A door nearby locks itself. THE DOOR IS CURSED.', true);
        this.audio.play('doorSlam', { volume: 0.7, subtitle: true });
        break;
      case 'doorUncursed':
        this.hud.feed('The curse on a door fades.');
        break;
      case 'falseFootsteps': {
        // Positional footsteps along the ghost's chosen path.
        const px = this.player.x;
        const pz = this.player.z;
        ev.points.forEach((pt, i) => {
          window.setTimeout(() => {
            this.audio.play('ghostStep', { x: pt.x, z: pt.z, volume: 0.8, subtitle: false });
          }, i * 420);
        });
        this.hud.subtitle('👣 Footsteps approach… or do they?', 0);
        void px;
        void pz;
        break;
      }
      case 'propSound':{
        const at={x:ev.x,y:ev.y,z:ev.z,volume:.83,subtitle:false};
        const distance=Math.hypot(ev.x-this.player.x,ev.z-this.player.z);
        if(distance>55)break;
        if(ev.kind==='window'){
          this.audio.play('rattle',at);this.audio.play('knock',{...at,delay:.28});
          if(distance<10&&this.player.level==='ground'&&!this.settings.accessibility.reducedFlashing)
            this.eventFlickerTimer=Math.max(this.eventFlickerTimer,.65);
          break;
        }
        this.audio.play(ev.kind==='deskBell'?'bell':ev.kind==='door'?'creak':ev.kind==='piano'?'knock':'rattle',at);
        if(ev.kind==='piano')this.audio.play('bell',{...at,delay:.08,volume:.45});
        if(ev.kind==='setTrap')this.audio.play('metalDrag',{...at,delay:.24,volume:.55});
        break;
      }
      case 'impactSound':{
        const own=ev.source===this.localId;
        if(!own&&Math.hypot(ev.x-this.player.x,ev.z-this.player.z,ev.y-this.player.y)>36)break;
        const at={x:ev.x,y:ev.y+.2,z:ev.z,subtitle:false};
        this.audio.play(ev.kind==='thud'?'drop':'rattle',{...at,volume:own?.92:.74});
        if(ev.kind!=='thud')this.audio.play(ev.kind==='snap'?'doorSlam':'drop',{...at,volume:.76,delay:.04});
        break;
      }
      case 'trapTriggered':
        if(ev.effect==='snare'){this.player.knock();this.hud.hurt();break}
        this.hud.feed('🕸 A trap sprung! Your flashlight sputters.', true);
        this.hud.subtitle('🕸 Something is very wrong here', 0);
        this.audio.play('powerDown', { x: ev.x, z: ev.z, volume: 0.8, subtitle: true });
        this.player.knock();
        break;
      case 'imitateStart':

        this.hud.subtitle('⚠ Trust carefully. Someone is wearing a familiar face.', 0);
        this.audio.play('whisper', { volume: 0.6, subtitle: true });
        break;
      case 'imitateEnd':

        this.audio.play('whisper', { x: ev.x, z: ev.z, volume: 0.8, subtitle: true });
        break;
      case 'ghostAttackWindup':
        this.audio.play('knock', { x: ev.x, z: ev.z, volume: 0.9, subtitle: false });
        break;
      case 'ghostStunned':
        this.hud.feed('✨ The Headmaster recoils from the flash!', true);
        this.audio.play('powerUp', { volume: 0.7, subtitle: false });
        break;
      case 'survivorInjured': {
        const mine = ev.targetId === this.localId;
        this.hud.feed(mine ? 'Injured · Use a medkit' : `${ev.name} is injured!`, true);
        if (mine) {
          this.scare();
          this.audio.play('downed', { volume: 0.8, subtitle: true });
          this.hud.hurt();
          this.player.knock();
        }
        break;
      }
      case 'selfReviveAvailable':
        if (ev.targetId === this.localId) {
          this.hud.feed('You can drag yourself back up — hold E to recover!', true);
          this.hud.subtitle('✋ Hold E to recover', 0);
        }
        break;
      case 'aiTakeover':
        this.hud.feed(`⚠ ${ev.name} lost connection — the school keeps him. The match continues.`, true);
        this.hud.subtitle('⚠ The Headmaster is now controlled by the school itself', 0);
        break;
      case 'ghostControlRestored':
        this.hud.feed('The Headmaster is himself again.');
        break;
      case 'chalkPlaced':
        this.hud.feed('✏️ A chalk line guards a doorway.');
        break;
      case 'chalkExpired':
        this.hud.feed('A chalk line crumbles away.');
        break;
      case 'flashUsed':
        this.hud.feed(`${ev.name} fired an emergency flash!`);
        this.audio.play('powerUp', { volume: 0.8, subtitle: false });
        break;
      case 'distractorThrown':
        this.audio.play('knock', { x: ev.x, z: ev.z, volume: 0.9, subtitle: false });
        break;
      case 'roleReveal':
        break; // handled by the reveal screen in main.ts
      case 'antiCampWarning':
        this.hud.feed(ev.message);
        break;
      default:
        break;
    }
  }

  private handleParanormal(kind: ParanormalKind): void {
    const px = this.player.x;
    const pz = this.player.z;
    switch (kind) {
      case 'bell':
        this.audio.play('bell', { volume: 0.6, subtitle: true });
        break;
      case 'doorSlam': {
        this.audio.play('doorSlam', { x: px + (Math.random() - 0.5) * 14, z: pz + (Math.random() - 0.5) * 14, subtitle: true });
        this.player.knock();
        break;
      }
      case 'flicker':
        this.eventFlickerTimer = 2.4;
        this.hud.subtitle('💡 The lights flicker', 0);
        break;
      case 'footsteps':
        this.audio.play('ghostStep', { x: px + (Math.random() - 0.5) * 10, z: pz + (Math.random() - 0.5) * 10, subtitle: true });
        break;
      case 'silhouette': {
        const fx = -Math.sin(this.player.yaw);
        const fz = -Math.cos(this.player.yaw);
        this.world.spawnSilhouette(px + fx * 8 + (Math.random() - 0.5) * 3, pz + fz * 8 + (Math.random() - 0.5) * 3, 3);
        this.hud.subtitle('👤 A silhouette watches, then is gone', 0);
        break;
      }
      case 'blackboard':
        this.world.scribbleBlackboard('I SEE YOU');
        this.audio.play('scribble', { subtitle: true, label: '✏️ Chalk scratches across a blackboard' });
        break;
      case 'whisper':
        this.audio.play('whisper', { x: px + (Math.random() - 0.5) * 6, z: pz + (Math.random() - 0.5) * 6, subtitle: true });
        break;
      case 'powerFlicker':
        this.eventFlickerTimer = 1.6;
        this.audio.play('powerDown', { volume: 0.6, subtitle: false });
        window.setTimeout(() => this.audio.play('powerUp', { volume: 0.4, subtitle: false }), 1300);
        this.hud.subtitle('⚡ The lights stutter', 0);
        break;
      default:
        break;
    }
  }

  handleQuick(msg: { from: string; fromId: string; index: number; x: number; z: number;level?:string;y?:number }): void {
    const phrase = QUICK_PHRASES[msg.index] ?? '…';
    this.audio.commBlip();
    if (msg.fromId === this.localId) {
      this.hud.feed(`You: ${phrase}`);
      return;
    }
    // Direction arrow relative to the camera.
    const dx = msg.x - this.player.x;
    const dz = msg.z - this.player.z;
    const ang = Math.atan2(-dx, -dz);
    let rel = ang - this.player.yaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const dir = Math.max(-1, Math.min(1, -Math.sin(rel)));
    if(!msg.level||msg.level===this.player.level)this.hud.subtitle(`${msg.from}: ${phrase}`, dir);
    this.hud.feed(`${msg.from}: ${phrase}`);
    // World ping marker for "Come here" / "Follow me" / "Help me" etc.
    if (['Follow me', 'Come here', 'Help me', 'Go to generator', 'Meet at main gate', 'Revive me'].includes(phrase)) {
      if(!msg.level||msg.level===this.player.level)this.addPing(msg.fromId, msg.x, msg.z);
    }
  }

  private addPing(id: string, x: number, z: number): void {
    const key = `${id}_${performance.now()}`;
    const el = this.hud.makePingMarker(key);
    this.pingMarkers.set(key, { el, pos: new THREE.Vector3(x, 1.2, z), until: performance.now() + 6000 });
  }

  handleChat(msg: { from: string; text: string }): void {
    this.audio.commBlip();
    this.hud.appendChat(msg.from, msg.text);
  }

  // ------------------------------------------------------------------
  // Interaction
  // ------------------------------------------------------------------

  /** V0.5.2 — the ghost's feet height, so door checks work on every floor. */
  private ghostLevelY(_ctrl: unknown): number {
    return LEVEL_BY_ID[this.ghostStateLevel()]?.y ?? 0;
  }

  private ghostStateLevel(): LevelId {
    const raw = (this.stateCache?.ghost as { level?: string } | undefined)?.level ?? this.player.level;
    const lvl = raw as LevelId;
    return LEVEL_BY_ID[lvl] ? lvl : 'ground';
  }

  private losClear(x1: number, z1: number, x2: number, z2: number): boolean {
    if(this.campus)return visible({x:x1,z:z1},{x:x2,z:z2});
    const blockers: AABB[] = this.player.level === 'ground' ? [...WALL_AABBS] : LEVEL_WALLS.filter(w=>w.level===this.player.level);
    if (this.stateCache) {
      this.stateCache.doors.forEach((d, id) => {
        if (!d.open) {
          const def = ALL_DOORS.find((dd) => dd.id === id);
          if (def && def.level===this.player.level) blockers.push(doorAABBOf(def));
        }
      });
    }
    return hasLineOfSight(x1, z1, x2, z2, blockers, .1);
  }

  private computeTarget(state: GameStateLike): TargetInfo | null {
    const me = state.players.get(this.localId);
    if (!me || me.state === PS.ELIMINATED || me.state === PS.ESCAPED) return null;
    if (me.hidingSpotId) {
      return { kind: 'hide', id: me.hidingSpotId, label: 'Leave hiding spot' };
    }
    // ---- V0.2: solo self-recovery (downed, one chance) ----
    if (me.state === PS.DOWNED && (me.selfRevives ?? 0) > 0) {
      return { kind: 'selfRevive', id: this.localId, label: `Recover (hold ${GHOST_PLAYER.SOLO_SELF_REVIVE_TIME}s)`, holdAction: 'selfRevive' };
    }
    const px = this.player.x;
    const pz = this.player.z;
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const range = PLAYER.INTERACT_RANGE;
    const helicopter = this.extractionMode(state) === 'helicopter';

    const facing = (x: number, z: number, extra = 0.45): boolean => {
      const dx = x - px;
      const dz = z - pz;
      const d = Math.hypot(dx, dz);
      if (d < 0.01) return true;
      return (dx / d) * fx + (dz / d) * fz > extra || d < 0.9;
    };

    // 1. Downed teammate (highest priority).
    let revive: TargetInfo | null = null;
    state.players.forEach((p, id) => {
      if (id === this.localId || p.state !== PS.DOWNED) return;
      if (canAssist({...me,x:px,z:pz,y:this.player.y,level:this.player.level},p,true) && facing(p.x,p.z) && this.losClear(px,pz,p.x,p.z)) {
        revive = { kind: 'revive', id, label: `Revive ${p.name} (hold ${PLAYER.REVIVE_TIME}s)`, holdAction: 'revive' };
      }
    });
    if (revive) return revive;
    if(me.state!==PS.DOWNED&&state.mode!=='hunt'){
      let help:TargetInfo|null=null;state.players.forEach((p,id)=>{
        if(id!==this.localId&&p.connected&&(p.snaredUntil??0)>state.matchTime&&p.level===this.player.level&&
          Math.abs((p.y??0)-this.player.y)<.9&&Math.hypot(px-p.x,pz-p.z)<2.2&&facing(p.x,p.z)&&this.losClear(px,pz,p.x,p.z))
          help={kind:'free',id,label:'Release '+p.name};
      });if(help)return help;
    }
    const bus=me.state===PS.DOWNED?null:this.campus?.target(this.player);
    if(bus&&!bus.info)return bus;
    const relic=me.state!==PS.DOWNED&&this.ward?.target(px,pz,this.player.level,(x,z)=>facing(x,z)&&this.losClear(px,pz,x,z));
    if(relic)return relic;
    if(this.campus)return bus??null;
    if(this.player.crouching&&me.inventory.length){
      const itemId=me.inventory[this.selectedSlot];
      const item=state.items.get(itemId);
      let support:TargetInfo|null=null;let distance=Infinity;
      if(item&&item.holderId===this.localId)state.players.forEach((p,id)=>{
        const d=Math.hypot(p.x-px,p.z-pz);
        if(id===this.localId||d>=distance||!canAssist({...me,x:px,z:pz,y:this.player.y,level:this.player.level},p)||!facing(p.x,p.z)||!this.losClear(px,pz,p.x,p.z))return;
        const action=item.type===ItemType.MEDKIT&&p.state===PS.INJURED?'assistHeal':item.type===ItemType.BATTERY&&p.battery<=70?'assistCharge':'giveItem';
        if(action==='giveItem'&&p.inventory.length>=4)return;
        const label=action==='assistHeal'?'Heal ':action==='assistCharge'?'Recharge ':'Give item to ';
        support={kind:'assist',id:id+'|'+itemId,label:label+p.name,holdAction:action};distance=d;
      });
      if(support)return support;
    }
    const job=this.service;
    if(job&&state.powerOn&&me.state!==PS.DOWNED){
      const task=job.extraction.target(job.data,state.matchTime,this.player.level,px,pz,(x,z)=>facing(x,z,.1)&&this.losClear(px,pz,x,z));
      if(task)return task;
    }
    if(job&&this.player.level==='ground'){
      for(const [i,q] of job.plan.parts.entries()){
        if(helicopter&&i===2)continue;
        if(!(job.data.found&(1<<i)) && Math.hypot(q.x-px,q.z-pz)<2.4&&facing(q.x,q.z,.15)&&this.losClear(px,pz,q.x,q.z))
          return {kind:'service',id:String(i),label:'Take '+q.name};
      }
    }

    // 2. Items on the ground.
    let best: TargetInfo | null = null;
    let bestD: number = range;
    state.items.forEach((item, id) => {
      if (!item.active || item.holderId) return;
      // V0.5.2 — an item on another floor is not a target (4.4).
      if ((item.level ?? 'ground') !== this.player.level) return;
      if (Math.abs((item.y ?? 0) - this.player.y) > 1.6) return;
      const d = Math.hypot(item.x - px, item.z - pz);
      if (d < bestD && facing(item.x, item.z) && this.losClear(px, pz, item.x, item.z)) {
        bestD = d;
        best = { kind: 'item', id, label: `Pick up ${ITEM_NAMES[item.type] ?? 'item'}` };
      }
    });
    if (best) return best;

    if(!state.escape?.dawn){
    // 4a2. V0.5.2 — the main school power switch, next to the generator.
    if (this.player.level==='ground' && Math.hypot(31.4 - px, 1.5 - pz) <= range + 1.2 && facing(31.4, 1.5, 0.1)) {
      const phase = state.escape?.generatorPhase ?? '';
      if (state.powerOn) return { kind: 'powerSwitch', id: 'power_switch', label: 'Power On', info: true };
      if(phase==='RUNNING'&&job&&!job.data.breaker)return {kind:'service',id:'breaker',label:'Balance breakers'};
      if (phase === 'RUNNING') return { kind: 'powerSwitch', id: 'power_switch', label: 'Turn On Power', holdAction: 'powerSwitch' };

    }

    // 3. Generator.
    const gd = Math.hypot(GENERATOR_POS.x - px, GENERATOR_POS.z - pz);
    if (this.player.level==='ground' && gd <= range + 0.8 && facing(GENERATOR_POS.x, GENERATOR_POS.z, 0.2)) {
      if (state.powerOn) return { kind: 'generator', id: 'generator', label: 'The generator hums steadily', info: true };
      const hasFuse = this.hasItemType(state, ItemType.FUSE);
      const phase = state.escape?.generatorPhase ?? '';
      const installed = state.fusesInserted ?? 0;
      if (installed < OBJECTIVES.FUSES_REQUIRED) {
        if (hasFuse) return { kind: 'generator', id: 'generator', label: `Insert Fuse`, holdAction: 'fuse' };
        return { kind: 'generator', id: 'generator', label: `Fuses ${installed}/3`, info: true };
      }
      if(job && !job.data.wire){
        if((job.data.found&3)!==3)return {kind:'generator',id:'generator',label:'Find missing parts',info:true};
        return {kind:'service',id:'wire',label:'Connect starter'};
      }
      if (phase === 'READY_TO_REPAIR' || phase === 'REPAIRING' || phase === 'OFFLINE' || phase === 'MISSING_FUSES') {
        return { kind: 'generator', id: 'generator', label: 'Repair Generator', holdAction: 'repair' };
      }
      if (phase === 'REPAIRED') return { kind: 'generator', id: 'generator', label: 'Start Generator', holdAction: 'start' };
      return { kind: 'generator', id: 'generator', label: 'Running', info: true };
    }

    // 4. Main gate.
    // 4. Main gate — exactly two requirements: main power and the chain off.
    const gd2 = Math.hypot(GATE_POS.x - px, GATE_POS.z - pz);
    if (!helicopter && this.player.level==='ground' && gd2 <= range + 1.6 && facing(GATE_POS.x, GATE_POS.z, 0.1)) {
      const chainOff = state.escape?.chainRemoved === true;
      const powered = state.powerOn === true;
      if(job?.data.stalled)return {kind:'service',id:'jam',label:'Release motor'};
      if (!state.gateOpen && (state.escape?.gateProgress ?? 0)>0 && (state.escape?.gateProgress ?? 0)<GATE_TRAVERSABLE_AT)
        return {kind:'gate',id:GATE_DOOR_ID,label:'Opening…',info:true};
      if (state.gateOpen || (state.escape?.gateProgress ?? 0)>=GATE_TRAVERSABLE_AT) {
        return { kind: 'gate', id: GATE_DOOR_ID, label: 'Escape', info: true };
      }
      if (!chainOff) {
        if (this.hasItemType(state, ItemType.CROWBAR)) {
          return { kind: 'gate', id: GATE_DOOR_ID, label: 'Remove Chain', holdAction: 'chain' };
        }
        return { kind: 'gate', id: GATE_DOOR_ID, label: 'Crowbar Required', info: true };
      }
      if (!powered) return { kind: 'gate', id: GATE_DOOR_ID, label: 'Restore Power', info: true };
      if(job&&job.extraction.current(job.data,'gate'))return {kind:'gate',id:GATE_DOOR_ID,label:'Complete security checks',info:true};
      if(job&&!job.data.latch)return (job.data.found&4)?{kind:'service',id:'latch',label:'Fit lock spindle'}:{kind:'gate',id:GATE_DOOR_ID,label:'Need lock spindle',info:true};
      return { kind: 'gate', id: GATE_DOOR_ID, label: 'Open Gate', holdAction: 'gate' };
    }

    }
    const myLevel = this.player.level;

    // 4a3. V0.5.3 — physical drawers. They are furniture, not a search window:
    // walk up to one, pull it out, and take what is inside if there is anything.
    if(myLevel==='ground'&&state.mode!=='hunt'&&!this.player.crouching){
      for(const q of lures)if(Math.hypot(px-q.x,pz-q.z)<2.23&&facing(q.x,q.z,.89)&&this.losClear(px,pz,q.x,q.z))
        return {kind:'lure',id:q.id,label:q.label};
    }
    let drawerTarget: TargetInfo | null = null;
    let drawerScore=Infinity;
    state.drawers?.forEach((ds, id) => {
      const def = drawerById(id);
      if (!def || def.level !== myLevel) return;
      const d = Math.hypot(def.x - px, def.z - pz);
      // Readable at a glance from 2.7 m, usable from 2.0 m.
      if (d > 2.7 || !facing(def.x, def.z, 0.35) || !this.losClear(px,pz,def.x,def.z)) return;
      const open=ds.pull>=DRAWER_REACH_AT;
      const stand=drawerStandPoint(def);
      const far=Math.hypot(stand.x-px,stand.z-pz)>2.2;
      const alignment=((def.x-px)*fx+(def.z-pz)*fz)/Math.max(.01,d);
      const score=d*.3-alignment+(far?4:0);
      if(score>=drawerScore)return;
      drawerScore=score;
      if(far) {
        drawerTarget = { kind: 'drawer', id, label: 'Drawer', info: true };
        return;
      }
      const hasLoot = open && !ds.looted && ds.loot !== '';
      drawerTarget = {
        kind: 'drawer',
        id,
        label: hasLoot ? `Take the ${ds.loot}` : open ? (ds.looted ? 'Close the drawer' : 'Pull it shut') : 'Pull the drawer',
      };
    });
    if (drawerTarget) return drawerTarget;

    // 4b. V0.3 — searchable furniture on every level (server-seeded list).
    const nearLevel = (y: number): boolean => Math.abs(y - this.player.y) <= 1.6;
    let search: TargetInfo | null = null;
    state.searchables?.forEach((sp, id) => {
      if (sp.opened) return;
      if (!nearLevel(sp.y)) return;
      const d = Math.hypot(sp.x - px, sp.z - pz);
      if (d <= range + 0.6 && facing(sp.x, sp.z, 0.15)) {
        search = {
          kind: 'search',
          id,
          label: sp.progress > 0.01 ? `Searching… ${Math.round(sp.progress * 100)}%` : `Search the ${sp.kind}`,
          holdAction: 'search',
        };
      }
    });
    if (search) return search;

    // 4d. V0.3 — CCTV room: cycle the live camera feed.
    if (myLevel === 'first' && px > 15 && px < 32 && pz > -12 && pz < -3) {
      const deskX = (15 + 32) / 2;
      const deskZ = (-12 - 3) / 2;
      if (Math.hypot(deskX - px, deskZ - pz) <= range + 2.5 && facing(deskX, deskZ, -0.2)) {
        if (!state.cctvPower) return { kind: 'cctv', id: 'cctv', label: 'The monitors are dead — no power', info: true };
        return { kind: 'cctv', id: 'cctv', label: `Cycle camera (${state.activeCctv || 'none'})` };
      }
    }

    // 5. Hiding spots (ground floor + every V0.3 level).
    for (const spot of [...HIDING_SPOTS, ...LEVEL_HIDING_SPOTS]) {
      const spotY = 'level' in spot ? LEVEL_BY_ID[(spot as { level: LevelId }).level].y : 0;
      if (Math.abs(spotY - this.player.y) > 1.6) continue;
      const d = Math.hypot(spot.x - px, spot.z - pz);
      if (d <= range && facing(spot.x, spot.z, 0.2)) {
        let occupied = false;
        state.players.forEach((p) => {
          if (p.hidingSpotId === spot.id) occupied = true;
        });
        if (!occupied) {
          // The label names the place you are actually getting into.
          const profile = hideSpotById(spot.id);
          return { kind: 'hide', id: spot.id, label: profile ? `Hide — ${profile.profile.label}` : 'Hide' };
        }
        return { kind: 'hide', id: spot.id, label: 'Someone is hiding here', info: true };
      }
    }

    // The low wall grilles are physical shortcuts. Crouch and hold the
    // same USE key; no additional mobile button or permanent HUD panel.
    if(state.mode!=='hunt'&&this.player.level==='ground'&&me.state!==PS.DOWNED){
      for(const v of VENT_ENDS){
        if(Math.hypot(v.x-px,v.z-pz)>VENT_RANGE||!facing(v.wallX,v.z,.1)||!this.losClear(px,pz,v.x,v.z))continue;
        if(!this.player.crouching)return {kind:'vent',id:v.id,label:'Crouch to crawl',info:true};
        if((me.passageReadyAt??0)>state.matchTime)return {kind:'vent',id:v.id,label:'Catch your breath',info:true};
        return {kind:'vent',id:v.id,label:'Crawl through',holdAction:'vent'};
      }
    }
    // 6. Doors — V0.5.2: every registered door, with the shared floor check so a
    // player can never operate the door that is on the floor above them.
    for (const door of ALL_DOORS) {
      if((state.escape?.dawn||helicopter) && door.isGate)continue;
      const ds = state.doors.get(door.id);
      if (!ds) continue;
      if (!canOperateDoor(door, { x: px, y: this.player.y, z: pz }, { extraRadius: 0.6 }).ok) continue;
      const d = Math.hypot(door.x - px, door.z - pz);
      if (d <= Math.max(range, door.radius) + 0.6 && facing(door.x, door.z, 0.3)) {
        if (ds.cursed) {
          return { kind: 'door', id: door.id, label: 'THE DOOR IS CURSED', info: true };
        }
        if (ds.locked) {
          return {
            kind: 'door',
            id: door.id,
            label:door.id==='f_computer_door'?'Restore power':(door as { isGate?: boolean }).isGate ? 'Main gate — locked' : 'Locked',
            info: true,
          };
        }
        if(state.mode!=='hunt'&&canBrace(door)&&!ds.open&&d<=door.radius&&me.state!==PS.DOWNED){
          if(ds.brace===1)return {kind:'door',id:door.id,label:this.player.crouching?'Remove barricade':'Crouch to remove barricade',
            ...(this.player.crouching?{holdAction:'unbrace' as const}:{info:true})};
          if((ds.brace??0)===0&&this.player.crouching)return {kind:'door',id:door.id,label:'Barricade door',holdAction:'brace'};
        }
        if (ds.chalked) {
          return { kind: 'door', id: door.id, label: `${ds.open ? 'Close' : 'Open'} door (chalk-protected)`, holdAction: 'chalk' };
        }
        return { kind: 'door', id: door.id, label: `${ds.open ? 'Close' : 'Open'} door` };
      }
    }

    // 7. V0.2: electrical switchboard — restore a blacked-out zone early.
    if (state.mode === 'hunt' && state.blackoutZones && this.blackoutZoneList(state).length > 0) {
      const swd = Math.hypot(31.4 - px, 1.5 - pz);
      if (swd <= range + 1.2 && facing(31.4, 1.5, 0.2)) {
        return { kind: 'switchboard', id: 'switchboard', label: `Restore power (hold ${GHOST_PLAYER.BLACKOUT_RESTORE_TIME}s)`, holdAction: 'restorePower' };
      }
    }
    return null;
  }

  /** Search duration for a spot (from the shared furniture table). */
  private currentSearchSeconds(state: GameStateLike, id: string): number {
    void state;
    return LEVEL_SEARCHABLES.find((s) => s.id === id)?.seconds ?? 1.6;
  }

  /** V0.3 — is the local player at a CCTV monitor? (main.ts renders the feed) */
  /**
   * V0.5.3 — draw the first-person rig over the finished world frame.
   * Called by the render loop immediately after `world.scene` is rendered.
   */
  renderDrive(renderer:THREE.WebGLRenderer){
    if(!this.campus?.driving||!this.active)return false;
    this.campus.renderDrive(renderer);
    this.audio.rescueSound(.45);
    return true;
  }
  renderViewmodel(renderer: THREE.WebGLRenderer): void {
    if (!this.active||this.airExit&&this.resultsShown) return;
    this.hands?.render(renderer, this.camera);
    this.ghostModel?.renderStrike(renderer,this.camera.aspect);
  }

  /** Last frame timestamp (seconds), used to time the grab animation. */
  private lastUpdateTime = 0;

  /** Timestamp of the last pickup, so the grab animation can be timed. */
  private grabStartedAt = -1;
  /** Starts the reach-and-lift animation for a pickup. */
  playGrabAnimation(time: number): void {
    this.grabStartedAt = time;
  }

  cctvState(): { active: boolean; cameraId: string; powered: boolean; allowed: boolean } {
    const state = this.stateCache;
    if (!state || !this.active) return { active: false, cameraId: '', powered: false, allowed: false };
    const me = state.players.get(this.localId);
    const inRoom =
      this.player.level === 'first' && this.player.x > 15 && this.player.x < 32 && this.player.z > -12 && this.player.z < -3;
    return {
      active: !!me && me.state !== PS.ELIMINATED && inRoom,
      cameraId: state.activeCctv || '',
      powered: !!state.cctvPower,
      // The extra render pass is skipped on the LOW preset.
      allowed: this.settings.graphics.preset !== 'low',
    };
  }

  private hasItemType(state: GameStateLike, type: ItemType): boolean {
    const me = state.players.get(this.localId);
    if (!me) return false;
    for (let i = 0; i < me.inventory.length; i++) {
      const it = state.items.get(me.inventory[i]);
      if (it && it.type === type) return true;
    }
    return false;
  }

  private handleInteractInput(pressed: boolean, held: boolean, state: GameStateLike): void {
    const target = this.currentTarget;

    // Release an active hold.
    if (this.holdActive && !held) {
      this.net.send(MSG_HOLD, { action: this.holdActive.action, targetId: this.holdActive.targetId, holding: false });
      this.holdActive = null;
      this.hud.setHoldProgress(null);
    }
    // Cancel hold if the target changed.
    if (this.holdActive && (!target || target.holdAction !== this.holdActive.action || target.id !== this.holdActive.targetId)) {
      this.net.send(MSG_HOLD, { action: this.holdActive.action, targetId: this.holdActive.targetId, holding: false });
      this.holdActive = null;
      this.hud.setHoldProgress(null);
    }

    if (!pressed || !target || target.info) return;

    if (target.holdAction) {
      const durations: Record<string, number> = {
        fuse: FUSE_INSTALL_SECONDS,
        start: GENERATOR_START_SECONDS,
        powerSwitch: POWER_SWITCH_SECONDS,
        chain: CHAIN_REMOVE_SECONDS,
        repair: REPAIR_SECONDS[1],
        revive: PLAYER.REVIVE_TIME,
        ...ASSIST_SECONDS,
        gate: GATE_ACTIVATE_SECONDS,
        selfRevive: GHOST_PLAYER.SOLO_SELF_REVIVE_TIME,
        restorePower: GHOST_PLAYER.BLACKOUT_RESTORE_TIME,
        chalk: 1.2,
        brace:BRACE_SECONDS,unbrace:UNBRACE_SECONDS,vent:VENT_SECONDS,
        search: this.currentSearchSeconds(state, target.id),
      };
      this.holdActive = { action: target.holdAction, targetId: target.id, duration: durations[target.holdAction] ?? 3, t: 0 };
      this.net.send(MSG_HOLD, { action: target.holdAction, targetId: target.id, holding: true });
      return;
    }

    switch (target.kind) {
      case 'free':case 'lure':this.net.send(MSG_INTERACT,{action:target.kind,targetId:target.id});break;
      case 'ward':this.net.send('ward',{action:'take',index:Number(target.id)});this.playGrabAnimation(this.lastUpdateTime);break;
      case 'coach':this.campus?.use();break;
      case 'service':
        if(!this.service)return;
        if(target.id==='air'||target.id==='gate'){
          this.service.extraction.use(this.service.data,target.id,()=>this.input.requestLock());
        }else if(/^\d$/.test(target.id)){
          this.net.send('service',{seed:this.service.data.seed,part:Number(target.id)});
          this.playGrabAnimation(this.lastUpdateTime);
        }else{
          this.input.exitLock();
          this.service.show(target.id as Stage,()=>this.input.requestLock());
        }
        break;
      case 'door':
        // V0.5.3 — the press is not committed here. Released quickly it is a normal
        // open (fast, loud); held for 0.75 s it becomes a quiet open (slow, barely
        // heard). The server owns both outcomes.
        this.pendingDoor = { id: target.id, t: 0, quietSent: false };
        break;
      case 'item':
        this.net.send(MSG_INTERACT, { action: 'pickup', targetId: target.id });
        // V0.5.3 — the 0.45 s reach-and-lift. The item is only added to the hand
        // when the server confirms ownership, so a survivor who loses the race
        // never sees it appear.
        this.playGrabAnimation(this.lastUpdateTime);
        break;
      case 'drawer': {
        // One press: pull it out. Press again: take what is inside. Again: shut it.
        const ds = state.drawers?.get(target.id);
        const open = (ds?.pull ?? 0) >= DRAWER_REACH_AT;
        const hasLoot = open && ds !== undefined && !ds.looted && ds.loot !== '';
        const action = hasLoot ? 'take' : open ? 'push' : 'pull';
        this.net.send(MSG_DRAWER, { id: target.id, action });
        if (action === 'pull') {
          this.audio.play('doorCreak', { volume: 0.25, subtitle: false });
          this.hands?.update(0, { speed: 0, interacting: true });
        } else if (action === 'push') {
          this.audio.play('doorCreak', { volume: 0.4, subtitle: false });
        }
        this.playGrabAnimation(this.lastUpdateTime);
        break;
      }
      case 'hide':
        if(this.campus){this.campus.hide(target.id);break}
        this.net.send(MSG_INTERACT, { action: 'hide', targetId: target.id });
        this.audio.play('doorCreak', { volume: 0.4, subtitle: false });
        break;
      case 'cctv': {
        // Cycle to the next live camera in the school.
        const list = CCTV_CAMERAS;
        const idx = list.findIndex((c) => c.id === state.activeCctv);
        const next = list[(idx + 1) % list.length];
        this.net.send(MSG_CCTV, { cameraId: next.id });
        this.audio.play('uiClick', { volume: 0.5, subtitle: false });
        break;
      }
      case 'generator':
        this.net.send(MSG_GENERATOR, { action: 'restart' });
        this.audio.play('powerDown', { volume: 0.7, subtitle: false });
        break;
      default:
        break;
    }
  }

  /** Inventory slot activation: battery/medkit are consumed, others select. */
  activateSlot(i: number): void {
    this.selectedSlot = i;
    const state = this.stateCache;
    if (!state) return;
    const me = state.players.get(this.localId);
    if (!me) return;
    if(this.campus){
      if(i===0&&this.campus.inventory.length&&!this.paused&&me.state!==PS.DOWNED){
        if(this.campus.target(this.player)?.kind==='coach')this.campus.use();
        else this.hud.feed(this.campus.stop.label+' · '+this.campus.stop.name,true);
      }
      return;
    }


    // V0.3 — follow the server's play area live. The level list can arrive
    // after the first state patch (playArea message + schema), so the world is
    // rebuilt whenever it actually changes rather than only at match start.
    const levelsKey = this.activeLevelsFrom(state).join(',');
    if (levelsKey !== this.lastActiveLevelsKey) {
      this.lastActiveLevelsKey = levelsKey;
      const levels = this.activeLevelsFrom(state);
      this.world.buildExtraLevels(levels);
      this.player.setActiveLevels(levels);
      this.world.scene.userData.activeLevels = levels;
    }
    const itemId = me.inventory[i];
    if (!itemId) return;
    const item = state.items.get(itemId);
    if (!item) return;
    if (item.type === ItemType.BATTERY) {
      this.net.send(MSG_INTERACT, { action: 'battery' });
      this.hud.feed('Battery replaced.');
      this.audio.play('pickup', { volume: 0.6, subtitle: false });
    } else if (item.type === ItemType.MEDKIT) {
      this.net.send(MSG_INTERACT, { action: 'medkit' });
      this.hud.feed('Medical kit used — stamina restored.');
    } else if (item.type === ItemType.FLASH) {
      // Emergency flash: stuns a manifested ghost in front of you.
      this.net.send(MSG_INTERACT, { action: 'flash' });
      this.hud.feed('⚡ Emergency flash fired!');
      this.audio.play('powerUp', { volume: 0.9, subtitle: false });
    } else if (item.type === ItemType.CHALK) {
      // Protective chalk: seal the doorway you are facing.
      const target = this.currentTarget;
      if (target && target.kind === 'door') {
        this.net.send(MSG_INTERACT, { action: 'chalk', targetId: target.id });
        this.hud.feed('✏️ Chalk line drawn across the doorway.');
      } else {
        this.hud.feed('Face a doorway to draw the chalk line.', true);
      }
    } else if (item.type === ItemType.DISTRACTOR) {
      // Distraction device: throws noise 12 m ahead of you.
      this.net.send(MSG_INTERACT, { action: 'distractor' });
      this.hud.feed('🔊 Distraction device thrown!');
      this.audio.play('knock', { volume: 0.8, subtitle: false });
    }
  }

  // ------------------------------------------------------------------
  // Match end / results
  // ------------------------------------------------------------------

  private onMatchEnded(winner: 'survivors' | 'ghost'): void {
    const state = this.stateCache;
    if (!state || this.resultsShown) return;
    this.service?.close();
    this.radio?.dispose();this.radio=undefined;
    this.schoolMap?.dispose();this.schoolMap=undefined;
    this.resultsShown = true;
    if(performance.now()-this.airExit>1500||winner!=='survivors')this.airExit=0;
    if(this.airExit){
      this.airExit=performance.now();
      this.hud.setVisible(false);this.mobile.setVisible(false);
      this.ward?.dispose();this.ward=undefined;
      this.world.setFlashlight(false,this.camera.position,new THREE.Vector3(0,0,-1));
    }
    this.audio.stopPursuit();
    if(this.campus?.driving){this.audio.rescueSound(0);this.campus.dispose();this.campus=undefined;this.hud.setVisible(true)}
    const outcome=()=>{if(!this.active||!this.resultsShown)return;this.hud.banner(winner === 'survivors' ? 'SURVIVORS WIN' : 'THE GHOST WINS', winner === 'survivors' ? 'The school falls silent behind you.' : 'No one left the school tonight.', 2);};
    if(winner==='ghost')this.pendingTimeouts.push(window.setTimeout(outcome,850));else if(!this.airExit)outcome();
    this.audio.play(winner === 'survivors' ? 'escape' : 'bell', { subtitle: false });

    // Local progression (device-specific, never authoritative).
    if (!this.matchApplied) {
      this.matchApplied = true;
      const me = state.players.get(this.localId);
      const summary = {
        survivedDawn: !!state.escape?.dawn && winner==='survivors' && (me?.state===PS.ALIVE||me?.state===PS.INJURED),
        escaped: !state.escape?.dawn && (this.didEscape || me?.state===PS.ESCAPED || (!!state.escape?.coach && winner==='survivors' && (me?.state===PS.ALIVE||me?.state===PS.INJURED))),
        winner,
        matchTimeSec: state.matchTime,
        rescues: me?.rescues ?? 0,
        objectives: me?.objectivesDone ?? 0,
        ghostId: state.ghost.ghostType || 'headmaster',
      };
      const { xpGained, newAchievements } = applyMatchToProfile(this.profile, summary);
      this.lastXp = xpGained;
      this.lastAchievements = newAchievements;
    }
    this.pendingTimeouts.push(window.setTimeout(() => {
      if (!this.active) return;
      this.input.enabled = false;
      this.input.exitLock();
      this.ward?.dispose();this.ward=undefined;
    this.campus?.dispose();this.campus=undefined;
      this.mobile.setVisible(false);
      this.hud.setVisible(false);
      this.onShowResults();
    }, 2600));
  }

  private lastXp = 0;
  private lastAchievements: string[] = [];
  onShowResults: () => void = () => {};

  showResultsScreen(): void {
    const state = this.stateCache;
    if (!state) return;
    let ghostName = GHOST_TYPES[state.ghost.ghostType as GhostId]?.name ?? 'The Headmaster';
    state.players.forEach((p) => {
      if (p.role === 'ghost') ghostName = p.name;
    });
    this.ui.renderResults({
      state,
      myId: this.localId,
      xpGained: this.lastXp,
      newAchievements: this.lastAchievements,
      ghostName,
    });
    this.ui.show('results');
  }

  voteRematch(vote: boolean, rotate = false): void {
    this.net.send(MSG_REMATCH, { vote, rotate });
  }

  // ------------------------------------------------------------------
  // V0.2 — ghost controls and abilities
  // ------------------------------------------------------------------

  private requestAbility(id: GhostAbilityId): void {
    if (this.role !== 'ghost') return;
    const def = GHOST_ABILITIES.find((a) => a.id === id);
    if (!def) return;
    // Targeted abilities enter a targeting flow (click to confirm, right
    // click to cancel). Instant abilities fire immediately.
    if (def.needsTarget) {
      if (this.ghostTargeting === id) {
        this.ghostTargeting = null;
        this.ghostHud?.setSelected(null);
        this.ghostHud?.setTargetHint(null);
        this.ghostVision?.showAnchors(false);
        return;
      }
      this.ghostTargeting = id;
      this.ghostHud?.setSelected(id);
      if (id === 'teleport') {
        this.ghostVision?.showAnchors(true);
        this.ghostHud?.setTargetHint('SHADOW TELEPORT — aim at a wisp and click. Right-click cancels.');
      } else if (id === 'blackout') {
        this.ghostHud?.setTargetHint('BLACKOUT — look toward the zone to kill and click. Right-click cancels.');
      } else if (id === 'curse') {
        this.ghostHud?.setTargetHint('DOOR CURSE — look at a nearby door and click. Right-click cancels.');
      } else if (id === 'footsteps') {
        this.ghostHud?.setTargetHint('FALSE FOOTSTEPS — aim at the floor ahead and click. Right-click cancels.');
      } else if (id === 'trap') {
        this.ghostHud?.setTargetHint('PARANORMAL TRAP — aim at the floor ahead and click. Right-click cancels.');
      } else if (id === 'imitate') {
        this.ghostHud?.setTargetHint('IMITATION — look at the survivor to copy and click. Right-click cancels.');
      }
      this.audio.play('uiClick', { volume: 0.5, subtitle: false });
      return;
    }
    this.net.send(MSG_GHOST_ABILITY, { ability: id });
    this.audio.play('whisper', { volume: 0.35, subtitle: false });
  }

  private cancelTargeting(): void {
    if (!this.ghostTargeting) return;
    this.ghostTargeting = null;
    this.ghostHud?.setSelected(null);
    this.ghostHud?.setTargetHint(null);
    this.ghostVision?.showAnchors(false);
    this.ghostVision?.highlightAnchor(null);
  }

  /** Left click while targeting resolves the target and fires the ability. */
  private confirmTargeting(): void {
    const id = this.ghostTargeting;
    const ctrl = this.ghostController;
    const state = this.stateCache;
    if (!id || !ctrl || !state) return;
    const fx = -Math.sin(ctrl.yaw);
    const fz = -Math.cos(ctrl.yaw);

    if (id === 'teleport') {
      // Nearest anchor to the point the ghost is looking at.
      let best: { id: string; score: number } | null = null;
      for (const anchor of TELEPORT_ANCHORS) {
        const dx = anchor.x - ctrl.x;
        const dz = anchor.z - ctrl.z;
        const d = Math.hypot(dx, dz);
        if (d < 2) continue;
        const facing = (dx / d) * fx + (dz / d) * fz;
        const score = facing * 2 - d * 0.01;
        if (facing > 0.55 && (!best || score > best.score)) best = { id: anchor.id, score };
      }
      if (!best) {
        this.ghostHud?.toastDenial('INVALID DESTINATION — look toward a teleport wisp.');
        return;
      }
      this.net.send(MSG_GHOST_ABILITY, { ability: 'teleport', targetId: best.id });
    } else if (id === 'blackout') {
      // Zone where the ghost is looking (~8 m ahead).
      const px = ctrl.x + fx * 8;
      const pz = ctrl.z + fz * 8;
      const roomZone = this.zoneForPoint(px, pz) || this.zoneForPoint(ctrl.x, ctrl.z);
      if (!roomZone) {
        this.ghostHud?.toastDenial('INVALID DESTINATION — look toward a lit part of the school.');
        return;
      }
      this.net.send(MSG_GHOST_ABILITY, { ability: 'blackout', targetId: roomZone });
    } else if (id === 'curse') {
      // Nearest door in front within range.
      let best: { id: string; d: number } | null = null;
      for (const door of ALL_DOORS) {
        if (door.isGate) continue;
        if (Math.abs(door.y - this.ghostLevelY(ctrl)) > 1.6) continue;
        const dx = door.x - ctrl.x;
        const dz = door.z - ctrl.z;
        const d = Math.hypot(dx, dz);
        if (d > 3.4) continue;
        const facing = d < 0.4 ? 1 : (dx / d) * fx + (dz / d) * fz;
        if (facing > 0.2 && (!best || d < best.d)) best = { id: door.id, d };
      }
      if (!best) {
        this.ghostHud?.toastDenial('INVALID DESTINATION — move closer to a door.');
        return;
      }
      this.net.send(MSG_GHOST_ABILITY, { ability: 'curse', targetId: best.id });
    } else if (id === 'footsteps' || id === 'trap') {
      // A point on the floor a few metres ahead (clamped to ability range).
      const range = id === 'trap' ? 3 : 9;
      const px = ctrl.x + fx * range;
      const pz = ctrl.z + fz * range;
      this.net.send(MSG_GHOST_ABILITY, { ability: id, x: px, z: pz });
    } else if (id === 'imitate') {
      // The visible survivor closest to the crosshair.
      const best: { v: { id: string; score: number } | null } = { v: null };
      state.players.forEach((p, pid) => {
        if (pid === this.localId || p.role === 'ghost' || !p.connected) return;
        if (p.state !== PS.ALIVE && p.state !== PS.INJURED) return;
        if (this.remote && !this.isSurvivorPerceived(pid)) return;
        const dx = p.x - ctrl.x;
        const dz = p.z - ctrl.z;
        const d = Math.hypot(dx, dz);
        if (d > GHOST_PLAYER.IMITATE_RANGE || d < 0.5) return;
        const facing = (dx / d) * fx + (dz / d) * fz;
        const score = facing * 2 - d * 0.02;
        if (facing > 0.5 && (!best.v || score > best.v.score)) best.v = { id: pid, score };
      });
      if (!best.v) {
        this.ghostHud?.toastDenial('INVALID DESTINATION — look at a survivor you can see.');
        return;
      }
      this.net.send(MSG_GHOST_ABILITY, { ability: 'imitate', targetId: best.v.id });
    }
    this.cancelTargeting();
  }

  private zoneForPoint(x: number, z: number): string {
    const roomZone: Record<string, string> = {
      classroom1: 'zone_classrooms', classroom2: 'zone_classrooms', classroom3: 'zone_classrooms', classroom4: 'zone_classrooms',
      north_corridor: 'zone_main_corridor', south_corridor: 'zone_main_corridor',
      reception: 'zone_reception', entrance_hall: 'zone_reception',
      principal: 'zone_principal', electrical: 'zone_electrical', courtyard: 'zone_courtyard',
      storage: 'zone_storage', washroom: 'zone_storage', staffroom: 'zone_storage',
    };
    const room = roomAtClient(x, z);
    return room ? roomZone[room] ?? '' : '';
  }

  private isSurvivorPerceived(pid: string): boolean {
    // The ghost client only holds fresh coordinates for perceived survivors.
    return this.survivorIdsVisibleToGhost.size === 0 || this.survivorIdsVisibleToGhost.has(pid);
  }

  private requestGhostAttack(): void {
    if (this.role !== 'ghost' || !this.ghostController) return;
    if (this.ghostTargeting) {
      this.confirmTargeting();
      return;
    }
    this.net.send(MSG_GHOST_ATTACK, { yaw: this.ghostController.yaw });
  }

  /** Server pushed the ghost's private supernatural state (~10/s). */
  handleGhostPrivate(priv: GhostPrivateState): void {
    this.ghostPriv = priv;
    if (this.role !== 'ghost') return;
    // New noises → ghost-vision markers (approximate positions!).
    for (const n of priv.noises) {
      if (n.age < 0.25) this.ghostVision?.addMarker(n.x, n.z, 'noise');
    }
    // Trap markers refresh.
    for (const t of priv.traps) {
      if (!this.ghostTrapIdsShown.has(t.id)) {
        this.ghostTrapIdsShown.add(t.id);
        this.ghostVision?.addMarker(t.x, t.z, 'trap');
      }
    }
  }
  private ghostTrapIdsShown = new Set<string>();

  handleGhostDenied(msg: { ability: string; reason: string }): void {
    if (this.role !== 'ghost') return;
    this.ghostHud?.toastDenial(msg.reason);
    this.audio.play('uiClick', { volume: 0.4, subtitle: false });
  }

  handleNoisePing(msg: { x: number; z: number; kind: string }): void {
    if (this.role !== 'ghost') return;
    this.ghostVision?.addMarker(msg.x, msg.z, 'ping');
  }

  handleSurvivorVisibility(msg: { id: string; visible: boolean }): void {
    if (this.role !== 'ghost') return;
    if (msg.visible) this.survivorIdsVisibleToGhost.add(msg.id);
    else this.survivorIdsVisibleToGhost.delete(msg.id);
    this.remote?.setPerceived(msg.id, msg.visible);
  }

  // ------------------------------------------------------------------
  // Per-frame update
  // ------------------------------------------------------------------

  update(dt: number, time: number): void {
    if (!this.active) return;
    const state = this.net.state;
    if (!state || !state.players || !state.doors || !state.ghost) return;
    this.stateCache = state;
    const me = state.players.get(this.localId);

    // React to match-state transitions driven by the server.
    if (state.matchState === MatchState.WAITING) {
      // Host returned everyone to the lobby.
      this.onBackToLobby();
      return;
    }
    if ((state.matchState === MatchState.PLAYING || state.matchState === MatchState.ROLE_REVEAL) && this.resultsShown && state.seed!==this.roundSeed) {
      // Rematch accepted: rebuild everything with the fresh seed.
      this.resultsShown = false;
      this.didEscape = false; this.matchApplied = false;
      this.spectating = false;
      this.ui.hideAll();
      this.start(state);
      return;
    }
    if (state.matchState === MatchState.ROLE_REVEAL) {
      // Cinematic reveal — movement is locked server-side; idle camera only.
      this.world.update(dt, time, this.camera.position);
      return;
    }
    if(this.resultsShown&&state.seed===this.roundSeed){
      if(this.airExit&&this.service)this.service.extraction.flyout(this.camera,(performance.now()-this.airExit)/1000);

      // Freeze the world behind the results screen.
      this.world.update(dt, time, this.camera.position);
      return;
    }
    if (!me) return;

    // V0.3 — follow the server's play area live. The level list can arrive
    // after the first state patch (playArea message + schema), so the world is
    // rebuilt whenever it actually changes rather than only at match start.
    const levelsKey = this.activeLevelsFrom(state).join(',');
    if (levelsKey !== this.lastActiveLevelsKey) {
      this.lastActiveLevelsKey = levelsKey;
      const levels = this.activeLevelsFrom(state);
      this.world.buildExtraLevels(levels);
      this.player.setActiveLevels(levels);
      this.world.scene.userData.activeLevels = levels;
    }

    // Late-arriving role message → correct the control scheme immediately.
    this.syncRoleFromMessages(state);
    this.service?.sync(state.escape?.service??'',state.matchTime,(state.escape?.gateProgress??0)>0&&!state.gateOpen,this.settings.accessibility.reducedFlashing);
    if(this.service)this.service.extraction.sync(this.service.data,state.matchTime,this.player.level,state.powerOn);
    if(me.state!==PS.ALIVE&&me.state!==PS.INJURED)this.service?.close();
    this.applyStateSideEffects(state);

    // Input → prediction → network.
    const sample = this.input.sample();
    this.ward?.sync(state.escape?.ward??'',state.matchTime,state.matchState===MatchState.PLAYING&&!this.paused&&!me.hidingSpotId&&(me.state===PS.ALIVE||me.state===PS.INJURED)&&!this.campus?.driving&&!this.campus?.open&&!this.service?.open,this.settings.accessibility.reducedFlashing);
    this.campus?.sync(state.escape?.route??'',this.player,time);
    if(this.campus?.seated)sample.mx=sample.mz=0;
    if(this.campus?.driving){this.mobile.setVisible(false);this.hud.setVisible(false)}
    this.snares?.sync(state.escape?.snares??'',state.matchTime,this.player.level);
    this.schoolMap?.update(this.player,state,(x,z)=>this.losClear(this.player.x,this.player.z,x,z));
    if(this.schoolMap?.open||this.service?.open||this.campus?.open){
      sample.mx=sample.mz=0;
      sample.interactPressed=sample.interactHeld=false;
    }
    // V0.5 — keep the interact edges for the mission layer (sample is single-use).
    this.missionInput.released = this.missionInput.held && !sample.interactHeld;
    this.missionInput.pressed = sample.interactPressed;
    this.missionInput.held = sample.interactHeld;
    const look = this.input.consumeLook();

    // ---- V0.2: the ghost player runs a completely different loop ----
    if (this.role === 'ghost') {
      this.updateGhostMode(dt, time, state, sample, look);
      return;
    }
    if (!this.paused&&!this.schoolMap?.open) {
      this.player.yaw += look.dx;
      this.player.pitch = Math.max(-1.35, Math.min(1.35, this.player.pitch + look.dy));
    }

    const myState = me.state;
    const hiding = !!me.hidingSpotId;
    const eliminated = myState === PS.ELIMINATED || myState === PS.ESCAPED;

    if (!eliminated && !this.paused) {
      this.player.syncColliders(state);
      this.player.snared=(me.snaredUntil??0)>state.matchTime;
      this.player.exhausted=!!me.exhausted;
      this.player.predict(dt, sample.mx, sample.mz, sample.sprint, sample.crouch, myState, hiding);
      this.player.reconcile(me.x, me.z, dt, me.stamina, me.battery, (me as unknown as { y?: number }).y,this.net.latencyMs);
    } else if (eliminated) {
      this.updateSpectate(state, dt);
    }

    // Hiding transitions: the server owns the timing (hideSpots.fill), the camera
    // follows it, so getting into a cupboard is a 0.6–1.0 s move rather than a cut.
    if (hiding !== this.hidingNow) {
      this.hidingNow = hiding;
      this.hud.setHiding(hiding);
      this.hideSpotView = hiding ? hideSpotById(me.hidingSpotId) ?? null : this.hideSpotView;
      if (!hiding) this.hideBlend = 0;
      this.player.snapTo(me.x,me.z,hiding?me.yaw:this.player.yaw,me.y);
    }
    if (hiding && !this.hideSpotView) this.hideSpotView = hideSpotById(me.hidingSpotId) ?? null;

    // Flashlight toggle (local intent → server via input message).
    // V0.5.2 — the switch is a *request*. With a dead battery the server answers
    // it with the emergency reserve instead of refusing it outright.
    const pressed = sample.flashlightPressed && !hiding && !eliminated;
    const priorLight = this.flashlightOn;
    this.flashlightOn = lightRequest(priorLight, pressed, me.battery, me.reserve ?? 0);
    if (me.battery <= 0 && (me.reserve ?? 0) <= 0 && (pressed || priorLight)) {
      this.hud.toast('Reserve recharging', 'warn');
    } else if (pressed) {
      this.audio.play('uiClick', { volume: 0.4, subtitle: false });
    }
    if (sample.flashModePressed && !hiding && !eliminated) {
      this.flashMode = (this.flashMode + 1) % 3;
      this.audio.play('uiClick', { volume: 0.4, subtitle: false });
      const label = ['Battery saver', 'Steady beam', 'Boost beam'][this.flashMode];
      this.hud.toast(label, 'info');
    }
    // (battery at zero no longer clears the request — the reserve serves it)

    // Battery warnings at 20 / 10 / 0 percent, once each.
    const warnTier = me.battery <= 0 ? 0 : me.battery <= 10 ? 10 : me.battery <= PLAYER.FLASHLIGHT_LOW_BATTERY ? 20 : -1;
    if (warnTier !== this.lastBatteryWarn) {
      if (warnTier === 20) this.hud.toast('Battery low', 'warn');
      else if (warnTier === 10) this.hud.toast('Battery critical', 'warn');
      else if (warnTier === 0 && this.lastBatteryWarn > 0) this.hud.toast('Reserve light', 'warn');
      this.lastBatteryWarn = warnTier;
    }

    if (sample.dropPressed && !hiding && !eliminated && me.inventory.length > 0) {
      const itemId = me.inventory[Math.min(this.selectedSlot, me.inventory.length - 1)];
      if (itemId) {
        this.net.send(MSG_INTERACT, { action: 'drop', targetId: itemId });
        // The server plays one shared sound at the confirmed landing point.
      }
    }
    if (sample.slotPressed >= 0) this.activateSlot(sample.slotPressed);

    // ---- V0.5.3 tap-or-hold doors ------------------------------------------
    if (this.pendingDoor) {
      const pd = this.pendingDoor;
      pd.t += dt;
      const holding = sample.interactHeld;
      if (!pd.quietSent && pd.t >= 0.75 && holding) {
        pd.quietSent = true;
        this.net.send(MSG_HOLD, { action: 'doorQuiet', targetId: pd.id, holding: true });
      }
      if (!holding || this.paused) {
        if (!pd.quietSent) {
          // Quick tap: the normal, noisy way.
          this.net.send(MSG_INTERACT, { action: 'door', targetId: pd.id });
          this.audio.play('doorCreak', { x: this.player.x, z: this.player.z, volume: 0.5, subtitle: false });
        } else {
          this.net.send(MSG_HOLD, { action: 'doorQuiet', targetId: pd.id, holding: false });
        }
        this.pendingDoor = null;
      }
    }

    // Send turns and stops immediately between regular updates.
    this.inputSendAcc += dt;
    const motion = this.paused || hiding || eliminated || !Math.hypot(sample.mx,sample.mz)
      ? 0 : 1 + Number(sample.sprint) + 2*Number(sample.crouch);
    if (motion !== this.lastMotion || this.inputSendAcc >= 1 / 24 ||
      motion!==0&&Math.hypot(sample.mx-this.lastStickX,sample.mz-this.lastStickZ)>.55) {
      this.lastStickX=sample.mx;this.lastStickZ=sample.mz;
      this.lastMotion=motion;
      this.inputSendAcc = this.inputSendAcc >= 1/24 ? this.inputSendAcc % (1/24) : 0;
      this.net.send(MSG_INPUT, {
        mx: this.paused || hiding || eliminated ? 0 : sample.mx,
        mz: this.paused || hiding || eliminated ? 0 : sample.mz,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        sprint: sample.sprint,
        crouch: sample.crouch,
        flashlight: this.flashlightOn,
        // V0.5.2 — the selected beam mode now travels with the input, so the
        // client beam and the server drain are always the same mode.
        flashMode: this.flashMode,
      });
    }

    // Camera.
    if (!eliminated) {
      this.player.updateCamera(this.camera, dt);
      if (myState === PS.DOWNED) {
        // Tilted, low crawl view.
        this.camera.rotation.z = this.settings.accessibility.reducedMotion ? 0.12 : 0.3 + Math.sin(time * 2) * 0.04;
      }
      // ---- V0.5.3 hiding view ------------------------------------------------
      // The inside of a cupboard is a real place: the camera slides from where you
      // stood into the spot, drops to that spot's eye height, and your head only
      // turns as far as the enclosure allows. It never goes fully black.
      const spot = this.hideSpotView;
      if (hiding && spot) {
        const hs = state.hideSpots?.get(spot.id);
        const target = hs ? hs.fill : 1;
        const rate = this.settings.accessibility.reducedMotion ? 40 : 9;
        this.hideBlend = target > this.hideBlend
          ? Math.min(target, this.hideBlend + dt * rate * 0.5)
          : Math.max(target, this.hideBlend - dt * rate * 0.5);
        const t = this.hideBlend * this.hideBlend * (3 - 2 * this.hideBlend);
        const standEye = 1.65;
        this.camera.position.x = spot.standX + (spot.x - spot.standX) * t;
        this.camera.position.z = spot.standZ + (spot.z - spot.standZ) * t;
        this.camera.position.y = standEye + (spot.profile.eyeHeight - standEye) * t;
        // Limited head turn: clamped smoothly at the edge of the enclosure.
        const head = spot.profile.headRoom;
        let dyaw = this.player.yaw - spot.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        if (dyaw > head) this.player.yaw = spot.yaw + head;
        else if (dyaw < -head) this.player.yaw = spot.yaw - head;
        this.player.pitch = Math.max(-0.5, Math.min(0.5, this.player.pitch));
        this.camera.rotation.y = this.player.yaw;
        this.camera.rotation.x = this.player.pitch;
        // Muss the view: a slight roll from crouching into a tight space, damped
        // entirely when reduced motion is on.
        this.camera.rotation.z = this.settings.accessibility.reducedMotion ? 0 : Math.sin(time * 0.6) * 0.012 * t;
        // (The world is dimmed after `world.update` below, so the lighting pass
        // cannot overwrite the enclosure dimming.)
      } else if (this.hideBlend > 0) {
        this.hideBlend = Math.max(0, this.hideBlend - dt * 2.5);
      }
    }

    // ---- V0.5.1 flashlight + dark adaptation -------------------------------
    // Ghost interference (flicker when THE HEADMASTER is close).
    const ghost = state.ghost;
    const banished=(this.ward?.data?.until??0)>state.matchTime;
    const ghostDist = banished?Infinity:Math.hypot(ghost.x - this.camera.position.x,(ghost.y??0)+1.2-this.camera.position.y, ghost.z - this.camera.position.z);
    let flickerMul = 1;
    if (ghostDist < 9 && (ghost.visible || ghost.state === GS.CHASE)) {
      const reduced = this.settings.accessibility.reducedFlashing;
      flickerMul = reduced ? 0.85 : 0.55 + Math.sin(time * 53) * 0.45;
      if (Math.random() < 0.01 && !reduced) this.audio.play('powerDown', { volume: 0.2, subtitle: false });
    }

    // Emergency reserve: when the battery dies a very weak, short beam remains
    // for a while. It is deliberately too dim to search with, and because the
    // server never sees it the ghost is not attracted either.
    const wantsLight = this.flashlightOn && !hiding && !eliminated;
    const hasBattery = me.battery > 0;
    // Authoritative: the server decides whether the emergency beam burns, how
    // much reserve is left and when it has recovered.
    this.emergencyActive = wantsLight && me.emergency === true && !hasBattery;
    this.emergencyReserve = Math.max(0, Math.min(1, (me.reserve ?? 0) / PLAYER.EMERGENCY_RESERVE_SECONDS));

    const flashOn = (wantsLight && hasBattery) || (this.emergencyActive && wantsLight);
    const beamMode: 'low' | 'normal' | 'boost' | 'emergency' = this.emergencyActive
      ? 'emergency'
      : this.flashMode === 0
        ? 'low'
        : this.flashMode === 2
          ? 'boost'
          : 'normal';
    const flickBattery = me.battery > 0 && me.battery < PLAYER.FLASHLIGHT_LOW_BATTERY && !this.settings.accessibility.reducedFlashing
      ? 0.6 + Math.sin(time * 41) * 0.4
      : 1;

    // Dark adaptation: 1.2 s darker after the light goes, ~3 s ramp, then a
    // comfortable floor. Bright rooms and a lit flashlight reset it quickly.
    const myRoom = (me as unknown as { room?: string }).room ?? '';
    const litRoom = state.powerOn && myRoom !== '';
    const myLevel = (me as unknown as { level?: string }).level;
    const ambientLight = litRoom ? 0.8 : myLevel === 'outdoor' || myLevel === 'roof' ? 0.55 : 0.22;
    if ((flashOn && hasBattery) || ambientLight > 0.5) {
      this.darkTime = 0;
      this.adaptLevel = Math.max(0, this.adaptLevel - dt / 0.6);
    } else {
      this.darkTime += dt;
      if (hasBattery && this.darkTime < 1.2) this.adaptLevel = Math.max(0, this.adaptLevel - dt / 0.8);
      else this.adaptLevel = Math.min(1, this.adaptLevel + dt / (hasBattery ? 3.2 : 1.1));
    }
    this.world.setDarkAdaptation(this.adaptLevel);
    this.world.update(dt, time, this.camera.position);
    // V0.5.3 — enclosure dimming is applied after the lighting pass, so being inside
    // a cupboard is consistently darker than standing next to it.
    this.world.setHidingView(Math.max(this.hideBlend,this.holdActive?.action==='vent'?Math.min(.68,this.holdActive.t/VENT_SECONDS*.7):0));
    // Exactly one flashlight update per frame, after the world update, with a
    // normalised direction and the beam scaled by flicker.
    const dir = this.camera.getWorldDirection(new THREE.Vector3()).normalize();
    this.world.setFlashlight(flashOn, this.camera.position.clone(), dir, beamMode);
    if (flashOn && flickerMul * flickBattery < 1) {
      this.world.scaleFlashlight(flickerMul * flickBattery);
    }

    // ---- V0.5.3 first-person presence -------------------------------------
    // The rig is driven entirely by numbers already known to the client: the
    // predicted speed, the crouch/sprint flags, whether a hold is running and the
    // distance to the wall in front. Nothing here can invent state.
    if (this.hands) {
      const wallDist = probeWallDistance(
        this.camera.position.x,
        this.camera.position.z,
        dir.x,
        dir.z,
        WALL_AABBS,
        VIEW_WALL_PROBE,
      );
      // Hidden or down: the survivor is not looking at their own hands.
      this.hands.setVisible(!hiding && !eliminated);
      // What is in the right hand: the crowbar once it has been taken, the
      // flashlight otherwise. The torch moves to the free hand automatically.
      const held = this.ward?.data?.built&&this.ward.data.ammo?'ward':this.hasItemType(state, ItemType.CROWBAR) ? 'crowbar' : 'flashlight';
      this.hands.setHeld(held);
      const holdTime = this.holdActive?.t ?? 0;
      const interacting = holdTime > 0.05;
      this.hands.update(dt, {
        battery: Math.max(0, Math.min(1, me.battery / 100)),
        beamOn: flashOn,
        emergency: this.emergencyActive,
        speed: this.player.speed,
        crouching: this.player.crouching,
        sprinting: this.player.sprinting,
        injured: myState === PS.INJURED,
        hiding,
        interacting,
        grabbing: this.grabStartedAt > 0 && time - this.grabStartedAt < 0.6,
        stateSeconds: this.grabStartedAt > 0 ? Math.max(0, time - this.grabStartedAt) : 0,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        reducedMotion: this.settings.accessibility.reducedMotion,
      });
      // Keep the shadow-free rig honest across a settings change.
      void wallDist;
    }

    // Event flicker decay.
    if (this.eventFlickerTimer > 0) {
      this.eventFlickerTimer -= dt;
      this.world.flickerLevel = Math.max(0, Math.min(1, this.eventFlickerTimer));
    } else {
      this.world.flickerLevel = Math.max(0, this.world.flickerLevel - dt);
    }

    this.world.updateSilhouettes(dt);

    // Doors & generator visuals from state.
    this.world.applyDoorStates(state.doors as unknown as Iterable<[string, { open: boolean; locked: boolean;brace?:number;braceDamage?:number }]>, state.escape);
    this.audio.setLocation(!!this.campus,this.campus?!sites.some(s=>Math.abs(this.player.x-s.x)<20&&Math.abs(this.player.z-s.z)<15):this.player.level==='roof'||this.player.level==='outdoor',state.weather?.rainIntensity??0);
    if(!this.campus)this.audio.setDoorAcoustics(this.activeLevelsFrom(state),state.doors as unknown as Iterable<[string,{open:boolean}]>);
    if(state.escape?.dawn && this.world.powerOn!==state.powerOn)this.audio.setPowerHum(state.powerOn);
    this.world.setGeneratorState(state.fusesInserted, state.powerOn);
    // V0.3 weather: one shared sky for every client (rooftop storms included).
    const weather = state.weather;
    if (weather) {
      const key = `${weather.kind}:${weather.rainIntensity.toFixed(2)}:${weather.fogDensity.toFixed(2)}`;
      if (key !== this.lastWeatherKey) {
        this.lastWeatherKey = key;
        this.world.setWeather(weather.kind, weather.rainIntensity, weather.fogDensity);
      }
    }

    // Entities.
    this.remote?.sync(state.players, this.localId);
    this.lastUpdateTime = time;
    this.drawerModels?.update(state.drawers,this.camera.position);
    // Only the drawer you could actually open is highlighted, and only within reach.
    const tgt = this.currentTarget;
    this.drawerModels?.setHighlight(tgt && tgt.kind === 'drawer' && !tgt.info ? tgt.id : null);
    this.remote?.update(dt, state.players);
    this.remote?.illuminate(state,this.camera.position,this.player.level,this.settings.accessibility.brightness);
    this.itemModels?.sync(state.items, this.player.level);

    const spectatingNow = eliminated;
    if(this.ghostModel)this.ghostModel.root.visible=!banished;
    if(!banished)this.ghostModel?.update(dt, time, ghost, this.camera.position, spectatingNow,state.matchTime);
    this.footfalls(state,dt);
    // Door Escape ambush cues now arrive from the seeded server director.
    this.ghostAudio.update(dt, ghost, this.camera.position, this.audio, spectatingNow);

    // ---- V0.4: per-ghost audio signature, hallucination + fear layers ----
    const ghostDistV4 = ghostDist;
    if(!spectatingNow && !ghost.silent && ghost.visible && ghostDistV4<8 && time>=this.nextScrape){
      this.nextScrape=time+7+Math.random()*6;
      this.audio.play(ghost.speed>1?'metalDrag':'raggedBreath',{x:ghost.x,y:(ghost.y??0)+1.2,z:ghost.z,volume:.77,subtitle:false});
    }
    // Imitation is an audio lure. Never create a second named survivor in Door Escape.
    if(state.mode!=='hunt' && state.ghostHuman?.imitating && !this.heardDouble){
      this.ghostVoices?.imitateVoice(ghost.x,ghost.z);
    }
    this.heardDouble=!!state.ghostHuman?.imitating;
    if(!banished)this.ghostVoices?.update(ghost as unknown as Parameters<GhostVoices['update']>[0], time, ghostDistV4);
    this.hallu?.update(dt, time, this.camera.position);
    if (!spectatingNow) this.fearFx?.update(dt);
    this.invUI?.update(dt);
    this.aiDebug?.update(dt);
    // ---- V0.5 mission layer ----
    this.puzzleUI?.update2(dt);
    this.missionNotes?.update(dt);
    if (!spectatingNow) {
      this.missionPointsTimer -= dt;
      if (this.missionPointsTimer <= 0) {
        this.missionPointsTimer = 1.5;
        this.net.send('missionPoints', {});
      }
      const px = this.camera.position.x;
      const pz = this.camera.position.z;
      const level = (me?.level as string) || 'ground';
      this.missionHud?.setPlayer(px, pz, level);
      this.missionHud?.update(dt);
      this.missionWorld?.animate(time);
      this.updateMissionTarget(px, pz, level);
    }
    this.toolCooldown = Math.max(0, this.toolCooldown - dt);

    // Fear → heartbeat + vignette.
    const fear = spectatingNow ? 0 : Math.max(0, Math.min(1, 1 - ghostDist / 13)) * (ghost.state >= GS.INVESTIGATE ? 1 : 0.4);
    const quiet=banished||spectatingNow||this.paused||hiding||!!this.campus?.driving||
      me.state===PS.DOWNED||state.matchState!==MatchState.PLAYING||!!ghost.silent;
    this.audio.setPursuit(pressure(ghost.state,ghost.targetId===this.localId,ghost.visible,ghostDist,quiet),this.horrorReduced);
    this.audio.update(dt, quiet?0:fear);
    if (fear > 0.55 && !spectatingNow) this.hud.hurt();

    // Ghost footsteps (positional, audible nearby).

    if(ghost.visible&&ghost.targetId===this.localId&&ghostDist<9&&ghostDist>2.3&&time>this.nextBreath){
      this.nextBreath=time+9+Math.random()*8;
      this.audio.play('raggedBreath',{x:ghost.x,z:ghost.z,volume:this.horrorReduced?.27:.58,subtitle:false});
    }
    if (!ghost.silent && ghostDist < 19 && this.ghostModel?.stepped && ghost.visible) {

      this.audio.play('ghostStep', { x: ghost.x,y:(ghost.y??0)+1.2,z: ghost.z, volume:ghost.state===GS.CHASE?.97:.73, subtitle:false });
    }

    // Interaction targeting + prompts.
    if (!eliminated && !this.paused) {
      this.currentTarget = this.computeTarget(state);
      if (this.currentTarget) {
        const key = this.currentTarget.info ? '' : this.input.isTouchDevice ? (this.currentTarget.holdAction ? 'HOLD' : 'TAP') : (this.currentTarget.holdAction ? 'Hold E' : 'E');
        this.hud.setPrompt(this.currentTarget.label,key,this.currentTarget.kind==='drawer');
        this.hud.setCrosshair(!this.currentTarget.info);
        this.mobile.setInteractLabel(this.currentTarget.info ? '…' : this.currentTarget.holdAction ? 'HOLD' : 'USE');
      } else {
        this.hud.setPrompt(null);
        this.hud.setCrosshair(false);
        this.mobile.setInteractLabel('USE');
      }
      this.handleInteractInput(sample.interactPressed, sample.interactHeld, state);
    }

    // Hold progress UI.
    if (this.holdActive) {
      this.holdActive.t += dt;
      let p = Math.min(1, this.holdActive.t / this.holdActive.duration);
      if (this.holdActive.action === 'repair') p = state.escape?.repairProgress ?? state.generatorProgress;
      if (this.holdActive.action === 'revive') {
        const target = state.players.get(this.holdActive.targetId);
        if (target && target.reviveProgress > 0) p = target.reviveProgress;
      }
      this.hud.setHoldProgress(p);
    }

    // HUD numbers.
    this.hud.setBars(me.stamina, me.battery, flashOn, this.emergencyReserve,!!me.exhausted);
    // V0.5.1 — fear is a heartbeat icon and peripheral grade, never a word.
    this.hud.setFear(this.fearFx?.value() ?? 0);
    const hunted =
      state.ghost.state === GS.CHASE &&
      Math.hypot(state.ghost.x - this.player.x, state.ghost.z - this.player.z) < 18;
    this.hud.setChase(hunted);
    this.hud.setLocation(this.campus?this.player.y>3?'Upper lab':(sites.find(s=>Math.abs(s.x-this.player.x)<20&&Math.abs(s.z-this.player.z)<15)?.name??'Campus'):this.player.level==='ground' ? roomNameAt(this.player.x,this.player.z) :
      roomAtLevel(this.player.x,this.player.z,this.player.level)?.name ?? this.player.level, state.matchTime, state.escape?.dawn);
    this.updateObjectiveHud(state, me, dt);

    // Downed / spectate indicators.
    if (myState === PS.DOWNED) {
      this.hud.setDowned(`Downed · ${Math.ceil(me.downedTimer)}s`);
    } else if (!eliminated) {
      this.hud.setDowned(null);
      this.hud.setSpectate(null);
    }

    // Ping markers projection.
    this.updatePingMarkers();

    // Audio listener follows the camera.
    this.audio.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, this.player.yaw);

    // In-game chat/quick/obj overlays.
    this.hud.update(dt);
  }

  // ------------------------------------------------------------------
  // V0.2 — ghost per-frame loop
  // ------------------------------------------------------------------

  private updateGhostMode(
    dt: number,
    time: number,
    state: GameStateLike,
    sample: ReturnType<InputManager['sample']>,
    look: { dx: number; dy: number },
  ): void {
    const ctrl = this.ghostController;
    const gh = state.ghostHuman;
    if (!ctrl || !gh) return;

    // The AI is driving after a disconnect (this client is the ghost's own
    // reconnect edge case — control returns when the server restores it).
    const me = state.players.get(this.localId);
    const aiDriving = !gh.controlled;

    if (!this.paused) {
      ctrl.yaw += look.dx;
      ctrl.pitch = Math.max(-1.35, Math.min(1.35, ctrl.pitch + look.dy));
    }
    ctrl.form = gh.form as GhostForm;
    ctrl.manifestProgress = gh.manifestProgress;
    ctrl.attackWindup = gh.attackWindup;

    if (!aiDriving && !this.paused && me?.connected) {
      ctrl.syncColliders(state);
      ctrl.predict(dt, sample.mx, sample.mz, sample.sprint);
      ctrl.reconcile(gh.x, gh.z, dt);
    }

    // Ability input.
    if (!this.paused && !aiDriving) {
      if (sample.ghostAbilityPressed) this.requestAbility(sample.ghostAbilityPressed as GhostAbilityId);
      if (sample.ghostCancelPressed) this.cancelTargeting();
      if (sample.ghostAttackPressed) this.requestGhostAttack();
      if (sample.interactPressed) {
        // E: environmental interaction — manifested ghosts work doors.
        const doorTarget = this.nearestGhostDoor(state);
        if (doorTarget) this.net.send(MSG_INTERACT, { action: 'door', targetId: doorTarget });
      }
    }

    // Send ghost input ~20/s.
    this.inputSendAcc += dt;
    if (this.inputSendAcc >= 1 / 20) {
      this.inputSendAcc = 0;
      this.net.send(MSG_GHOST_INPUT, {
        mx: this.paused || aiDriving ? 0 : sample.mx,
        mz: this.paused || aiDriving ? 0 : sample.mz,
        yaw: ctrl.yaw,
        pitch: ctrl.pitch,
        sprint: sample.sprint,
      });
    }

    // Camera + supernatural vision.
    ctrl.updateCamera(this.camera, dt, time);
    this.ghostVision?.setForm(gh.form as GhostForm, gh.manifestProgress);
    this.ghostVision?.update(dt, time, this.camera.position);

    // HUD.
    let survivorsRemaining = 0;
    state.players.forEach((p, pid) => {
      if (pid !== this.localId && p.role !== 'ghost' && p.connected && (p.state === PS.ALIVE || p.state === PS.INJURED || p.state === PS.DOWNED)) {
        survivorsRemaining++;
      }
    });
    this.ghostHud?.setView(ctrl.x, ctrl.z, ctrl.yaw);
    this.ghostHud?.update(dt, this.ghostPriv, state.matchTime, survivorsRemaining);
    this.hud.setLocation(roomNameAt(ctrl.x, ctrl.z), state.matchTime);
    this.hud.setBars(100, 100, false);
    this.hud.setInventory([], -1);
    this.hud.setObjectiveCue('');
    this.hud.setObjectives([
      { label: `Prevent the escape — ${survivorsRemaining} survivor(s) remain`, done: false },
      { label: state.powerOn ? 'The generator runs — they are close' : 'The school is dark. Keep it that way.', done: state.gateOpen },
      { label: state.gateOpen ? 'THE GATE IS OPEN — stop them!' : 'The main gate still holds', done: false },
    ]);
    this.hud.setPrompt(this.ghostTargeting ? null : this.ghostDoorPrompt(state), this.input.isTouchDevice ? 'USE' : 'E');

    // World + entities (shared scene — no duplication).
    this.world.setFlashlight(false, this.camera.position.clone(), new THREE.Vector3(0, 0, -1));
    this.world.setBlackoutZones(this.blackoutZoneList(state));
    this.world.update(dt, time, this.camera.position);
    this.world.updateSilhouettes(dt);
    this.world.applyDoorStates(state.doors as unknown as Iterable<[string, { open: boolean; locked: boolean;brace?:number;braceDamage?:number }]>, state.escape);
    this.audio.setLocation(!!this.campus,this.campus?!sites.some(s=>Math.abs(this.player.x-s.x)<20&&Math.abs(this.player.z-s.z)<15):this.player.level==='roof'||this.player.level==='outdoor',state.weather?.rainIntensity??0);
    if(!this.campus)this.audio.setDoorAcoustics(this.activeLevelsFrom(state),state.doors as unknown as Iterable<[string,{open:boolean}]>);

    // Ghost sees survivors it can perceive (server-filtered) — teammates of
    // nobody: render them like normal humans when detectable.
    this.remote?.sync(state.players, this.localId);
    this.remote?.update(dt, state.players);
    this.remote?.illuminate(state,this.camera.position,this.player.level,this.settings.accessibility.brightness);
    this.itemModels?.sync(state.items, this.player.level);

    // The ghost never renders the classic AI ghost nor itself.
    this.ghostModel?.updateHumanGhost(dt, time, { ...gh, active: false }, this.camera.position, false);
    applyGhostVision(document.getElementById('ghost-vision'), state.ghostType as GhostId | undefined);
    this.remote?.syncImitation(dt, { active: false, name: '', color: '', x: 0, z: 0, yaw: 0, speed: 0, moving: false });

    this.audio.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, ctrl.yaw);
    this.audio.update(dt, 0);
    this.hud.update(dt);
  }

  // ------------------------------------------------------------------
  // V0.4 — The Intelligence of Fear: inbound messages + tool use
  // ------------------------------------------------------------------

  /** Private (or team) hallucination. Purely visual/audio; no game state. */
  onHallucination(ev: HallucinationEvent): void {
    if (!this.active || this.role === 'ghost') return;
    if (this.horrorReduced && ev.intensity >= 3) {
      // Reduced-horror keeps the cue but drops the big set pieces.
      this.audio.play('creak', { volume: 0.3, subtitle: true, label: ev.name });
      return;
    }
    if(ev.intensity>=2 && (ev.id==='mirror_delay'||ev.id==='tilt'||ev.id==='crossing'))this.scare(true);
    if((ev.render==='text'||ev.render==='photo')&&!this.settings.hud.environmentCaptions){
      this.audio.play('rattle',{volume:.44,subtitle:false});return;
    }
    this.hallu?.spawn(ev);
  }

  /** Fear is server-authoritative; this only mirrors it into the overlay. */
  onFearState(state: { fear: number; stage: string; phase: string; intensity: number }): void {
    if (!this.active || this.role === 'ghost') return;
    this.fearState = state;
    this.fearFx?.setState(state);
  }

  onJournalState(state: JournalStateView): void {
    this.journalCache = state;
    this.invUI?.setJournal(state);
  }

  onToolResult(res: ToolResult): void {
    if (!this.active) return;
    this.invUI?.showResult(res, 0);
    if (res.ok && res.evidence) this.audio.play('pickup', { volume: 0.5 });
  }

  onAiDebugState(state: unknown): void {
    this.aiDebug?.setState(state as Parameters<AiDebugOverlay['setState']>[0]);
  }

  /** Use an investigation tool, aimed along the camera's look direction. */
  useTool(_tool:string):void {
  }

  /** Ghost journal (J on PC, 📖 on touch). Requests a fresh snapshot. */
  // ---------------------------------------------------------------- V0.5 missions

  /** Mission snapshot from the server (`missions` message). */
  onMissions(snapshot: MissionSnapshotMessage): void {
    this.missionSnapshot = snapshot;
    this.missionHud?.setSnapshot(snapshot);
    this.missionJournalUI?.setSnapshot(snapshot);
    this.missionWorld?.setCrates(snapshot.crates as CrateView[]);
  }

  onMissionDetail(detail: MissionDetail): void {
    this.missionJournalUI?.setDetail(detail);
  }

  onMissionPoints(payload: { points: MissionHudPoint[] } | MissionHudPoint[]): void {
    const points = Array.isArray(payload) ? payload : payload?.points ?? [];
    this.missionPoints = points;
    this.missionHud?.setPoints(points);
    this.missionWorld?.setPoints(points);
  }

  onMissionEvent(ev: { text: string; kind: string }): void {
    const kind = (ev.kind as 'mission' | 'step' | 'puzzle' | 'fail') || 'mission';
    this.missionNotes?.push(ev.text, kind, kind === 'fail' ? 6 : 4.5);
  }

  onPuzzleView(view: PuzzleView): void {
    if (!this.puzzleUI) return;
    if (this.puzzleUI?.isOpen()) {
      this.puzzleUI.update(view);
    } else {
      this.puzzleUI.openWith(view);
      this.input.enabled = false;
    }
  }

  onMissionDenied(denied: { uid: string; stepId: string; reason: string }): void {
    const why =
      denied?.reason === 'notAtPoint'
        ? 'Get closer to the marker.'
        : denied?.reason === 'noPuzzle'
          ? 'That step has no mechanism.'
          : denied?.reason === 'notAtPanel'
            ? 'Someone else is working this mechanism — step back.'
            : 'The mechanism refuses.';
    this.missionNotes?.push(why, 'puzzle', 2.5);
  }

  onCrateResult(res: { ok: boolean; crateId: string }): void {
    this.missionNotes?.push(res.ok ? 'Crate in hand — keep away from the bell.' : 'You cannot carry that right now.', res.ok ? 'step' : 'fail', 3);
  }

  onPuzzleResult(res: { ok: boolean; message: string; solved: boolean }): void {
    if (res.message) this.missionNotes?.push(res.message, res.solved ? 'mission' : 'puzzle', 3.5);
    if (res.solved) this.missionNotes?.push('Mechanism solved.', 'puzzle', 4);
  }

  /** Let a modal mission panel consume a key before gameplay does. */
  handleMissionUiKey(e: KeyboardEvent): boolean {
    if (this.puzzleUI?.isOpen()) return this.puzzleUI.handleKey(e);
    if (this.missionJournalUI?.isOpen()) return this.missionJournalUI.handleKey(e);
    return false;
  }

  /** Open/close the mission journal (M). */
  toggleMissionJournal(): boolean {
    if(this.campus&&!this.paused&&!this.resultsShown){this.campus.toggleBoard();return true}
    this.schoolMap?.toggle();
    return !!this.schoolMap;
  }

  /**
   * Called every frame: work out whether the player is standing at a mission
   * point, and show the hold/open prompt. The server still validates the hold.
   */
  private updateMissionTarget(x: number, z: number, level: string): void {
    if (this.puzzleUI?.isOpen() || this.missionJournalUI?.isOpen()) {
      this.missionHolding = null;
      return;
    }
    const near = this.missionWorld?.nearest({ x, z, level }, 3.6) ?? null;
    const key = near ? `${near.point.uid}:${near.point.stepId}` : '';
    if (key !== this.missionTargetKey) {
      this.missionTargetKey = key;
      if (!near) {
        this.hud.setPrompt(null);
        this.missionHolding = null;
      }
    }
    if (!near) return;
    const point = near.point;
    const isPuzzle = point.kind === 'puzzle';
    const label = isPuzzle ? `Open ${point.label}` : `Hold — ${point.label}`;
    this.hud.setPrompt(label, this.input.isTouchDevice ? 'USE' : 'E');
    this.hud.setCrosshair(false);
    // Holding E starts a mission interaction; the server tracks the progress.
    const held = this.missionInput.held;
    if (held && !isPuzzle) {
      if (!this.missionHolding || this.missionHolding.uid !== point.uid || this.missionHolding.stepId !== point.stepId) {
        this.missionHolding = { uid: point.uid, stepId: point.stepId };
        this.net.send('missionHold', { uid: point.uid, stepId: point.stepId, holding: true });
      }
    } else if (this.missionHolding && (isPuzzle || !held)) {
      this.net.send('missionHold', { uid: this.missionHolding.uid, stepId: this.missionHolding.stepId, holding: false });
      this.missionHolding = null;
    }
    if (isPuzzle && this.missionInput.pressed) {
      this.missionHolding = null;
      this.net.send('missionOpen', { uid: point.uid, stepId: point.stepId });
    }
    // Crate carrying is a tap on USE while beside the crate.
    if (point.kind === 'carry') {
      const crate = this.missionSnapshot?.crates.find(
        (c) => !c.delivered && c.level === point.level && Math.hypot(c.x - point.x, c.z - point.z) < 6,
      );
      const crateId = crate?.id ?? `${point.uid}:crate`;
      if (this.missionInput.pressed) this.net.send('crateGrab', { crateId });
      else if (this.missionInput.released) this.net.send('crateDrop', { crateId });
    }
  }

  toggleJournal(): boolean { return false;
  }

  /** F10 developer AI overlay (the server still gates the payload). */
  toggleAiDebug(): boolean {
    return this.aiDebug?.toggle() ?? false;
  }

  /** Current fear readout, for the HUD/results screens. */
  fear(): { fear: number; stage: string; phase: string; intensity: number } {
    return this.fearState;
  }

  journal(): JournalStateView | null {
    return this.journalCache;
  }

  private nearestGhostDoor(state: GameStateLike): string {
    const ctrl = this.ghostController;
    const gh = state.ghostHuman;
    if (!ctrl || !gh) return '';
    if (gh.form !== GhostForm.MANIFESTED && gh.form !== GhostForm.HUNTING) return '';
    const fx = -Math.sin(ctrl.yaw);
    const fz = -Math.cos(ctrl.yaw);
    let best: { id: string; d: number } | null = null;
    for (const door of ALL_DOORS) {
      const ds = state.doors.get(door.id);
      if (!ds || ds.locked || ds.cursed) continue;
      if (Math.abs(door.y - this.ghostLevelY(ctrl)) > 1.6) continue;
      const dx = door.x - ctrl.x;
      const dz = door.z - ctrl.z;
      const d = Math.hypot(dx, dz);
      if (d > 3) continue;
      const facing = d < 0.4 ? 1 : (dx / d) * fx + (dz / d) * fz;
      if (facing > 0.2 && (!best || d < best.d)) best = { id: door.id, d };
    }
    return best?.id ?? '';
  }

  private ghostDoorPrompt(state: GameStateLike): string | null {
    const gh = state.ghostHuman;
    if (!this.ghostController || !gh) return null;
    if (gh.form !== GhostForm.MANIFESTED && gh.form !== GhostForm.HUNTING) return null;
    const doorId = this.nearestGhostDoor(state);
    if (!doorId) return null;
    const ds = state.doors.get(doorId);
    return ds?.open ? 'Close the door' : 'Open the door';
  }

  private blackoutZoneList(state: GameStateLike): string[] {
    const out: string[] = [];
    if (state.blackoutZones) {
      try {
        state.blackoutZones.forEach((_v, key) => out.push(key));
      } catch {
        /* schema not ready */
      }
    }
    return out;
  }

  private applyStateSideEffects(state: GameStateLike): void {
    // Power state sounds if we join mid-match after repair.
    if (state.powerOn && !this.world.powerOn) {
      this.world.setGeneratorState(3, true);
      this.audio.setPowerHum(true);
      if(!this.campus)this.audio.setGeneratorRunning(true, GENERATOR_POS.x, GENERATOR_POS.z);
    }
    // ---- V0.2: synchronized electrical blackout zones ----
    const zones = this.blackoutZoneList(state);
    const key = zones.sort().join(',');
    if (key !== this.lastBlackoutKey) {
      this.lastBlackoutKey = key;
      this.world.setBlackoutZones(zones);
    }
    // ---- V0.2: render the imitation double for survivors ----
    const gh = state.ghostHuman;
    if (state.mode==='hunt' && this.role === 'survivor' && gh?.active && gh.imitating) {
      this.remote?.syncImitation(0, {
        active: true,
        name: gh.imitateName,
        color: gh.imitateColor,
        x: gh.x,
        z: gh.z,
        yaw: gh.yaw,
        speed: gh.speed,
        moving: gh.speed > 0.3,
      });
      this.imitationActive = true;
    } else if (this.imitationActive) {
      this.remote?.syncImitation(0, { active: false, name: '', color: '', x: 0, z: 0, yaw: 0, speed: 0, moving: false });
      this.imitationActive = false;
    }
    // ---- V0.2: progressive danger warnings (no exact location reveal) ----
    if (this.role === 'survivor' && gh && gh.active) {
      const d = Math.hypot(gh.x - this.player.x, gh.z - this.player.z);
      const visible = gh.form !== GhostForm.SPIRIT || gh.imitating;
      let stage = 0;
      if (visible && d < 7) stage = 3;
      else if (d < 14) stage = 2;
      else if (d < 26) stage = 1;
      if (stage > this.lastDangerStage) {
        if (stage === 2) {
          this.audio.play('heartbeat', { volume: 0.5, subtitle: false });
          this.hud.subtitle('💓 Something is near…', 0);
        } else if (stage === 3) {
          this.audio.play('heartbeat', { volume: 0.9, subtitle: false });
          this.hud.subtitle('💓💓 DANGER — it is close!', 0);
        }
      }
      this.lastDangerStage = stage;
    }
  }

  private updateObjectiveHud(state: GameStateLike, me: PlayerLike, dt: number): void {
    // The objective HUD is informational, not a simulation. Updating it at 10 Hz
    // avoids repeated layout/DOM work on phones without delaying gameplay input.
    this.objectiveHudTimer -= dt;
    if (this.objectiveHudTimer > 0) return;
    this.objectiveHudTimer = 0.1;
    const extractionMode=this.extractionMode(state);
    const helicopter=extractionMode==='helicopter';
    const squadEnabled = this.role !== 'ghost' && state.mode !== 'hunt' && !this.campus &&
      !state.escape?.dawn && !state.escape?.coach;
    if (!squadEnabled) {
      this.hud.setSquadAssignment(null);
      this.hud.setSquadTeam([]);
    }
    if(this.campus){
      const s=this.campus.stop;
      const items=this.campus.inventory;
      this.hud.setInventory(items,items.length?0:-1);
      const carrier=this.campus.carriedBy;
      const count=s.stage===1?' · '+this.campus.fitted+'/2 fitted':'';
      const label=this.campus.seated?'Boarded · wait for team':s.label+' · '+s.name+count+(carrier&& !items.length?' · '+carrier:'');
      if(label!==this.lastObjectiveKey){
        this.lastObjectiveKey=label;
        this.hud.setObjectives([{label,done:false,counter:s.stage===1?'':(s.stage+1)+'/10'}]);
      }
      const turn=this.campus.bearing(this.player,state.matchTime);
      const dx=turn.x-this.player.x,dz=turn.z-this.player.z,d=Math.hypot(s.x-this.player.x,s.z-this.player.z);
      this.hud.setObjectiveCue(d<2.7?'':bearing(dx,dz,this.player.yaw)+' '+Math.round(d)+'m');
      return;
    }
    if(state.escape?.dawn){
      if(this.lastObjectiveKey!=='dawn'){
        this.lastObjectiveKey='dawn';
        this.hud.setObjectives([{label:'Survive until 6 AM',done:false}]);
        this.hud.setObjectiveCue('');
      }
    }else{
    const installed = state.fusesInserted;
    const phase = state.escape?.generatorPhase;

    const ownFuse = this.hasItemType(state,ItemType.FUSE);
    const ownBar = this.hasItemType(state,ItemType.CROWBAR);
    let held = 0, barCarrier = '', fuseRoom = '', barRoom = '';
    state.items.forEach(item=>{
      if(!item.active) return;
      if(item.holderId){
        if(item.type===ItemType.FUSE) held++;
        if(item.type===ItemType.CROWBAR) barCarrier=state.players.get(item.holderId)?.name ?? '';
        return;
      }
      if(item.type!==ItemType.FUSE && item.type!==ItemType.CROWBAR) return;
      const level=(item.level ?? 'ground') as LevelId;
      const room=level==='ground'?roomNameAt(item.x,item.z):
        (level==='first'?'1F':level==='basement'?'B1':'Roof')+' · '+(roomAtLevel(item.x,item.z,level)?.name??level);
      if(item.type===ItemType.FUSE) fuseRoom ||= room;
      else barRoom=room;
    });
    const through=state.gateOpen || (state.escape?.gateProgress ?? 0)>=GATE_TRAVERSABLE_AT;
    const svc=this.service, data=svc?.data;
    const missing=svc?.plan.parts.find((_,i)=>!(svc.data.found&(1<<i)) && (i<2||(!helicopter&&state.powerOn)));
    const supply=missing&&installed>=3 ? missing:null;
    const route=helicopter?'air':extractionMode==='combined'?svc?.extraction.selected??'gate':'gate';
    const q=svc&&data&&state.powerOn?svc.extraction.current(data,route):undefined;
    const air=route==='air'&&state.powerOn;
    const eta=data?.eta??0;
    const wait=Math.max(0,Math.ceil(eta-state.matchTime));
    const airReady=eta>0&&state.matchTime>=eta;
    const floor=q?.level==='first'?'1F':q?.level==='basement'?'B1':q?.level==='roof'?'Roof':'G';
    const routeLabel=q?floor+' · '+q.room+' · '+q.label:airReady?'Board · South roof':wait>0?'Rescue · '+wait+'s':'Board · South roof';

    // Build one shared snapshot for the personal assignment. The server still
    // owns every interaction; this only tells each player where to help next.
    const found = data?.found ?? 0;
    const squadProgress = {
      fusesInstalled: installed,
      fusesRequired: state.fusesRequired || 3,
      generatorPhase: phase ?? 'OFFLINE',
      powerOn: state.powerOn,
      crowbarFound: !!state.escape?.crowbarFound,
      chainRemoved: !!state.escape?.chainRemoved,
      gateOpen: through,
      hasFuse: ownFuse,
      hasCrowbar: ownBar,
      wire: data ? !!data.wire : undefined,
      breaker: data ? !!data.breaker : undefined,
      latch: data ? !!data.latch : undefined,
      stalled: data ? !!data.stalled : undefined,
      generatorPartsFound: data ? (found & 3) === 3 : undefined,
      spindleFound: data ? (found & 4) !== 0 : undefined,
      airProgress: data?.air ?? 0,
      airTotal: svc?.extraction.total('air') ?? 0,
      airEta: wait,
      airReady,
    };
    const myRole = me.squadRole as SquadRole | undefined;
    const assignment = squadEnabled && myRole
      ? squadObjective(myRole, squadProgress, extractionMode)
      : null;
    this.hud.setSquadAssignment(assignment);
    const squadTeam = squadEnabled ? [...state.players.values()]
      .filter((player) => player.connected && player.role !== 'ghost' && player.state !== PS.ESCAPED &&
        player.state !== PS.ELIMINATED && player.squadRole && squadRoleLabel(player.squadRole as SquadRole, extractionMode))
      .map((player) => ({ name: player.name, roleLabel: squadRoleLabel(player.squadRole as SquadRole, extractionMode) }))
      .sort((a, b) => a.name.localeCompare(b.name)) : [];
    this.hud.setSquadTeam(squadTeam);

    const commonSteps=[
      {label: ownFuse ? 'Install · Electrical room' : held+installed>=3 ? 'Team has all fuses' :
        state.matchTime>=145 && fuseRoom ? 'Fuse · '+fuseRoom : 'Find fuses', counter:`${installed}/${state.fusesRequired||3}`, done:installed>=3},
      {label:supply?supply.name+' · '+supply.room:'Parts',done:!supply},
      {label:'Wire starter · Electrical',done:!!data?.wire},
      {label:phase==='REPAIRED'?'Start generator':'Repair generator',done:phase==='RUNNING'},
      {label:data?.breaker?'Switch on power':'Balance breakers',done:state.powerOn},
    ];
    const gateSteps=[
      {label:state.matchTime>=180 && barRoom?'Crowbar · '+barRoom:'Find crowbar',done:!!state.escape?.crowbarFound},
      {label:!ownBar && barCarrier?'Crowbar · '+barCarrier:'Break chain · Main gate',done:!!state.escape?.chainRemoved},
      {label:'Fit spindle · Main gate',done:!!data?.latch},
      {label:'Motor jam · Main gate',done:!data?.stalled},
      {label:(state.escape?.gateProgress ?? 0)>0?'Gate opening…':'Open gate',done:through}
    ];
    const extractionSteps=q||air?[{label:routeLabel,done:false}]:[];
    const steps=helicopter?[...extractionSteps,...commonSteps]:[...extractionSteps,...commonSteps,...gateSteps];
    const key = JSON.stringify(steps);
    if (key !== this.lastObjectiveKey) {
      this.lastObjectiveKey = key;
      this.hud.setObjectives(steps);
    }
    // Bearings point to known machinery, never to undiscovered loot.
    let target = air||q ? null : installed < 3 ? (ownFuse ? GENERATOR_POS : null)
      : supply ? supply : phase !== 'RUNNING' ? GENERATOR_POS
      : !state.powerOn ? {x:31.4,z:1.5}
      : ownBar || state.escape?.chainRemoved ? GATE_POS : null;
    // A personal branch gets a useful bearing only when its location is known;
    // search tasks never reveal undiscovered loot through the HUD.
    if (assignment && !q && !air) {
      switch (assignment.target) {
        case 'generator': target = GENERATOR_POS; break;
        case 'power': target = { x: 31.4, z: 1.5 }; break;
        case 'gate': target = ownBar || state.escape?.chainRemoved ? GATE_POS : null; break;
        case 'exit': target = helicopter ? pad : GATE_POS; break;
        case 'air': target = null; break;
        case 'pad': target = pad; break;
        case 'fuses': target = ownFuse ? GENERATOR_POS : null; break;
        case 'supplies': target = supply ?? null; break;
      }
    }
    let cue = '';
    if(q||air){
      const from=this.player.level,to=q?.level??'roof';
      const dest=from===to?(q??pad):
        from==='basement'?{x:11,z:19}:
        from==='roof'?{x:-11.7,z:11}:
        from==='first'?(to==='roof'?{x:-11.7,z:19}:{x:-10.7,z:11}):
        to==='basement'?{x:11,z:11}:{x:-10.7,z:19};
      const dx=dest.x-this.player.x,dz=dest.z-this.player.z;
      if(Math.hypot(dx,dz)>1.6)cue=(from!==to?'Stairs ':'')+bearing(dx,dz,this.player.yaw);
    }
    if (target && this.player.level === 'ground') {
      const dx = target.x - this.player.x, dz = target.z - this.player.z;
      const distance = Math.hypot(dx,dz);
      if (distance > 2) cue = bearing(dx,dz,this.player.yaw)+' '+Math.round(distance)+'m';
    }
    this.hud.setObjectiveCue(cue);
    }
    // Inventory display.
    const items: { type: number; name: string }[] = [];
    for (let i = 0; i < me.inventory.length; i++) {
      const it = state.items.get(me.inventory[i]);
      if (it) items.push({ type: it.type, name: ITEM_NAMES[it.type] ?? '?' });
    }
    this.hud.setInventory(items, this.selectedSlot);
  }

  private updateSpectate(state: GameStateLike, dt: number): void {
    // Pick / validate the spectated teammate.
    const alive: string[] = [];
    state.players.forEach((p, id) => {
      if (id !== this.localId && p.state !== PS.ELIMINATED && p.state !== PS.ESCAPED && p.connected) alive.push(id);
    });
    if (!alive.includes(this.spectateTargetId)) this.spectateTargetId = alive[0] ?? '';
    const target = this.spectateTargetId ? state.players.get(this.spectateTargetId) : undefined;

    if (target) {
      this.spectating = true;
      // Chase camera behind the target.
      const tx = target.x;
      const tz = target.z;
      const desired = new THREE.Vector3(tx + Math.sin(target.yaw) * 2.6, (target.y??0)+2.1, tz + Math.cos(target.yaw) * 2.6);
      this.camera.position.lerp(desired, Math.min(1, dt * 4));
      this.camera.lookAt(tx, (target.y??0)+1.4, tz);
      const myState = state.players.get(this.localId)?.state;
      const label = myState === PS.ESCAPED ? 'Escaped' : 'Taken';
      this.hud.setSpectate(`${label} — spectating ${target.name}. ${this.input.isTouchDevice ? 'TAP HERE' : '[E]'} to switch.`);
      // E cycles spectate targets.
      const sample = this.input.sample();
      if (sample.interactPressed && alive.length > 1) {
        const idx = alive.indexOf(this.spectateTargetId);
        this.spectateTargetId = alive[(idx + 1) % alive.length];
      }
    } else {
      // Nobody left to watch — hold a haunting wide shot of the hall.
      this.camera.position.lerp(new THREE.Vector3(0, 2.6, 19), Math.min(1, dt * 1.5));
      this.camera.lookAt(0, 1.4, 0);
      this.hud.setSpectate('The school is silent.');
    }
    void dt;
  }

  private updatePingMarkers(): void {
    const now = performance.now();
    const toRemove: string[] = [];
    for (const [key, m] of this.pingMarkers) {
      if (now > m.until) {
        m.el.remove();
        toRemove.push(key);
        continue;
      }
      const v = m.pos.clone().project(this.camera);
      if (v.z > 1) {
        m.el.style.display = 'none';
      } else {
        m.el.style.display = 'block';
        m.el.style.left = `${((v.x + 1) / 2) * window.innerWidth}px`;
        m.el.style.top = `${((-v.y + 1) / 2) * window.innerHeight}px`;
      }
    }
    for (const k of toRemove) this.pingMarkers.delete(k);
  }

  onBackToLobby: () => void = () => {};

  cycleSpectate(): void {
    // Called from the HUD spectate tap.
    const state = this.stateCache;
    if (!state) return;
    const alive: string[] = [];
    state.players.forEach((p, id) => {
      if (id !== this.localId && p.state !== PS.ELIMINATED && p.state !== PS.ESCAPED && p.connected) alive.push(id);
    });
    if (alive.length > 1) {
      const idx = alive.indexOf(this.spectateTargetId);
      this.spectateTargetId = alive[(idx + 1) % alive.length];
    }
  }
}

/** Client-side room lookup by the shared map extents (no server import). */
function roomAtClient(x: number, z: number): string {
  if (z <= -15) {
    if (x <= -16) return 'classroom1';
    if (x <= 0) return 'classroom2';
    if (x <= 16) return 'classroom3';
    return 'classroom4';
  }
  if (z <= -12) return 'north_corridor';
  if (z <= -3) {
    if (x <= -15) return 'principal';
    if (x >= 15) return 'washroom';
    return 'courtyard';
  }
  if (z <= 6) {
    if (x <= -15) return 'storage';
    if (x >= 15) return 'electrical';
    return 'courtyard';
  }
  if (z <= 9) return 'south_corridor';
  if (x <= -16) return 'reception';
  if (x >= 16) return 'staffroom';
  return 'entrance_hall';
}
