import {lures} from '../../../shared/lures.js';
import {type Snare,catches} from '../../../shared/snares.js';
import {STAIRS} from '../../../shared/levels.js';
import {STATIC_COLLIDERS} from '../../../shared/map.js';
import {blocks} from '../../../shared/campus.js';
import {routes,pad,pickupDelayFor,type ExtractionMode,type Path} from '../../../shared/extraction.js';
import {GhostState as SpiritState} from '../../../shared/constants.js';
import {Ward} from '../systems/Ward.js';
import {endurance} from '../../../shared/ward.js';
import {BusRun} from '../systems/BusRun.js';
import {walk,visible} from '../../../shared/campus.js';
import {DAWN_SECONDS} from '../../../shared/dawn.js';
import {ASSIST_SECONDS,canAssist,type AssistAction} from '../../../shared/teamwork.js';
import {nightProfile} from '../../../shared/night.js';
import {HauntDeck,HAUNT_CUES} from '../../../shared/haunt.js';
import {BRACE_SECONDS,UNBRACE_SECONDS,BRACE_BREAK_SECONDS,VENT_SECONDS,VENT_COOLDOWN,canBrace,ventById,ventExit,nearVent} from '../../../shared/pursuit.js';
import {freshService,servicePlan,station,panels,correct,type Stage} from '../../../shared/service.js';
/**
 * THE LAST BELL — authoritative multiplayer room.
 *
 * The server owns every gameplay decision: movement, collisions, stamina,
 * battery, doors, inventory, objectives, ghost AI, hunts, timers, escape,
 * victory/defeat and all random generation. Clients only send input
 * intentions and interaction requests, which are validated here.
 *
 * V0.2 — HUNT YOUR FRIENDS: the same room now hosts two modes.
 *  - 'classic' : the V0.1 experience, unchanged (the Headmaster is the AI);
 *  - 'hunt'    : one connected player IS the Headmaster, with server-side
 *                abilities, energy, attacks, AI takeover on disconnect and
 *                view-filtered information privacy.
 */
import { Room, Client } from 'colyseus';
import { StateView } from '@colyseus/schema';
import { isWalkableAt } from '../../../shared/navigation.js';
import {
  GameState,
  PlayerState as PlayerSchema,
  GhostState as GhostSchema,
  GhostHumanState as GhostHumanSchema,
  ItemState,
  DoorState,
} from '../schemas/GameState.js';
import {
  DIFFICULTIES,
  DifficultyConfig,
  GHOST_PLAYER,
  GhostAbilityId,
  GhostForm,
  HUNT_PRESETS,
  HuntSettings,
  ITEM_NAMES,
  INVENTORY_SLOTS,
  ItemType,
  MatchState,
  OBJECTIVES,
  PLAYER,
  PlayerState as PS,
  RECONNECT_GRACE_SECONDS,
  ROLE_REVEAL_TIME,
  SIM_TICK_RATE,
  abilityDef,
  isStanding,
  sanitizeHuntSettings,
} from '../../../shared/constants.js';
// V0.5.1 — one canonical escape-route model (shared with the client).
import {
  allRouteStatuses,
  canPlayerEscape,
  defaultEscapeFlags,
  routeAt,
  insideRegion,
  EXTRACTION_REGIONS,
  BUS_DEPART_SECONDS,
  ESCAPE_ROUTES_BY_ID,
  ALWAYS_AVAILABLE_ROUTES,
  type EscapeFlags,
  type EscapeRouteId,
} from '../../../shared/escape.js';
import { coerceMode, stepFlashlight } from '../../../shared/flashlight.js';
// V0.5.2 "THE FINAL EXIT" — the one canonical Door Escape progression.
import {
  defaultProgression,
  installFuse,
  dropFuse,
  tickRepair,
  tickStart,
  activatePower,
  activateGate,
  tickGate,
  tickChain,
  cancelChain,
  takeCrowbar,
  recordEscape,
  gateTraversable,
  gateBlocker,
  canRepair,
  canOpenGate,
  generatorRunning,
  matchResult,
  FUSES_REQUIRED,
  FUSE_INSTALL_SECONDS,
  GENERATOR_START_SECONDS,
  POWER_SWITCH_SECONDS,
  CHAIN_REMOVE_SECONDS,
  GATE_ACTIVATE_SECONDS,
  type ProgressionState,
} from '../../../shared/progression.js';
import { assignSquadRoles as buildSquadAssignments } from '../../../shared/squad.js';
import {
  ALL_DOORS,
  DOOR_INTERACT_RANGE,
  canOperateDoor,
  doorAABBOf,
  getDoor,
  nearestDoor,
} from '../../../shared/doors.js';
import {
  DOORS,
  ELECTRICAL_ZONES,
  ESCAPE_ZONE,
  GATE_DOOR_ID,
  GATE_POS,
  GENERATOR_POS,
  HIDING_SPOTS,
  PLAYER_SPAWNS,
  WALL_AABBS,
  buildColliders,
  doorAABB,
  roomNameAt,
  zoneAt,
} from '../../../shared/map.js';
import { AABB, hasLineOfSight, moveCircle } from '../../../shared/physics.js';
import { moveBody3, floorInfo } from '../../../shared/physics3.js';
import { LEVEL_WALLS, LEVEL_BY_ID, LEVEL_STATS, CCTV_CAMERAS, type LevelId } from '../../../shared/levels.js';
import { WorldV3 } from '../systems/WorldV3.js';
import {
  SearchableState,
  EscapeState,
  WeatherState as WeatherSchema,
  GeneratorState as GeneratorSchema,
  EscapeProgress as EscapeSchema,
  SensorState as SensorSchema,
  GhostEventLog as GhostEventLogState,
} from '../schemas/GameState.js';
import { RNG, randomSeed } from '../../../shared/rng.js';
import { GhostController } from '../ghosts/GhostController.js';
import { GhostDirector } from '../ghosts/GhostDirector.js';
import { GHOST_STATE_NAMES, type GhostEventV4, type GhostWorldV4 } from '../ghosts/GhostEvents.js';
import { isV04Difficulty, DIFFICULTY_PROFILES, type V04Difficulty } from '../ghosts/GhostBalance.js';
import { FearSystem } from '../systems/FearSystem.js';
import { NoiseSystem, type NoisePlayer } from '../systems/NoiseSystem.js';
import { ObservationSystem } from '../systems/ObservationSystem.js';
import { InvestigationSystem } from '../systems/InvestigationSystem.js';
import { GHOST_TYPES, type GhostId, type GhostPersonality } from '../../../shared/ghosts/GhostTypes.js';
import { resolveGhostConfiguration, clamp as clampNum } from '../../../shared/ghosts/GhostConfiguration.js';
import { AI_ABILITIES } from '../../../shared/ghosts/GhostAbilities.js';
import type { AiAbilityId } from '../../../shared/ghosts/GhostTypes.js';
import { EVIDENCE_DEFS, EVIDENCE_TOOLS, type EvidenceTool, type EvidenceId } from '../../../shared/ghosts/GhostEvidence.js';
import { isGhostId } from '../../../shared/ghosts/GhostTypes.js';
import { fearStage as fearStageOf, DIRECTOR } from '../../../shared/horror.js';
import { makeNoise } from '../../../shared/noise.js';
import { buildColliders3 } from '../../../shared/physics3.js';
import { generateMatchSetup, generateHuntSetup, pickGateKeySpawn } from '../systems/MatchSetup.js';
// V0.5.3 — physical furniture: drawers, hiding transitions and tension pacing.
import {
  DRAWERS,
  DRAWER_OPEN_SECONDS,
  DRAWER_REACH_AT,
  canTakeFromDrawer,
  drawerById,
  drawerStandPoint,
  takeFromDrawer,
  type DrawerState as DrawerData,
  type DrawerDef,
} from '../../../shared/drawers.js';
import { HIDE_SPOTS, hideSpotById, canEnterHide, type HideSpot } from '../../../shared/hiding.js';
import { tensionStage, stageAggression, stageEventInterval } from '../../../shared/tension.js';
import {
  GhostSurvivorView,
  HumanGhostSystem,
  HumanGhostWorld,
} from '../systems/HumanGhost.js';
import { generateCode, registerCode, unregisterRoom } from '../networking/RoomRegistry.js';
import { ROOMS } from '../../../shared/map.js';
import { resolvePlayArea } from '../../../shared/levels.js';
import { MISSION_DEFINITIONS } from '../../../shared/missions/MissionDefinitions.js';
import {
  MissionState as MissionStateSchema,
  CrateState as CrateStateSchema,
  MissionInfo as MissionSchema,
  DrawerState,
  HideSpotState,
} from '../schemas/GameState.js';
// V0.5 — every night is different: missions, puzzles, cooperative mechanics.
import { MissionGenerator, type MissionPlan } from '../missions/MissionGenerator.js';
import { MissionManager } from '../missions/MissionManager.js';
import { MissionHistory } from '../missions/MissionHistory.js';
import { validatePlan } from '../missions/MissionValidator.js';
import { MISSION_BY_ID } from '../../../shared/missions/MissionDefinitions.js';
import type { MissionReward, MissionWorldView, MissionPlayerView } from '../../../shared/missions/MissionTypes.js';
import type { PuzzleView } from '../../../shared/puzzles/PuzzleTypes.js';
import type { PuzzleAction } from '../../../shared/puzzles/PuzzleTypes.js';

export const ROOM_PUBLIC = 'the-last-bell-public';
export const ROOM_PRIVATE = 'the-last-bell-private';

interface InputMsg {
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  flashlight: boolean;
  /** V0.5.1 beam mode: 0 LOW, 1 NORMAL, 2 BOOST. */
  flashMode?: number;
}

interface GhostInputMsg {
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
}

interface HoldState {
  action: string;
  targetId: string;
  progress: number;
}

/** A protective-chalk threshold placed on a doorway. */
interface ChalkThreshold {
  doorId: string;
  x: number;
  z: number;
  ttl: number;
}

/** Paranormal event pool. */
/** V0.5.3 — how long the quiet door open takes (it is deliberately slower). */
const DOOR_QUIET_SECONDS = 0.75;

const EVENT_POOL = [
  'bell',
  'doorSlam',
  'flicker',
  'footsteps',
  'silhouette',
  'blackboard',
  'whisper',
  'powerFlicker',
] as const;

export class TheLastBellRoom extends Room<{ state: GameState }> {
  private rng = new RNG(1);
  /** V0.4 — the AI ghost's brain lives in the controller (classic + takeover). */
  private huntSystem: HumanGhostSystem | null = null; // human ghost logic
  private ghostSessionId = ''; // sessionId of the human ghost this match
  private roleHistory: string[] = []; // rotation memory for this room session
  private forceRotate = false; // "ROTATE GHOST" pressed on the results screen
  private playerInputs = new Map<string, InputMsg>();
  private ghostInput: GhostInputMsg | null = null;
  private hauntDeck=new HauntDeck();
  private braceHits=new Map<string,{at:number;lastSound:number}>();
  private quickAt=new Map<string,number>();
  private hauntPace=1;
  private holds = new Map<string, HoldState>();
  private protection = new Map<string, number>();
  private hitImmunity = new Map<string, number>();
  private snares:Snare[]=[];
  private nextSnare=0;
  private propReady=new Map<string,number>();
  private rotorHeard=false;
  private nextHauntProp=0;
  private nextImpact=0;
  private trapSlow = new Map<string, number>();
  private staminaDelay = new Map<string, number>();
  private chatCooldown = new Map<string, number>();
  private sprintNoiseTimer = new Map<string, number>();
  private eventTimer = 30;
  private createdAt = Date.now();
  private difficulty: DifficultyConfig = DIFFICULTIES.normal;
  private practice = false;
  private hostId = '';
  private ward?:Ward;
  private coach?:BusRun;
  private radios=new Set<string>();
  private radioTimes=new Map<string,number>();
  private reports=new Map<string,number>();
  private rematchTimer = -1;
  private lastTickMs = 0;
  // V0.2 state.
  private huntSettings: HuntSettings = { ...HUNT_PRESETS.normal };
  private roleRevealTimer = 0;
  private ghostPrivateSync = 0;
  private survivorVisSent = new Map<string, boolean>(); // last state sent to ghost
  private chalkThresholds: ChalkThreshold[] = [];
  private ghostHumanVisibleToSurvivors = false;
  private zoneBlackoutWarned = new Map<string, number>();
  private reviveChannelPositions: { x: number; z: number }[] = [];
  // V0.3 — multi-floor world authority (play area, weather, generator, CCTV).
  private world = new WorldV3(1);
  // ---- V0.5 mission framework ----
  private missionGen = new MissionGenerator();
  private missions: MissionManager | null = null;
  private missionPlan: MissionPlan | null = null;
  private missionHistory = new MissionHistory();
  private missionSync = 0;
  /** Escape routes opened by completing missions (OR'd with the world routes). */
  private missionOpenRoutes = new Set<string>();
  /**
   * V0.5.1 — the single source of truth for every escape mechanism. All gate,
   * bus and tunnel logic reads and writes these flags; nothing else may
   * invent a route state.
   */
  private escapeFlags: EscapeFlags = defaultEscapeFlags();
  /** Players currently on the bus (sessionIds), and the departure countdown. */
  private busPassengers = new Set<string>();
  private busDepartTimer = 0;
  private busDeparted = false;
  /** Generator capacity granted by missions. */
  private missionCapacity = 3;
  /** Custom objective counts (host-chosen, validated by the generator). */
  private missionCustomMajor = 4;
  private missionCustomOptional = 2;
  /** Recent mission events for the journal / results screen. */
  private missionLog: { t: number; text: string; kind: string }[] = [];
  private mapSizeOverride = 'auto';
  private worldSyncTimer = 0;

  // V0.4 — THE INTELLIGENCE OF FEAR.
  /** One controller per match: the brain, the identity and the takeover rules. */
  private ghostCtl: GhostController | null = null;
  private director = new GhostDirector(() => this.rng.next());
  private fear = new FearSystem();
  private noise = new NoiseSystem();
  private observation = new ObservationSystem();
  private investigation = new InvestigationSystem(false);
  /** Requested lobby configuration, resolved per match from the seed. */
  private ghostConfigReq: { ghost: GhostId | 'random'; personality: GhostPersonality | 'random' } = {
    ghost: 'random',
    personality: 'random',
  };
  private v04Difficulty: V04Difficulty = 'normal';
  private hallucinationSync = 0;
  private fearSync = 0;
  private journalSync = 0;
  private sensorSync = 0;
  private aiDebugTimer = 0;
  private debugAiAllowed = process.env.TLB_DEBUG_AI === '1';
  /** Doors locked by Disciplinary Lockdown, with expiry. */
  private lockdownUntil = new Map<string, number>();
  /** Ghost-wide ability windows (game time). */
  private silenceUntil = 0;
  private lightInterferenceUntil = new Map<string, number>();
  private ghostSilentUntil = 0;
  /** Where the ghost was last tick, for motion sensors. */
  private ghostTravel = 0;
  private ghostPrev = { x: 0, z: 0 };
  /** Active decoys visible to everyone, keyed by id. */
  private decoys = new Map<string, { x: number; y: number; z: number; level: LevelId; look: string; copyId: string; ttl: number; path: { x: number; y: number; z: number; level: LevelId }[]; step: number; stepT: number }>();
  private decoySeq = 1;
  /** Human-ghost ability cooldowns for the V0.4 ability set (game time). */
  private humanAbilityCooldowns = new Map<string, number>();
  /** Players who asked for the developer AI overlay (empty in production). */
  private debugSubscribers = new Set<string>();
  private startPlayerCount = 1;
  /** V0.5.2 — the main school power switchboard in the electrical room. */
  private static readonly POWER_PANEL = { x: 31.4, z: 1.5 };
  /** V0.5.2 — the authoritative Door Escape state (fuses → gate). */
  private service = freshService(0);
  private paths=routes(0,1);
  private job = servicePlan(0);
  private lastPanel = new Map<string,number>();
  private publishService(){this.state.escape.service=JSON.stringify(this.service);}
  /** The extraction branch used by the current room. Other modes keep their own flow. */
  private get extractionMode(): ExtractionMode {
    const mode = this.state.escape.mode;
    return mode === 'helicopter' || mode === 'combined' ? mode : 'door';
  }
  /** Set a lobby mode without trusting client-provided boolean combinations. */
  private setEscapeMode(mode: string): boolean {
    if (!['door', 'helicopter', 'combined', 'dawn', 'bus'].includes(mode)) return false;
    const dawn = mode === 'dawn';
    const coach = mode === 'bus';
    const changed = this.state.escape.mode !== mode || this.state.escape.dawn !== dawn || this.state.escape.coach !== coach;
    this.state.escape.mode = mode;
    this.state.escape.dawn = dawn;
    this.state.escape.coach = coach;
    return changed;
  }
  private prog: ProgressionState = defaultProgression();
  /** V0.5.3 — recent paranormal events, so the same one never plays twice in a row. */
  private recentEvents: string[] = [];
  /** How many paranormal events have fired this match (drives the quiet periods). */
  private eventCount = 0;
  /** Live tension view (stage + intensity) recomputed each tick. */
  private tension = tensionStage(defaultProgression());
  /** sessionId → flashlight beam mode (0 LOW, 1 NORMAL, 2 BOOST). */
  private beamMode = new Map<string, number>();
  private huntEscapes = 0;
  private casualties = 0;
  /** Game time until which fear decays quickly (post-hunt recovery). */
  private fearSafeUntil = 0;

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  override onCreate(options: Record<string, unknown>): void {
    this.practice = options.practice === true;
    const diffId = typeof options.difficulty === 'string' ? options.difficulty : 'normal';
    this.difficulty = DIFFICULTIES[diffId] ?? DIFFICULTIES.normal;
    this.maxClients = this.practice ? 1 : Number(options.maxPlayers ?? 6);

    const state = new GameState();
    state.practice = this.practice;
    state.difficulty = this.difficulty.id;
    state.maxPlayers = this.maxClients;
    state.mode = 'classic';
    state.investigationEnabled = false;
    state.ghostSelection = 'random';
    state.huntPreset = 'normal';
    this.huntSettings = { ...HUNT_PRESETS.normal };
    // Practice rooms are solo — they get no joinable code at all.
    const code = this.practice ? '' : typeof options.code === 'string' ? options.code : generateCode();
    state.code = code;
    if (!this.practice) registerCode(code, this.roomId);

    // V0.5.2 — ALL 44 doors are registered, not just the 19 ground-floor ones.
    for (const door of ALL_DOORS) {
      const ds = new DoorState();
      ds.open = door.initiallyOpen;
      // V0.5.2 — in Door Escape an ordinary door is never locked (design 4.2:
      // "ordinary classroom doors must be directly operable, no keys"). Only the
      // main gate has a mechanism, and the leaf stays shut until the progression
      // opens it. This also guarantees an item can never spawn behind a door
      // that cannot be opened.
      ds.locked = door.id === GATE_DOOR_ID;
      ds.cursed = false;
      ds.cursedTimer = 0;
      state.doors.set(door.id, ds);
    }
    state.ghostHuman = new GhostHumanSchema();
    // V0.3 world state starts on the ground floor until a match resolves the
    // play area; every client therefore renders the same thing in the lobby.
    this.world = new WorldV3(1);
    state.playArea = 'standard';
    state.activeLevels = 'ground';
    state.weather = new WeatherSchema();
    state.mission = new MissionSchema();
    state.mission.enabled = false;
    state.generator = new GeneratorSchema();
    state.escape = new EscapeSchema();
    state.weather.kind = 'overcast';
    state.weather.windSpeed = 2;
    state.weather.fogDensity = 0.2;
    state.generator.state = 'dead';
    state.generator.fuel = 0.6;

    this.setState(state);
    if (typeof options.escapeMode === 'string') this.setEscapeMode(options.escapeMode);
    this.setSimulationInterval((dtMs) => {
      const t0 = performance.now();
      this.tick(Math.min(dtMs, 100) / 1000);
      this.lastTickMs = this.lastTickMs * 0.9 + (performance.now() - t0) * 0.1;
    });
    this.setupMessageHandlers();
    this.setupInvestigationHandlers();
  }

  override onJoin(client: Client, options: Record<string, unknown>): void {
    const state = this.state;
    // Every client needs a StateView: transform fields are view-filtered.
    if (!client.view) client.view = new StateView();

    // Reconnection: the same sessionId rejoins — restore, never duplicate.
    const existing = state.players.get(client.sessionId);
    if (existing) {
      existing.connected = true;
      this.rejoinViewSetup(client, existing);
      // Human ghost returning: restore control, stop the AI stand-in.
      if (
        state.mode === 'hunt' &&
        state.matchState === MatchState.PLAYING &&
        client.sessionId === this.ghostSessionId &&
        this.huntSystem
      ) {
        this.restoreGhostControl(client);
      }
      this.broadcast('event', { event: 'playerReconnected', name: existing.name });
      return;
    }
    if (
      state.matchState === MatchState.PLAYING ||
      state.matchState === MatchState.COUNTDOWN ||
      state.matchState === MatchState.ROLE_REVEAL
    ) {
      throw new Error('This match has already started.');
    }
    if (state.players.size >= this.maxClients) {
      throw new Error('This room is full.');
    }

    const name = this.uniqueName(sanitizeName(options.name));
    const color = typeof options.color === 'string' ? options.color : '#B03A2E';
    const p = new PlayerSchema();
    p.name = name;
    p.color = color;
    p.isHost = state.players.size === 0;
    if (p.isHost) this.hostId = client.sessionId;
    const spawn = PLAYER_SPAWNS[state.players.size % PLAYER_SPAWNS.length];
    p.x = spawn.x;
    p.z = spawn.z;
    p.yaw = 0; // face north into the school (forward = -z at yaw 0)
    state.players.set(client.sessionId, p);
    // Lobby: everybody sees everybody (transforms included).
    for (const c of this.clients) {
      if (c.view) {
        c.view.add(p);
        c.view.add(state.ghostHuman);
      }
    }
    if (client.view) {
      for (const [, other] of state.players) client.view.add(other);
    }
    this.broadcast('event', { event: 'playerJoined', name });
  }

  /**
   * Hand the ghost back to the returning human: disable the AI stand-in,
   * keep position/energy/cooldowns, and tell the room control is restored.
   */
  private restoreGhostControl(client: Client): void {
    const state = this.state;
    const system = this.huntSystem;
    if (!system) return;
    state.ghostHuman.controlled = true;
    state.ghostHuman.form = system.form === GhostForm.HUNTING ? GhostForm.HUNTING : GhostForm.SPIRIT;
    if (system.form === GhostForm.STUNNED) state.ghostHuman.form = GhostForm.SPIRIT;
    system.form = GhostForm.SPIRIT;
    system.manifestTimer = 0;
    this.ghostInput = null;
    // Sync the schema mirrors from the preserved system state.
    state.ghostHuman.x = system.x;
    state.ghostHuman.z = system.z;
    state.ghostHuman.yaw = system.yaw;
    state.ghostHuman.visible = false;
    this.broadcast('event', { event: 'ghostControlRestored' });
    this.sendRoleMessage(client, 'ghost');
    this.sendGhostPrivate(client);
  }

  /** Restore the correct view memberships for a reconnecting client. */
  private rejoinViewSetup(client: Client, player: PlayerSchema): void {
    const state = this.state;
    const view = client.view;
    if (!view) return;
    view.add(player); // always see yourself
    const inHuntPlay = state.mode === 'hunt' && state.matchState === MatchState.PLAYING;
    if (!inHuntPlay) {
      // Lobby / classic / finished: see everyone + the ghost.
      for (const [, p] of state.players) view.add(p);
      view.add(state.ghostHuman);
      return;
    }
    if (client.sessionId === this.ghostSessionId) {
      // The ghost sees its own full state + the visible ghost entity.
      view.add(state.ghostHuman);
      view.add(player);
      // Survivor refs are re-added by the per-tick visibility sync.
    } else {
      // Survivors see all survivor teammates; the ghost entity only while
      // it is physically visible.
      for (const [id, p] of state.players) {
        if (id !== this.ghostSessionId) view.add(p);
      }
      if (this.ghostHumanVisibleToSurvivors) view.add(state.ghostHuman);
    }
  }

  private uniqueName(base: string): string {
    const taken = new Set<string>();
    for (const [, p] of this.state.players) taken.add(p.name);
    if (!taken.has(base)) return base;
    for (let i = 2; i < 10; i++) {
      const candidate = `${base.slice(0, 13)}_${i}`;
      if (!taken.has(candidate)) return candidate;
    }
    return base;
  }

  override async onLeave(client: Client, _code: number): Promise<void> {
    this.radios.delete(client.sessionId);this.radioTimes.delete(client.sessionId);
    const state = this.state;
    const player = state.players.get(client.sessionId);
    if (!player) return;

    const activeMatch =
      state.matchState === MatchState.PLAYING ||
      state.matchState === MatchState.COUNTDOWN ||
      state.matchState === MatchState.ROLE_REVEAL;
    if (activeMatch) {
      // Offer the reconnection grace period; the match continues without them.
      player.connected = false;
      if (state.matchState===MatchState.PLAYING) this.releaseInventory(client.sessionId,player);
      // Human ghost dropped mid-match → the AI takes over the SAME ghost.
      if (
        state.mode === 'hunt' &&
        state.matchState === MatchState.PLAYING &&
        client.sessionId === this.ghostSessionId &&
        this.huntSystem
      ) {
        this.beginAITakeover();
      }
      try {
        await this.allowReconnection(client, RECONNECT_GRACE_SECONDS);
        player.connected = true; // onJoin will also fire; harmless to set here
        // The SDK resumes the existing session WITHOUT a full onJoin in some
        // versions, so the ghost hand-back must be applied here too.
        if (
          state.mode === 'hunt' &&
          state.matchState === MatchState.PLAYING &&
          client.sessionId === this.ghostSessionId &&
          this.huntSystem &&
          !state.ghostHuman.controlled
        ) {
          this.restoreGhostControl(client);
        }
        return;
      } catch {
        // Grace period expired — final leave.
      }
    }
    this.handleFinalLeave(client.sessionId);
  }

  override onDispose(): void {
    unregisterRoom(this.roomId);
  }

  /**
   * The server AI pilots the existing ghost — never a second ghost. In V0.4 the
   * takeover keeps the ghost's TYPE, PERSONALITY, position, energy, cooldowns and
   * (if one was running) the current hunt.
   */
  private beginAITakeover(): void {
    const state = this.state;
    if (!this.huntSystem || !this.ghostCtl || this.ghostCtl.aiActive) return;
    state.ghostHuman.controlled = false;
    this.ghostCtl.takeOver({
      x: this.huntSystem.x,
      z: this.huntSystem.z,
      y: state.ghostHuman.y,
      level: (state.ghostHuman.level as LevelId) || 'ground',
      yaw: this.huntSystem.yaw,
      huntActive: this.huntSystem.huntTimer > 0,
      targetId: state.ghost.targetId,
    });
    state.ghostHuman.visible = true;
    // Announce only once the state patch carrying `controlled = false` has been
    // flushed, so no client can act on "the AI has the ghost" while its replica
    // still says a human does.
    const takeoverName = state.players.get(this.ghostSessionId)?.name ?? GHOST_TYPES[this.ghostCtl.ghost].name;
    const takeoverGhost = this.ghostCtl.ghost;
    this.clock.setTimeout(() => {
      this.broadcast('event', { event: 'aiTakeover', name: takeoverName, ghost: takeoverGhost });
    }, 80);
  }

  // Release to the carrier's walkable position, never ahead through a wall.
  private releaseItem(id: string, owner: string, p: PlayerSchema): void {
    const item = this.state.items.get(id);
    if (!item || item.holderId !== owner) return;
    item.holderId = '';
    item.level = p.level;
    item.x = p.x;
    item.z = p.z;
    item.y = p.y;
    if (item.type === ItemType.FUSE) this.prog = dropFuse(this.prog).state;
    if (item.type === ItemType.CROWBAR && !this.prog.chainRemoved)
      this.prog = { ...this.prog, crowbarFound: false };
  }

  private releaseInventory(owner:string,p:PlayerSchema):void {
    if (!p.inventory.length) return;
    for (const id of p.inventory) this.releaseItem(id,owner,p);
    p.inventory.clear();
    this.syncProgression();
  }

  private handleFinalLeave(sessionId: string): void {
    const state = this.state;
    const player = state.players.get(sessionId);
    if (!player) return;

    this.releaseInventory(sessionId,player);
    player.hidingSpotId = '';
    player.connected = false;
    this.playerInputs.delete(sessionId);
    this.holds.delete(sessionId);
    this.sprintNoiseTimer.delete(sessionId);
    this.trapSlow.delete(sessionId);
    this.hitImmunity.delete(sessionId);

    if (state.matchState === MatchState.PLAYING && player.state === PS.DOWNED) {
      player.state = PS.ELIMINATED;
    }

    // The human ghost leaving for good: the AI keeps haunting to the end.
    if (sessionId === this.ghostSessionId && state.mode === 'hunt' && state.matchState === MatchState.PLAYING && this.huntSystem) {
      this.beginAITakeover();
    }

    // Host migration (any connected player, whatever their role).
    if (this.hostId === sessionId) {
      this.hostId = '';
      for (const [id, p] of state.players) {
        if (p.connected && id !== sessionId) {
          p.isHost = true;
          this.hostId = id;
          this.broadcast('event', { event: 'hostChanged', name: p.name });
          break;
        }
      }
    }

    this.broadcast('event', { event: 'playerLeft', name: player.name });

    // In the lobby, remove the player entirely.
    if (state.matchState === MatchState.WAITING) {
      state.players.delete(sessionId);
    }

    // Nobody left at all → dispose.
    let anyConnected = false;
    for (const p of state.players.values()) {
      if (p.connected) {
        anyConnected = true;
        break;
      }
    }
    if (!anyConnected) {
      this.disconnect();
      return;
    }
    // A final departure releases the departed survivor's focus to the remaining
    // squad. During the reconnection grace period this is deliberately not run.
    if (state.matchState === MatchState.PLAYING && state.mode !== 'hunt') this.assignSquadRoles();
    this.checkEndConditions();
  }

  // -------------------------------------------------------------------------
  // Messages
  // -------------------------------------------------------------------------

  private setupMessageHandlers(): void {
    this.onMessage('radio',(client,m)=>{
      const id=client.sessionId,p=this.state.players.get(id),now=Date.now();
      const lobby=this.state.matchState===MatchState.WAITING;
      if(!p||this.practice||(!lobby&&this.state.matchState!==MatchState.PLAYING))return;
      if(typeof m?.join==='boolean'){
        if(m.join)this.radios.add(id);else this.radios.delete(id);
        return;
      }
      if(typeof m?.report==='string'){
        const reported=this.state.players.get(m.report);
        if(!reported||now-(this.reports.get(id)??0)<15000)return;
        this.reports.set(id,now);
        this.clients.find(c=>c.sessionId===this.hostId)?.send('radio',{report:p.name+' reported '+reported.name+' · voice'});
        return;
      }
      if(!this.radios.has(id)||(p.state!==PS.ALIVE&&p.state!==PS.INJURED)||typeof m?.frame!=='string'||m.frame.length!==1708||!/^[/+a-zA-Z0-9]{1707}=$/.test(m.frame))return;
      if(now-(this.radioTimes.get(id)??0)<15)return;
      this.radioTimes.set(id,now);
      for(const other of this.clients){
        if(other===client||!this.radios.has(other.sessionId))continue;
        const q=this.state.players.get(other.sessionId);
        if(!q||(!lobby&&m.team!==true&&q.level!==p.level)||(q.state!==PS.ALIVE&&q.state!==PS.INJURED))continue;
        const d=lobby||m.team===true?0:Math.hypot(q.x-p.x,q.z-p.z);
        if(d<14)other.send('radio',{frame:m.frame,from:id,volume:1-d/14});
      }
    });
    this.onMessage('ward',(client,m)=>{
      if(!this.coach?.j.driver)this.ward?.act(client.sessionId,m);
    });
    this.onMessage('journey',(client,m)=>{
      if(this.state.matchState===MatchState.PLAYING){
        const message=this.coach?.action(client.sessionId,m);
        if(message)client.send('event',{event:'error',message});
      }
    });
    this.onMessage('kit',(client,m)=>{
      const p=this.state.players.get(client.sessionId);
      if(p && Number.isInteger(m?.id)&&m.id>=0&&m.id<=4)p.kit=m.id;
    });
    this.onMessage('extract',(client,m)=>{
      const state=this.state,s=this.service,id=client.sessionId,p=state.players.get(id);
      if(!p?.connected||p.role==='ghost'||(p.state!==PS.ALIVE&&p.state!==PS.INJURED)||p.hidingSpotId||
         state.mode==='hunt'||state.escape.coach||state.escape.dawn||!state.powerOn||
         state.matchState!==MatchState.PLAYING||m?.seed!==s.seed)return;
      const path:Path=m.path;
      if((path!=='air'&&path!=='gate')||m.index!==s[path])return;
      // A mode owns exactly one extraction branch. Reject cross-mode messages
      // here rather than relying on the client to hide the other route.
      const mode=this.extractionMode;
      if((mode==='door'&&path!=='gate')||(mode==='helicopter'&&path!=='air'))return;
      const q=this.paths[path][s[path]];
      if(!q){
        if(path==='air'&&s.eta>0&&state.matchTime>=s.eta&&p.level==='roof'&&Math.hypot(p.x-pad.x,p.z-pad.z)<=3){
          // Leave equipment outside the boarding prompt for survivors using the gate.
          const carried=Array.from(p.inventory);
          this.releaseInventory(id,p);
          carried.forEach((itemId,i)=>{
            const item=state.items.get(itemId);
            if(item&&item.active&&!item.holderId){
              item.x=pad.x-1.8+i*1.2;
              item.z=pad.z+4.8;
            }
          });
          this.escapePlayer(p,'helicopter');this.checkEndConditions();
        }
        return;
      }
      if(p.level!==q.level||Math.hypot(p.x-q.x,p.z-q.z)>2.7||!this.hasLOS(p.x,p.z,q.x,q.z,p.level))
        return this.sendError(id,'Move closer to the station');
      if(m.code!==q.code)return this.sendError(id,'Retry the sequence');
      s[path]++;p.objectivesDone++;
      if(path==='air'&&s.air===this.paths.air.length)s.eta=state.matchTime+pickupDelayFor(mode);
      this.aiInvestigate(q.x,q.z,q.level,.86);
      this.publishService();
      this.broadcast('event',{event:'objective',message:s.eta&&path==='air'?'Rescue inbound':q.label+' ✓'});
    });
    this.onMessage('service',(client,m)=>{
      if(this.state.escape.dawn||this.state.escape.coach)return;
      const p=this.state.players.get(client.sessionId), s=this.service;
      if(!p||!p.connected||(p.state!==PS.ALIVE&&p.state!==PS.INJURED)||p.hidingSpotId||p.level!=='ground'||this.state.matchState!==MatchState.PLAYING||s.seed!==m?.seed)return;
      const t=this.state.matchTime;
      if(t-(this.lastPanel.get(client.sessionId)??-1)<.25)return;
      this.lastPanel.set(client.sessionId,t);
      const near=(q:{x:number;z:number},range:number)=>Math.hypot(p.x-q.x,p.z-q.z)<=range;
      if(Number.isInteger(m.part)&&m.part>=0&&m.part<3){
        // The lock spindle belongs only to Door Escape's gate branch.
        if(this.extractionMode==='helicopter'&&m.part===2)return;
        const q=this.job.parts[m.part],bit=1<<m.part;
        if((s.found&bit)||!near(q,2.5)||!this.hasLOS(p.x,p.z,q.x,q.z,p.level))return;
        s.found|=bit;
        this.broadcast('event',{event:'objective',message:q.name+' collected'});
      }else{
        const k=m.stage as Stage;
        if(this.extractionMode==='helicopter'&&(k==='latch'||k==='jam'))return;
        if(!panels.includes(k)||s[k]||!near(station[k],PLAYER.INTERACT_RANGE+(k==='wire'?.8:k==='breaker'?1.2:1.6)))return;
        if(k==='wire'&&((s.found&3)!==3||this.prog.fusesInstalled!==3))return;
        if(k==='breaker'&&!generatorRunning(this.prog))return;
        if(k==='latch'&&(s.gate<this.paths.gate.length||!(s.found&4)||!this.prog.chainRemoved||!this.state.powerOn))return;
        if(k==='jam'&&!s.stalled)return;
        if(!correct(k,s.seed,m.answer)){
          s.errors++;this.publishService();
          this.aiInvestigate(p.x,p.z,'ground',1);
          this.sendError(client.sessionId,'Fault · try again');
          return;
        }
        s[k]=true;
        if(k==='jam')s.stalled=false;
        this.aiInvestigate(station[k].x,station[k].z,'ground',.72);
      }
      p.objectivesDone++;
      this.publishService();
    });
    this.onMessage('input', (client, msg: InputMsg) => {
      if (!msg || typeof msg.mx !== 'number') return;
      this.playerInputs.set(client.sessionId, {
        mx: clamp(msg.mx, -1, 1),
        mz: clamp(msg.mz, -1, 1),
        yaw: Number(msg.yaw) || 0,
        pitch: clamp(Number(msg.pitch) || 0, -1.4, 1.4),
        sprint: msg.sprint === true,
        crouch: msg.crouch === true,
        flashlight: msg.flashlight === true,
        // V0.5.2 — the beam mode used to be dropped here, so the server always
        // drained at NORMAL no matter what the player selected.
        flashMode: coerceMode(msg.flashMode),
      });
    });

    this.onMessage('ghostInput', (client, msg: GhostInputMsg) => {
      if (client.sessionId !== this.ghostSessionId || !this.huntSystem) return;
      if (!msg || typeof msg.mx !== 'number') return;
      if (!this.state.ghostHuman.controlled) return; // AI is at the wheel
      this.ghostInput = {
        mx: clamp(msg.mx, -1, 1),
        mz: clamp(msg.mz, -1, 1),
        yaw: Number(msg.yaw) || 0,
        pitch: clamp(Number(msg.pitch) || 0, -1.4, 1.4),
        sprint: msg.sprint === true,
      };
    });

    this.onMessage('ghostAbility', (client, msg: { ability: string; x?: number; z?: number; targetId?: string }) => {
      if (client.sessionId !== this.ghostSessionId || !this.huntSystem) return;
      if (this.state.matchState !== MatchState.PLAYING) return;
      if (!this.state.ghostHuman.controlled) return;
      // V0.4 — the human ghost may use its own type's abilities. These are
      // validated here (energy, cooldown, legality) and applied through exactly
      // the same code path the AI uses, so both pilots play by one rulebook.
      if (this.handleV04GhostAbility(client, msg.ability, msg)) return;
      const known: GhostAbilityId[] = ['manifest', 'teleport', 'blackout', 'curse', 'footsteps', 'trap', 'imitate', 'hunt'];
      if (!msg || !known.includes(msg.ability as GhostAbilityId)) return;
      const world = this.huntWorld();
      const { events, denied } = this.huntSystem.activate(
        msg.ability as GhostAbilityId,
        { x: Number(msg.x), z: Number(msg.z), targetId: String(msg.targetId ?? '') },
        world,
      );
      if (denied) {
        client.send('ghostDenied', { ability: msg.ability, reason: denied });
        return;
      }
      this.applyGhostEvents(events);
    });

    this.onMessage('ghostAttack', (client, msg: { yaw: number }) => {
      if (client.sessionId !== this.ghostSessionId || !this.huntSystem) return;
      if (this.state.matchState !== MatchState.PLAYING) return;
      if (!this.state.ghostHuman.controlled) return;
      const { events, denied } = this.huntSystem.requestAttack(clamp(Number(msg?.yaw) || 0, -1000, 1000), this.huntWorld());
      if (denied) {
        client.send('ghostDenied', { ability: 'attack', reason: denied });
        return;
      }
      this.applyGhostEvents(events);
    });

    this.onMessage('interact', (client, msg: { action: string; targetId?: string }) => {
      if (!msg || typeof msg.action !== 'string') return;
      this.handleInteract(client.sessionId, msg.action, msg.targetId ?? '');
    });

    this.onMessage('hold', (client, msg: { action: string; targetId: string; holding: boolean }) => {
      if (!msg || typeof msg.action !== 'string' || typeof msg.targetId !== 'string' || msg.targetId.length>180 || this.state.matchState!==MatchState.PLAYING) return;
      if(this.state.escape.coach && msg.action!=='revive')return;
      if(this.state.escape.dawn && ['fuse','repair','start','powerSwitch','chain','gate','restorePower'].includes(msg.action))return;
      if(this.extractionMode==='helicopter'&&['chain','gate'].includes(msg.action))return;
      if (msg.holding) {
        this.holds.set(client.sessionId, { action: msg.action, targetId: msg.targetId ?? '', progress: 0 });
      } else {
        const hold = this.holds.get(client.sessionId);
        if (hold && hold.action === msg.action) {
          if(hold.action==='revive'){const target=this.state.players.get(hold.targetId);if(target)target.reviveProgress=0;}
          this.holds.delete(client.sessionId);
        }
      }
    });

    // ---- V0.5 mission messages (all server-validated) ----
    this.onMessage('missionHold', (client, msg: { uid?: string; stepId?: string; holding?: boolean }) => {
      const uid = typeof msg?.uid === 'string' ? msg.uid : '';
      const stepId = typeof msg?.stepId === 'string' ? msg.stepId : '';
      if (!uid || !stepId) return;
      const ok = this.missions?.hold(client.sessionId, uid, stepId, msg?.holding === true) ?? false;
      if (!ok) client.send('missionDenied', { uid, stepId, reason: 'notAtPoint' });
    });

    this.onMessage('missionOpen', (client, msg: { uid?: string; stepId?: string; puzzleId?: string }) => {
      if (!this.missions) return;
      const puzzleId = typeof msg?.puzzleId === 'string' && msg.puzzleId
        ? msg.puzzleId
        : this.missions.puzzleForStep(msg?.uid ?? '', msg?.stepId ?? '');
      if (!puzzleId) {
        client.send('missionDenied', { uid: msg?.uid ?? '', stepId: msg?.stepId ?? '', reason: 'noPuzzle' });
        return;
      }
      const survivors = [...this.state.players.values()].filter((p) => p.state === PS.ALIVE || p.state === PS.INJURED).length;
      const view = this.missions.openPuzzle(client.sessionId, puzzleId, survivors);
      if (!view) {
        client.send('missionDenied', { uid: msg?.uid ?? '', stepId: msg?.stepId ?? '', reason: 'notAtPanel' });
        return;
      }
      client.send('puzzleView', view);
    });

    this.onMessage('puzzleAction', (client, msg: { puzzleId?: string; action?: PuzzleAction }) => {
      if (!this.missions || !msg || typeof msg.puzzleId !== 'string' || !msg.action) return;
      const survivors = [...this.state.players.values()].filter((p) => p.state === PS.ALIVE || p.state === PS.INJURED).length;
      const result = this.missions.actOnPuzzle(client.sessionId, msg.puzzleId, msg.action, survivors);
      if (result.view) client.send('puzzleView', result.view);
      client.send('puzzleResult', { puzzleId: msg.puzzleId, ok: result.ok, message: result.message, solved: result.solved });
    });

    this.onMessage('missionDetail', (client, msg: { uid?: string }) => {
      const uid = typeof msg?.uid === 'string' ? msg.uid : '';
      if (uid) this.sendMissionDetail(client, uid);
    });

    // A client that (re)joined mid-match asks for the plan instead of waiting for
    // the next publish tick — this is what fills the journal after a reconnect.
    this.onMessage('missionSync', (client) => {
      if (!this.missions) return;
      client.send('missions', this.missions.snapshot());
      client.send('missionPoints', { points: this.missions.points(client.sessionId) });
    });

    this.onMessage('missionPoints', (client) => {
      if (!this.missions) return;
      client.send('missionPoints', { points: this.missions.points(client.sessionId) });
    });

    this.onMessage('crateGrab', (client, msg: { crateId?: string }) => {
      const ok = this.missions?.grabCrate(client.sessionId, msg?.crateId ?? '') ?? false;
      client.send('crateResult', { ok, crateId: msg?.crateId ?? '' });
    });

    this.onMessage('crateDrop', (client, msg: { crateId?: string }) => {
      const ok = this.missions?.dropCrate(client.sessionId, msg?.crateId ?? '') ?? false;
      client.send('crateResult', { ok, crateId: msg?.crateId ?? '' });
    });

    this.onMessage('ready', (client, msg: { ready: boolean }) => {
      const p = this.state.players.get(client.sessionId);
      if (p) p.ready = msg?.ready === true;
    });

    this.onMessage('settings', (client, msg: Record<string, unknown>) => {
      if (client.sessionId !== this.hostId) return;
      if (this.state.matchState !== MatchState.WAITING) return;
      // Escape modes are host-only and mutually exclusive. Accept the new
      // explicit value, while retaining the old dawn/coach messages for existing
      // clients and rematches.
      if (this.state.mode==='classic') {
        let requested = '';
        if (typeof msg?.escapeMode==='string') requested = msg.escapeMode;
        else if (typeof msg?.dawn==='boolean' || typeof msg?.coach==='boolean') {
          const coach = msg.coach===true;
          requested = coach ? 'bus' : msg.dawn===true ? 'dawn' : 'door';
        }
        if (requested && this.setEscapeMode(requested)) {
          for(const p of this.state.players.values())p.ready=false;
        }
      }
      const reqSize = (msg as { mapSize?: string })?.mapSize;
      if (typeof reqSize === 'string' && ['auto', 'compact', 'standard', 'full', 'custom'].includes(reqSize)) {
        this.mapSizeOverride = reqSize;
        // Publish the prospective area so the lobby can show what will load.
        const preview = new WorldV3(this.state.seed || 1).resolve(this.state.players.size, reqSize);
        this.state.playArea = preview.mode;
        this.state.activeLevels = preview.levels.join(',');
      }

      // ---- V0.4 configuration (host only, every value clamped) ----
      const cfg = msg as Record<string, unknown>;
      const pickGhost = typeof cfg.ghostType === 'string' ? cfg.ghostType : '';
      if (pickGhost) {
        this.state.ghostType = isGhostId(pickGhost) || pickGhost === 'random' ? pickGhost : 'random';
        this.ghostConfigReq.ghost = this.state.ghostType as GhostId | 'random';
        this.state.ghost.ghostType = this.state.ghostType;
      }
      const pickPers = typeof cfg.personality === 'string' ? cfg.personality : '';
      if (pickPers) {
        const valid = ['patient', 'aggressive', 'curious', 'deceptive', 'territorial', 'unpredictable'];
        this.ghostConfigReq.personality = (valid.includes(pickPers) ? pickPers : 'random') as GhostPersonality | 'random';
        this.state.ghostPersonality = this.ghostConfigReq.personality === 'random' ? 'patient' : this.ghostConfigReq.personality;
      }
      if (typeof cfg.adaptive === 'boolean') this.state.adaptiveAI = cfg.adaptive;
      if (typeof cfg.hiddenIdentity === 'boolean') this.state.hiddenGhostIdentity = cfg.hiddenIdentity;

      if (typeof cfg.horrorIntensity === 'number') this.state.horrorIntensity = clampNum(cfg.horrorIntensity, 0.4, 1.6);
      if (typeof cfg.eventFrequency === 'number') this.state.eventFrequency = clampNum(cfg.eventFrequency, 0.4, 2);
      if (typeof cfg.v04Difficulty === 'string' && isV04Difficulty(cfg.v04Difficulty)) {
        this.v04Difficulty = cfg.v04Difficulty;
        this.state.v04Difficulty = cfg.v04Difficulty;
        this.difficulty = DIFFICULTIES[cfg.v04Difficulty === 'casual' ? 'story' : cfg.v04Difficulty === 'nightmare' ? 'nightmare' : 'normal'] ?? DIFFICULTIES.normal;
      }
      this.broadcast('lobbyConfig', {
        ghostType: this.state.ghostType,
        personality: this.state.ghostPersonality,
        adaptive: this.state.adaptiveAI,
        investigation: this.state.investigationEnabled,
        hiddenIdentity: this.state.hiddenGhostIdentity,
        horrorIntensity: this.state.horrorIntensity,
        eventFrequency: this.state.eventFrequency,
        difficulty: this.v04Difficulty,
      });

      this.applyHostSettings(msg ?? {});
    });

    this.onMessage('volunteer', (client, msg: { volunteer: boolean }) => {
      if (this.state.matchState !== MatchState.WAITING) return;
      const p = this.state.players.get(client.sessionId);
      if (p) p.volunteerGhost = msg?.volunteer === true;
    });

    this.onMessage('ghostSelect', (client, msg: { targetId: string }) => {
      if (client.sessionId !== this.hostId) return;
      if (this.state.matchState !== MatchState.WAITING) return;
      const target = String(msg?.targetId ?? '');
      if (target === '' || this.state.players.has(target)) {
        this.state.hostGhostId = target;
      }
    });

    this.onMessage('start', (client) => {
      if (client.sessionId !== this.hostId) return;
      this.tryStartMatch();
    });

    this.onMessage('kick', (client, msg: { targetId: string }) => {
      if (client.sessionId !== this.hostId) return;
      const target = this.clients.find((c) => c.sessionId === msg.targetId);
      if (target) target.send('kicked', {});
    });

    this.onMessage('chat', (client, msg: { text: string }) => {
      const now = Date.now();
      const last = this.chatCooldown.get(client.sessionId) ?? 0;
      if (now - last < 350) return;
      const text = String(msg?.text ?? '').slice(0, 120).trim();
      if (!text) return;
      this.chatCooldown.set(client.sessionId, now);
      const p = this.state.players.get(client.sessionId);
      // Chat is ALWAYS attributed to the real account name — an imitating
      // ghost cannot impersonate another player's messages.
      this.broadcast('chat', { from: p?.name ?? '???', text });
    });

    this.onMessage('quick', (client, msg: { index: number }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.connected || !Number.isInteger(msg?.index) || msg.index<0 || msg.index>11 || this.state.matchState!==MatchState.PLAYING || p.state===PS.ELIMINATED || p.state===PS.ESCAPED) return;
      const now=Date.now();if(now-(this.quickAt.get(client.sessionId)??0)<1600)return;this.quickAt.set(client.sessionId,now);
      this.broadcast('quick', {
        from: p.name,
        fromId: client.sessionId,
        index: msg.index,
        level:p.level,y:p.y,
        x: p.x,
        z: p.z,
      });
    });

    this.onMessage('rematch', (client, msg: { vote: boolean; rotate?: boolean }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      p.voteRematch = msg?.vote === true;
      if (msg?.rotate === true) this.forceRotate = true;
      this.checkRematch();
    });

    this.onMessage('toLobby', (client) => {
      // Host-only. From the results screen this is the normal "return to
      // lobby" path; during a live match it aborts the round back to the
      // lobby (useful when someone has to leave mid-match).
      if (client.sessionId !== this.hostId) return;
      if (this.state.matchState === MatchState.WAITING) return;
      this.resetToLobby();
    });

    // ---- V0.3 world interactions ----
    this.onMessage('search', (client, msg: { targetId: string; holding: boolean }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.matchState !== MatchState.PLAYING) return;
      if (!msg.holding) {
        this.holds.delete(client.sessionId);
        const s = this.state.searchables.get(msg.targetId);
        if (s) s.progress = 0;
        return;
      }
      const s = this.state.searchables.get(msg.targetId);
      if (!s || s.opened) return;
      const spot = this.world.searchables.find((w) => w.id === msg.targetId);
      if (!spot) return;
      if (Math.hypot(s.x - p.x, s.z - p.z) > PLAYER.INTERACT_RANGE + 1.4) return;
      if (Math.abs((s.y ?? 0) - p.y) > 1.8) return;
      this.holds.set(client.sessionId, {
        action: 'search',
        targetId: msg.targetId,
        progress: 0,
      });
    });

    this.onMessage('cctv', (client, msg: { cameraId: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (!this.state.cctvPower) return;
      const inRoom = p.level === 'first' && p.x > 15 && p.x < 32 && p.z > -12 && p.z < -3;
      if (!inRoom) return;
      if (!CCTV_CAMERAS.some((c) => c.id === msg.cameraId)) return;
      this.state.activeCctv = msg.cameraId;
      this.broadcast('event', { event: 'cctvSwitch', cameraId: msg.cameraId, by: p.name });
    });

    // V0.5.3 — drawers are physical: pull, push, or take what is inside.
    this.onMessage('drawer', (client, msg: { id?: string; action?: string }) => {
      this.handleDrawer(client, msg);
    });

    this.onMessage('ping', (client, msg: { t: number }) => {
      client.send('pong', { t: Number(msg?.t) || 0, simMs: this.lastTickMs });
    });
  }

  /** Host lobby settings — every value validated and clamped server-side. */
  private applyHostSettings(msg: Record<string, unknown>): void {
    const state = this.state;
    state.mode = 'classic';
    // Classic difficulty.
    if (typeof msg.difficulty === 'string' && DIFFICULTIES[msg.difficulty]) {
      this.difficulty = DIFFICULTIES[msg.difficulty];
      state.difficulty = this.difficulty.id;
    }
    // Max players.
    if (msg.maxPlayers && !this.practice) {
      const n = Math.max(2, Math.min(6, Math.floor(Number(msg.maxPlayers))));
      this.maxClients = n;
      state.maxPlayers = n;
    }
    // Mirror public lobby fields.
    state.ghostSelection = this.huntSettings.ghostSelection;
    state.matchDuration = state.escape.dawn ? DAWN_SECONDS : 0;
    state.revivalEnabled = this.huntSettings.revivalEnabled;
  }

  // -------------------------------------------------------------------------
  // Match flow
  // -------------------------------------------------------------------------

  private tryStartMatch(): void {
    const state = this.state;
    if (state.matchState !== MatchState.WAITING) return;
    const players = [...state.players.values()].filter((p) => p.connected);
    const minPlayers = this.practice ? 1 : 2;
    if (players.length < minPlayers) {
      this.broadcast('event', { event: 'error', message: `Need at least ${minPlayers} player(s) to start.` });
      return;
    }
    if (!players.every((p) => p.ready)) {
      this.broadcast('event', { event: 'error', message: 'All players must ready up before the match starts.' });
      return;
    }
    if (state.mode === 'hunt' && players.length < 2) {
      this.broadcast('event', { event: 'error', message: 'HUNT YOUR FRIENDS needs at least 2 players (1 ghost, 1 survivor).' });
      return;
    }
    state.matchState = MatchState.COUNTDOWN;
    state.countdown = 3;
    this.lock();
  }

  /**
   * V0.3 — resolve the playable area for the players actually in the match and
   * publish the one level list every client will use. Called from both the
   * classic and hunt match starts so the world is identical in both modes.
   */
  private applyPlayArea(seed: number): void {
    const state = this.state;
    this.world = new WorldV3(seed);
    const school=state.mode!=='hunt'&&!state.escape.dawn&&!state.escape.coach;
    const area = this.world.resolve(state.players.size, school?'full':this.mapSizeOverride,school);
    state.playArea = area.mode;
    state.activeLevels = area.levels.join(',');
    state.ceilingHeight = 3.5;
    this.syncWorldState();
    this.broadcast('playArea', {
      mode: area.mode,
      label: area.label,
      levels: area.levels,
      rooms: area.rooms,
      seed,
    });
  }

  /** Push the V0.3 world state into the schema (searchables, weather, routes). */
  private syncWorldState(): void {
    const state = this.state;
    state.searchables.clear();
    for (const s of this.world.searchables) {
      const e = new SearchableState();
      e.room = s.room;
      e.level = s.level;
      e.kind = s.kind;
      e.x = s.x;
      e.y = s.y;
      e.z = s.z;
      e.loot = s.loot;
      e.opened = false;
      e.progress = 0;
      state.searchables.set(s.id, e);
    }
    const w = this.world.weather;
    state.weather.kind = w.kind;
    state.weather.windSpeed = w.windSpeed;
    state.weather.rainIntensity = w.rainIntensity;
    state.weather.fogDensity = w.fogDensity;
    state.weather.lightningTimer = w.lightningTimer;
    const g = this.world.generator;
    state.generator.state = g.phase;
    state.generator.fuel = g.fuel;
    state.generator.rpm = g.rpm;
    state.generator.repairs = g.repairs;
    state.generator.overload = g.overload;
    state.secretPassages.clear();
    for (const id of this.world.secretPassages) state.secretPassages.push(id);
    this.syncEscapeRoutes();
  }

  // -------------------------------------------------------------------------
  // V0.5.2 — Door Escape progression (single mode, single exit)
  // -------------------------------------------------------------------------

  /** Does this survivor carry the crowbar? */
  private hasCrowbar(p: PlayerSchema): boolean {
    return p.inventory.some((id) => this.state.items.get(id)?.type === ItemType.CROWBAR);
  }

  /**
   * Publish the progression. This is the ONLY writer of the fuse / power / gate
   * fields on the schema: the client can never disagree with the server about
   * how far the escape has got.
   */
  private syncProgression(): void {
    const st = this.state;
    st.fusesRequired = FUSES_REQUIRED;
    st.fusesInserted = this.prog.fusesInstalled;
    st.generatorProgress = this.prog.repairProgress;
    if(!st.escape.dawn)st.powerOn = this.prog.mainPowerRestored;
    st.escape.fusesInstalled = this.prog.fusesInstalled;
    st.escape.repairProgress = this.prog.repairProgress;
    st.escape.repairers = this.prog.repairers;
    st.escape.chainRemoved = this.prog.chainRemoved;
    st.escape.crowbarFound = this.prog.crowbarFound;
    st.escape.gateProgress = this.prog.gateProgress;
    st.escape.generatorPhase = this.prog.generatorPhase;
    st.gateOpen = this.prog.gateOpen;
    st.generator.state =
      this.prog.generatorPhase === 'RUNNING'
        ? 'running'
        : this.prog.generatorPhase === 'STARTING'
          ? 'priming'
          : this.prog.generatorPhase === 'REPAIRED'
            ? 'idle'
            : 'dead';
    st.generator.rpm = this.prog.generatorPhase === 'RUNNING' ? 1 : this.prog.startProgress;
    // The leaves are solid until there is real clearance to walk through.
    const gate = st.doors.get(GATE_DOOR_ID);
    if (gate) {
      const through = gateTraversable(this.prog);
      gate.open = through;
      gate.locked = !through;
    }
    this.syncEscapeRoutes();
  }

  /** Broadcast whatever the progression just announced. */
  // Objectives are sound sources. Only a physical ghost encounter can attack.
  private warnStrike(e:string){
    const point=e==='power-restored'?TheLastBellRoom.POWER_PANEL:
      ['chain-removed','gate-opening'].includes(e)?GATE_POS:
      ['fuse-installed','generator-repaired','generator-started'].includes(e)?GENERATOR_POS:null;
    if(!point||this.state.mode==='hunt')return;
    const {x,z}=point;
    this.broadcast('event',{event:'reckoning',x,z});
    if(this.ghostCtl?.aiActive)this.ghostCtl.brain.hearObjective(x,z);
  }
  private announceProgression(events: readonly string[]): void {
    for (const e of events) {
      this.warnStrike(e);
      switch (e) {
        case 'fuse-installed':
          this.broadcast('event', {
            event: 'objective',
            message: `Fuse installed (${this.prog.fusesInstalled}/${FUSES_REQUIRED}).`,
          });
          break;
        case 'generator-repaired':
          this.broadcast('event', { event: 'objective', message: 'Repair complete — start the generator.' });
          break;
        case 'generator-started':
          this.broadcast('event', { event: 'objective', message: 'The generator runs. Turn on the main power.' });
          this.broadcast('event', { event: 'generatorRunning' });
          break;
        case 'power-restored':
          this.broadcast('event', { event: 'objective', message: 'The school has power.' });
          const lab=this.state.doors.get('f_computer_door');
          if(lab)lab.locked=false;
          this.broadcast('event', { event: 'powerRestored' });
          break;
        case 'chain-removed':
          this.broadcast('event', { event: 'objective', message: this.prog.mainPowerRestored ? 'Chain off. Start the gate.' : 'Chain off. Restore power.' });
          this.broadcast('event', { event: 'chainRemoved' });
          break;
        case 'gate-opening':
          this.broadcast('event', { event: 'objective', message: 'Gate motor starting.' });
          this.broadcast('event', { event: 'gateOpening' });
          break;
        case 'gate-open':
          this.broadcast('event', { event: 'objective', message: 'RUN!' });
          this.broadcast('event', { event: 'gateOpen' });
          break;
        default:
          break;
      }
    }
    this.syncProgression();
  }

  /** Drive the repair and the gate swing. Called once per simulation tick. */
  private updateProgression(dt: number): void {
    const state = this.state;
    if (state.matchState !== MatchState.PLAYING) return;
    // --- cooperative generator repair -------------------------------------
    const repairers = [...this.holds.entries()].filter(([sid, h]) => {
      if (h.action !== 'repair') return false;
      const p = state.players.get(sid);
      if(!p || p.level!=='ground' || Math.hypot(p.x-GENERATOR_POS.x,p.z-GENERATOR_POS.z)>PLAYER.INTERACT_RANGE+.8) return false;
      return !!p && p.connected && (p.state === PS.ALIVE || p.state === PS.INJURED);
    }).length;
    if (this.service.wire && repairers > 0 && canRepair(this.prog)) {
      const r = tickRepair(this.prog, dt, repairers);
      if (r.ok) {
        this.prog = r.state;
        this.announceProgression(r.events);
        if (r.events.length > 0) {
          // The repair is finished: nobody is holding anything any more.
          for (const [sid, h] of [...this.holds.entries()]) if (h.action === 'repair') this.holds.delete(sid);
        }
      }
    }
    // --- the gate swing ---------------------------------------------------
    if(this.extractionMode!=='helicopter'&&this.prog.gateOpening && !this.service.jam && this.job.jams && this.prog.gateProgress>=.33 && !this.service.stalled){
      this.service.stalled=true;
      this.publishService();
      this.broadcast('event',{event:'objective',message:'Motor jam · reset at gate'});
    }
    if (this.extractionMode!=='helicopter' && this.prog.gateOpening && !this.service.stalled) {
      const g = tickGate(this.prog, dt);
      if (g.ok) {
        this.prog = g.state;
        this.announceProgression(g.events);
      }
    }
    // --- extraction ---------------------------------------------------------
    // Checked for EVERY standing survivor, every tick. (It used to run only while
    // a player was sending movement input, so a survivor who simply walked out and
    // stopped on the road was never counted as escaped.)
    for (const [, p] of state.players) {
      if (p.role === 'ghost' || !p.connected) continue;
      if (p.state !== PS.ALIVE && p.state !== PS.INJURED) continue;
      if (this.tryEscape(p)) break;
    }
  }

  /**
   * V0.5.1 — publish the canonical route state. The flags are kept in sync with
   * the schema first (power + the two gate booleans), then every route is
   * re-derived. Nothing else in the room may write `escapeRoutes`.
   */
  private syncEscapeRoutes(): void {
    this.syncDoorSections();
    const state = this.state;
    const flags = this.escapeFlags;
    flags.powerOn = state.powerOn;
    // V0.5.2 — the gate booleans are owned by syncProgression(); the legacy flag
    // struct is fed FROM the progression so the two can never disagree.
    flags.gateMechanismOpen = this.prog.gateOpen;
    flags.gateKeyTurned = this.prog.chainRemoved;
    this.escapeFlags.busDepartProgress = this.busDeparted
      ? 1
      : this.busDepartTimer > 0
        ? Math.max(0, Math.min(0.99, 1 - this.busDepartTimer / BUS_DEPART_SECONDS))
        : 0;

    const levels = this.world.playArea?.levels ?? ['ground'];
    const sections = this.world.playArea?.sections ?? [];
    const playerCount = [...state.players.values()].filter((p) => p.role !== 'ghost' && p.connected).length;
    // V0.5.2 — ONE exit. The rear gate, the bus and the tunnel are sealed
    // scenery now: they can never be published as an open route.
    const routes = this.extractionMode==='helicopter' ? [] : allRouteStatuses(flags, {
      playerCount,
      levels,
      sections,
      extraOpen: undefined,
    }).filter((r) => r.id === 'main_gate');
    // The main gate is open only when the canonical progression says so.
    for (const r of routes) {
      r.open = gateTraversable(this.prog);
      r.stage = r.open ? 'OPEN' : 'LOCKED';
      r.missing = this.prog.chainRemoved
        ? this.prog.mainPowerRestored
          ? []
          : ['Power']
        : ['Chain'];
      r.prompt = gateBlocker(this.prog) || 'Escape';
    }
    const nextIds = new Set<string>(routes.map((r) => r.id as string));
    for (const [id, e] of state.escapeRoutes) if (!nextIds.has(id)) state.escapeRoutes.delete(id);
    for (const r of routes) {
      let e = state.escapeRoutes.get(r.id);
      if (!e) {
        e = new EscapeState();
        state.escapeRoutes.set(r.id, e);
      }
      e.id = r.id;
      e.name = r.name;
      e.level = r.level;
      e.open = r.open;
      e.requires = r.missing.length > 0 ? r.missing.join(' + ') : 'ready';
    }
    // Keep the door leaves honest: an open mechanism means an open door.
    const gate = state.doors.get(GATE_DOOR_ID);
    if (gate && flags.gateMechanismOpen) {
      gate.locked = false;
      gate.open = true;
    }
    const rear = state.doors.get('o_rear_gate');
    if (rear && flags.rearGateMechanismOpen) {
      rear.locked = false;
      rear.open = true;
    }
    const tunnelDoor = state.doors.get('b_tunnel_gate');
    if (tunnelDoor && flags.tunnelGateOpen) {
      tunnelDoor.locked = false;
      tunnelDoor.open = true;
    }
    // The helicopter mode has no gate exit, even if an old snapshot contains
    // stale gate flags. Keep the physical leaf sealed as well as the route list.
    if (this.extractionMode==='helicopter' && gate) {
      gate.locked = true;
      gate.open = false;
      state.gateOpen = false;
    }
  }

  /** Every match starts with every route shut. */
  private resetEscapeState(): void {
    // V0.5.2 — every match starts from the canonical zero.
    this.prog = defaultProgression();
    this.escapeFlags = defaultEscapeFlags();
    this.busPassengers.clear();
    this.busDepartTimer = 0;
    this.busDeparted = false;
    const state = this.state;
    state.gateOpen = false;
    state.escape.chainRemoved = false;
    state.escape.crowbarFound = false;
    state.escape.gateProgress = 0;
    state.escape.fusesInstalled = 0;
    state.escape.repairProgress = 0;
    state.escape.repairers = 0;
    state.escape.generatorPhase = 'OFFLINE';
    state.escapedCount = 0;
  }

  // -------------------------------------------------------------------------
  // V0.5.1 — rear gate, tunnel and bus mechanics
  // -------------------------------------------------------------------------

  /** Rear security gate: staff access card + keypad code + power. */
  private tryRearGate(sessionId: string, p: PlayerSchema): void {
    // V0.5.2 — sealed. The rear gate is scenery with a barred leaf: it can never
    // be unlocked, so the old card + keypad + power chain is gone.
    void p;
    this.sendError(sessionId, 'The rear gate is welded shut. The main gate is the only way out.');
  }

  /** The security cabin terminal teaches the keypad code (no new content). */
  private tryTerminal(sessionId: string, p: PlayerSchema): void {
    const inCabin = p.level === 'outdoor' && p.x >= -20 && p.x <= -12 && p.z >= 30 && p.z <= 38;
    if (!inCabin) {
      this.sendError(sessionId, 'The terminal is inside the security cabin.');
      return;
    }
    if (!this.state.powerOn) {
      this.sendError(sessionId, 'The terminal is dead without power.');
      return;
    }
    if (this.escapeFlags.keypadCodeEntered) return;
    this.escapeFlags.keypadCodeEntered = true;
    this.syncEscapeRoutes();
    this.sendError(sessionId, 'Keypad code entered: the rear gate will open once the card is read.');
    this.broadcast('event', { event: 'notify', message: `${p.name} found the rear-gate code.` });
  }

  /** Service tunnel: crowbar + maintenance power. Independent of the main gate. */
  private tryTunnelGate(sessionId: string, p: PlayerSchema): void {
    // V0.5.2 — sealed. The tunnel is an internal passage, never an exit.
    void p;
    this.sendError(sessionId, 'The tunnel caved in years ago. The main gate is the only way out.');
  }

  /** Bus: LOCKED → REPAIR_REQUIRED → READY → BOARDING → DEPARTING → ESCAPED. */
  private handleBusAction(sessionId: string, p: PlayerSchema, action: string): void {
    // V0.5.2 — the school bus stays a place to search, hide and be found in. It
    // has no key, no battery, no repair and no departure any more.
    void p;
    void action;
    this.sendError(sessionId, 'The bus is dead. It is not a way out.');
  }

  /** Countdown to departure; only boarded survivors leave on the bus. */
  private tickBusDeparture(dt: number): void {
    const state = this.state;
    const flags = this.escapeFlags;
    if (!flags.busBoarding) return;
    if (this.busPassengers.size === 0) {
      flags.busBoarding = false;
      this.busDepartTimer = 0;
      return;
    }
    this.busDepartTimer = Math.max(0, this.busDepartTimer - dt);
    flags.busDepartProgress = 1 - this.busDepartTimer / BUS_DEPART_SECONDS;
    if (this.busDepartTimer <= 0) {
      this.broadcast('event', { event: 'busDeparting' });
      for (const id of [...this.busPassengers]) {
        const p = state.players.get(id);
        if (p && (p.state === PS.ALIVE || p.state === PS.INJURED)) {
          this.escapePlayer(p, 'school_bus');
        }
      }
      this.busPassengers.clear();
      flags.busBoarding = false;
      flags.busDepartProgress = 1;
      this.busDeparted = true;
      this.syncEscapeRoutes();
      this.checkEndConditions();
    }
  }

  /** One place that marks a survivor as escaped and rewards them exactly once. */
  private escapePlayer(p: PlayerSchema, route: EscapeRouteId|'helicopter'): void {
    if (p.state === PS.ESCAPED) return;
    p.state = PS.ESCAPED;
    p.flashlightOn = false;
    this.state.escapedCount++;
    this.broadcast('event', { event: 'playerEscaped', playerId: this.sessionIdOf(p), name: p.name, route });
    // Escaping removes that survivor from the active squad. Reassign the
    // remaining players immediately so nobody is left with a finished job.
    this.assignSquadRoles();
  }

  /** Every mandatory mission must be finished before anyone can leave. */
  private incompleteMandatoryMissions(): string[] {
    if (!this.missions) return [];
    // Optional missions never block extraction; a failed-but-recoverable major
    // mission does not hard-lock the match either — it is still a requirement.
    return this.missions
      .snapshot()
      .views.filter((v) => !v.optional && v.status !== 'completed')
      .map((v) => v.uid);
  }

  /** Give each survivor a stable, visible focus for this Door Escape match. */
  private assignSquadRoles(): void {
    const state = this.state;
    const ids = [...state.players.entries()]
      .filter(([, player]) => player.connected && player.role !== 'ghost' &&
        player.state !== PS.ESCAPED && player.state !== PS.ELIMINATED)
      .map(([id]) => id)
      .sort();
    const assignments = buildSquadAssignments(ids);
    for (const [id, player] of state.players) player.squadRole = assignments[id] ?? '';
  }

  private startMatch(): void {
    const state = this.state;
    if (state.mode === 'hunt') {
      this.startHuntMatch();
      return;
    }
    const seed = randomSeed();
    state.seed = seed;
    this.lastPanel.clear();this.radios.clear();this.radioTimes.clear();this.reports.clear();
    const extractionMode=this.extractionMode;
    this.service=freshService(seed,extractionMode);
    this.service.party=state.players.size;
    this.paths=routes(seed,state.players.size,extractionMode);
    this.job=servicePlan(seed);
    this.publishService();
    this.rng = new RNG(seed);
    this.applyPlayArea(seed);

    // Reset per-match state.
    this.resetCommonMatchState();
    state.fusesRequired = OBJECTIVES.FUSES_REQUIRED;
    state.soloBalance = false;
    state.winDetail = '';

    this.resetAllDoors();
    if(!state.escape.dawn&&!state.escape.coach){
      const lab=state.doors.get('f_computer_door');
      if(lab){lab.open=false;lab.locked=true}
    }

    // One deterministic setup from the seed (shared with the tests).
    const setup = generateMatchSetup(seed, state.players.size, this.world.playArea);
    // Only ordinary, unlocked classroom doors can start ajar. No progression shortcut.
    for(const id of setup.openDoors){
      const d=state.doors.get(id);if(d&&!d.locked)d.open=true;
    }

    // Players: assign spawns, reset stats, roles all survivor (classic).
    const spawns = setup.playerSpawns;
    let i = 0;
    for (const [id, p] of state.players) {
      // Door Escape teams share the entrance. Never pair hall coordinates
      // with a floor from a different spawn table.
      const s = spawns[i++ % spawns.length];
      this.resetPlayerForMatch(id, p, s.x, s.z);
      p.y = 0;
      p.level = 'ground';
      p.onStair = false;
      p.role = 'survivor';
      p.selfRevives = 0;
    }
    state.aliveCount = state.players.size;

    // Items: 3 fuses + batteries + medkits at distinct random spawns.
    state.items.clear();
    for (const placement of setup.items) {
      if(state.escape.dawn && [ItemType.FUSE,ItemType.CROWBAR].includes(placement.type))continue;
      const item = new ItemState();
      item.type = placement.type;
      item.x = placement.x;
      item.z = placement.z;
      // V0.5.2 — items carry their floor and surface height (multi-floor pickup).
      item.y = placement.y ?? 0;
      item.level = placement.level ?? 'ground';
      item.holderId = '';
      item.active = true;
      state.items.set(placement.id, item);
    }

    // V0.5.3 — drawers and hiding spots: fresh, shut, and rolled from the seed.
    state.drawers.clear();
    for (const d of setup.drawers) {
      const ds = new DrawerState();
      ds.pull = 0;
      ds.target = 0;
      ds.open = false;
      ds.loot = state.escape.dawn && d.loot==='fuse'?'battery':d.loot;
      ds.looted = false;
      ds.by = '';
      state.drawers.set(d.id, ds);
    }
    state.hideSpots.clear();
    for (const spot of HIDE_SPOTS) {
      const hs = new HideSpotState();
      hs.fill = 0;
      hs.occupant = '';
      hs.busy = false;
      state.hideSpots.set(spot.id, hs);
    }

    // Ghost: farthest spawn from the players' centroid.
    const ghostSpawn = setup.ghostSpawn;
    this.ghostCtl = this.newGhostController(seed);
    this.ghostCtl.spawn(ghostSpawn.x, ghostSpawn.z);
    const g = state.ghost;
    g.x = ghostSpawn.x;
    g.z = ghostSpawn.z;
    g.yaw = 0;
    g.state = 0;
    g.visible = false;
    g.targetId = '';
    state.ghostHuman.active = false;

    this.ghostSessionId = '';
    this.huntSystem = null;

    // Classic: everyone sees everyone (V0.1 behaviour preserved exactly).
    for (const c of this.clients) {
      if (!c.view) continue;
      for (const [, p] of state.players) c.view.add(p);
    }

    this.startMissions(seed);
    this.coach=state.escape.coach?new BusRun(state,id=>this.applyGhostAttack(id),
      id=>this.broadcast('event',{event:'chaseStart',targetId:id})):undefined;
    if(state.escape.coach||state.escape.dawn){state.fusesRequired=0;state.escape.service=''}
    this.ward=new Ward(state,resolvePlayArea(this.world.playArea.mode,state.players.size,ROOMS.map(r=>r.id)),(...args)=>this.hasLOS(...args));
    // Solo keeps the original single-objective flow; multiplayer gets personal
    // assignments without restricting anyone from helping another branch.
    this.assignSquadRoles();
    state.matchState = MatchState.PLAYING;
    this.broadcast('event', {
      event: 'matchStarted',
      message: state.escape.coach?'Inspect the bus in the garage.':state.escape.dawn?'Survive until 6 AM.':state.mission.enabled && this.missionPlan
        ? `${this.missionPlan.missions.filter((m) => !m.optional).length} major objectives and ${this.missionPlan.missions.filter((m) => m.optional).length} optional tonight. Press M for the journal.`
        : this.extractionMode==='helicopter'
          ? `Find ${state.fusesRequired} fuses. Restore power, complete the flight checklist, then board on the south roof.`
          : `Find ${state.fusesRequired} fuses. Restore the generator and escape through the main gate.`,
    });
  }

  /** Reset the shared per-match fields. */
  private resetCommonMatchState(): void {
    const state = this.state;
    state.matchTime = 0;
    this.quickAt.clear();
    // V0.5 — mission state is rebuilt per match, never carried over.
    this.missions = null;
    this.missionPlan = null;
    this.missionOpenRoutes.clear();
    this.resetEscapeState();
    this.missionCapacity = 3;
    state.mission.missions.clear();
    state.mission.crates.clear();
    state.mission.power.clear();
    state.mission.completed = 0;
    state.mission.major = 0;
    state.mission.optional = 0;
    state.mission.capacity = 3;
    state.fusesInserted = 0;
    state.generatorProgress = 0;
    state.powerOn = false;
    state.gateOpen = false;
    state.escapedCount = 0;
    state.winner = '';
    state.winDetail = '';
    state.roleReveal = 0;
    this.syncProgression();
    this.shelter.clear();
    this.nextOutage=65+this.rng.range(0,35);
    this.darkUntil=0;
    state.matchDuration=state.escape.dawn?DAWN_SECONDS:0;
    if(state.escape.dawn)state.powerOn=true;
    this.eventTimer = 35;
    this.hauntDeck.reset(this.state.seed);
    this.hauntPace=nightProfile(this.state.seed).hauntPace;
    this.rematchTimer = -1;
    this.holds.clear();
    this.protection.clear();
    this.hitImmunity.clear();
    this.trapSlow.clear();this.propReady.clear();this.rotorHeard=false;this.nextHauntProp=21;state.ghost.bendUntil=state.ghost.reachUntil=0;
    this.snares=[];this.nextSnare=32+(state.seed>>>0)%15;this.nextImpact=0;
    state.escape.snares='';
    this.sprintNoiseTimer.clear();
    this.chalkThresholds = [];
    this.zoneBlackoutWarned.clear();
    this.survivorVisSent.clear();
    this.ghostHumanVisibleToSurvivors = false;
    this.reviveChannelPositions = [];
    this.ghostPrivateSync = 0;

    // ---- V0.4: a new match starts from NOTHING. -------------------------
    // No memory, no fear, no evidence, no old decoys, no stale cooldowns. This
    // is what makes rematches clean (tests 38–40).
    const ids = [...state.players.keys()];
    this.startPlayerCount = ids.length;
    this.huntEscapes = 0;
    this.casualties = 0;
    this.fearSafeUntil = 0;
    this.fear.reset(ids);
    this.noise.reset();
    this.observation.clear();
    this.director.reset(0);
    this.investigation = new InvestigationSystem(state.investigationEnabled !== false);
    this.lockdownUntil.clear();
    this.lightInterferenceUntil.clear();
    this.humanAbilityCooldowns.clear();
    this.decoys.clear();
    this.decoySeq = 1;
    this.ghostTravel = 0;
    this.ghostPrev = { x: 0, z: 0 };
    this.silenceUntil = 0;
    this.ghostSilentUntil = 0;
    this.hallucinationSync = 1.5;
    this.fearSync = 0;
    this.journalSync = 0;
    this.sensorSync = 0;
    state.sensors.clear();
    state.ghostEvents.clear();
    state.evidenceCount = 0;
    state.identifiedGhost = '';
    state.suspectedGhost = '';
    state.avgFear = 0;
    state.horrorPhase = 'calm';
    state.horrorLevel = 0.15;
    state.lockdownCount = 0;
    state.silentUntil = 0;
    for (const [, p] of state.players) {
      p.fear = 8;
      p.fearStage = 'calm';
      p.evidenceFound = 0;
      p.suspectedGhost = '';
      p.xpGained = 0;
    }
    const g = state.ghost;
    g.warningTimer = 0;
    g.warningName = '';
    g.warningCue = '';
    g.observed = false;
    g.silent = false;
    g.intent = '';
    g.stateName = 'DORMANT';
    state.escape.route='';
    this.coach=undefined;this.ward=undefined;state.escape.ward='';
  }

  /**
   * V0.5.2 — put every one of the 44 doors back to its registry default. Used by
   * classic start, hunt start and rematch, so a door opened in match one can
   * never stay open in match two.
   */
  private resetAllDoors(): void {
    this.braceHits.clear();
    const state = this.state;
    for (const door of ALL_DOORS) {
      let ds = state.doors.get(door.id);
      if (!ds) {
        ds = new DoorState();
        state.doors.set(door.id, ds);
      }
      ds.open = door.initiallyOpen;
      ds.locked = door.id === GATE_DOOR_ID; // see onCreate: only the gate locks
      ds.cursed = false;
      ds.cursedTimer = 0;
      ds.chalked = false;
      ds.brace=0;ds.braceDamage=0;
    }
  }

  /**
   * V0.5.2 — a section door unlocks when its wing is in play. Called from the
   * same 0.25 s tick as the escape route sync so client prompts follow.
   */
  private syncDoorSections(): void {
    const state = this.state;
    const rawSections = (state as unknown as { sections?: Iterable<string> }).sections;
    const active = new Set<string>(rawSections ? Array.from(rawSections) : []);
    if (active.size === 0) return;
    for (const door of ALL_DOORS) {
      if (!door.section || !active.has(door.section)) continue;
      const ds = state.doors.get(door.id);
      if (ds && ds.locked) ds.locked = false;
    }
  }

  private resetPlayerForMatch(id: string, p: PlayerSchema, x: number, z: number): void {
    // V0.5.3 — the authored spawn stands (the spawn registry validates every one of
    // them); only the facing is chosen for you, so the first frame looks into the
    // room instead of at whichever wall yaw 0 happened to point at.
    p.x = x;
    p.z = z;
    // V0.5.3 — face the open side of the room, not whichever way yaw 0 happens to
    // point. Waking up nose-first against a wall is the worst first frame of a
    // horror game: this picks the direction with the most clear space in front.
    p.yaw = this.openestYaw(x, z);
    p.pitch = 0;
    p.state = PS.ALIVE;
    p.exhausted=false;p.stamina = PLAYER.MAX_STAMINA;
    p.battery = 100;
    p.reserve = PLAYER.EMERGENCY_RESERVE_SECONDS;
    p.emergency = false;
    p.downedTimer = 0;
    p.reviveProgress = 0;
    p.hidingSpotId = '';
    p.passageReadyAt=0;
    p.inventory.clear();
    p.rescues = 0;
    p.assistCount=0;
    p.itemsCollected = 0;
    p.objectivesDone = 0;
    p.voteRematch = false;
    p.flashlightOn = false;
    p.statHunts = 0;
    p.snaredUntil=0;p.flashMode=1;
    p.statTraps = 0;
    p.statAttacks = 0;
    p.helpfulScore = 0;
    p.squadRole = '';
    this.protection.set(id, 0);
    this.staminaDelay.set(id, 0);
  }

  /**
   * The yaw that looks into the most open space from a spawn point: eight probes at
   * 3 m, and the clearest one wins (ties broken by looking into the room, i.e. away
   * from the nearest wall). Deterministic, so a seed always plays the same way.
   */
  private openestYaw(x: number, z: number): number {
    // Clearance is measured against the real wall boxes, not the room rectangles:
    // standing in the entrance hall facing a pillar is exactly the first frame this
    // is meant to avoid. 16 directions × 0.3 m steps, up to 4 m.
    let best = 0;
    let bestScore = -1;
    for (let i = 0; i < 16; i++) {
      const yaw = (i / 16) * Math.PI * 2;
      let clear = 0;
      for (let d = 0.5; d <= 4.0; d += 0.3) {
        const px = x - Math.sin(yaw) * d;
        const pz = z - Math.cos(yaw) * d;
        if (!isWalkableAt('ground', px, pz)) break;
        let blocked = false;
        for (const w of WALL_AABBS) {
          if (px >= w.minX - 0.25 && px <= w.maxX + 0.25 && pz >= w.minZ - 0.25 && pz <= w.maxZ + 0.25) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
        clear = d;
      }
      if (clear > bestScore + 1e-6) {
        bestScore = clear;
        best = yaw;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // V0.2 — Hunt Your Friends match start
  // -------------------------------------------------------------------------

  private startHuntMatch(): void {
    const state = this.state;
    const seed = randomSeed();
    state.seed = seed;
    this.rng = new RNG(seed);
    this.applyPlayArea(seed);
    this.resetCommonMatchState();

    const connectedIds: string[] = [];
    for (const [id, p] of state.players) {
      if (p.connected) connectedIds.push(id);
    }
    if (connectedIds.length < 2) {
      // Everyone left during the countdown — back to the lobby safely.
      state.matchState = MatchState.WAITING;
      this.unlock();
      return;
    }

    // ---- Role selection: exactly ONE ghost, chosen by the lobby method. ----
    const ghostId = this.selectGhostPlayer(connectedIds);
    this.ghostSessionId = ghostId;
    // Rotation memory: remember who has had the role in this room session so
    // the next rotation match hands it to someone fresh.
    if (!this.roleHistory.includes(ghostId)) this.roleHistory.push(ghostId);
    if (this.roleHistory.length > 12) this.roleHistory.shift();

    const survivorCount = connectedIds.length - 1;
    const solo = survivorCount === 1;
    state.soloBalance = solo;

    // Solo balance: reduced objectives + gentler ghost (applied here and in
    // HumanGhostSystem.balance).
    const settings: HuntSettings = { ...this.huntSettings };
    if (solo) {
      settings.fusesRequired = Math.min(settings.fusesRequired, GHOST_PLAYER.SOLO_FUSES_REQUIRED);
      settings.ghostSpeedMul *= GHOST_PLAYER.SOLO_GHOST_SPEED_MUL;
      state.revivalEnabled = true; // solo self-recovery is always available
    }

    const setup = generateHuntSetup(seed, { survivorCount, fusesRequired: settings.fusesRequired });
    state.fusesRequired = setup.fusesRequired;
    state.matchDuration = settings.matchDuration;

    this.resetAllDoors();

    // Players: survivors spawn in the entrance hall, the ghost at its lair.
    let si = 0;
    const ghostSpawn = setup.ghostSpawn;
    for (const [id, p] of state.players) {
      if (id === ghostId) {
        this.resetPlayerForMatch(id, p, ghostSpawn.x, ghostSpawn.z);
        p.role = 'ghost';
        p.selfRevives = 0;
        p.flashlightOn = false;
      } else {
        const s = setup.playerSpawns[si++ % setup.playerSpawns.length];
        this.resetPlayerForMatch(id, p, s.x, s.z);
        p.role = 'survivor';
        p.selfRevives = solo ? GHOST_PLAYER.SOLO_SELF_REVIVES : 0;
      }
    }
    state.aliveCount = survivorCount;
    state.escapedCount = 0;

    // Items.
    state.items.clear();
    for (const placement of setup.items) {
      const item = new ItemState();
      item.type = placement.type;
      item.x = placement.x;
      item.z = placement.z;
      // V0.5.2 — items carry their floor and surface height (multi-floor pickup).
      item.y = placement.y ?? 0;
      item.level = placement.level ?? 'ground';
      item.holderId = '';
      item.active = true;
      state.items.set(placement.id, item);
    }

    // V0.4: every match has ONE ghost controller. In hunt mode a human flies it
    // while connected (handBack keeps the brain off the wheel), and the SAME
    // controller — same type, personality and body — takes over the instant
    // they drop, then yields to them again on reconnect.
    this.ghostCtl = this.newGhostController(seed);
    this.ghostCtl.spawn(setup.ghostSpawn.x, setup.ghostSpawn.z);
    this.ghostCtl.handBack();

    // Classic AI ghost body stays dormant (the human ghost is its own entity).
    const g = state.ghost;
    g.visible = false;
    g.state = 0;
    g.targetId = '';

    // The human ghost entity + server system.
    const gh = state.ghostHuman;
    gh.active = true;
    gh.controlled = true;
    gh.visible = false;
    gh.form = GhostForm.SPIRIT;
    gh.manifestProgress = 0;
    gh.imitating = false;
    gh.imitateName = '';
    gh.imitateColor = '';
    gh.huntTimer = 0;
    gh.huntWarning = 0;
    gh.stunTimer = 0;
    gh.attackWindup = 0;
    gh.x = ghostSpawn.x;
    gh.z = ghostSpawn.z;
    gh.yaw = 0;
    gh.pitch = 0;
    gh.speed = 0;
    const rng = new RNG(seed ^ 0xC0FFEE);
    this.huntSystem = new HumanGhostSystem(settings, () => rng.next());
    this.huntSystem.x = ghostSpawn.x;
    this.huntSystem.z = ghostSpawn.z;
    this.huntSystem.setSurvivorScaling(survivorCount);
    this.ghostInput = null;

    this.startMissions(seed);
    // Role reveal (cinematic, movement locked until it ends).
    state.matchState = MatchState.ROLE_REVEAL;
    state.roleReveal = settings.roleReveal ? ROLE_REVEAL_TIME : 1.2;
    this.roleRevealTimer = state.roleReveal;

    // View memberships for hunt privacy.
    this.applyHuntViewSetup();

    // Private role messages.
    const revealEndsAt = Date.now() + state.roleReveal * 1000;
    for (const client of this.clients) {
      if (!state.players.has(client.sessionId)) continue;
      const role = client.sessionId === ghostId ? 'ghost' : 'survivor';
      client.send('role', { role, revealEndsAt, solo });
      client.send('event', { event: 'roleReveal', role });
    }
    // The ghost gets its private snapshot (energy, cooldowns, hunt state) on the
    // very first frame of the match, not 100 ms later.
    this.sendGhostPrivateToGhost();
  }

  /** Choose exactly one ghost for this match from the connected players. */
  private selectGhostPlayer(connectedIds: string[]): string {
    const state = this.state;
    const method = this.forceRotate ? 'rotation' : this.huntSettings.ghostSelection;
    this.forceRotate = false;
    const rng = this.rng;

    if (method === 'volunteer') {
      const volunteers = connectedIds.filter((id) => state.players.get(id)?.volunteerGhost);
      if (volunteers.length > 0) return rng.pick(volunteers);
      // Nobody volunteered → random selection (documented fallback).
    } else if (method === 'host') {
      const pick = state.hostGhostId;
      if (pick && connectedIds.includes(pick)) return pick;
      // Invalid pick → random fallback so the match always starts.
    } else if (method === 'rotation') {
      // Everyone gets a turn before the sequence repeats.
      const fresh = connectedIds.filter((id) => !this.roleHistory.includes(id));
      if (fresh.length > 0) return fresh[0];
      // Full cycle done → clear history and continue with join order.
      this.roleHistory = [];
      return connectedIds[0];
    }
    return rng.pick(connectedIds);
  }

  /** Hunt-mode view memberships (information privacy). */
  private applyHuntViewSetup(): void {
    const state = this.state;
    const ghRef = state.ghostHuman;
    for (const client of this.clients) {
      const view = client.view;
      if (!view) continue;
      const isGhost = client.sessionId === this.ghostSessionId;
      const me = state.players.get(client.sessionId);
      if (me) view.add(me); // always yourself (own transform)
      if (isGhost) {
        view.add(ghRef);
      } else {
        for (const [id, p] of state.players) {
          if (id === this.ghostSessionId) {
            // The ghost's own player row carries its live position — survivors
            // must never receive it. (The lobby added every row to every
            // view, so it has to be explicitly unsubscribed here.)
            takeGhostRefOutOfView(view, p);
          } else {
            view.add(p);
          }
        }
        // Ghost entity coordinates: only while physically visible.
        takeGhostRefOutOfView(view, ghRef);
      }
    }
    this.ghostHumanVisibleToSurvivors = false;
  }

  private sendRoleMessage(client: Client, role: 'ghost' | 'survivor'): void {
    const state = this.state;
    client.send('role', {
      role,
      revealEndsAt: Date.now() + 1000,
      solo: state.soloBalance,
    });
  }

  private endMatch(winner: 'survivors' | 'ghost'): void {
    const state = this.state;
    if (state.matchState !== MatchState.PLAYING) return;
    state.matchState = MatchState.FINISHED;
    state.winner = winner;
    // Most helpful survivor (hunt mode ranking, shown on the results screen).
    let bestId = '';
    let bestScore = -1;
    for (const [id, p] of state.players) {
      if (p.role === 'ghost') continue;
      p.helpfulScore = Math.min(6,p.assistCount*2) + p.rescues * 3 + p.objectivesDone * 2 + (p.state === PS.ESCAPED ? 3 : 0) + Math.min(3, p.itemsCollected * 0.2);
      if (p.helpfulScore > bestScore) {
        bestScore = p.helpfulScore;
        bestId = id;
      }
    }
    void bestId;
    this.broadcast('event', {
      event: 'matchEnded',
      winner,
      message: state.escape.dawn && winner==="survivors" ? "The sun rises over the school." : winner === 'survivors' ? 'The survivors escaped into the night.' : 'The Headmaster keeps the school. Forever.',
    });
    // Open everyone's view again for the results screen.
    for (const c of this.clients) {
      if (!c.view) continue;
      for (const [, p] of state.players) c.view.add(p);
      c.view.add(state.ghostHuman);
    }
  }

  private resetToLobby(): void {
    const state = this.state;
    state.escape.snares='';this.snares=[];this.ward=undefined;state.escape.ward='';this.coach=undefined;state.escape.route='';
    state.matchState = MatchState.WAITING;
    state.winner = '';
    state.winDetail = '';
    state.matchTime = 0;
    state.items.clear();
    state.blackoutZones.clear();
    state.roleReveal = 0;
    state.soloBalance = false;
    state.fusesInserted = 0;
    state.generatorProgress = 0;
    state.powerOn = false;
    state.gateOpen = false;
    state.escapedCount = 0;
    state.ghostHuman.active = false;
    state.ghostHuman.imitating = false;
    state.ghostHuman.form = GhostForm.SPIRIT;
    state.ghostHuman.huntTimer = 0;
    state.ghostHuman.huntWarning = 0;
    state.ghostHuman.stunTimer = 0;
    this.huntSystem = null;
    this.ghostCtl = null;
    this.ghostSessionId = '';
    this.chalkThresholds = [];
    this.roleRevealTimer = 0;
    this.resetAllDoors();
    // V0.3: back to the ground floor and a dead generator in the lobby.
    this.world = new WorldV3(1);
    this.world.resolve(this.state.players.size, 'compact');
    state.activeLevels = 'ground';
    state.playArea = 'compact';
    state.activeCctv = '';
    state.cctvPower = false;
    state.searchables.clear();
    state.escapeRoutes.clear();
    state.secretPassages.clear();
    state.generator.state = 'dead';
    state.generator.rpm = 0;
    state.generator.fuel = 0.6;
    let i = 0;
    for (const p of state.players.values()) {
      const s = PLAYER_SPAWNS[i++ % PLAYER_SPAWNS.length];
      p.x = s.x;
      p.z = s.z;
      p.y = 0;
      p.level = 'ground';
      p.onStair = false;
      p.state = PS.ALIVE;
      p.role = 'survivor';
      p.inventory.clear();
      p.hidingSpotId = '';
      p.voteRematch = false;
      p.ready = false;
      p.volunteerGhost = false;
    }
    for (const c of this.clients) {
      if (!c.view) continue;
      for (const [, p] of state.players) c.view.add(p);
      c.view.add(state.ghostHuman);
    }
    this.unlock();
  }

  private checkRematch(): void {
    const state = this.state;
    if (state.matchState !== MatchState.FINISHED) return;
    let connected = 0;
    let voted = 0;
    for (const p of state.players.values()) {
      if (!p.connected) continue;
      connected++;
      if (p.voteRematch) voted++;
    }
    if (connected > 0 && voted === connected) {
      state.matchState = MatchState.COUNTDOWN;
      state.countdown = 3;
      this.lock();
    }
  }

  // -------------------------------------------------------------------------
  // Simulation tick (20 tps)
  // -------------------------------------------------------------------------

  /**
   * V0.5.3 — drawer interaction. The server owns the slide, so both survivors see
   * the same drawer at the same distance out, and the loot can only be taken once
   * the drawer is physically far enough open.
   */
  private handleDrawer(client: Client, msg: { id?: string; action?: string }): void {
    const state = this.state;
    const p = state.players.get(client.sessionId);
    const id = msg.id ?? '';
    const def = drawerById(id);
    const ds = state.drawers.get(id);
    if (!p || !def || !ds) return;
    if (p.state === PS.DOWNED || p.state === PS.ELIMINATED || p.hidingSpotId) return;
    if ((p.level || 'ground') !== def.level) {
      this.sendError(client.sessionId, 'You are on the wrong floor for that drawer.');
      return;
    }
    const stand = drawerStandPoint(def);
    const dist = Math.hypot(stand.x - p.x, stand.z - p.z);
    if (dist > 2.2) return;
    if (!this.hasLOS(p.x, p.z, def.x, def.z,p.level)) return;

    const action = msg.action ?? 'pull';
    // The shared model owns the rules; the schema only mirrors them.
    const view: DrawerData = {
      pull: ds.pull,
      loot: (ds.loot || '') as DrawerData['loot'],
      taken: ds.looted,
      by: ds.by,
    };
    if (action === 'take') {
      const result = takeFromDrawer(view);
      if (result.took === '' || !canTakeFromDrawer(view)) return;
      if (!this.giveDrawerLoot(p, client.sessionId, ds, def)) return;
      ds.looted = true;
      ds.loot = '';
      // Rummaging is quiet, but not silent.
      this.noise.at('searchDrawer',{x:def.x,y:p.y,z:def.z,level:def.level},client.sessionId,state.matchTime,.45);
      this.huntSystem?.perceiveNoise(def.x, def.z, 'drawer', state.matchTime, `drawer:${id}`);
      return;
    }

    const open = action === 'push' ? false : ds.target < 0.5;
    ds.target = open ? 1 : 0;
    ds.open = open;
    ds.by = client.sessionId;
    // A drawer sliding out is the quietest sound in the school; pushing it shut
    // is louder and is exactly what the ghost's hearing should punish.
    this.noise.at('searchDrawer',{x:def.x,y:p.y,z:def.z,level:def.level},client.sessionId,state.matchTime,open?.9:1.1);
    this.huntSystem?.perceiveNoise(def.x, def.z, 'drawer', state.matchTime, `drawer:${id}`);
  }

  /** Hand a drawer's contents to a survivor through the normal item path. */
  private giveDrawerLoot(p: PlayerSchema, sessionId: string, ds: InstanceType<typeof DrawerState>, def: DrawerDef): boolean {
    const state = this.state;
    let type: ItemType | null = null;
    if (ds.loot === 'fuse') type = ItemType.FUSE;
    else if (ds.loot === 'battery') type = ItemType.BATTERY;
    else if (ds.loot === 'medkit') type = ItemType.MEDKIT;
    if (type === null) return false;
    if (p.inventory.length >= INVENTORY_SLOTS) {
      this.sendError(sessionId, 'Inventory is full.');
      return false;
    }
    const itemId = `drawer_${def.id}_${type}`;
    const item = new ItemState();
    item.type = type;
    item.x = def.x;
    item.z = def.z;
    item.y = p.y;
    item.level = def.level;
    item.holderId = sessionId;
    item.active = true;
    state.items.set(itemId, item);
    p.inventory.push(itemId);
    p.itemsCollected++;
    if (type === ItemType.FUSE) {
      this.prog = { ...this.prog, fusesHeld: this.prog.fusesHeld + 1 };
      this.syncProgression();
    }
    this.broadcast('event', { event: 'itemPicked', name: p.name, item: ITEM_NAMES[type] });
    return true;
  }

  /** Look a hiding spot up in either registry (ground-floor list or level list). */
  private resolveHideSpot(id: string): HideSpot | undefined {
    return hideSpotById(id) ?? (HIDE_SPOTS.find((s) => s.id === id) as HideSpot | undefined);
  }

  /**
   * Drive every hiding spot's transition. Entry fills towards 1 at the profile's own
   * speed, exit drains towards 0; when a spot is empty and shut it stops being busy,
   * which is what lets the next survivor use it.
   */
  private tickHideSpots(dt: number): void {
    const state = this.state;
    for (const [id, hs] of state.hideSpots) {
      const spot = hideSpotById(id);
      if (!spot) continue;
      const occupant = hs.occupant !== '';
      if (occupant) {
        if (hs.fill < 1) {
          hs.fill = Math.min(1, hs.fill + dt / spot.profile.enterSeconds);
          if (hs.fill >= 1) hs.busy = false;
        }
      } else if (hs.fill > 0) {
        hs.fill = Math.max(0, hs.fill - dt / spot.profile.exitSeconds);
        if (hs.fill <= 0) hs.busy = false;
      }
    }
  }

  /** Slide every open drawer towards its authored target, once per simulation step. */
  private tickDrawers(dt: number): void {
    const state = this.state;
    for (const [_id, ds] of state.drawers) {
      if (Math.abs(ds.pull - ds.target) < 0.001) {
        if (ds.pull !== ds.target) ds.pull = ds.target;
        continue;
      }
      const step = dt / DRAWER_OPEN_SECONDS;
      ds.pull = ds.pull < ds.target ? Math.min(ds.target, ds.pull + step) : Math.max(ds.target, ds.pull - step);
      ds.open = ds.pull > 0.02;
    }
  }

  private tick(dt: number): void {
    const state = this.state;

    // Idle private room cleanup: nobody ever joined.
    if (state.matchState === MatchState.WAITING && state.players.size === 0) {
      if (Date.now() - this.createdAt > 120_000) this.disconnect();
      return;
    }

    if (state.matchState === MatchState.COUNTDOWN) {
      state.countdown -= dt;
      if (state.countdown <= 0) this.startMatch();
      return;
    }

    // Drawers slide on every authoritative step (they keep moving during the
    // role reveal too — they were probably pulled before it started).
    if (state.drawers.size > 0) this.tickDrawers(dt);
    if (state.hideSpots.size > 0) this.tickHideSpots(dt);

    if (state.matchState === MatchState.ROLE_REVEAL) {
      this.roleRevealTimer -= dt;
      state.roleReveal = Math.max(0, this.roleRevealTimer);
      if (this.roleRevealTimer <= 0) {
        state.matchState = MatchState.PLAYING;
        this.broadcast('event', {
          event: 'matchStarted',
          message:
            state.mode === 'hunt'
              ? state.soloBalance
                ? 'You are hunted. Find 2 fuses, restore power and escape — the bell is his.'
                : `Find ${state.fusesRequired} fuses. Restore the generator. Escape through the main gate.`
              : this.extractionMode==='helicopter'
                ? `Find ${state.fusesRequired} fuses. Restore power, finish the flight checklist, and board on the south roof.`
                : `Find ${state.fusesRequired} fuses. Restore the generator. Escape through the main gate.`,
        });
      }
      return;
    }

    if (state.matchState !== MatchState.PLAYING) return;

    state.matchTime += dt;
    if(state.escape.dawn){
      if(state.matchTime>=DAWN_SECONDS){
        state.matchTime=DAWN_SECONDS;
        this.checkEndConditions();
        return;
      }
      this.advanceNight(dt);
    }

    // Players (survivor logic; the human ghost is handled separately).
    for (const [id, p] of state.players) {
      if (!p.connected) continue;
      if (state.mode === 'hunt' && id === this.ghostSessionId) continue;
      this.updatePlayer(id, p, dt);
    }

    this.ward?.tick((x,z)=>{if(this.coach)this.coach.returnGhost(x,z);else {this.ghostCtl?.spawn(x,z);this.ghostCtl?.brain.transition(SpiritState.PATROL,'returned from banishment')}});
    if(this.coach){
      if(state.matchState!==MatchState.PLAYING)return;
      this.updateHolds(dt);
      const result=this.coach.tick(dt,this.ward?.gone);
      if(!result&&!this.coach.j.driver)this.updateSnares();
      if(result)this.endMatch(result);
      return;
    }
    // Ghost logic.
    if (state.mode === 'hunt') {
      this.updateHumanGhost(dt);
    } else if (this.ghostCtl&&!this.ward?.gone) {
      this.updateGhost(dt);
    }
    if(state.mode!=='hunt'&&state.matchState===MatchState.PLAYING)this.updateSnares();

    // V0.3 world systems (generator state machine, weather, escape routes).
    this.updateWorld(dt);
    // V0.5.1 — the bus leaves on a timer, taking only boarded survivors.
    if(!state.escape.dawn)this.tickBusDeparture(dt);

    // V0.4 — the intelligence of fear: noise, observation, fear, the director,
    // decoys and the investigation sensor network.
    if(!this.ward?.gone)this.updateHorror(dt);

    // Timed interactions.
    if(!state.escape.dawn)this.updateProgression(dt);
    this.updateHolds(dt);

    // V0.5 — objectives, puzzles, crates and cooperative mechanics.
    if(!state.escape.dawn)this.updateMissions(dt);

    // Cursed doors / blackout zones / chalk thresholds.
    this.updateSupernaturalWorld(dt);

    // Escape + end conditions + match timer.
    this.checkEndConditions();
    if (state.mode === 'hunt' && state.matchDuration > 0 && state.matchTime >= state.matchDuration) {
      state.winDetail = 'timeout';
      this.endMatch('ghost');
    }

    // ---- V0.5.3 horror curve -----------------------------------------------
    // The stage is derived from the real progression state (order-independent),
    // never from the clock, and it drives both the event pacing and how much
    // pressure the director is allowed to apply.
    this.tension = tensionStage(this.prog);
    state.escape.tensionStage = this.tension.stage;

    if(state.mode!=='hunt'&&!this.ward?.gone)this.tickHauntCues();
    // Paranormal event director: weighted, non-repeating, with quiet periods, and
    // paced by the tension stage instead of a flat 40–80 s roll.
    const evMul = state.mode === 'hunt' ? Math.max(0.25, this.huntSettings.paranormalMul) : 0;
    if (evMul > 0) {
      this.eventTimer -= dt * evMul;
      if (this.eventTimer <= 0) {
        this.triggerEvent();
        const base = stageEventInterval(this.tension);
        const jitter = this.rng.range(0.8, 1.25);
        // Every third event is followed by a longer quiet spell, so the school is
        // not a constant haunted-house ride.
        const quiet = this.eventCount % 3 === 2 ? 1.7 : 1;
        this.eventTimer = base * jitter * quiet * this.difficulty.eventIntervalMul;
      }
    }

    // Hunt-mode privacy + private ghost state (~10/s).
    if (state.mode === 'hunt') {
      this.syncHuntViews();
      this.ghostPrivateSync -= dt;
      if (this.ghostPrivateSync <= 0) {
        this.ghostPrivateSync = 0.1;
        this.sendGhostPrivateToGhost();
      }
    }
  }

  /**
   * Drives the V0.3 world: the basement generator, rooftop weather, escape
   * route availability and the CCTV power feed. Synced to clients at ~4 Hz so
   * the state stays cheap on the wire.
   */
  private updateWorld(dt: number): void {
    const state = this.state;
    if(state.escape.dawn){
      state.cctvPower=state.powerOn;
      return;
    }
    this.world.updateGenerator(dt);
    const g = this.world.generator;
    state.generator.state = g.phase;
    state.generator.fuel = g.fuel;
    state.generator.rpm = g.rpm;
    state.generator.repairs = g.repairs;
    // The generator is the only power source in the building.
    const powered = this.world.generatorRuns || state.powerOn;
    if (state.powerOn && g.phase !== 'running') {
      // Power was restored through the fuse objective: keep the state machine
      // in step so the two systems never disagree.
      this.world.generator.phase = 'running';
      this.world.generator.rpm = 1;
    }
    if (g.phase === 'dead' && state.powerOn) {
      this.world.generator.phase = 'running';
      this.world.generator.rpm = 1;
    }
    state.cctvPower = state.powerOn || this.world.generatorRuns;
    if (state.weather.rainIntensity > 0) {
      const w = this.world.weather;
      w.lightningTimer = Math.max(0, w.lightningTimer - dt);
      if (w.lightningTimer <= 0 && w.kind === 'storm') w.lightningTimer = 8 + this.rng.next() * 14;
      state.weather.lightningTimer = w.lightningTimer;
    }
    this.worldSyncTimer -= dt;
    if (this.worldSyncTimer <= 0) {
      this.worldSyncTimer = 0.25;
      this.syncEscapeRoutes();
      void powered;
    }
  }

  private updatePlayer(id: string, p: PlayerSchema, dt: number): void {
    const state = this.state;
    const input = this.playerInputs.get(id);
    const huntMode = state.mode === 'hunt';

    // Downed bleed-out (hunt mode uses the shorter rescue timer).
    if (p.state === PS.DOWNED) {
      p.downedTimer -= dt;
      if (p.downedTimer <= 0) {
        this.releaseInventory(id,p);
        p.state = PS.ELIMINATED;
        p.hidingSpotId = '';
        this.broadcast('event', { event: 'playerEliminated', name: p.name });
        this.checkEndConditions();
      }
    }

    // Revive protection decay.
    const prot = this.protection.get(id) ?? 0;
    if (prot > 0) this.protection.set(id, prot - dt);
    const imm = this.hitImmunity.get(id) ?? 0;
    if (imm > 0) this.hitImmunity.set(id, imm - dt);
    const slow = this.trapSlow.get(id) ?? 0;
    if (slow > 0) this.trapSlow.set(id, slow - dt);

    // Hiding players cannot move.
    if (p.hidingSpotId) {
      const rest=endurance(p.stamina,p.exhausted,this.staminaDelay.get(id)??0,false,false,false,dt);
      p.stamina=rest.value;p.exhausted=rest.locked;this.staminaDelay.set(id,rest.delay);
      p.moving = false;
      p.speed = 0;
      p.sprinting = false;
      if (input) {
        p.yaw = input.yaw;
        p.pitch = input.pitch;
        p.flashlightOn = false;
      }
      return;
    }

    if (!input || p.state === PS.ELIMINATED || p.state === PS.ESCAPED) {
      p.moving = false;
      p.speed = 0;
      return;
    }

    p.yaw = input.yaw;
    p.pitch = input.pitch;

    // V0.5.2 — the flashlight is one pure state machine (shared/flashlight.ts):
    // requested / battery / reserve in, beam out. The server owns it so a client
    // can never grant itself light.
    const batteryMul = huntMode ? this.huntSettings.batteryDrainMul : 1;
    const beamMode = coerceMode(input.flashMode);
    p.flashMode=beamMode;
    this.beamMode.set(id, beamMode);
    const flash = stepFlashlight(
      { battery: p.battery, reserve: p.reserve ?? PLAYER.EMERGENCY_RESERVE_SECONDS, on: p.flashlightOn, emergency: p.emergency },
      { requested: input.flashlight === true, mode: beamMode },
      dt,
      { drainMul: batteryMul },
    );
    p.battery = flash.battery;
    p.reserve = flash.reserve;
    if(p.flashlightOn!==flash.on&&!this.coach)this.noise.at('flashlightClick',{x:p.x,y:p.y,z:p.z,level:p.level as LevelId},id,state.matchTime,.66);
    p.flashlightOn = flash.on;
    p.emergency = flash.emergency;

    const standingNow = p.state === PS.ALIVE || p.state === PS.INJURED;
    const staminaMul = huntMode
      ? this.huntSettings.survivorStaminaMul * (state.soloBalance ? GHOST_PLAYER.SOLO_SURVIVOR_STAMINA_REGEN_MUL : 1)
      : 1;
    const energy=endurance(p.stamina,p.exhausted,this.staminaDelay.get(id)??0,input.sprint&&standingNow,Math.hypot(input.mx,input.mz)>.05,input.crouch,dt,staminaMul);
    this.staminaDelay.set(id,energy.delay);
    p.stamina=energy.value;p.exhausted=energy.locked;
    const sprinting=energy.sprinting;
    let speed:number=input.crouch?PLAYER.CROUCH_SPEED:sprinting?PLAYER.SPRINT_SPEED:PLAYER.WALK_SPEED;
    if(p.state===PS.INJURED)speed*=.92;
    if(p.state===PS.DOWNED)speed=PLAYER.DOWNED_SPEED;
    if((this.trapSlow.get(id)??0)>0)speed*=GHOST_PLAYER.TRAP_SLOW_MUL;
    if(sprinting){
      // Sprinting is loud: the human ghost perceives periodic footsteps.
      if (huntMode && this.huntSystem) {
        const t = (this.sprintNoiseTimer.get(id) ?? 0) - dt;
        if (t <= 0) {
          this.sprintNoiseTimer.set(id, 1.4);
          this.huntSystem.perceiveNoise(p.x, p.z, 'sprint', state.matchTime, `sprint:${id}`);
        } else {
          this.sprintNoiseTimer.set(id, t);
        }
      }
    }
    p.sprinting = sprinting;
    p.crouching = input.crouch && standingNow;

    // Movement direction (local → world).
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const rx = Math.cos(p.yaw);
    const rz = -Math.sin(p.yaw);
    let dx = fx * input.mz + rx * input.mx;
    let dz = fz * input.mz + rz * input.mx;
    const len = Math.hypot(dx, dz);
    p.moving = len > 0.05;
    if (p.moving) {
      if (len > 1) {
        dx /= len;
        dz /= len;
      }
      const res = this.movePlayer3(p, dx * speed * dt, dz * speed * dt);
      if (res.moved) {
        p.x = res.x;
        p.y = res.y;
        p.z = res.z;
        p.level = res.level;
        p.onStair = res.onStair;
        p.speed = speed;
      } else {
        p.speed = 0;
      }
    } else {
      p.speed = 0;
    }

    // V0.5.1 — one escape decision for every route.
    if(!this.coach)this.tryEscape(p);
  }

  /**
   * The only place a survivor becomes ESCAPED during play. All four routes go
   * through `canPlayerEscape`, which checks the mechanism, the mission
   * requirements and the extraction region.
   */
  private tryEscape(p: PlayerSchema): boolean {
    const state = this.state;
    if (state.matchState !== MatchState.PLAYING) return false;
    // Helicopter Escape is completed only by the validated rooftop boarding
    // message; walking through the main gate can never count as an air escape.
    if (this.extractionMode === 'helicopter') return false;
    if (p.role === 'ghost') return false;
    if (p.state !== PS.ALIVE && p.state !== PS.INJURED) return false;
    // V0.5.2 — there is exactly one extraction region: the road beyond the gate.
    const region = EXTRACTION_REGIONS.main_gate;
    if (!insideRegion(region, p.x, p.z, p.level)) return false;
    const sessionId = this.sessionIdOf(p);
    if (!sessionId) return false;
    // The gate must physically be open enough to walk through.
    const r = recordEscape(this.prog, sessionId);
    if (!r.ok) return false;
    this.prog = r.state;
    this.escapePlayer(p, 'main_gate');
    this.announceProgression(r.events);
    this.checkEndConditions();
    return true;
  }

  private sessionIdOf(p: PlayerSchema): string {
    for (const [id, player] of this.state.players) if (player === p) return id;
    return '';
  }

  /**
   * V0.3 movement: height-aware collision + stair stepping. Survivors cannot
   * walk through floors, off the balcony, or up a wall — every step is a real
   * surface transition.
   */
  private movePlayer3(
    p: PlayerSchema,
    dx: number,
    dz: number,
  ): { x: number; y: number; z: number; level: LevelId; onStair: boolean; moved: boolean } {
    if(this.coach)return walk(p.x,p.z,dx,dz);
    const levels = this.world.playArea?.levels ?? (['ground'] as LevelId[]);
    const open: Record<string, boolean> = {};
    for (const [id, d] of this.state.doors) open[id] = d.open;
    const colliders = this.world.colliders(open);
    const body = { x: p.x, y: p.y, z: p.z, level: (p.level || 'ground') as LevelId };
    const res = moveBody3(body, dx, dz, colliders, levels, PLAYER.RADIUS);
    const info = floorInfo(res.x, res.z, res.y, levels);
    const moved = Math.abs(res.x - p.x) > 1e-6 || Math.abs(res.z - p.z) > 1e-6;
    if (process.env.TLB_DEBUG_MOVE === '1' && !moved && (Math.abs(dx) > 0.001 || Math.abs(dz) > 0.001)) {
      console.log('[move] blocked', JSON.stringify({ x: p.x, y: p.y, z: p.z, level: p.level, dx, dz, colliders: colliders.length, levels }));
    }
    return { x: res.x, y: res.y, z: res.z, level: info.level, onStair: info.onStair, moved };
  }

  private currentColliders(): AABB[] {
    const doorOpen = new Map<string, boolean>();
    for (const [id, d] of this.state.doors) doorOpen.set(id, d.open);
    return buildColliders(doorOpen);
  }

  // -------------------------------------------------------------------------
  // Classic AI ghost (V0.1 — unchanged behaviour)
  // -------------------------------------------------------------------------

  private impact(x:number,y:number,z:number,level:LevelId,source:string,kind:'snap'|'clank'|'thud'){
    const s=this.state,t=s.matchTime,heavy=kind!=='thud',snap=kind==='snap';
    this.noise.at(heavy?'dropHeavy':'dropSmall',{x,y,z,level},source,t,snap?2.4:heavy?1.65:2.1);
    this.broadcast('event',{event:'impactSound',x,y,z,source,kind});
    if(this.ward?.gone||s.mode==='hunt'||(!snap&&t<this.nextImpact))return;
    if(this.coach){this.coach.hearSnare(x,z);return}
    const brain=this.ghostCtl?.brain;
    if(!brain||!this.ghostCtl?.aiActive)return;
    const same=level===brain.level;
    const radius=(snap?40:heavy?26:16)*(same?this.hasLOS(x,z,brain.x,brain.z,level)?1:.72:.5);
    if(Math.hypot(brain.x-x,brain.z-z,brain.y-y)>radius)return;
    if(brain.followImpact(x,z,level))this.nextImpact=t+1.4;
  }

  private updateSnares(){
    const s=this.state,t=s.matchTime,g=s.ghost;
    let changed=false;
    for(let i=this.snares.length-1;i>=0;i--){
      const trap=this.snares[i];
      if(t>=trap.expires){this.snares.splice(i,1);changed=true;continue}
      for(const [id,p] of s.players){
        if(!catches(trap,p,t)||!this.hasLOS(p.x,p.z,trap.x,trap.z,p.level))continue;
        this.snares.splice(i,1);changed=true;
        p.snaredUntil=t+GHOST_PLAYER.TRAP_SLOW_DURATION;
        this.trapSlow.set(id,GHOST_PLAYER.TRAP_SLOW_DURATION);
        this.impact(trap.x,trap.y,trap.z,trap.level as LevelId,id,'snap');
        this.clients.find(c=>c.sessionId===id)?.send('event',{event:'trapTriggered',x:trap.x,z:trap.z,effect:'snare'});
        break;
      }
    }
    if(changed)s.escape.snares=JSON.stringify(this.snares);
    if(t<this.nextSnare||this.ward?.gone||this.snares.length>=3||!g.visible)return;
    this.nextSnare=t+1;
    if(![SpiritState.PATROL,SpiritState.SEARCH,SpiritState.INVESTIGATE].includes(g.state))return;
    const {x,y,z,level}=g;
    const close=(p:{x:number,z:number},r:number)=>Math.hypot(p.x-x,p.z-z)<r;
    if([...s.players.values()].some(p=>p.connected&&p.level===level&&close(p,4.5))||
       this.snares.some(a=>a.level===level&&close(a,7)))return;
    if(this.coach){
      if(y!==0||this.coach.j.seats.length||close({x:53,z:48},5))return;
    }else{
      if(Math.abs(y-LEVEL_BY_ID[level as LevelId].y)>.05||!isWalkableAt(level as LevelId,x,z)||
        STAIRS.some(a=>x>a.rect.minX-1&&x<a.rect.maxX+1&&z>a.rect.minZ-1&&z<a.rect.maxZ+1)||
        ALL_DOORS.some(d=>d.level===level&&close(d,1.65))||
        HIDE_SPOTS.some(h=>h.level===level&&close(h,1.8))||
        [pad,...Object.values(station)].some(q=>close(q,3)))return;
    }
    const walls=this.coach?blocks:level==='ground'?STATIC_COLLIDERS:LEVEL_WALLS.filter(w=>w.level===level);
    if(walls.some(w=>x>w.minX-.58&&x<w.maxX+.58&&z>w.minZ-.58&&z<w.maxZ+.58))return;
    g.bendUntil=t+.85;
    if(!this.coach)this.ghostCtl?.brain.hold(.8);
    this.broadcast('event',{event:'propSound',kind:'setTrap',x,y,z});
    this.snares.push({x,y,z,level,arm:t+2.5,expires:t+90});
    this.nextSnare=t+(s.difficulty==='story'?55:30)+this.rng.range(0,15);
    s.escape.snares=JSON.stringify(this.snares);
  }

  private updateGhost(dt: number): void {
    // Reinforcement damage resets once the ghost abandons the door for a while.
    for(const [id,h] of this.braceHits)if(this.state.matchTime-h.at>1.1){
      const ds=this.state.doors.get(id);if(ds)ds.braceDamage=0;
      this.braceHits.delete(id);
    }
    const state = this.state;
    const ctl = this.ghostCtl!;
    const brain = ctl.brain;
    if(!this.rotorHeard&&this.service?.eta>0&&state.matchTime>=this.service.eta-15){
      this.rotorHeard=true;
      this.noise.at('schoolBell',{x:pad.x,y:LEVEL_BY_ID.roof.y,z:pad.z,level:'roof'},'rotor',state.matchTime,1.6);
    }
    const view = this.ghostWorld();
    const events = ctl.update(dt, view);
    const g = state.ghost;

    // Identity + readable intent are public: the HUD needs them to say what is
    // out there without ever revealing where it is.
    g.ghostType = ctl.ghost;
    g.personality = ctl.personality;
    g.x = brain.x;
    g.z = brain.z;
    g.y = brain.y;
    g.level = brain.level;
    g.yaw = brain.yaw;
    g.speed = brain.speed;
    g.state = brain.state;
    g.stateName = GHOST_STATE_NAMES[brain.state] ?? 'PATROL';
    g.intent = brain.intent;
    g.visible = brain.visible;
    g.targetId = brain.targetId;
    g.observed = this.observation.isObserved();
    g.silent = state.matchTime < this.ghostSilentUntil || brain.silentApproach;

    this.applyGhostEventsV4(events, brain);
    // Only touch props within arm's reach. This sound cannot attract its own source.
    const t=state.matchTime;
    if(g.state===SpiritState.PATROL&&g.visible&&g.level==='ground'&&t>=this.nextHauntProp&&t>g.bendUntil&&t>g.reachUntil){
      this.nextHauntProp=t+.6;
      let kind:'window'|'deskBell'|'piano'|undefined;
      let x=0,z=0;
      const prop=lures.find(q=>Math.hypot(g.x-q.x,g.z-q.z)<2.1);
      if(prop){kind=prop.id;x=prop.x;z=prop.z}
      else if(Math.abs(g.z)>20){
        const pane=(g.z<0?[-27,-21,-11,-5,5,11,21,27]:[-24,24]).find(v=>Math.abs(g.x-v)<1.2);
        if(pane!==undefined){kind='window';x=pane;z=Math.sign(g.z)*21.82}
      }
      if(kind&&this.hasLOS(g.x,g.z,x,z,'ground')&&this.rng.next()<.56){
        this.nextHauntProp=t+this.rng.range(24,46);
        brain.hold(.51);g.reachUntil=t+.47;
        this.broadcast('event',{event:'propSound',kind,x,y:kind==='window'?1.8:1,z});
      }
    }
  }

  /**
   * Apply the brain's events. This is where supernatural intent becomes
   * authoritative world state: doors, teleports, ability windows, decoys,
   * warnings, attacks. The brain itself never writes the schema.
   */
  private applyGhostEventsV4(events: readonly GhostEventV4[], brain = this.ghostCtl?.brain): void {
    const state = this.state;
    for (const ev of events) {
      switch (ev.type) {
        case 'doorOpened': {
          const ds = state.doors.get(ev.doorId);
          if (ds && !ds.open && !ds.cursed && !ds.locked) {
            const door=getDoor(ev.doorId);
            if(ds.brace===1){
              if(!brain||!door||brain.level!==door.level||Math.hypot(brain.x-door.x,brain.z-door.z)>1.8)break;
              const now=state.matchTime;
              const prev=this.braceHits.get(door.id);
              const elapsed=prev?Math.max(0,Math.min(.2,now-prev.at)):0;
              ds.braceDamage=Math.min(1,ds.braceDamage+elapsed/BRACE_BREAK_SECONDS);
              const hit=prev?.lastSound??-100;
              this.braceHits.set(door.id,{at:now,lastSound:hit});
              if(now-hit>=.8){
                this.braceHits.get(door.id)!.lastSound=now;
                this.broadcast('event',{event:'braceSound',doorId:door.id,action:'hit'});
              }
              if(ds.braceDamage<1)break;
              ds.brace=2;this.braceHits.delete(door.id);
              this.broadcast('event',{event:'braceSound',doorId:door.id,action:'break'});
            }
            ds.open = true;
            if(door){
              state.ghost.reachUntil=state.matchTime+.47;
              this.broadcast('event',{event:'propSound',kind:'door',x:door.x,z:door.z,y:brain?.y??0});
            }
            this.noise.at('doorSlam', { x: brain?.x ?? 0, y: brain?.y ?? 0, z: brain?.z ?? 0, level: (brain?.level ?? 'ground') as LevelId }, '', state.matchTime, 1.2);
          }
          break;
        }
        case 'cupboardWarning':
          this.broadcast('event',{event:'cupboardWarning',targetId:ev.targetId});
          break;
        case 'caughtHiding': {
          const p=state.players.get(ev.targetId), spot=hideSpotById(ev.spotId), hs=state.hideSpots.get(ev.spotId);
          if(!brain || !spot || !p?.connected || p.hidingSpotId!==spot.id || hs?.occupant!==ev.targetId ||
             brain.level!==spot.level || Math.hypot(brain.x-spot.standX,brain.z-spot.standZ)>1.45 ||
             !this.hasLOS(brain.x,brain.z,spot.standX,spot.standZ,spot.level))break;
          hs.occupant=''; hs.busy=true;
          p.hidingSpotId='';p.x=spot.standX;p.z=spot.standZ;
          this.releaseInventory(ev.targetId,p);
          p.state=PS.ELIMINATED;
          this.broadcast('event',{event:'playerEliminated',name:p.name,targetId:ev.targetId});
          this.checkEndConditions();
          break;
        }
        case 'attack':
          this.applyGhostAttack(ev.targetId);
          break;
        case 'wake':
          this.broadcast('event', {
            event: 'ghostWake',
            message: `${GHOST_TYPES[this.ghostType()].name} has woken.`,
            ghost: this.ghostType(),
          });
          break;
        case 'stateChange':
          if (ev.to === 5 || ev.to === 13) this.broadcast('event', { event: 'chaseStart', ghost: this.ghostType() });
          if (ev.to === 15) this.broadcast('event', { event: 'ghostRecovery' });
          break;
        case 'huntStart': {
          this.director.noteHuntStart(state.matchTime);
          const p = state.players.get(ev.targetId);
          if (p) this.fear.applyEvent(ev.targetId, 'hunted', { fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul, intensityMul: state.horrorIntensity });
          this.broadcast('event', {
            event: 'huntBegin',
            ghost: this.ghostType(),
            message: `${GHOST_TYPES[this.ghostType()].name} is hunting.`,
          });
          break;
        }
        case 'huntEnd': {
          this.director.noteHuntEnd(state.matchTime);
          this.fearSafeUntil = state.matchTime + DIFFICULTY_PROFILES[this.v04Difficulty].recovery;
          this.huntEscapes++;
          for (const [id, p] of state.players) {
            if (p.role === 'ghost' || p.state !== PS.ALIVE) continue;
            this.fear.applyEvent(id, 'escapedHunt', { fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul });
          }
          break;
        }
        case 'warning': {
          const g = state.ghost;
          g.warningTimer = ev.duration;
          g.warningName = ev.name;
          g.warningCue = ev.cue;
          this.broadcast('event', {
            event: 'huntWarning',
            ghost: this.ghostType(),
            warning: ev.name,
            cue: ev.cue,
            duration: ev.duration,
            message: `${ev.name}: ${ev.cue}`,
          });
          this.broadcast('event', { event: 'chaseStart', targetId:ev.targetId, ghost: this.ghostType(), warning: true });
          break;
        }
        case 'visible':
          if (brain) brain.visible = ev.visible;
          break;
        case 'ability':
          this.applyAbility(ev.ability, ev.payload);
          break;
        case 'imitationStart': {
          const gh = state.ghostHuman;
          gh.imitating = true;
          gh.imitateName = ev.name;
          gh.imitateColor = ev.color;
          break;
        }
        case 'imitationEnd': {
          const gh = state.ghostHuman;
          gh.imitating = false;
          gh.imitateName = '';
          gh.imitateColor = '';
          break;
        }
        case 'noise':
          this.noise.emit(ev.noise);
          break;
        case 'evidence':
          break;
        case 'debug':
          if (this.debugAiAllowed) console.log(`[ai] ${ev.note}`);
          break;
      }
    }
  }

  /** A single ability's world effect. */
  private applyAbility(ability: string, payload: import('../ghosts/GhostEvents.js').AbilityPayload): void {
    const state = this.state;
    switch (ability) {
      case 'lockdown': {
        // Never lock every exit: at least one door of the target's room stays free.
        const doors = (payload.doors ?? []).filter((id) => !(state.doors.get(id)?.cursed ?? false));
        const until = state.matchTime + (payload.duration ?? 7);
        for (const id of doors) this.lockdownUntil.set(id, until);
        state.lockdownCount = this.lockdownUntil.size;
        this.broadcast('event', {
          event: 'lockdown',
          doors,
          duration: payload.duration ?? 7,
          message: 'Disciplinary lockdown — classroom doors are sealed.',
        });
        break;
      }
      case 'attendance': {
        const target = payload.targetId ? state.players.get(payload.targetId) : null;
        const targetId = payload.targetId ?? '';
        this.broadcast('event', {
          event: 'attendanceCall',
          name: target?.name ?? '',
          text: payload.text ?? 'ATTENDANCE',
          message: payload.text ?? 'ATTENDANCE',
        });
        if (target) {
          this.fear.applyEvent(targetId, 'manifestation', { fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul });
          this.sendHallucination(targetId, {
            id: 'classroom_attendance',
            index: 18,
            name: 'Attendance call',
            render: 'text',
            duration: 6,
            intensity: 3,
            text: payload.text ?? '',
            x: target.x,
            y: target.y,
            z: target.z,
            level: target.level,
            room: '',
            yaw: 0,
            fear: 4,
          });
        }
        break;
      }
      case 'silence':
        this.silenceUntil = state.matchTime + (payload.duration ?? 15);
        this.broadcast('event', { event: 'silenceOrder', duration: payload.duration ?? 15, message: 'Silence. Every footstep carries.' });
        break;
      case 'powerDrain': {
        const zone = payload.zone ?? '';
        if (zone) {
          const prev = state.blackoutZones.get(zone) ?? 0;
          state.blackoutZones.set(zone, Math.max(prev, payload.duration ?? 18));
        }
        this.broadcast('event', {
          event: 'powerDrain',
          x: payload.x ?? 0,
          z: payload.z ?? 0,
          level: payload.level ?? 'ground',
          duration: payload.duration ?? 18,
          message: 'The lights are going.',
        });
        break;
      }
      case 'shadowTransition': {
        const brain = this.ghostCtl?.brain;
        if (!brain || payload.x === undefined || payload.z === undefined) break;
        // Refuse an unfair landing: never within 6 m of a survivor.
        const tooClose = [...state.players.values()].some(
          (p) => p.role !== 'ghost' && p.state === PS.ALIVE && Math.hypot(p.x - (payload.x ?? 0), p.z - (payload.z ?? 0)) < 6,
        );
        if (tooClose) break;
        brain.x = payload.x;
        brain.z = payload.z;
        brain.y = payload.y ?? brain.y;
        brain.level = (payload.level as LevelId) ?? brain.level;
        brain.nav.clear();
        this.broadcast('event', {
          event: 'shadowTransition',
          x: payload.x,
          z: payload.z,
          level: payload.level ?? 'ground',
        });
        break;
      }
      case 'lightInterference': {
        if (!payload.targetId) break;
        this.lightInterferenceUntil.set(payload.targetId, state.matchTime + (payload.duration ?? 10));
        this.clientById(payload.targetId)?.send('event', {
          event: 'lightInterference',
          duration: payload.duration ?? 10,
          message: 'Your torch stutters and dims.',
        });
        break;
      }
      case 'falseMovement':
      case 'duplicateTeammate':
      case 'falseTeammate':
      case 'distraction': {
        this.spawnDecoy(payload);
        break;
      }
      case 'phantomDoor': {
        this.broadcast('event', {
          event: 'phantomDoor',
          x: payload.x ?? 0,
          z: payload.z ?? 0,
          level: payload.level ?? 'ground',
          message: 'A door opens somewhere behind you. No door in this building is open.',
        });
        break;
      }
      case 'silentApproach':
        this.ghostSilentUntil = state.matchTime + (payload.duration ?? 8);
        break;
      case 'flickeringPresence': {
        // Observation confidence collapses: the Observer becomes hard to hold.
        this.observation.clear();
        this.broadcast('event', { event: 'flickerPresence', duration: payload.duration ?? 9 });
        break;
      }
      case 'watchersPatience': {
        const brain = this.ghostCtl?.brain;
        if (!brain || payload.x === undefined || payload.z === undefined) break;
        brain.x = payload.x;
        brain.z = payload.z;
        brain.nav.clear();
        this.broadcast('event', { event: 'observerShift', x: payload.x, z: payload.z, level: payload.level ?? brain.level });
        break;
      }
      case 'identityImitation':
        this.broadcast('event', {
          event: 'imitation',
          name: payload.text ?? '',
          copyId: payload.copyId ?? '',
          duration: payload.duration ?? 25,
        });
        break;
      case 'distortionReveal':
        this.broadcast('event', { event: 'distortionReveal', duration: payload.duration ?? 3, ghost: this.ghostType() });
        break;
      default:
        break;
    }
  }

  /** Decoys are world-visible illusions: they never collide and never attack. */
  private spawnDecoy(payload: import('../ghosts/GhostEvents.js').AbilityPayload): void {
    const state = this.state;
    const id = `decoy${this.decoySeq++}`;
    const path = payload.path ?? [];
    const spawn = { x: payload.x ?? 0, y: payload.y ?? 0, z: payload.z ?? 0, level: (payload.level ?? 'ground') as LevelId };
    this.decoys.set(id, {
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      level: spawn.level,
      look: payload.look ?? 'figure',
      copyId: payload.copyId ?? '',
      ttl: payload.duration ?? 6,
      path,
      step: 0,
      stepT: 0,
    });
    const log = new GhostEventLogState();
    log.kind = 'decoy';
    log.name = payload.look === 'teammate' ? 'duplicate' : 'figure';
    log.x = spawn.x;
    log.y = spawn.y;
    log.z = spawn.z;
    log.level = spawn.level;
    log.ttl = payload.duration ?? 6;
    log.look = payload.look ?? 'figure';
    log.copyId = payload.copyId ?? '';
    log.path = path.map((n) => `${n.x.toFixed(2)}:${n.y.toFixed(2)}:${n.z.toFixed(2)}:${n.level}`).join('|');
    state.ghostEvents.set(id, log);
    this.broadcast('event', {
      event: 'decoy',
      id,
      look: log.look,
      x: spawn.x,
      z: spawn.z,
      level: spawn.level,
      duration: log.ttl,
    });
  }

  /** tick decoys: they walk their path and expire. */
  private updateDecoys(dt: number): void {
    const state = this.state;
    for (const [id, d] of this.decoys) {
      d.ttl -= dt;
      const node = d.path[d.step];
      if (node) {
        const dx = node.x - d.x;
        const dz = node.z - d.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.4) {
          d.step++;
        } else {
          const speed = 2.4;
          const step = Math.min(dist, speed * dt);
          d.x += (dx / dist) * step;
          d.z += (dz / dist) * step;
          d.y = node.y;
          d.level = node.level;
        }
      }
      const log = state.ghostEvents.get(id);
      if (log) {
        log.x = d.x;
        log.y = d.y;
        log.z = d.z;
        log.ttl = Math.max(0, d.ttl);
      }
      if (d.ttl <= 0) {
        this.decoys.delete(id);
        state.ghostEvents.delete(id);
      }
    }
  }

  private applyGhostAttack(targetId: string): void {
    if(this.ward?.gone)return;
    const state = this.state;
    const p = state.players.get(targetId);
    if (!p || !p.connected) return;
    if (p.state !== PS.ALIVE && p.state !== PS.INJURED) return;
    // Revive protection blocks the attack.
    if ((this.protection.get(targetId) ?? 0) > 0) return;
    // Give beginners a chance to break sight and heal before a second strike.
    if (p.state === PS.ALIVE && (state.difficulty === 'story' || (state.difficulty === 'normal' && this.v04Difficulty !== 'hard'))) {
      p.state = PS.INJURED;
      p.flashlightOn = false;
      p.hidingSpotId = '';
      this.protection.set(targetId, state.difficulty === 'story' ? 8 : 3.5);
      this.broadcast('event', {event:'survivorInjured',name:p.name,targetId});
      return;
    }
    {
      p.state = PS.DOWNED;
      p.downedTimer = PLAYER.DOWNED_BLEEDOUT;
      p.reviveProgress = 0;
      p.hidingSpotId = '';
      p.flashlightOn = false;
      this.casualties++;
      this.fear.applyEvent(targetId, 'teammateDowned', { fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul });
      for (const [id, other] of state.players) {
        if (id === targetId || other.role === 'ghost' || !other.connected) continue;
        this.fear.applyEvent(id, 'teammateDowned', { fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul });
      }
      this.broadcast('event', { event: 'playerDowned', name: p.name, targetId });
      this.checkEndConditions();
    }
  }

  // -------------------------------------------------------------------------
  // V0.2 — Human ghost
  // -------------------------------------------------------------------------

  private huntWorld(): HumanGhostWorld {
    const state = this.state;
    const survivors: GhostSurvivorView[] = [];
    for (const [id, p] of state.players) {
      if (id === this.ghostSessionId) continue;
      survivors.push({
        id,
        name: p.name,
        color: p.color,
        x: p.x,
        z: p.z,
        state: p.state,
        connected: p.connected,
        hidingSpotId: p.hidingSpotId,
        protectedFromGhost: (this.protection.get(id) ?? 0) > 0 || (this.hitImmunity.get(id) ?? 0) > 0,
        slowing: (this.trapSlow.get(id) ?? 0) > 0,
      });
    }
    const doors = new Map<string, { open: boolean; locked: boolean; cursed: boolean }>();
    for (const [id, d] of state.doors) doors.set(id, { open: d.open, locked: d.locked, cursed: d.cursed });
    return {
      survivors,
      doors,
      chalkDoors: new Set(this.chalkThresholds.map((c) => c.doorId)),
      activeRevives: this.reviveChannelPositions,
      time: state.matchTime,
      settings: this.huntSettings,
      solo: state.soloBalance,
    };
  }

  private updateHumanGhost(dt: number): void {
    const state = this.state;
    const system = this.huntSystem;
    if (!system) return;
    const gh = state.ghostHuman;

    if (gh.controlled) {
      // Human input → authoritative movement.
      const input = this.ghostInput ?? { mx: 0, mz: 0, yaw: system.yaw, pitch: system.pitch, sprint: false };
      system.move(dt, input, this.huntWorld());
    } else if (this.ghostCtl?.aiActive) {
      // AI takeover: the SAME ghost keeps hunting (never a second ghost).
      this.updateGhostTakeover(dt);
    }

    const events = system.update(dt, this.huntWorld());
    this.applyGhostEvents(events);

    // Mirror into schema. Coordinates are view-filtered: writing them is
    // safe — only clients whose view contains ghostHuman receive patches.
    gh.x = system.x;
    gh.z = system.z;
    gh.yaw = system.yaw;
    gh.pitch = system.pitch;
    gh.speed = system.speed;
    gh.form = system.form;
    gh.manifestProgress = system.manifestProgress;
    gh.huntTimer = system.huntTimer;
    gh.huntWarning = system.huntWarning;
    gh.stunTimer = system.stunTimer;
    gh.attackWindup = system.attackWindup;
    gh.imitating = !!system.imitatingId;
    gh.imitateName = system.imitatingName;
    gh.imitateColor = system.imitatingColor;

    // The ghost's own player entry carries stats but never a live transform.
    const ghostPlayer = state.players.get(this.ghostSessionId);
    if (ghostPlayer) {
      ghostPlayer.statHunts = ghostPlayer.statHunts; // updated in applyGhostEvents
      ghostPlayer.speed = 0;
      ghostPlayer.moving = false;
      ghostPlayer.sprinting = false;
      ghostPlayer.flashlightOn = false;
      ghostPlayer.stamina = PLAYER.MAX_STAMINA;
    }
  }

  /**
   * AI stand-in piloting the disconnected human ghost's body.
   * V0.4: same ghost type, same personality, same brain instance as the match —
   * only the pilot changed.
   */
  private updateGhostTakeover(dt: number): void {
    const system = this.huntSystem!;
    const ctl = this.ghostCtl;
    if (!ctl || !ctl.aiActive) return;
    const events = ctl.update(dt, this.ghostWorld());
    const brain = ctl.brain;
    // The AI drives the human-ghost body directly.
    system.x = brain.x;
    system.z = brain.z;
    system.yaw = brain.yaw;
    system.speed = brain.speed;
    system.form = GhostForm.MANIFESTED;
    const gh = this.state.ghostHuman;
    gh.x = brain.x;
    gh.z = brain.z;
    gh.y = brain.y;
    gh.level = brain.level;
    gh.yaw = brain.yaw;
    gh.speed = brain.speed;
    this.applyGhostEventsV4(events, brain);
  }

  /** Apply events produced by the HumanGhostSystem. */
  private applyGhostEvents(events: ReturnType<HumanGhostSystem['update']>): void {
    const state = this.state;
    const ghostClient = this.clients.find((c) => c.sessionId === this.ghostSessionId);
    const ghostPlayer = state.players.get(this.ghostSessionId);
    for (const ev of events) {
      switch (ev.type) {
        case 'manifestStart':
          this.broadcast('event', { event: 'ghostManifested', x: this.huntSystem!.x, z: this.huntSystem!.z });
          // Nearby survivors get a recognizable warning (handled client-side
          // by distance); lights briefly fluctuate via the same event.
          break;
        case 'manifestEnd':
          this.broadcast('event', { event: 'ghostUnmanifested' });
          break;
        case 'manifestWarning':
          this.broadcast('event', { event: 'ghostManifested', x: ev.x, z: ev.z });
          break;
        case 'teleportWarning':
          // A subtle supernatural warning AT THE DESTINATION only.
          this.broadcast('event', { event: 'teleportWarning', anchorId: ev.anchorId, x: ev.x, z: ev.z });
          break;
        case 'teleportArrive':
          state.ghostHuman.x = ev.x;
          state.ghostHuman.z = ev.z;
          this.broadcast('event', { event: 'teleportArrive', x: ev.x, z: ev.z });
          break;
        case 'blackoutStart':
          state.blackoutZones.set(ev.zoneId, GHOST_PLAYER.BLACKOUT_DURATION);
          this.broadcast('event', { event: 'blackoutStart', zone: ev.zoneId, name: ev.name });
          break;
        case 'curseDoor': {
          const ds = state.doors.get(ev.doorId);
          if (ds) {
            ds.cursed = true;
            ds.cursedTimer = ev.duration;
            ds.open = false; // the door closes naturally as it locks
          }
          this.broadcast('event', { event: 'doorCursed', doorId: ev.doorId });
          break;
        }
        case 'footsteps':
          this.broadcast('event', { event: 'falseFootsteps', points: ev.points, pattern: ev.pattern });
          break;
        case 'trapPlaced':
          // Private information: only the ghost sees trap positions.
          break;
        case 'trapTriggered': {
          const target = state.players.get(ev.survivorId);
          if (target) {
            this.trapSlow.set(ev.survivorId, GHOST_PLAYER.TRAP_SLOW_DURATION);
            if (ghostPlayer) ghostPlayer.statTraps++;
          }
          // The survivor gets feedback; the ghost gets a notification.
          const victim = this.clients.find((c) => c.sessionId === ev.survivorId);
          victim?.send('event', { event: 'trapTriggered', x: ev.x, z: ev.z, effect: ev.effect });
          ghostClient?.send('noisePing', { x: ev.x, z: ev.z, kind: 'trap' });
          break;
        }
        case 'imitateStart':
          this.broadcast('event', { event: 'imitateStart', name: ev.name, color: ev.color });
          break;
        case 'imitateEnd':
          this.broadcast('event', { event: 'imitateEnd', x: ev.x, z: ev.z });
          break;
        case 'huntWarning':
          state.ghostHuman.huntWarning = this.huntSystem!.huntWarning;
          this.broadcast('event', { event: 'huntWarning' });
          break;
        case 'huntStart':
          if (ghostPlayer) ghostPlayer.statHunts++;
          this.broadcast('event', { event: 'huntStarted' });
          break;
        case 'huntEnd':
          this.broadcast('event', { event: 'huntEnded' });
          break;
        case 'recoveryEnd':
          break;
        case 'attackWindup':
          this.broadcast('event', { event: 'ghostAttackWindup', x: ev.x, z: ev.z });
          break;
        case 'attackHit':
          if (ghostPlayer) ghostPlayer.statAttacks++;
          this.applyHumanGhostHit(ev.targetId);
          break;
        case 'attackMissed':
          break;
        case 'stunned':
          this.broadcast('event', { event: 'ghostStunned', duration: ev.duration });
          break;
        case 'campWarning':
          ghostClient?.send('event', { event: 'antiCampWarning', message: ev.message });
          break;
        case 'notifyGhost':
          ghostClient?.send('event', { event: 'error', message: ev.text });
          break;
        case 'energyAward':
          break;
        default:
          break;
      }
    }
  }

  /**
   * The human ghost's successful hit. First hit → INJURED, second → DOWNED.
   * Downed survivors bleed out on the hunt rescue timer.
   */
  private applyHumanGhostHit(targetId: string): void {
    const state = this.state;
    const p = state.players.get(targetId);
    if (!p || !p.connected || p.role === 'ghost') return;
    if (p.state !== PS.ALIVE && p.state !== PS.INJURED) return;
    if ((this.protection.get(targetId) ?? 0) > 0 || (this.hitImmunity.get(targetId) ?? 0) > 0) return;
    p.hidingSpotId = '';
    p.flashlightOn = false;
    this.hitImmunity.set(targetId, GHOST_PLAYER.HIT_IMMUNITY);
    if (p.state === PS.ALIVE) {
      p.state = PS.INJURED;
      this.broadcast('event', { event: 'survivorInjured', name: p.name, targetId });
    } else {
      p.state = PS.DOWNED;
      p.downedTimer = GHOST_PLAYER.RESCUE_TIMER;
      p.reviveProgress = 0;
      this.broadcast('event', { event: 'playerDowned', name: p.name, targetId });
    }
    this.checkEndConditions();
  }

  /** Cursed doors / blackout zones / chalk thresholds tick down. */
  private updateSupernaturalWorld(dt: number): void {
    const state = this.state;

    // V0.4 — Disciplinary Lockdown. A locked-down door refuses interaction for
    // its duration and then releases itself; it is never permanent, and the
    // ability always leaves at least one usable exit (enforced where it is cast).
    if (this.lockdownUntil.size > 0) {
      const expired: string[] = [];
      for (const [doorId, until] of this.lockdownUntil) {
        const ds = state.doors.get(doorId);
        if (!ds || until <= state.matchTime) {
          expired.push(doorId);
          if (ds) ds.locked = doorId === GATE_DOOR_ID ? ds.locked : false;
        } else {
          ds.locked = true;
        }
      }
      for (const id of expired) {
        this.lockdownUntil.delete(id);
        this.broadcast('event', { event: 'lockdownEnd', doorId: id });
      }
      state.lockdownCount = this.lockdownUntil.size;
    }

    // Ghost hunt warning countdown (the HUD reads this).
    if (state.ghost.warningTimer > 0) {
      state.ghost.warningTimer = Math.max(0, state.ghost.warningTimer - dt);
      if (state.ghost.warningTimer === 0) {
        state.ghost.warningName = '';
        state.ghost.warningCue = '';
      }
    }
    state.silentUntil = Math.max(0, this.silenceUntil);

    for (const door of ALL_DOORS) {
      const ds = state.doors.get(door.id);
      if (ds && ds.cursed) {
        ds.cursedTimer -= dt;
        if (ds.cursedTimer <= 0) {
          ds.cursed = false;
          ds.cursedTimer = 0;
          this.broadcast('event', { event: 'doorUncursed', doorId: door.id });
        }
      }
    }
    if (state.blackoutZones.size > 0) {
      const ended: string[] = [];
      state.blackoutZones.forEach((remaining, zoneId) => {
        const next = remaining - dt;
        if (next <= 0) ended.push(zoneId);
        else state.blackoutZones.set(zoneId, next);
      });
      for (const zoneId of ended) {
        state.blackoutZones.delete(zoneId);
        const zone = ELECTRICAL_ZONES.find((z) => z.id === zoneId);
        this.broadcast('event', { event: 'blackoutEnd', zone: zoneId, name: zone?.name ?? zoneId });
      }
    }
    if (this.chalkThresholds.length > 0) {
      const keep: ChalkThreshold[] = [];
      for (const c of this.chalkThresholds) {
        c.ttl -= dt;
        if (c.ttl <= 0) {
          this.broadcast('event', { event: 'chalkExpired', doorId: c.doorId });
        } else {
          keep.push(c);
        }
      }
      this.chalkThresholds = keep;
    }
    // Mirror chalk thresholds into the door schema so every client can
    // render the protective line and the correct interaction prompt.
    const chalkedIds = new Set(this.chalkThresholds.map((c) => c.doorId));
    for (const door of ALL_DOORS) {
      const ds = state.doors.get(door.id);
      if (ds) ds.chalked = chalkedIds.has(door.id);
    }
    // Collect active revive channel positions (teleport + trap validation).
    this.reviveChannelPositions = [];
    for (const [sessionId, hold] of this.holds) {
      if (hold.action === 'revive') {
        const p = state.players.get(sessionId);
        if (p) this.reviveChannelPositions.push({ x: p.x, z: p.z });
      }
    }
    void this.zoneBlackoutWarned;
  }

  // -------------------------------------------------------------------------
  // V0.2 — information privacy (StateView management)
  // -------------------------------------------------------------------------

  private syncHuntViews(): void {
    const state = this.state;
    const system = this.huntSystem;
    if (!system) return;

    // 1) Is the ghost physically visible to survivors right now?
    const visible =
      system.form === GhostForm.MANIFESTED ||
      system.form === GhostForm.HUNTING ||
      system.form === GhostForm.STUNNED ||
      system.form === GhostForm.RECOVERY ||
      !!system.imitatingId;
    state.ghostHuman.visible = visible;
    if (visible !== this.ghostHumanVisibleToSurvivors) {
      this.ghostHumanVisibleToSurvivors = visible;
      const ghRef = state.ghostHuman;
      for (const client of this.clients) {
        if (!client.view) continue;
        if (client.sessionId === this.ghostSessionId) continue;
        if (visible) client.view.add(ghRef);
        else client.view.remove(ghRef);
      }
    }

    // 2) Which survivors can the ghost player currently perceive?
    const ghostClient = this.clients.find((c) => c.sessionId === this.ghostSessionId);
    if (!ghostClient || !ghostClient.view || !state.ghostHuman.controlled) return;
    const sight = GHOST_PLAYER.SIGHT_RANGE;
    const blockersBase: AABB[] = [...WALL_AABBS];
    for (const [id, dv] of state.doors) {
      if (dv.open) continue;
      const d = getDoor(id);
      if (d) blockersBase.push(doorAABBOf(d));
    }
    for (const [id, p] of state.players) {
      if (id === this.ghostSessionId) continue;
      const d = Math.hypot(p.x - system.x, p.z - system.z);
      let detectable = false;
      if (p.connected && d <= sight) {
        if (p.hidingSpotId) {
          // Hidden survivors: only detectable when extremely close.
          detectable = d <= 2.2;
        } else {
          detectable = d <= 3 || hasLineOfSight(system.x, system.z, p.x, p.z, blockersBase);
        }
      }
      const was = this.survivorVisSent.get(id) ?? false;
      if (detectable !== was) {
        this.survivorVisSent.set(id, detectable);
        if (detectable) ghostClient.view.add(p);
        else ghostClient.view.remove(p);
        ghostClient.send('survivorVisibility', { id, visible: detectable });
      }
    }
  }

  /** Private supernatural state → the ghost player only, ~10/s. */
  private sendGhostPrivateToGhost(): void {
    const system = this.huntSystem;
    if (!system) return;
    const ghostClient = this.clients.find((c) => c.sessionId === this.ghostSessionId);
    if (!ghostClient) return;
    ghostClient.send('ghostPrivate', system.snapshotFor(this.huntWorld()));
  }

  private sendGhostPrivate(client: Client): void {
    const system = this.huntSystem;
    if (!system) return;
    client.send('ghostPrivate', system.snapshotFor(this.huntWorld()));
  }

  // -------------------------------------------------------------------------
  // Interactions
  // -------------------------------------------------------------------------

  private handleInteract(sessionId: string, action: string, targetId: string): void {
    const state = this.state;
    const p = state.players.get(sessionId);
    if (!p || !p.connected) return;
    if (state.matchState !== MatchState.PLAYING) return;
    if(action==='free'||action==='lure'){
      if(state.mode==='hunt'||p.role==='ghost'||p.hidingSpotId||![PS.ALIVE,PS.INJURED].includes(p.state))return;
      const t=state.matchTime;
      if(action==='free'){
        const q=state.players.get(targetId);
        if(!q||q===p||!q.connected||q.snaredUntil<=t||!q.snaredUntil||q.level!==p.level||
          Math.abs(q.y-p.y)>.9||Math.hypot(q.x-p.x,q.z-p.z)>2.2||!this.hasLOS(p.x,p.z,q.x,q.z,p.level))return;
        q.snaredUntil=0;this.trapSlow.delete(targetId);
        this.broadcast('event',{event:'propSound',kind:'free',x:q.x,y:q.y,z:q.z});
        return;
      }
      const q=lures.find(a=>a.id===targetId);
      if(!q||state.escape.coach||p.level!=='ground'||Math.abs(p.y)>.5||Math.hypot(q.x-p.x,q.z-p.z)>2.25||
        !this.hasLOS(p.x,p.z,q.x,q.z,p.level)||(this.propReady.get(q.id)??0)>t)return;
      this.propReady.set(q.id,t+9);
      this.noise.at(q.id==='deskBell'?'schoolBell':'distractor',{...q,y:0,level:'ground'},sessionId,t,q.id==='deskBell'?1:1.4);
      this.broadcast('event',{event:'propSound',kind:q.id,x:q.x,y:1,z:q.z});
      return;
    }
    if(state.escape.coach)return;
    if(state.escape.dawn && (action==='terminal'||action==='bus'||targetId===GATE_DOOR_ID))return;
    if(this.extractionMode==='helicopter'&&(action==='bus'||targetId===GATE_DOOR_ID)){
      this.sendError(sessionId,'Helicopter Escape uses the south rooftop. The main gate is sealed.');
      return;
    }
    if (action === 'terminal') {
      this.tryTerminal(sessionId, p);
      return;
    }
    if (action === 'bus') {
      this.handleBusAction(sessionId, p, targetId || 'board');
      return;
    }

    // The human ghost's own interactions (manifested: doors only).
    if (state.mode === 'hunt' && sessionId === this.ghostSessionId) {
      this.handleGhostInteract(sessionId, action, targetId);
      return;
    }

    if (p.state === PS.ELIMINATED || p.state === PS.ESCAPED) return;

    switch (action) {
      case 'door': {
        const door = getDoor(targetId);
        const ds = state.doors.get(targetId);
        if (!door || !ds) return;
        if (door.isGate && !ds.locked) return;
        if (ds.locked) {
          if (door.id === GATE_DOOR_ID) {
            this.sendError(sessionId, gateBlocker(this.prog) || 'The gate is already open.');
            break;
          }
          this.sendError(sessionId, 'This door is locked.');
          return;
        }
        if (ds.cursed) {
          this.sendError(sessionId, 'THE DOOR IS CURSED');
          return;
        }
        if (door.needsPower && !state.powerOn) {
          this.sendError(sessionId, 'This door needs power.');
          return;
        }
        // V0.5.2 — vertical position is validated before distance, so a player
        // standing under a first-floor door cannot operate it from the ground.
        const gate = canOperateDoor(door, { x: p.x, y: p.y, z: p.z }, { extraRadius: PLAYER.INTERACT_RANGE - DOOR_INTERACT_RANGE });
        if (!gate.ok) {
          if (gate.reason === 'wrong-floor') this.sendError(sessionId, 'You are on the wrong floor for that door.');
          return;
        }
        if(ds.brace===1)return;
        ds.open = !ds.open;
        // Noise attracts the ghost (AI investigates / human perceives approx.).
        this.noise.at(p.crouching?'doorSlow':'doorSlam',{x:door.x,y:door.y,z:door.z,level:door.level},sessionId,state.matchTime,p.crouching?.7:ds.open?.62:1);
        this.huntSystem?.perceiveNoise(door.x, door.z, 'door', state.matchTime, null);
        break;
      }

      case 'pickup': {
        const item = state.items.get(targetId);
        if (!item || !item.active || item.holderId) return;
        if (p.inventory.length >= INVENTORY_SLOTS) {
          this.sendError(sessionId, 'Inventory is full.');
          return;
        }
        if (Math.hypot(item.x - p.x, item.z - p.z) > PLAYER.INTERACT_RANGE) return;
        // V0.5.2 — a survivor on the ground floor cannot grab a first-floor fuse.
        if ((item.level || 'ground') !== p.level) return;
        if (Math.abs((item.y ?? 0) - p.y) > 1.6) return;
        if (!this.hasLOS(p.x, p.z, item.x, item.z, p.level)) return;
        item.holderId = sessionId;
        p.inventory.push(targetId);
        p.itemsCollected++;
        // V0.5.2 — the fuse spine and the crowbar are part of the escape state.
        if (item.type === ItemType.FUSE) {
          this.prog = { ...this.prog, fusesHeld: this.prog.fusesHeld + 1, fusesWorld: Math.max(0, this.prog.fusesWorld - 1) };
          this.syncProgression();
        } else if (item.type === ItemType.CROWBAR && !this.prog.crowbarFound) {
          this.prog = { ...this.prog, crowbarFound: true };
          this.syncProgression();
          this.broadcast('event', { event: 'objective', message: 'Crowbar taken.' });
        }
        this.broadcast('event', { event: 'itemPicked', name: p.name, item: ITEM_NAMES[item.type] });
        break;
      }

      case 'drop': {
        const itemId = targetId || p.inventory[p.inventory.length - 1];
        if (!itemId) return;
        const item = state.items.get(itemId);
        if (!item || item.holderId !== sessionId) return;
        this.releaseItem(itemId,sessionId,p);
        this.syncProgression();
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        // Dropped objects make noise.
        const metal=[ItemType.CROWBAR,ItemType.GATE_KEY,ItemType.FUSE].includes(item.type);
        this.impact(item.x,item.y,item.z,p.level as LevelId,sessionId,metal?'clank':'thud');
        this.huntSystem?.perceiveNoise(item.x, item.z, 'drop', state.matchTime, `drop:${sessionId}`);
        break;
      }

      case 'hide': {
        // V0.5.3 — hiding is a physical 0.6–1.0 s transition, not a teleport. The
        // spot's own profile decides how long the door takes and how well it covers
        // you; occupancy is enforced here so two survivors can never share a cupboard.
        if (p.hidingSpotId) {
          const spot = hideSpotById(p.hidingSpotId);
          const hs = state.hideSpots.get(p.hidingSpotId);
          this.ghostCtl?.brain.forgetEntry(sessionId);
          if(spot){p.x=spot.standX;p.z=spot.standZ;}
          p.hidingSpotId = '';
          if (hs) {
            hs.occupant = '';
            hs.busy = true;
          }
          if (spot) this.huntSystem?.perceiveNoise(spot.x, spot.z, 'cupboard', state.matchTime, null);
          break;
        }
        if(state.escape.dawn && (this.shelter.get(sessionId)??0)>25){
          this.sendError(sessionId,'Stay outside for a moment');
          return;
        }
        const spot = this.resolveHideSpot(targetId);
        if (!spot) return;
        const hs = state.hideSpots.get(spot.id);
        if (p.state === PS.DOWNED || p.state === PS.ELIMINATED) return;
        // Occupancy counts the survivor who is mid-transition too, so a spot can
        // never be entered twice in the same second.
        let occupants = 0;
        for (const other of state.players.values()) {
          if (other.hidingSpotId === spot.id) occupants++;
        }
        if (hs?.occupant) occupants = Math.max(occupants, 1);
        const verdict = canEnterHide(
          spot,
          { x: p.x, z: p.z, level: p.level || 'ground', hiding: false },
          occupants,
        );
        if (verdict !== 'ok') {
          if (verdict === 'occupied') this.sendError(sessionId, 'Someone is already hiding there.');
          else if (verdict === 'wrong-floor') this.sendError(sessionId, 'That hiding place is on another floor.');
          else if (verdict === 'too-far') this.sendError(sessionId, 'Get closer to that hiding place.');
          return;
        }
        if(!this.hasLOS(p.x,p.z,spot.standX,spot.standZ,spot.level))return;
        const brain=this.ghostCtl?.aiActive ? this.ghostCtl.brain : null;
        if(brain && this.hasLOS(brain.x,brain.z,p.x,p.z,spot.level))
          brain.watchEntry(sessionId,p,spot,state.matchTime);
        p.hidingSpotId = spot.id;
        p.x = spot.x;
        p.z = spot.z;
        p.yaw = spot.yaw;
        p.flashlightOn = false;
        if (hs) {
          hs.occupant = sessionId;
          hs.busy = true;
        }
        this.huntSystem?.perceiveNoise(spot.x, spot.z, 'cupboard', state.matchTime, null);
        break;
      }

      case 'battery': {
        const itemId = p.inventory.find((id) => state.items.get(id)?.type === ItemType.BATTERY);
        if (!itemId) {
          this.sendError(sessionId, 'No battery in inventory.');
          return;
        }
        const item = state.items.get(itemId)!;
        item.active = false;
        item.holderId = '';
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        p.battery = 100;
        break;
      }

      case 'medkit': {
        const itemId = p.inventory.find((id) => state.items.get(id)?.type === ItemType.MEDKIT);
        if (!itemId) {
          this.sendError(sessionId, 'No medical kit in inventory.');
          return;
        }
        const item = state.items.get(itemId)!;
        item.active = false;
        item.holderId = '';
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        // V0.2: the kit also restores an injured survivor to healthy.
        if (p.state === PS.INJURED) p.state = PS.ALIVE;
        p.exhausted=false;p.stamina = PLAYER.MAX_STAMINA;
        this.sendError(sessionId, 'Medical kit used.');
        break;
      }

      // ---- V0.2 defensive equipment (all server-validated) ----
      case 'flash': {
        if (state.mode !== 'hunt' || !this.huntSystem) return;
        const itemId = p.inventory.find((id) => state.items.get(id)?.type === ItemType.FLASH);
        if (!itemId) {
          this.sendError(sessionId, 'No emergency flash in inventory.');
          return;
        }
        const system = this.huntSystem;
        const dist = Math.hypot(system.x - p.x, system.z - p.z);
        const facingGhost = (() => {
          if (dist < 0.01) return true;
          const fx = -Math.sin(p.yaw);
          const fz = -Math.cos(p.yaw);
          return ((system.x - p.x) / dist) * fx + ((system.z - p.z) / dist) * fz > 0.3;
        })();
        const eligibleForm =
          system.form === GhostForm.MANIFESTED ||
          system.form === GhostForm.HUNTING ||
          system.form === GhostForm.STUNNED ||
          system.form === GhostForm.RECOVERY ||
          !!system.imitatingId;
        if (!eligibleForm || dist > 7 || !facingGhost || !this.hasLOS(p.x, p.z, system.x, system.z)) {
          this.sendError(sessionId, 'The flash needs a manifested ghost in front of you (7 m).');
          return;
        }
        const item = state.items.get(itemId)!;
        item.active = false;
        item.holderId = '';
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        const events: ReturnType<HumanGhostSystem['update']> = [];
        system.stun(GHOST_PLAYER.STUN_DURATION, events);
        this.applyGhostEvents(events);
        this.broadcast('event', { event: 'flashUsed', name: p.name });
        break;
      }

      case 'chalk': {
        if (state.mode !== 'hunt') return;
        const itemId = p.inventory.find((id) => state.items.get(id)?.type === ItemType.CHALK);
        if (!itemId) {
          this.sendError(sessionId, 'No protective chalk in inventory.');
          return;
        }
        // Nearest eligible doorway (not the main gate) within reach.
        const best = nearestDoor(
          { x: p.x, y: p.y, z: p.z },
          (d: { isGate: boolean }) => !d.isGate,
        );
        if (!best) {
          this.sendError(sessionId, 'Use the chalk in a doorway.');
          return;
        }
        if (this.chalkThresholds.some((c) => c.doorId === best!.id)) {
          this.sendError(sessionId, 'This doorway is already protected.');
          return;
        }
        const item = state.items.get(itemId)!;
        item.active = false;
        item.holderId = '';
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        this.chalkThresholds.push({ doorId: best.id, x: best.x, z: best.z, ttl: 25 });
        this.broadcast('event', { event: 'chalkPlaced', doorId: best.id });
        break;
      }

      case 'distractor': {
        const itemId = p.inventory.find((id) => state.items.get(id)?.type === ItemType.DISTRACTOR);
        if (!itemId) {
          this.sendError(sessionId, 'No distraction device in inventory.');
          return;
        }
        const item = state.items.get(itemId)!;
        item.active = false;
        item.holderId = '';
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        // The device lands ~4 m ahead and knocks echo ~12 m away from the
        // thrower — misleading for both the AI and the human ghost.
        const dx = p.x - Math.sin(p.yaw) * 4;
        const dz = p.z - Math.cos(p.yaw) * 4;
        const nx = p.x - Math.sin(p.yaw) * 12;
        const nz = p.z - Math.cos(p.yaw) * 12;
        this.noise.at('distractor',{x:nx,y:p.y,z:nz,level:p.level as LevelId},sessionId,state.matchTime,1.35);
        this.huntSystem?.perceiveNoise(nx, nz, 'distraction', state.matchTime, null);
        this.broadcast('event', { event: 'distractorThrown', x: dx, z: dz });
        break;
      }

      default:
        break;
    }
  }

  /** Manifested ghost: open/close a nearby door (physical interaction). */
  private handleGhostInteract(sessionId: string, action: string, targetId: string): void {
    const state = this.state;
    const system = this.huntSystem;
    if (!system) return;
    if (action !== 'door') return;
    if (system.form !== GhostForm.MANIFESTED && system.form !== GhostForm.HUNTING) {
      this.sendError(sessionId, 'The spirit form cannot touch doors. Manifest first.');
      return;
    }
    const door = getDoor(targetId);
    const ds = state.doors.get(targetId);
    if (!door || !ds || ds.locked || ds.cursed) return;
    if (!canOperateDoor(door, { x: system.x, y: door.y, z: system.z }, { extraRadius: 3.2 - DOOR_INTERACT_RANGE }).ok) return;
    ds.open = !ds.open;
    this.huntSystem?.perceiveNoise(door.x, door.z, 'door', state.matchTime, null);
  }

  /** Timed (hold-E) interactions, progressed each tick. */
  private assistTarget(sessionId:string,hold:HoldState){
    const p=this.state.players.get(sessionId);
    const [id,itemId,...extra]=hold.targetId.split('|');
    const q=this.state.players.get(id),item=this.state.items.get(itemId);
    if(extra.length||id===sessionId||!p||!q||!item||!item.active||
      item.holderId!==sessionId||!p.inventory.includes(itemId)||
      !canAssist(p,q)||!p.crouching||p.moving||!this.hasLOS(p.x,p.z,q.x,q.z,p.level))return null;
    if(hold.action==='assistHeal'&&(item.type!==ItemType.MEDKIT||q.state!==PS.INJURED))return null;
    if(hold.action==='assistCharge'&&(item.type!==ItemType.BATTERY||q.battery>70))return null;
    if(hold.action==='giveItem'&&q.inventory.length>=INVENTORY_SLOTS)return null;
    return {p,q,item,id,itemId};
  }

  private updateHolds(dt: number): void {
    const state = this.state;
    for (const [sessionId, hold] of this.holds) {
      const p = state.players.get(sessionId);
      if (!p || !p.connected || p.state === PS.ELIMINATED || p.state === PS.ESCAPED || p.hidingSpotId) {
        if(hold.action==='revive'){const target=state.players.get(hold.targetId);if(target)target.reviveProgress=0;}
        this.holds.delete(sessionId);
        continue;
      }
      if (p.level !== 'ground' && ['fuse','repair','start','powerSwitch','chain','gate'].includes(hold.action)) {
        this.holds.delete(sessionId);
        continue;
      }
      let valid = true;
      let duration = 1;
      const huntMode = state.mode === 'hunt';
      const soloRepairMul = huntMode && state.soloBalance ? GHOST_PLAYER.SOLO_REPAIR_TIME_MUL : 1;

      switch (hold.action) {
        case 'brace':
        case 'unbrace': {
          const door=getDoor(hold.targetId),ds=state.doors.get(hold.targetId);
          duration=hold.action==='brace'?BRACE_SECONDS:UNBRACE_SECONDS;
          valid=state.mode!=='hunt'&&!!door&&!!ds&&canBrace(door)&&!ds.open&&!ds.locked&&!ds.cursed&&
            ds.brace===(hold.action==='brace'?0:1)&&p.level===door.level&&
            (p.state===PS.ALIVE||p.state===PS.INJURED)&&p.crouching&&!p.moving&&
            canOperateDoor(door,{x:p.x,y:p.y,z:p.z}).ok;
          break;
        }
        case 'vent': {
          const vent=ventById(hold.targetId);
          duration=VENT_SECONDS;
          valid=state.mode!=='hunt'&&!!vent&&nearVent(p,vent)&&p.crouching&&!p.moving&&
            (p.state===PS.ALIVE||p.state===PS.INJURED)&&p.passageReadyAt<=state.matchTime&&
            this.hasLOS(p.x,p.z,vent.x,vent.z,'ground');
          break;
        }
        case 'doorQuiet': {
          // V0.5.3 — holding a door instead of tapping it lifts the latch and eases
          // the leaf open. It takes longer, but the school barely hears it.
          duration = DOOR_QUIET_SECONDS;
          const door = getDoor(hold.targetId) ?? ALL_DOORS.find((d) => d.id === hold.targetId);
          const ds = door ? state.doors.get(door.id) : undefined;
          valid = !!door && !!ds && !door.isGate && !ds.locked && !ds.cursed && ds.brace!==1 &&
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            canOperateDoor(door, { x: p.x, y: p.y, z: p.z }).ok;
          break;
        }
        case 'fuse': {
          // One second per socket, and only from a fuse actually in hand.
          duration = FUSE_INSTALL_SECONDS;
          const hasFuse = p.inventory.some((id) => state.items.get(id)?.type === ItemType.FUSE);
          valid =
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            hasFuse &&
            this.prog.fusesInstalled < FUSES_REQUIRED &&
            Math.hypot(GENERATOR_POS.x - p.x, GENERATOR_POS.z - p.z) <= PLAYER.INTERACT_RANGE + 0.8;
          break;
        }
        case 'repair': {
          // The canonical repair is driven by updateProgression() with the real
          // number of cooperating survivors (7 s solo → 5 s → 4 s).
          duration = 1e9;
          valid =
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            this.service.wire && canRepair(this.prog) &&
            Math.hypot(GENERATOR_POS.x - p.x, GENERATOR_POS.z - p.z) <= PLAYER.INTERACT_RANGE + 0.8;
          if (valid) this.huntSystem?.perceiveNoise(GENERATOR_POS.x, GENERATOR_POS.z, 'repair', state.matchTime, null);
          break;
        }
        case 'start': {
          duration = GENERATOR_START_SECONDS;
          valid =
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            this.prog.generatorPhase === 'REPAIRED' &&
            Math.hypot(GENERATOR_POS.x - p.x, GENERATOR_POS.z - p.z) <= PLAYER.INTERACT_RANGE + 0.8;
          break;
        }
        case 'powerSwitch': {
          duration = POWER_SWITCH_SECONDS;
          valid =
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            this.service.breaker && generatorRunning(this.prog) &&
            !this.prog.mainPowerRestored &&
            Math.hypot(TheLastBellRoom.POWER_PANEL.x - p.x, TheLastBellRoom.POWER_PANEL.z - p.z) <= PLAYER.INTERACT_RANGE + 1.2;
          break;
        }
        case 'chain': {
          duration = CHAIN_REMOVE_SECONDS;
          valid =
            this.extractionMode!=='helicopter' &&
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            !this.prog.chainRemoved &&
            this.hasCrowbar(p) &&
            Math.hypot(GATE_POS.x - p.x, GATE_POS.z - p.z) <= PLAYER.INTERACT_RANGE + 1.8;
          if (valid) this.huntSystem?.perceiveNoise(GATE_POS.x, GATE_POS.z, 'door', state.matchTime, null);
          break;
        }
        case 'assistHeal':case 'assistCharge':case 'giveItem': {
          duration=ASSIST_SECONDS[hold.action as AssistAction];
          valid=!!this.assistTarget(sessionId,hold);
          break;
        }
        case 'revive': {
          duration = PLAYER.REVIVE_TIME;
          if (huntMode && !state.revivalEnabled) {
            valid = false;
            break;
          }
          const target = state.players.get(hold.targetId);
          valid =
            !!target && canAssist(p,target,true) && this.hasLOS(p.x,p.z,target.x,target.z,p.level);
          if (valid && target) {
            // Reviving is risky and loud.
            this.huntSystem?.perceiveNoise(target.x, target.z, 'revive', state.matchTime, null);
          }
          break;
        }
        case 'selfRevive': {
          // V0.2 two-player self-recovery opportunity.
          duration = GHOST_PLAYER.SOLO_SELF_REVIVE_TIME;
          valid =
            huntMode &&
            state.soloBalance &&
            p.state === PS.DOWNED &&
            p.selfRevives > 0;
          break;
        }
        case 'restorePower': {
          // V0.2: end blackouts early at the electrical switchboard.
          duration = GHOST_PLAYER.BLACKOUT_RESTORE_TIME;
          valid =
            huntMode &&
            state.blackoutZones.size > 0 &&
            Math.hypot(31.4 - p.x, 1.5 - p.z) <= PLAYER.INTERACT_RANGE + 1.2;
          break;
        }
        case 'search': {
          const spot = this.state.searchables.get(hold.targetId);
          const meta = this.world.searchables.find((w) => w.id === hold.targetId);
          duration = meta?.seconds ?? 1.6;
          valid =
            !!spot &&
            !!meta &&
            !spot.opened &&
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            Math.hypot(spot.x - p.x, spot.z - p.z) <= PLAYER.INTERACT_RANGE + 1.4 &&
            Math.abs((spot.y ?? 0) - p.y) <= 1.8;
          if (spot) spot.progress = Math.min(1, hold.progress);
          break;
        }
        case 'gate': {
          // The motor button: exactly two requirements, no key (design 3.6).
          duration = GATE_ACTIVATE_SECONDS;
          const atGate = Math.hypot(GATE_POS.x - p.x, GATE_POS.z - p.z) <= PLAYER.INTERACT_RANGE + 1.6;
          valid =
            this.extractionMode!=='helicopter' &&
            (p.state === PS.ALIVE || p.state === PS.INJURED) &&
            atGate &&
            this.service.gate===this.paths.gate.length && this.service.latch && canOpenGate(this.prog);
          break;
        }
        default:
          valid = false;
      }

      if (!valid) {
        if (hold.action === 'chain' && !this.prog.chainRemoved) this.prog = cancelChain(this.prog).state;
        if (hold.action === 'revive') {
          const target = state.players.get(hold.targetId);
          if (target) target.reviveProgress = 0;
        }
        this.holds.delete(sessionId);
        continue;
      }

      hold.progress += dt / duration;

      if (hold.action === 'revive') {
        const target = state.players.get(hold.targetId)!;
        target.reviveProgress = Math.min(1, hold.progress);
      }

      if (hold.progress >= 1) {
        this.completeHold(sessionId, hold);
        this.holds.delete(sessionId);
      }
    }
  }

  private completeHold(sessionId: string, hold: HoldState): void {
    const state = this.state;
    const p = state.players.get(sessionId);
    if (!p) return;

    switch (hold.action) {
      case 'brace':
      case 'unbrace': {
        const ds=state.doors.get(hold.targetId),door=getDoor(hold.targetId);
        if(!ds||!door||!canBrace(door)||ds.open||ds.locked||ds.cursed||ds.brace!==(hold.action==='brace'?0:1))break;
        ds.brace=hold.action==='brace'?1:0;ds.braceDamage=0;this.braceHits.delete(door.id);
        this.broadcast('event',{event:'braceSound',doorId:door.id,action:hold.action==='brace'?'place':'remove'});
        this.noise.at('doorSlam',{x:door.x,y:door.y,z:door.z,level:door.level},sessionId,state.matchTime,.45);
        break;
      }
      case 'vent': {
        const vent=ventById(hold.targetId);
        if(!vent||!nearVent(p,vent)||p.passageReadyAt>state.matchTime)break;
        const dest=ventExit(vent);
        // A short fixed passage between two level-validated points. No keys or
        // generator state are changed. No damage immunity is granted.
        this.broadcast('event',{event:'ventSound',x:vent.x,z:vent.z,targetId:sessionId,exit:false});
        this.noise.at('openCupboard',{x:vent.x,y:0,z:vent.z,level:'ground'},sessionId,state.matchTime,1);
        p.x=dest.x;p.z=dest.z;p.y=0;p.level='ground';p.speed=0;p.moving=false;
        p.passageReadyAt=state.matchTime+VENT_COOLDOWN;
        this.broadcast('event',{event:'ventSound',x:dest.x,z:dest.z,targetId:sessionId,exit:true});
        this.noise.at('openCupboard',{x:dest.x,y:0,z:dest.z,level:'ground'},sessionId,state.matchTime,.75);
        break;
      }
      case 'search': {
        const spot = state.searchables.get(hold.targetId);
        const meta = this.world.searchables.find((w) => w.id === hold.targetId);
        if (!spot || !meta) break;
        spot.opened = true;
        spot.progress = 1;
        spot.searchedBy = p.name;
        p.itemsCollected++;
        switch (meta.loot) {
          case 'battery':
            p.battery = Math.min(100, p.battery + 34);
            break;
          default:
            break;
        }
        this.broadcast('event', {
          event: 'searchComplete',
          by: p.name,
          spotId: hold.targetId,
          loot: meta.loot,
        });
        break;
      }
      case 'doorQuiet': {
        // Quiet open: same door state as a tap, but the ghost's hearing only gets a
        // fraction of the noise — and only if it was close enough to notice.
        const door = getDoor(hold.targetId) ?? ALL_DOORS.find((d) => d.id === hold.targetId);
        const ds = door ? state.doors.get(door.id) : undefined;
        if (!door || !ds || ds.locked || door.isGate || ds.brace===1) break;
        ds.open = !ds.open;
        this.noise.at('doorSlam',{x:door.x,y:door.y,z:door.z,level:door.level},sessionId,state.matchTime,.18);
        this.huntSystem?.perceiveNoise(door.x, door.z, 'door', state.matchTime, null);
        break;
      }
      case 'fuse': {
        const itemId = p.inventory.find((id) => state.items.get(id)?.type === ItemType.FUSE);
        if (!itemId) break;
        // The canonical model decides whether this fuse may go in; the item is
        // only consumed when it actually did.
        const r = installFuse(this.prog);
        if (!r.ok) {
          this.sendError(sessionId, r.reason);
          break;
        }
        const item = state.items.get(itemId)!;
        item.active = false;
        item.holderId = '';
        p.inventory.splice(p.inventory.indexOf(itemId), 1);
        this.prog = r.state;
        p.objectivesDone++;
        this.announceProgression(r.events);
        break;
      }
      case 'repair': {
        // Driven by updateProgression() so cooperating survivors share the work.
        break;
      }
      case 'start': {
        const r = tickStart(this.prog, GENERATOR_START_SECONDS);
        if (!r.ok) {
          this.sendError(sessionId, r.reason);
          break;
        }
        this.prog = r.state;
        p.objectivesDone++;
        this.announceProgression(r.events);
        this.aiInvestigate(GENERATOR_POS.x, GENERATOR_POS.z, 'ground', 1.2);
        break;
      }
      case 'powerSwitch': {
        const r = activatePower(this.prog);
        if (!r.ok) {
          this.sendError(sessionId, r.reason);
          break;
        }
        this.prog = r.state;
        p.objectivesDone++;
        this.announceProgression(r.events);
        break;
      }
      case 'chain': {
        if(this.extractionMode==='helicopter')break;
        const r = tickChain(this.prog, CHAIN_REMOVE_SECONDS, this.hasCrowbar(p));
        if (!r.ok) {
          this.sendError(sessionId, r.reason);
          break;
        }
        this.prog = r.state;
        p.objectivesDone++;
        this.announceProgression(r.events);
        this.aiInvestigate(GATE_POS.x, GATE_POS.z, 'ground', 1.4);
        break;
      }
      case 'assistHeal':case 'assistCharge':case 'giveItem':{
        const a=this.assistTarget(sessionId,hold);if(!a)break;
        const {p,q,item,id,itemId}=a;
        p.inventory.splice(p.inventory.indexOf(itemId),1);
        if(hold.action==='giveItem'){
          item.holderId=id;q.inventory.push(itemId);
        }else{
          item.active=false;item.holderId='';p.assistCount++;
          if(hold.action==='assistHeal'){q.state=PS.ALIVE;q.stamina=PLAYER.MAX_STAMINA;}
          else q.battery=100;
        }
        for(const c of this.clients)if(c.sessionId===sessionId||c.sessionId===id)
          c.send('event',{event:'teamAssist',kind:hold.action,from:p.name,to:q.name});
        break;
      }
      case 'revive': {
        const target = state.players.get(hold.targetId);
        if (target && target.state === PS.DOWNED) {
          target.state = PS.ALIVE;
          target.downedTimer = 0;
          target.reviveProgress = 0;
          const protection = state.mode === 'hunt' ? GHOST_PLAYER.REVIVE_PROTECTION : PLAYER.REVIVE_PROTECTION;
          this.protection.set(hold.targetId, protection);
          p.rescues++;
          this.broadcast('event', { event: 'playerRevived', name: target.name, by: p.name });
        }
        break;
      }
      case 'selfRevive': {
        if (p.state === PS.DOWNED && p.selfRevives > 0) {
          p.selfRevives--;
          p.state = PS.INJURED;
          p.downedTimer = 0;
          this.protection.set(sessionId, GHOST_PLAYER.REVIVE_PROTECTION);
          this.broadcast('event', { event: 'playerRevived', name: p.name, by: 'their own hands' });
        }
        break;
      }
      case 'restorePower': {
        const zones: string[] = [];
        state.blackoutZones.forEach((_, zoneId) => zones.push(zoneId));
        state.blackoutZones.clear();
        for (const zoneId of zones) {
          const zone = ELECTRICAL_ZONES.find((z) => z.id === zoneId);
          this.broadcast('event', { event: 'blackoutEnd', zone: zoneId, name: zone?.name ?? zoneId });
        }
        this.broadcast('event', { event: 'objective', message: 'The switchboard hums — power is restored early.' });
        break;
      }
      case 'gate': {
        if(this.extractionMode==='helicopter')break;
        // V0.5.2 — ONE exit. The rear gate, the bus and the tunnel are sealed:
        // their mechanisms can never be operated any more.
        const route = (hold.targetId || 'main_gate') as EscapeRouteId;
        if (route !== 'main_gate') {
          this.sendError(sessionId, 'That way out is sealed. The main gate is the only exit.');
          break;
        }
        const r = activateGate(this.prog);
        if (!r.ok) {
          this.sendError(sessionId, r.reason);
          break;
        }
        this.prog = r.state;
        p.objectivesDone++;
        this.announceProgression(r.events);
        this.aiInvestigate(GATE_POS.x, GATE_POS.z, 'ground', 1.6);
        // The final hunt: the gate opening is the loudest thing in the school.
        this.huntSystem?.perceiveNoise(GATE_POS.x, GATE_POS.z, 'door', state.matchTime, null);
        break;
      }
      default:
        break;
    }
  }

  /**
   * V0.5.2 — there is no gate key any more. Door Escape's final gate needs the
   * crowbar (chain) and the main electricity (motor), nothing else, so this is
   * deliberately a no-op kept as a named call site for the escape notes.
   */
  private spawnGateKey(): void {
    return;
  }

  private spawnGateKeyLegacy(): void {
    const state = this.state;
    return;
    const used = new Set<string>();
    for (const item of state.items.values()) {
      if (item.active) used.add(`${Math.round(item.x)},${Math.round(item.z)}`);
    }
    const pt = pickGateKeySpawn(state.seed, used);
    const item = new ItemState();
    item.type = ItemType.GATE_KEY;
    item.x = pt.x;
    item.z = pt.z;
    item.holderId = '';
    item.active = true;
    state.items.set('gate_key', item);
    this.broadcast('event', {
      event: 'objective',
      message: `The gate key has appeared somewhere in ${roomNameAt(pt.x, pt.z)}.`,
    });
  }

  // -------------------------------------------------------------------------
  // Events / end conditions
  // -------------------------------------------------------------------------

  private shelter=new Map<string,number>();
  private nextOutage=0;
  private darkUntil=0;
  private advanceNight(dt:number){
    const state=this.state,t=state.matchTime,pressure=t/DAWN_SECONDS;
    if(this.ghostCtl)this.ghostCtl.brain.nightPressure=pressure;
    if(t>=this.nextOutage){
      this.darkUntil=t+this.rng.range(12,23)+pressure*18;
      this.nextOutage=this.darkUntil+this.rng.range(58,100)-pressure*36;
    }
    state.powerOn=t>=this.darkUntil;
    // Exposure fades in the open. Briefly toggling a locker cannot reset it.
    for(const [id,p] of state.players){
      const previous=this.shelter.get(id)??0;
      if(!p.hidingSpotId){
        if(previous>0)this.shelter.set(id,Math.max(0,previous-dt));
        continue;
      }
      if(!p.connected)continue;
      const seconds=previous+dt;
      this.shelter.set(id,seconds);
      if(previous<27 && seconds>=27)this.broadcast('event',{event:'cupboardWarning',targetId:id});
      if(seconds>=35){
        this.handleInteract(id,'hide','');
        this.aiInvestigate(p.x,p.z,p.level as LevelId,1);
      }
    }
  }

  private tickHauntCues(){
    const state=this.state;
    // The original director handles hunt mode. Door Escape gets private
    // spatial stories with an independent shuffle and quiet intervals.
    const people=[...state.players.entries()].filter(([,p])=>p.connected&&!p.hidingSpotId&&
      (p.state===PS.ALIVE||p.state===PS.INJURED)&&
      (p.level!==state.ghost.level||Math.hypot(p.x-state.ghost.x,p.z-state.ghost.z)>5));
    const cue=this.hauntDeck.pick(state.matchTime,state.escape.dawn?state.matchTime/DAWN_SECONDS:Math.min(1,this.prog.fusesInstalled/6+Number(state.powerOn)*.3),
      state.eventFrequency*this.hauntPace*(state.escape.dawn?1+state.matchTime/DAWN_SECONDS*.55:1),people.length>0);
    if(cue===null)return;
    const [id,p]=this.rng.pick(people);
    const angle=p.yaw+this.rng.range(-Math.PI,Math.PI);
    // Some cues close a real, unused interior door. Never close on a body,
    // alter an objective gate, or undo a barricade. Nearby clients agree.
    if(['door_at_distance','room_next_door','silence_breaks'].includes(HAUNT_CUES[cue].id)){
      const doors=ALL_DOORS.filter(d=>{
        const ds=state.doors.get(d.id);
        return canBrace(d)&&d.level===p.level&&!!ds?.open&&!ds.locked&&!ds.cursed&&ds.brace!==1&&
          Math.hypot(d.x-p.x,d.z-p.z)<8&&
          ![...state.players.values(),state.ghost].some(q=>q.level===d.level&&Math.hypot(q.x-d.x,q.z-d.z)<1.8);
      });
      if(doors.length){
        const door=this.rng.pick(doors);state.doors.get(door.id)!.open=false;
        this.noise.at('doorSlam',{x:door.x,y:door.y,z:door.z,level:door.level},'',state.matchTime,1);
        for(const [pid,person] of people)if(person.level===door.level&&Math.hypot(person.x-door.x,person.z-door.z)<15)
          this.clientById(pid)?.send('event',{event:'hauntCue',cue,x:door.x,y:door.y,z:door.z,yaw:angle});
        return;
      }
    }
    const radius=this.rng.range(2.4,5.2);
    const x=p.x+Math.cos(angle)*radius,z=p.z+Math.sin(angle)*radius;
    this.clientById(id)?.send('event',{event:'hauntCue',cue,x,y:p.y,z,yaw:angle});
  }

  private triggerEvent(): void {
    const state = this.state;
    const ev = this.pickEvent();
    if (ev === 'doorSlam') {
      // Slam a random open door shut (never a cursed or chalked one).
      const openDoors = ALL_DOORS.filter(
        (d) => state.doors.get(d.id)?.open && !d.isGate && !state.doors.get(d.id)?.cursed &&
          !this.chalkThresholds.some((c) => c.doorId === d.id),
      );
      if (openDoors.length > 0) {
        const door = this.rng.pick(openDoors);
        state.doors.get(door.id)!.open = false;
      }
    }
    this.broadcast('event', { event: 'paranormal', kind: ev });
    this.eventCount++;
    this.recentEvents.push(ev);
    if (this.recentEvents.length > 3) this.recentEvents.shift();
  }

  /**
   * Weighted, non-repeating choice of paranormal event.
   *
   * The older the stage, the more the physical events (footsteps, silhouettes,
   * whispers) are favoured over the harmless ones (a bell, chalk). Nothing here
   * changes game state that the players can see — a "power flicker" is light, not
   * the generator switching off — so no event can ever fake progress.
   */
  private pickEvent(): (typeof EVENT_POOL)[number] {
    const stage = this.tension.stage;
    const weights: Record<string, number> = {
      bell: 1,
      doorSlam: 0.8 + stage * 0.1,
      flicker: 1.2,
      footsteps: 1 + stage * 0.2,
      silhouette: stage >= 3 ? 1 + stage * 0.15 : 0.2,
      blackboard: 0.8,
      whisper: stage >= 2 ? 1.2 : 0.4,
      powerFlicker: stage >= 4 ? 1.4 : 0.3,
    };
    const options = EVENT_POOL.filter((e) => !this.recentEvents.includes(e));
    const pool = options.length > 0 ? options : [...EVENT_POOL];
    let total = 0;
    for (const e of pool) total += weights[e] ?? 1;
    let roll = this.rng.next() * total;
    for (const e of pool) {
      roll -= weights[e] ?? 1;
      if (roll <= 0) return e;
    }
    return pool[pool.length - 1];
  }

  private checkEndConditions(): void {
    const state = this.state;
    if (state.matchState !== MatchState.PLAYING) return;

    if (state.mode === 'hunt') {
      this.checkHuntEndConditions();
      return;
    }

    if(state.escape?.coach){
      if(![...state.players.values()].some(p=>p.connected&&(p.state===PS.ALIVE||p.state===PS.INJURED)))this.endMatch('ghost');
      return;
    }
    if(state.escape?.dawn){
      state.aliveCount=[...state.players.values()].filter(p=>p.connected&&(p.state===PS.ALIVE||p.state===PS.INJURED)).length;
      if(!state.aliveCount || state.matchTime>=DAWN_SECONDS){
        state.winDetail=state.aliveCount?'dawn':'allEliminated';
        this.endMatch(state.aliveCount?'survivors':'ghost');
      }
      return;
    }
    // Classic (V0.1 rules): match ends when no ALIVE survivors remain.
    let alive = 0;
    for (const p of state.players.values()) {
      if (p.state === PS.ALIVE || p.state === PS.INJURED) alive++;
    }
    state.aliveCount = alive;
    if (alive === 0) {
      this.endMatch(state.escapedCount > 0 ? 'survivors' : 'ghost');
    }
  }

  private checkHuntEndConditions(): void {
    const state = this.state;
    let standing = 0;
    let downed = 0;
    let totalSurvivors = 0;
    for (const [id, p] of state.players) {
      if (id === this.ghostSessionId) continue;
      totalSurvivors++;
      if (!p.connected) continue;
      if (p.state === PS.ALIVE || p.state === PS.INJURED) standing++;
      else if (p.state === PS.DOWNED) downed++;
    }
    state.aliveCount = standing + downed;

    // Downed survivors with nobody left to help them are unable to recover.
    if (standing === 0 && downed > 0) {
      for (const [id, p] of state.players) {
        if (id === this.ghostSessionId) continue;
        if (p.state === PS.DOWNED && p.connected) {
          if (p.selfRevives > 0 && state.soloBalance) continue; // their chance remains
          this.releaseInventory(id,p);
        p.state = PS.ELIMINATED;
          p.downedTimer = 0;
          this.broadcast('event', { event: 'playerEliminated', name: p.name });
          downed--;
        }
      }
    }

    const remaining = standing + downed;
    if (remaining > 0) return;

    if (state.escapedCount > 0) {
      // At least one survivor escaped — team success (full or partial).
      state.winDetail = state.escapedCount >= totalSurvivors ? 'allEscaped' : 'partial';
      this.endMatch('survivors');
    } else {
      state.winDetail = 'allEliminated';
      this.endMatch('ghost');
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // V0.4 — ghost world view, identity helpers and the horror pipeline
  // -------------------------------------------------------------------------

  /** The ghost's identity for this match (falls back to the schema value). */
  private ghostType(): GhostId {
    return this.ghostCtl?.ghost ?? (this.state.ghostType as GhostId) ?? 'headmaster';
  }

  private ghostLevel(): LevelId {
    const brain = this.ghostCtl?.brain;
    if (brain) return brain.level;
    const g = this.state.ghost;
    return (g.level as LevelId) || 'ground';
  }

  /** Feed the ghost a noise it is allowed to know about (no wallhacks). */
  private aiInvestigate(x: number, z: number, level: LevelId, priority = 0.6): void {
    const ctl = this.ghostCtl;
    if (!ctl || !ctl.aiActive) return;
    if (this.silenceUntil > this.state.matchTime) priority = Math.min(1, priority * 1.35);
    ctl.brain.investigate(x, z, undefined, level, priority);
  }

  /**
   * V0.4 human-ghost abilities. Energy and cooldowns are owned by the room (the
   * HumanGhostSystem keeps its own for the V0.2 set), and the world effect is
   * applied by `applyAbility` — the identical function the AI uses.
   */
  private handleV04GhostAbility(client: Client, ability: string, msg: { x?: number; z?: number; targetId?: string }): boolean {
    const ctl = this.ghostCtl;
    const system = this.huntSystem;
    if (!ctl || !system) return false;
    const def = AI_ABILITIES[ability as AiAbilityId];
    if (!def || def.ghost !== ctl.ghost) return false;
    if (def.passive) {
      client.send('ghostDenied', { ability, reason: 'That ability is always on.' });
      return true;
    }
    const state = this.state;
    const key = `v04:${ability}`;
    const until = this.humanAbilityCooldowns.get(key) ?? 0;
    if (until > state.matchTime) {
      client.send('ghostDenied', { ability, reason: `Cooling down (${Math.ceil(until - state.matchTime)}s).` });
      return true;
    }
    if (system.energy < def.cost) {
      client.send('ghostDenied', { ability, reason: `Not enough energy (${def.cost}).` });
      return true;
    }
    // Validate the payload the client is allowed to influence.
    const payload: import('../ghosts/GhostEvents.js').AbilityPayload = {};
    if (def.needsTarget) {
      const tx = Number(msg.x);
      const tz = Number(msg.z);
      if (Number.isFinite(tx) && Number.isFinite(tz) && Math.hypot(tx - system.x, tz - system.z) <= def.range) {
        payload.x = tx;
        payload.z = tz;
        payload.level = (state.ghostHuman.level as LevelId) || 'ground';
      } else if (msg.targetId) {
        const target = state.players.get(String(msg.targetId));
        if (!target) return true;
        payload.targetId = String(msg.targetId);
        payload.x = target.x;
        payload.z = target.z;
        payload.level = (target.level as LevelId) || 'ground';
      } else {
        client.send('ghostDenied', { ability, reason: 'Pick a target in range.' });
        return true;
      }
    }
    payload.duration = def.duration;
    payload.zone = msg.targetId ? this.roomAt(Number(msg.x) || system.x, Number(msg.z) || system.z) : undefined;
    if (ability === 'attendance') {
      const target = state.players.get(String(msg.targetId ?? ''));
      if (!target) {
        client.send('ghostDenied', { ability, reason: 'Call the name of a live survivor.' });
        return true;
      }
      payload.text = `ATTENDANCE: ${target.name} — PRESENT`;
    }
    if (ability === 'lockdown') {
      const near = [...state.doors.entries()].filter(([, d]) => d.open && !d.locked).map(([id]) => id);
      if (near.length < 2) {
        client.send('ghostDenied', { ability, reason: 'No doors to seal nearby.' });
        return true;
      }
      payload.doors = near.slice(0, Math.min(4, near.length - 1));
    }
    // Charge it.
    system.energy = Math.max(0, system.energy - def.cost);
    this.humanAbilityCooldowns.set(key, state.matchTime + def.cooldown);
    this.applyAbility(ability, payload);
    client.send('ghostPrivate', { abilityUsed: ability, energy: Math.round(system.energy) });
    return true;
  }

  // -------------------------------------------------------------------------
  // V0.4 — investigation messages
  // -------------------------------------------------------------------------

  private setupInvestigationHandlers(): void {
    const state = this.state;

    this.onMessage('investigate', (client, msg: { tool?: string; aimX?: number; aimZ?: number }) => {
      if (state.matchState !== MatchState.PLAYING) return;
      const p = state.players.get(client.sessionId);
      if (!p || p.role === 'ghost' || p.state !== PS.ALIVE) return;
      if (!state.investigationEnabled) {
        client.send('toolResult', { ok: false, reason: 'Investigation is disabled in this room.' });
        return;
      }
      const tool = String(msg?.tool ?? '') as EvidenceTool;
      if (!(tool in EVIDENCE_TOOLS)) return;
      const ghost = this.ghostPhysics();
      if (!ghost) return;
      const reading = this.investigation.use(
        {
          id: client.sessionId,
          name: p.name,
          x: p.x,
          y: p.y,
          z: p.z,
          level: (p.level as LevelId) || 'ground',
          room: this.roomAt(p.x, p.z),
          yaw: this.playerInputs.get(client.sessionId)?.yaw ?? p.yaw,
        },
        tool,
        {
          time: state.matchTime,
          ghost: {
            type: this.ghostType(),
            x: ghost.x,
            y: ghost.y,
            z: ghost.z,
            level: ghost.level,
            state: state.ghost.state,
            visible: this.ghostIsVisibleToSurvivors(),
            imitating: state.ghostHuman.imitating,
            movedDistance: this.ghostTravel,
          },
          powerOn: state.powerOn,
          light: this.roomLightAt(this.roomAt(p.x, p.z), (p.level as LevelId) || 'ground'),
          loudestNoise: this.noise.loudestNear(p.x, p.z, 26),
        },
        msg?.aimX !== undefined && msg?.aimZ !== undefined ? { x: Number(msg.aimX), z: Number(msg.aimZ) } : undefined,
      );
      if (!reading.ok) {
        client.send('toolResult', { ok: false, tool, reason: (reading as { reason: string }).reason });
        return;
      }
      const result = reading as Exclude<typeof reading, { ok: false }>;
      if (result.evidence) {
        const claim = this.investigation.claimXp(client.sessionId, result.evidence);
        if (claim.first) {
          p.xpGained += claim.xp;
          p.evidenceFound = this.investigation.contribution(client.sessionId);
          // Team notification: a teammate found something (never the location of
          // the ghost — only the clue).
          this.broadcast('event', {
            event: 'evidenceFound',
            name: p.name,
            evidence: result.evidence,
            clue: EVIDENCE_DEFS[result.evidence].name,
            byId: client.sessionId,
          });
        }
      }
      client.send('toolResult', {
        ok: true,
        tool: result.tool,
        value: result.value,
        unit: result.unit,
        text: result.text,
        evidence: result.evidence ?? '',
        charge: result.charge,
      });
      this.sendJournal(client);
    });

    this.onMessage('journal', (client) => this.sendJournal(client));

    this.onMessage('identify', (client, msg: { ghostId?: string }) => {
      if (state.matchState !== MatchState.PLAYING) return;
      const p = state.players.get(client.sessionId);
      if (!p || p.role === 'ghost') return;
      const guess = String(msg?.ghostId ?? '') as GhostId;
      if (!isGhostId(guess)) return;
      if (state.hiddenGhostIdentity && !state.identifiedGhost) {
        client.send('toolResult', { ok: false, reason: 'Not enough confirmed evidence to name it yet.' });
        return;
      }
      const vote = this.investigation.vote(client.sessionId, guess);
      p.suspectedGhost = guess;
      p.xpGained += vote.xp;
      client.send('toolResult', {
        ok: true,
        tool: 'journal',
        value: vote.correct ? 100 : 0,
        unit: '%',
        text: vote.correct ? `Confirmed: ${GHOST_TYPES[guess].name}` : 'Not what the evidence says.',
      });
      this.sendJournal(client);
    });

    this.onMessage('sensorPickup', (client, msg: { sensorId?: string }) => {
      const id = String(msg?.sensorId ?? '');
      const sensor = this.investigation.sensorsList().find((s) => s.id === id && s.byId === client.sessionId);
      if (!sensor) return;
      this.investigation.sensorsList();
      this.state.sensors.delete(id);
      this.investigation.pickUp(id);
    });

    this.onMessage('aiDebug', (client) => {
      // Production builds never expose AI internals (test 43).
      if (!this.debugAiAllowed) {
        client.send('aiDebugState', { disabled: true });
        return;
      }
      this.debugSubscribers.add(client.sessionId);
      if (this.ghostCtl) {
        client.send('aiDebugState', {
          ...this.ghostCtl.debug(),
          fear: this.fear.snapshot(),
          director: this.director.debug(),
          observation: this.observation.current,
          pressure: this.pressureScore(),
        });
      }
    });
  }

  private sendJournal(client: Client): void {
    const snap = this.investigation.snapshot();
    const hidden = this.state.hiddenGhostIdentity && !snap.analysis.identified;
    client.send('journalState', {
      entries: snap.entries,
      // A hidden identity never leaks the answer through the ranking.
      analysis: hidden ? { candidates: [], identified: null, suspected: snap.analysis.suspected } : snap.analysis,
      sensors: snap.sensors,
      tools: this.investigation.inventory(client.sessionId),
      photos: this.investigation.photosOf(client.sessionId).map((ph) => ({ ...ph })),
      known: this.investigation.collectedIds().length,
    });
  }

  private newGhostController(seed: number): GhostController {
    const levels = this.world.playArea?.levels ?? (['ground'] as LevelId[]);
    const ctl = new GhostController({
      seed,
      levels,
      difficulty: this.v04Difficulty,
      config: {
        ghost: this.practice ? 'headmaster' : this.ghostConfigReq.ghost === 'random' ? undefined : this.ghostConfigReq.ghost,
        personality: this.ghostConfigReq.personality === 'random' ? undefined : this.ghostConfigReq.personality,
        adaptive: this.state.adaptiveAI !== false,
        investigation: this.state.investigationEnabled !== false,
        hiddenIdentity: this.state.hiddenGhostIdentity !== false,
        horrorIntensity: this.state.horrorIntensity,
        eventFrequency: this.state.eventFrequency,
      },
      adaptive: this.state.adaptiveAI !== false,
    } as ConstructorParameters<typeof GhostController>[0]);
    // Publish the identity the seed resolved (never before the match starts).
    this.state.ghostType = ctl.ghost;
    this.state.ghostPersonality = ctl.personality;
    this.state.ghost.ghostType = ctl.ghost;
    this.state.ghost.personality = ctl.personality;
    return ctl;
  }

  /** Everything the brain is allowed to perceive this tick. */
  private ghostWorld(): GhostWorldV4 {
    const state = this.state;
    const doors = new Map<string, { open: boolean; locked: boolean; cursed?: boolean;brace?:number }>();
    for (const [id, d] of state.doors) doors.set(id, { open: d.open, locked: d.locked, cursed: d.cursed,brace:d.brace });
    const players = [];
    for (const [id, p] of state.players) {
      if (p.role === 'ghost') continue;
      players.push({
        id,
        name: p.name,
        color: p.color,
        x: p.x,
        y: p.y,
        z: p.z,
        level: (p.level as LevelId) || 'ground',
        room: this.roomAt(p.x, p.z),
        state: p.state,
        sprinting: p.sprinting,
        crouching: p.crouching,
        moving: p.moving,
        hidingSpotId: p.hidingSpotId,
        flashlightOn: p.flashlightOn,
        light: this.roomLightAt(this.roomAt(p.x, p.z), (p.level as LevelId) || 'ground'),
        observing: this.observation.current.observers.includes(id),
        protection: Math.max(this.protection.get(id) ?? 0, this.hitImmunity.get(id) ?? 0),
        connected: p.connected,
      });
    }
    const brain = this.ghostCtl?.brain;
    return {
      players,
      doors,
      noises: this.noise.drain(),
      difficulty: this.difficulty,
      time: state.matchTime,
      dt: 0,
      powerOn: state.powerOn,
      generatorRunning: state.generator?.state === 'running',
      blackoutZones: new Set([...state.blackoutZones.keys()]),
      progress: this.escapeFraction(),
      pressure: this.pressureScore(),
      rooms: this.world.roomsForAI(),
      darkAnchors: this.world.darkAnchors(),
      waypoints: this.world.navWaypoints(),
      frozen: state.matchState !== MatchState.PLAYING,
      doorEscapeTactics:state.mode!=='hunt',
      ghostPosition: brain ? { x: brain.x, y: brain.y, z: brain.z, level: brain.level } : undefined,
    } as GhostWorldV4;
  }

  /** Room id at a world point ('' when outside every room). */
  private roomAt(x: number, z: number): string {
    try {
      return roomNameAt(x, z) || '';
    } catch {
      return '';
    }
  }

  /** 0..1 brightness of a room, from the power state and any active drain. */
  private roomLightAt(room: string, level: LevelId): number {
    const state = this.state;
    if (level === 'outdoor' || level === 'roof') return 0.45;
    let light = state.powerOn ? 0.75 : 0.28;
    const zone = this.world.zoneForRoom(room);
    if (zone && (state.blackoutZones.get(zone) ?? 0) > 0) light *= 0.3;
    return Math.max(0.05, Math.min(1, light));
  }

  /** Hidden match-pressure score −1..1 (see GhostBalance.pressureScore). */
  private escapeFraction(){
    const s=this.service;
    if(this.prog.gateOpening||this.prog.gateOpen)return 1;
    return Math.min(.97,this.state.fusesInserted*.09+[1,2,4].filter(bit=>s.found&bit).length*.07+
      Number(s.wire)*.08+Number(generatorRunning(this.prog))*.09+Number(this.state.powerOn)*.12+
      Number(this.prog.chainRemoved)*.13+Number(s.latch)*.07);
  }
  private pressureScore(): number {
    const state = this.state;
    const start = Math.max(1, this.startPlayerCount);
    const alive = [...state.players.values()].filter((p) => p.state === PS.ALIVE || p.state === PS.INJURED).length;
    const progress = this.escapeFraction();
    let defensive = 0;
    for (const p of state.players.values()) {
      for (const itemId of p.inventory) {
        const type = state.items.get(itemId)?.type;
        if (type === ItemType.BATTERY || type === ItemType.FLASH || type === ItemType.MEDKIT || type === ItemType.CHALK) defensive++;
      }
    }
    const avgFear = this.fear.avgFear();
    return clampNum(
      (progress - 0.5) * 1.1 +
        ((alive / start) - 0.6) * 0.9 +
        Math.min(0.35, this.huntEscapes * 0.12) -
        Math.min(0.6, this.casualties * 0.18) -
        Math.min(0.25, defensive * 0.04) -
        Math.min(0.25, (avgFear - 50) / 160),
      -1,
      1,
    );
  }

  /**
   * One tick of the psychological pipeline: noise → observation → fear →
   * director → hallucinations → investigation sensors. Runs at the room's
   * simulation rate but every piece is internally rate-limited.
   */
  private updateHorror(dt: number): void {
    const state = this.state;
    if (state.matchState !== MatchState.PLAYING) return;

    // --- noise -------------------------------------------------------------
    const noisePlayers: NoisePlayer[] = [];
    for (const [id, p] of state.players) {
      if (p.role === 'ghost' || !p.connected) continue;
      noisePlayers.push({
        id,
        x: p.x,
        y: p.y,
        z: p.z,
        level: (p.level as LevelId) || 'ground',
        room: this.roomAt(p.x, p.z),
        speed: p.speed,
        moving: p.moving,
        sprinting: p.sprinting,
        crouching: p.crouching,
        onStair: p.onStair,
        hiding: !!p.hidingSpotId,
        downed: p.state === PS.DOWNED,
        connected: p.connected,
      });
    }
    this.noise.update(dt, noisePlayers, state.matchTime);
    // Silence order makes running louder to the ghost without changing physics.
    if (this.silenceUntil > state.matchTime) {
      for (const n of this.noise.drain()) {
        this.noise.emit({ ...n, loudness: n.loudness * 1.35 });
      }
    }

    // --- observation (server-validated) ------------------------------------
    const ghostPos = this.ghostPhysics();
    if (ghostPos) {
      this.observation.update(
        [...state.players.entries()]
          .filter(([id, p]) => p.role !== 'ghost' && p.connected)
          .map(([id, p]) => {
            const input = this.playerInputs.get(id);
            return {
              id,
              x: p.x,
              y: p.y,
              z: p.z,
              level: (p.level as LevelId) || 'ground',
              yaw: input?.yaw ?? p.yaw,
              pitch: input?.pitch ?? p.pitch,
              state: p.state,
              hidingSpotId: p.hidingSpotId,
              connected: p.connected,
              light: this.roomLightAt(this.roomAt(p.x, p.z), (p.level as LevelId) || 'ground'),
            };
          }),
        ghostPos,
        this.currentColliders3(),
      );
      state.ghost.observed = this.observation.isObserved();
    }

    // --- fear ---------------------------------------------------------------
    const ghostVisible = this.ghostIsVisibleToSurvivors();
    for (const [id, p] of state.players) {
      if (p.role === 'ghost' || !p.connected) continue;
      let nearestMate = 999;
      for (const [oid, op] of state.players) {
        if (oid === id || op.role === 'ghost' || !op.connected) continue;
        if (op.state !== PS.ALIVE && op.state !== PS.INJURED) continue;
        nearestMate = Math.min(nearestMate, Math.hypot(op.x - p.x, op.z - p.z));
      }
      const fear = this.fear.update({
        id,
        dt,
        ghostVisible: ghostVisible && Math.hypot((ghostPos?.x ?? 999) - p.x, (ghostPos?.z ?? 999) - p.z) < 22,
        ghostDistance: ghostPos ? Math.hypot(ghostPos.x - p.x, ghostPos.z - p.z) : 999,
        huntOnMe: state.ghost.state === 13 /* HUNT */ && state.ghost.targetId === id,
        lit: this.roomLightAt(this.roomAt(p.x, p.z), (p.level as LevelId) || 'ground') > 0.4,
        isolated: nearestMate > 14,
        nearTeammate: nearestMate < 6,
        safeWindow: state.matchTime < this.fearSafeUntil,
        fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul,
        intensityMul: state.horrorIntensity,
      });
      const stage = fearStageOf(fear);
      if (p.fearStage !== stage) p.fearStage = stage;
      p.fear = Math.round(fear);
    }
    state.avgFear = Math.round(this.fear.avgFear());

    // --- horror director ----------------------------------------------------
    this.director.update(this.directorWorld(ghostPos), dt);
    state.horrorPhase = this.director.currentPhase;
    state.horrorLevel = Math.round(this.director.intensity * 100) / 100;
    this.hallucinationSync -= dt;
    if (this.hallucinationSync <= 0) {
      this.hallucinationSync = 1.2;
      const ev = this.director.pick(this.directorWorld(ghostPos));
      if (ev) this.dispatchHallucination(ev);
    }

    // --- decoys + investigation sensors ------------------------------------
    this.updateDecoys(dt);
    const ghost = this.ghostPhysics();
    if (ghost) {
      this.ghostTravel += Math.hypot(ghost.x - this.ghostPrev.x, ghost.z - this.ghostPrev.z);
      this.ghostPrev = { x: ghost.x, z: ghost.z };
      const fired = this.investigation.updateSensors(dt, {
        type: this.ghostType(),
        x: ghost.x,
        y: ghost.y,
        z: ghost.z,
        level: ghost.level,
        state: this.state.ghost.state,
        visible: this.state.ghost.visible,
        imitating: this.state.ghostHuman.imitating,
        movedDistance: this.ghostTravel,
      }, state.matchTime);
      for (const f of fired) {
        this.broadcast('event', { event: 'sensorTrigger', sensorId: f.sensorId, message: 'Motion sensor triggered.' });
        for (const [id, p] of state.players) {
          if (p.role === 'ghost') continue;
          this.fear.applyEvent(id, 'hallucinationMinor', { fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul });
        }
      }
    }

    // --- sync ---------------------------------------------------------------
    this.fearSync -= dt;
    if (this.fearSync <= 0) {
      this.fearSync = 0.5;
      for (const client of this.clients) {
        const p = state.players.get(client.sessionId);
        if (!p || p.role === 'ghost') continue;
        client.send('fear', { fear: p.fear, stage: p.fearStage, phase: state.horrorPhase, intensity: state.horrorLevel });
      }
    }
    this.sensorSync -= dt;
    if (this.sensorSync <= 0) {
      this.sensorSync = 1;
      for (const s of this.investigation.sensorsList()) {
        const row = state.sensors.get(s.id) ?? new SensorSchema();
        row.room = s.room;
        row.level = s.level;
        row.x = s.x;
        row.y = s.y;
        row.z = s.z;
        row.battery = Math.round(s.battery);
        row.triggers = s.triggers.length;
        row.byId = s.byId;
        state.sensors.set(s.id, row);
      }
    }
    this.journalSync -= dt;
    if (this.journalSync <= 0) {
      this.journalSync = 2;
      state.evidenceCount = this.investigation.collectedIds().length;
      const analysis = this.investigation.analysis();
      state.identifiedGhost = analysis.identified ?? '';
      state.suspectedGhost = state.hiddenGhostIdentity ? analysis.suspected ?? '' : this.ghostType();
    }
    if (this.debugAiAllowed) {
      this.aiDebugTimer -= dt;
      if (this.aiDebugTimer <= 0) {
        this.aiDebugTimer = 0.5;
        this.broadcastAiDebug();
      }
    }
  }

  /** The brain's physical position (classic AI or the human ghost body). */
  private ghostPhysics(): { x: number; y: number; z: number; level: LevelId } | null {
    const state = this.state;
    if (state.mode === 'hunt') {
      const gh = state.ghostHuman;
      return { x: gh.x, y: gh.y, z: gh.z, level: (gh.level as LevelId) || 'ground' };
    }
    const g = state.ghost;
    if (!this.ghostCtl) return null;
    return { x: g.x, y: g.y, z: g.z, level: (g.level as LevelId) || 'ground' };
  }

  private currentColliders3(): ReturnType<typeof buildColliders3> {
    const open: Record<string, boolean> = {};
    for (const [id, d] of this.state.doors) open[id] = d.open;
    return buildColliders3(this.world.playArea?.levels ?? ['ground'], open);
  }

  /** True when survivors can currently see the ghost at all. */
  private ghostIsVisibleToSurvivors(): boolean {
    const state = this.state;
    if (state.mode === 'hunt') return !!state.ghostHuman.visible || state.ghostHuman.imitating;
    return !!state.ghost.visible;
  }

  /** Everything the director needs, all of it publicly observable. */
  private directorWorld(ghostPos: { x: number; y: number; z: number; level: LevelId } | null): Parameters<GhostDirector['update']>[0] {
    const state = this.state;
    const players = [];
    for (const [id, p] of state.players) {
      if (p.role === 'ghost' || !p.connected) continue;
      let nearest = 999;
      for (const [oid, op] of state.players) {
        if (oid === id || op.role === 'ghost' || !op.connected) continue;
        nearest = Math.min(nearest, Math.hypot(op.x - p.x, op.z - p.z));
      }
      players.push({
        id,
        name: p.name,
        x: p.x,
        y: p.y,
        z: p.z,
        level: (p.level as LevelId) || 'ground',
        room: this.roomAt(p.x, p.z),
        fear: this.fear.fear(id),
        isolated: nearest > 14,
        hiding: !!p.hidingSpotId,
        connected: p.connected,
        light: this.roomLightAt(this.roomAt(p.x, p.z), (p.level as LevelId) || 'ground'),
      });
    }
    return {
      time: state.matchTime,
      phase: this.director.currentPhase,
      ghost: this.ghostType(),
      avgFear: this.fear.avgFear(),
      aliveCount: [...state.players.values()].filter((p) => p.state === PS.ALIVE || p.state === PS.INJURED).length,
      players,
      powerOn: state.powerOn,
      generatorRunning: state.generator?.state === 'running',
      blackout: state.blackoutZones.size > 0,
      huntActive: state.ghost.state === 13 || state.ghostHuman.huntTimer > 0,
      matchTime: state.matchTime,
      progress: Math.min(1, state.fusesInserted / Math.max(1, state.fusesRequired)),
      eventRate: this.directorEventRate(),
      intensityMul: state.horrorIntensity,
      rooms: this.world.roomsForAI(),
    } as Parameters<GhostDirector['update']>[0];
  }

  private directorEventRate(): number {
    const base = DIFFICULTY_PROFILES[this.v04Difficulty].eventMul;
    const profile = this.state.eventFrequency || 1;
    return clampNum(base * profile * (this.state.ghostPersonality === 'deceptive' ? 1.25 : 1), 0.3, 2.4);
  }

  /** Deliver one hallucination to the players it is meant for. */
  private dispatchHallucination(ev: ReturnType<GhostDirector['pick']>): void {
    if (!ev) return;
    const state = this.state;
    if (ev.scope === 'team') {
      this.broadcast('hallucination', ev);
      this.broadcast('event', { event: 'hallucination', name: ev.name, text: ev.text, message: ev.text || ev.name });
      for (const [id, p] of state.players) {
        if (p.role === 'ghost') continue;
        this.fear.applyEvent(id, ev.intensity >= 3 ? 'hallucinationMajor' : 'hallucinationMinor', {
          fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul,
          intensityMul: state.horrorIntensity,
        });
      }
    } else {
      this.sendHallucination(ev.targetId, ev);
      this.fear.applyEvent(ev.targetId, ev.intensity >= 3 ? 'hallucinationMajor' : 'hallucinationMinor', {
        fearMul: DIFFICULTY_PROFILES[this.v04Difficulty].fearMul,
        intensityMul: state.horrorIntensity,
      });
    }
  }

  /** Send a private hallucination to exactly one client (test 18). */
  private sendHallucination(playerId: string, ev: unknown): void {
    const client = this.clientById(playerId);
    client?.send('hallucination', ev);
  }

  private clientById(playerId: string): Client | undefined {
    return this.clients.find((c) => c.sessionId === playerId);
  }

  private broadcastAiDebug(): void {
    if (!this.ghostCtl) return;
    const snapshot = this.ghostCtl.debug();
    const payload = {
      ...snapshot,
      fear: this.fear.snapshot(),
      director: this.director.debug(),
      observation: this.observation.current,
      noise: this.noise.history().slice(-8),
      pressure: this.pressureScore(),
      investigation: this.investigation.snapshot(),
    };
    // Only to clients that asked, and only when the server allows it (test 43).
    for (const client of this.clients) {
      if (this.debugSubscribers.has(client.sessionId)) client.send('aiDebugState', payload);
    }
  }

  private hasLOS(x1: number, z1: number, x2: number, z2: number, level:string='ground'): boolean {
    if(this.coach)return visible({x:x1,z:z1},{x:x2,z:z2});
    const blockers: AABB[] = level==='ground' ? [...WALL_AABBS] : LEVEL_WALLS.filter(w=>w.level===level);
    for (const [id, d] of this.state.doors) {
      if (d.open) continue;
      const door = getDoor(id);
      if (door && door.level===level) blockers.push(doorAABBOf(door));
    }
    return hasLineOfSight(x1, z1, x2, z2, blockers, .1);
  }

  private sendError(sessionId: string, message: string): void {
    const client = this.clients.find((c) => c.sessionId === sessionId);
    client?.send('event', { event: 'error', message });
  }
  // ===================================================================
  // V0.5 — EVERY NIGHT IS DIFFERENT: missions, puzzles, cooperation
  // ===================================================================

  /**
   * Build tonight's plan. The generator filters the fifty missions by what this
   * play area can support, binds every step to real geometry, generates a real
   * solvable puzzle per puzzle step, and only publishes a plan the validator
   * accepts. If a plan cannot be validated the room falls back to the classic
   * spine rather than shipping an impossible match.
   */
  private startMissions(seed: number): void {
    const state = this.state;
    // V0.5.2 — Door Escape has no missions at all. The generator, the fuses and
    // the gate are the progression; the fifty-mission layer is not built, not
    // published and not ticked (it also stops the journal from existing).
    state.mission.enabled = false;
    this.missions = null;
    this.missionPlan = null;
    state.mission.missions.clear();
    state.mission.crates.clear();
    this.missionOpenRoutes.clear();
    this.resetEscapeState();
    this.missionCapacity = 3;
    if (!state.mission.enabled) {
      state.mission.major = 0;
      state.mission.optional = 0;
      return;
    }

    const survivors = [...state.players.values()].filter((p) => p.connected && p.role !== 'ghost').length;
    // Resolve the same play area the client built, then index the rooms it
    // actually contains (ground rooms come from shared/map.ts).
    const groundIds = ROOMS.map((r) => r.id);
    const active = resolvePlayArea(this.world.playArea.mode, Math.max(1, survivors), groundIds);
    const activeLevels = new Set<string>(active.levels);
    const activeRoomIds = new Set<string>(active.rooms.map((r) => r.id));
    for (const id of active.groundRoomIds) activeRoomIds.add(id);

    const waypoints = this.world.navWaypoints();
    const searchables = this.world.searchables.map((s) => ({ id: s.id, room: s.room, level: s.level }));
    // 'auto' follows the play area the world actually resolved for this match —
    // a host never has to think about it, and a solo practice run cannot ask for
    // six objectives in a two-room slice of the school.
    const areaMode = (this.world.playArea.mode ?? 'standard') as 'compact' | 'standard' | 'full';
    const requested =
      state.mission.mode === 'custom'
        ? 'custom'
        : state.mission.mode === 'compact' || state.mission.mode === 'full' || state.mission.mode === 'standard'
          ? state.mission.mode
          : areaMode;

    this.missionHistory.beginMatch();
    const attempt = (playMode: 'compact' | 'standard' | 'full' | 'custom', s: number) =>
      this.missionGen.build({
        seed: s,
        players: Math.max(1, survivors),
        mode: state.mode === 'hunt' ? 'hunt' : 'classic',
        playMode,
        activeLevels,
        activeRoomIds,
        waypoints,
        searchables,
        recent: this.missionHistory.recent(),
        varietyWeight: (id) => this.missionHistory.varietyWeight(id),
        custom:
          playMode === 'custom'
            ? { major: this.missionCustomMajor, optional: this.missionCustomOptional }
            : undefined,
      });

    let plan = attempt(requested, seed);
    if (!plan.report.ok && requested !== areaMode) {
      // The host asked for a plan this area cannot support — fall back to the
      // area's own scale instead of shipping an empty night.
      const reasons = plan.report.issues.slice(0, 3).map((i) => `${i.mission}:${i.code}`).join(', ');
      console.warn(`[missions] ${requested} plan rejected (${reasons}); retrying as ${areaMode}`);
      plan = attempt(areaMode, seed ^ 0x9e3779b9);
    }
    if (!plan.report.ok && areaMode !== 'compact') {
      const reasons = plan.report.issues.slice(0, 3).map((i) => `${i.mission}:${i.code}`).join(', ');
      console.warn(`[missions] ${areaMode} plan rejected (${reasons}); retrying compact`);
      plan = attempt('compact', seed ^ 0x85ebca6b);
    }
    if (!plan.report.ok) {
      // Last resort: a hand-sized night. Still real, still validated.
      const reasons = plan.report.issues.slice(0, 3).map((i) => `${i.mission}:${i.code}`).join(', ');
      console.warn(`[missions] compact plan rejected (${reasons}); building a minimal plan`);
      plan = this.missionGen.build({
        seed: seed ^ 0xc2b2ae35,
        players: Math.max(1, survivors),
        mode: state.mode === 'hunt' ? 'hunt' : 'classic',
        playMode: 'custom',
        activeLevels,
        activeRoomIds,
        waypoints,
        searchables,
        recent: this.missionHistory.recent(),
        varietyWeight: (id) => this.missionHistory.varietyWeight(id),
        custom: { major: 2, optional: 1 },
      });
      if (!validatePlan(plan, MISSION_DEFINITIONS, activeLevels).ok) {
        console.warn('[missions] no valid plan for this area — classic objectives only');
        state.mission.major = 0;
        state.mission.optional = 0;
        this.broadcast('event', { event: 'error', message: 'Mission generation fell back to the classic objectives.' });
        return;
      }
    }

    this.missionPlan = plan;
    this.missions = new MissionManager(plan, this.missionHistory, {
      onReward: (reward, defId, playerId) => this.applyMissionReward(reward, defId, playerId),
      onEvent: (text, kind) => this.broadcastMissionEvent(text, kind),
      atPoint: (playerId, x, z, level, radius) => this.playerAtPoint(playerId, x, z, level, radius),
      now: () => this.state.matchTime,
    });
    // The team is briefed on tonight's headline objectives immediately; optional
    // and hidden missions still have to be found. Without this the HUD would be
    // blank until somebody stumbled into the right room.
    this.missions.briefHeadline(
      plan.missions
        .filter((m) => !m.optional && !MISSION_BY_ID[m.defId]?.hidden)
        .map((m) => m.uid),
    );
    state.mission.major = plan.missions.filter((m) => !m.optional).length;
    state.mission.optional = plan.missions.filter((m) => m.optional).length;
    state.mission.capacity = this.missionCapacity;
    this.publishMissions();
    this.broadcast('missions', this.missions.snapshot());
    console.log(
      `[missions] ${plan.mode} plan: ${plan.missions.map((m) => m.defId).join(', ')} (${plan.attempts} attempt(s), ${Object.keys(plan.puzzles).length} puzzles)`,
    );
  }

  /** Tick the mission framework against the authoritative world. */
  private updateMissions(dt: number): void {
    const state = this.state;
    if (!this.missions || state.matchState !== MatchState.PLAYING) return;
    const view = this.buildMissionWorld();
    this.missions.tick(view, dt);
    this.missions.updateCrates(view, dt);
    this.missionSync -= dt;
    if (this.missionSync <= 0) {
      this.missionSync = 0.25;
      this.publishMissions();
    }
  }

  /** Copy the manager's views + crates into the schema (cheap, throttled). */
  private publishMissions(): void {
    const state = this.state;
    if (!this.missions) return;
    const snapshot = this.missions.snapshot();
    const seen = new Set<string>();
    for (const view of snapshot.views) {
      const key = view.uid;
      seen.add(key);
      let ms = state.mission.missions.get(key);
      if (!ms) {
        ms = new MissionStateSchema();
        state.mission.missions.set(key, ms);
      }
      ms.defId = view.defId;
      ms.name = view.name;
      ms.category = view.category;
      ms.status = view.status;
      ms.optional = view.optional;
      ms.progress = view.progress;
      ms.stepLabel = view.stepLabel;
      ms.hint = view.hint;
      ms.discovered = view.discovered;
      ms.reward = view.reward;
      ms.difficulty = view.difficulty;
      ms.estSeconds = view.estSeconds;
      ms.failed = view.failed;
      if (view.status === 'completed') state.mission.completed = snapshot.views.filter((v) => v.status === 'completed').length;
    }
    for (const [key] of state.mission.missions) if (!seen.has(key)) state.mission.missions.delete(key);
    for (const crate of snapshot.crates) {
      let cs = state.mission.crates.get(crate.id);
      if (!cs) {
        cs = new CrateStateSchema();
        state.mission.crates.set(crate.id, cs);
      }
      cs.x = crate.x;
      cs.y = crate.y;
      cs.z = crate.z;
      cs.level = crate.level;
      cs.targetX = crate.targetX;
      cs.targetZ = crate.targetZ;
      cs.targetLevel = crate.targetLevel;
      cs.carriers = crate.carriers.join(',');
      cs.delivered = crate.delivered;
    }
  }

  /** The plain-data snapshot the mission evaluator reasons about. */
  private buildMissionWorld(): MissionWorldView {
    const state = this.state;
    const players: MissionPlayerView[] = [];
    for (const [id, p] of state.players) {
      if (p.role === 'ghost' && state.mode === 'hunt') continue;
      const inv: number[] = [];
      for (const itemId of p.inventory) {
        const item = state.items.get(itemId);
        if (item) inv.push(item.type);
      }
      players.push({
        id,
        name: p.name,
        x: p.x,
        y: p.y ?? 0,
        z: p.z,
        level: p.level || 'ground',
        room: this.roomAt(p.x, p.z),
        inventory: inv,
        alive: p.state === PS.ALIVE || p.state === PS.INJURED,
        downed: p.state === PS.DOWNED,
        hiding: !!p.hidingSpotId,
        carrying: '',
      });
    }
    const searchables = [...state.searchables.entries()].map(([id, sp]) => ({
      id,
      room: sp.room,
      level: sp.level,
      opened: sp.opened,
      byId: sp.searchedBy,
    }));
    const items = [...state.items.entries()].map(([id, it]) => ({
      id,
      type: it.type,
      x: it.x,
      z: it.z,
      holderId: it.holderId,
      active: it.active,
    }));
    const sensors = [...state.sensors.entries()].map(([id, sn]) => ({
      id,
      room: sn.room,
      level: sn.level,
      triggers: sn.triggers,
    }));
    const poweredZones: Record<string, number> = {};
    for (const [zone, value] of state.mission.power) poweredZones[zone] = value;
    const puzzles: Record<string, { solved: boolean }> = {};
    if (this.missionPlan) {
      for (const [id, inst] of Object.entries(this.missionPlan.puzzles)) puzzles[id] = { solved: inst.solved };
    }
    const crates = (this.missions?.snapshot().crates ?? []).map((c) => ({
      id: c.id,
      x: c.x,
      z: c.z,
      level: c.level,
      carriers: c.carriers,
      delivered: c.delivered,
      targetX: c.targetX,
      targetZ: c.targetZ,
    }));
    const ghost = this.ghostCtl?.brain ?? null;
    return {
      time: state.matchTime,
      players,
      searchables,
      items,
      evidence: this.investigation.collectedIds() as string[],
      sensors,
      puzzles,
      crates,
      poweredZones,
      powerOn: state.powerOn,
      generatorRunning: state.generator?.state === 'running',
      lockdown: state.blackoutZones.size > 0,
      ghost: {
        x: ghost?.x ?? 0,
        z: ghost?.z ?? 0,
        level: (ghost?.level as string) ?? 'ground',
        visible: !!state.ghost?.visible || state.ghostHuman?.visible === true,
        state: state.ghost?.stateName ?? '',
      },
      routes: [...state.escapeRoutes.values()].map((r) => ({ id: r.id, open: r.open })),
    };
  }

  /** Reward sink: every reward is applied to the real game. */
  private applyMissionReward(reward: MissionReward, defId: string, playerId: string): void {
    const state = this.state;
    const def = MISSION_BY_ID[defId];
    switch (reward.kind) {
      case 'xp': {
        const p = state.players.get(playerId);
        if (p) {
          p.xpGained += reward.amount ?? 40;
          p.objectivesDone += 1;
        }
        break;
      }
      case 'item': {
        const p = state.players.get(playerId);
        const type = reward.item ?? ItemType.BATTERY;
        const x = p?.x ?? 0;
        const z = p?.z ?? 0;
        const hasRoom = p ? p.inventory.length < INVENTORY_SLOTS : false;
        if (p && hasRoom) {
          const itemId = `m${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
          const item = new ItemState();
          item.type = type;
          item.x = x;
          item.z = z;
          item.holderId = playerId;
          item.active = true;
          state.items.set(itemId, item);
          p.inventory.push(itemId);
        } else {
          // No slot: drop it at their feet so nothing is lost.
          const itemId = `m${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
          const item = new ItemState();
          item.type = type;
          item.x = x;
          item.z = z;
          item.holderId = '';
          item.active = true;
          state.items.set(itemId, item);
        }
        break;
      }
      case 'power': {
        const zone = reward.zone ?? def?.powersZone ?? 'zone_electrical';
        state.mission.power.set(zone, 1);
        if (zone === 'zone_electrical' || (reward.amount ?? 1) >= 3) state.powerOn = true;
        if (zone === 'zone_electrical') state.powerOn = true;
        break;
      }
      case 'lighting': {
        state.mission.power.set(reward.zone ?? 'zone_main_corridor', 1);
        break;
      }
      case 'capacity': {
        this.missionCapacity += reward.amount ?? 1;
        state.mission.capacity = this.missionCapacity;
        break;
      }
      case 'route': {
        if (reward.route) this.missionOpenRoutes.add(reward.route);
        break;
      }
      case 'calm': {
        for (const id of state.players.keys()) {
          this.fear.applyEvent(id, 'objectiveDone');
          // A mission that calms the team applies the same relief twice.
          if (reward.amount) this.fear.applyEvent(id, 'escapedHunt');
        }
        break;
      }
      case 'reveal': {
        // Reveal the mission the reward points at: mark hidden ones discovered.
        for (const [uid, ms] of state.mission.missions) {
          if (ms.discovered) continue;
          ms.discovered = true;
          ms.status = ms.status === 'unavailable' ? 'available' : ms.status;
          void uid;
        }
        break;
      }
    }
    this.syncEscapeRoutes();
  }

  /** Mission event → the shared event feed. */
  private broadcastMissionEvent(text: string, kind: 'mission' | 'step' | 'puzzle' | 'fail'): void {
    this.broadcast('missionEvent', { text, kind });
    this.broadcast('event', { event: kind === 'fail' ? 'objectiveFailed' : 'objective', message: text });
    this.missionLog.push({ t: Math.round(this.state.matchTime), text, kind });
    if (this.missionLog.length > 40) this.missionLog.shift();
  }

  /** Is this player standing at a world point? (server-side, no client trust) */
  private playerAtPoint(playerId: string, x: number, z: number, level: string, radius: number): boolean {
    const p = this.state.players.get(playerId);
    if (!p || !p.connected) return false;
    if (p.state !== PS.ALIVE && p.state !== PS.INJURED) return false;
    if (p.hidingSpotId) return false;
    if ((p.level || 'ground') !== level) return false;
    return Math.hypot(p.x - x, p.z - z) <= radius;
  }

  /** Send one player their journal detail for a mission. */
  private sendMissionDetail(client: Client, uid: string): void {
    const detail = this.missions?.detail(uid);
    if (!detail) return;
    client.send('missionDetail', detail);
  }

}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizeName(raw: unknown): string {
  const s = String(raw ?? '').replace(/[<>&"']/g, '').trim().slice(0, 16);
  return s || 'Student';
}

// Referenced for potential future use; keeps imports honest.
void abilityDef;
void isStanding;
void zoneAt;
void INVENTORY_SLOTS;

/**
 * Remove a schema reference from a client's StateView if the installed
 * @colyseus/schema version supports explicit removal (V0.2 privacy).
 */
function takeGhostRefOutOfView(view: StateView, ref: unknown): void {
  const v = view as unknown as { remove?: (r: unknown) => void };
  if (typeof v.remove === 'function') v.remove(ref);
}
