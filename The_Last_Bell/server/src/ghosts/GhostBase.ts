import {ALL_DOORS} from '../../../shared/doors.js';
import {BURST_SECONDS,BURST_COOLDOWN,burstPace,interceptPoint} from '../../../shared/pursuit.js';
/**
 * V0.4 — GHOST BASE: the shared intelligence.
 *
 * One finite state machine, five personalities of ghost. Everything type-specific
 * lives in `./types/*`, everything memory-related in `GhostMemory`, everything
 * sensory in `GhostPerception`, everything navigational in `GhostNavigation`.
 *
 * THE RULES THIS FILE GUARANTEES
 *  1. The ghost only knows what it has seen, heard or learned (no wallhacks).
 *  2. It never attacks without a finished warning window (test 24).
 *  3. It gives up: search has a duration and a confidence floor (test 25).
 *  4. It never deadlocks: stuck detection escalates repath → sidestep → reposition
 *     and reposition is refused while a survivor can see it.
 *  5. Deterministic: every random draw comes from the seeded RNG, so a match can
 *     be replayed and a test can assert exact behaviour.
 */
import {
  GHOST,
  GhostState,
  PlayerState,
  type DifficultyConfig,
} from '../../../shared/constants.js';
import { DOORS, buildColliders, doorAABB, WALL_AABBS } from '../../../shared/map.js';
import { angleBetween, moveCircle, turnToward, type AABB } from '../../../shared/physics.js';
import { hasLineOfSight3, buildColliders3, type Box3 } from '../../../shared/physics3.js';
import { LEVEL_BY_ID, surfaceAt, type LevelId } from '../../../shared/levels.js';
import { RNG } from '../../../shared/rng.js';
import { GHOST_TYPES, type GhostId, type GhostPersonality } from '../../../shared/ghosts/GhostTypes.js';
import { speedFor } from '../../../shared/ghosts/GhostConfiguration.js';
import { AI_ABILITIES } from '../../../shared/ghosts/GhostAbilities.js';
import type { AiAbilityId } from '../../../shared/ghosts/GhostTypes.js';
import type { NoiseEvent } from '../../../shared/noise.js';
import { NOISE_PRIORITY } from '../../../shared/noise.js';
import { GhostMemory } from './GhostMemory.js';
import { GhostPerception, ambientLightAt } from './GhostPerception.js';
import { GhostNavigation, type NavPoint } from './GhostNavigation.js';
import { runtimeTuning, DIFFICULTY_PROFILES, type V04Difficulty, type RuntimeTuning } from './GhostBalance.js';
import { createStrategy, type StrategyBundle } from './types/index.js';
import type {
  GhostBrainHandle,
  GhostEventV4,
  GhostPlayerView,
  GhostWorldV4,
  AbilityPayload,
} from './GhostEvents.js';

export interface GhostBaseOptions {
  seed: number;
  ghost?: GhostId;
  personality?: GhostPersonality;
  difficulty?: V04Difficulty;
  levels?: LevelId[];
  adaptive?: boolean;
  /** Override the difficulty's dormant grace period (tests, AI takeover). */
  dormantTime?: number;
}

/** Which state may follow which. Anything not listed is refused. */
const TRANSITIONS: Record<GhostState, GhostState[]> = {
  [GhostState.DORMANT]: [GhostState.PATROL, GhostState.LISTEN, GhostState.OBSERVE, GhostState.MANIFEST],
  [GhostState.PATROL]: [
    GhostState.LISTEN,
    GhostState.INVESTIGATE,
    GhostState.OBSERVE,
    GhostState.STALK,
    GhostState.DECEIVE,
    GhostState.SEARCH,
    GhostState.CHASE,
    GhostState.HUNT_WARNING,
    GhostState.MANIFEST,
    GhostState.RECOVERY,
  ],
  [GhostState.LISTEN]: [GhostState.HUNT_WARNING, GhostState.INVESTIGATE, GhostState.PATROL, GhostState.CHASE, GhostState.SEARCH],
  [GhostState.INVESTIGATE]: [GhostState.HUNT_WARNING, 
    GhostState.SEARCH,
    GhostState.OBSERVE,
    GhostState.STALK,
    GhostState.DECEIVE,
    GhostState.CHASE,
    GhostState.PATROL,
    GhostState.MANIFEST,
  ],
  [GhostState.OBSERVE]: [
    GhostState.STALK,
    GhostState.HUNT_WARNING,
    GhostState.CHASE,
    GhostState.MANIFEST,
    GhostState.DECEIVE,
    GhostState.PATROL,
    GhostState.SEARCH,
  ],
  [GhostState.STALK]: [GhostState.HUNT_WARNING, GhostState.CHASE, GhostState.OBSERVE, GhostState.DECEIVE, GhostState.PATROL, GhostState.INVESTIGATE],
  [GhostState.SEARCH]: [GhostState.HUNT_WARNING, GhostState.PATROL, GhostState.INVESTIGATE, GhostState.OBSERVE, GhostState.CHASE, GhostState.RECOVERY, GhostState.LISTEN],
  [GhostState.DECEIVE]: [GhostState.STALK, GhostState.INVESTIGATE, GhostState.HUNT_WARNING, GhostState.CHASE, GhostState.PATROL, GhostState.SEARCH],
  [GhostState.MANIFEST]: [GhostState.HUNT_WARNING, GhostState.RETREAT, GhostState.CHASE, GhostState.PATROL],
  [GhostState.HUNT_WARNING]: [GhostState.HUNT, GhostState.CHASE, GhostState.RETREAT, GhostState.PATROL],
  [GhostState.HUNT]: [GhostState.ATTACK, GhostState.CHASE, GhostState.RETREAT, GhostState.RECOVERY, GhostState.SEARCH],
  // A chase that closes the distance must be able to serve its warning first
  // (test 17 / 24): CHASE → HUNT_WARNING → HUNT → ATTACK.
  [GhostState.CHASE]: [GhostState.ATTACK, GhostState.SEARCH, GhostState.HUNT, GhostState.HUNT_WARNING, GhostState.RETREAT, GhostState.PATROL, GhostState.COOLDOWN],
  [GhostState.ATTACK]: [GhostState.COOLDOWN, GhostState.RETREAT],
  [GhostState.COOLDOWN]: [GhostState.HUNT_WARNING, GhostState.RECOVERY, GhostState.PATROL, GhostState.SEARCH, GhostState.CHASE],
  [GhostState.RETREAT]: [GhostState.HUNT_WARNING, GhostState.RECOVERY, GhostState.PATROL, GhostState.SEARCH],
  [GhostState.RECOVERY]: [GhostState.HUNT_WARNING, GhostState.PATROL, GhostState.SEARCH, GhostState.OBSERVE, GhostState.CHASE],
};

const CLOSED_STATES: GhostState[] = [GhostState.DORMANT, GhostState.COOLDOWN, GhostState.ATTACK, GhostState.RECOVERY];

export class GhostBase implements GhostBrainHandle {
  // ------------------------------------------------------------- transform
  x = 0;
  z = 0;
  y = 0;
  level: LevelId = 'ground';
  yaw = 0;
  speed = 0;
  state: GhostState = GhostState.DORMANT;
  visible = false;
  targetId = '';
  intent = 'waking up';

  // ------------------------------------------------------------- identity
  readonly ghost: GhostId;
  readonly personality: GhostPersonality;
  readonly difficulty: V04Difficulty;
  levels: LevelId[];
  adaptive: boolean;
  readonly tuning: RuntimeTuning;
  nightPressure = 0;

  // ------------------------------------------------------------- modules
  readonly memory: GhostMemory;
  readonly perception: GhostPerception;
  readonly nav: GhostNavigation;
  private strategy: StrategyBundle;

  // ------------------------------------------------------------- internals
  private rng: RNG;
  private dormantTimer: number;
  private baseDormant: number;
  private stateEnteredAt = 0;
  private stateDeadline = 0;
  private holdUntil = 0;
  private attackCooldown = 0;
  private attackArmedAt = 0;
  /** True once a hunt warning has completed — attacks are illegal before that. */
  private hasWarned = false;
  private trackId='';
  private leadX=0;
  private leadZ=0;
  private loseSightTimer = 0;
  private lastKnownX = 0;
  private lastKnownZ = 0;
  private lastKnownLevel: LevelId = 'ground';
  private hasLastKnown = false;
  private lastContactTime = -Infinity;
  private cooldowns = new Map<AiAbilityId, number>();
  private abilityTimer = 0;
  private colliders: Box3[] = [];
  private colliders2: AABB[] = [];
  private colliderKey = '';
  private heard: { x: number; z: number; level: LevelId; confidence: number } | null = null;
  private lastTime = 0;
  private driftTimer = 20;
  private recentPatrol: string[] = [];
  private lastLead = -1;
  private searchSpots: NavPoint[] = [];
  private searchSpotIndex = 0;
  private lastVisibleIds: string[] = [];
  private huntEndsAt = 0;
  private stepsSinceContact = 0;
  /** Time of the last noise that was loud enough to make the ghost stop and listen. */
  private lastListenNoise = -Infinity;
  private debugNotes: string[] = [];
  private perceptionMs = 0;
  private navMs = 0;

  constructor(opts: GhostBaseOptions) {
    this.ghost = opts.ghost ?? 'headmaster';
    this.personality = opts.personality ?? 'patient';
    this.difficulty = opts.difficulty ?? 'normal';
    this.levels = opts.levels && opts.levels.length > 0 ? [...opts.levels] : ['ground'];
    this.adaptive = opts.adaptive ?? true;
    this.rng = new RNG(opts.seed >>> 0);
    const prof = DIFFICULTY_PROFILES[this.difficulty];
    this.dormantTimer = opts.dormantTime ?? prof.dormantTime;
    this.baseDormant = this.dormantTimer;
    this.tuning = runtimeTuning(this.difficulty, this.personality, 0, this.adaptive, this.ghost);
    this.memory = new GhostMemory({ ghost: this.ghost });
    this.perception = new GhostPerception(this.ghost);
    this.nav = new GhostNavigation({ levels: this.levels });
    this.strategy = createStrategy(this.ghost);
  }

  // ------------------------------------------------------------------ setup

  spawn(x: number, z: number, level: LevelId = 'ground'): void {
    this.x = x;
    this.z = z;
    this.level = level;
    this.y = LEVEL_BY_ID[level].y;
    this.resetTactics();this.disturbance=undefined;this.focusWeight=this.focusUntil=this.pauseAt=this.speed=0;this.heard=null;this.lastListenNoise=-Infinity;
    this.state = GhostState.DORMANT;
    this.visible = false;
    this.targetId = '';
    this.trackId='';this.leadX=this.leadZ=0;
    this.nav.clear();
    this.hasLastKnown = false;
    this.lastContactTime = -Infinity;
    this.attackCooldown = 0;
    this.attackArmedAt = 0;
    this.hasWarned = false;
    this.cooldowns.clear();
    this.recentPatrol.length=0;
    this.lastLead=-1;
    this.driftTimer=20;
    this.memory.reset();
    this.perception.reset();
    this.dormantTimer = this.baseDormant;
    this.intent = 'dormant';
    this.debugNotes = [];
  }

  /** Full reset for a rematch (memory, cooldowns, director-facing timers). */
  reset(seed: number): void {
    this.rng = new RNG(seed >>> 0);
    this.resetTactics();this.disturbance=undefined;this.focusWeight=this.focusUntil=this.pauseAt=this.speed=0;this.heard=null;this.lastListenNoise=-Infinity;
    this.recentPatrol.length=0;
    this.lastLead=-1;
    this.driftTimer=20;
    this.memory.reset();
    this.perception.reset();
    this.nav.clear();
    this.cooldowns.clear();
    this.debugNotes = [];
    this.state = GhostState.DORMANT;
    this.dormantTimer = this.baseDormant;
    this.lastContactTime = -Infinity;
    this.hasLastKnown = false;
  }

  // A dropped item is a location, never a live target. Preserve a chase or warning.
  followImpact(x:number,z:number,level:LevelId){
    if(![GhostState.DORMANT,GhostState.PATROL,GhostState.INVESTIGATE,GhostState.LISTEN,GhostState.SEARCH,GhostState.STALK].includes(this.state))return false;
    if(this.state===GhostState.DORMANT){
      this.transition(GhostState.PATROL,'woken by a crash');
      this.pending.push({type:'wake'});
    }
    if(!this.goTo(x,z,level))return false;
    this.lastKnownX=x;this.lastKnownZ=z;this.lastKnownLevel=level;this.hasLastKnown=true;
    this.heard={x,z,level,confidence:1};
    this.focusWeight=1.35;this.focusUntil=this.lastTime+2.4;this.hold(.33);
    this.transition(GhostState.INVESTIGATE,'following a clatter');
    this.stateDeadline=this.lastTime+28;
    return true;
  }

  /** External stimulus: a noise at (x, z, level) the ghost may investigate. */
  investigate(x: number, z: number, _view?: unknown, level?: LevelId, priority = 0.6): void {
    if (this.state === GhostState.CHASE || this.state === GhostState.HUNT || this.state === GhostState.ATTACK || this.state===GhostState.HUNT_WARNING) return;
    if (this.state === GhostState.DORMANT) return;
    const lvl = level ?? this.level;
    this.lastKnownX = x;
    this.lastKnownZ = z;
    this.lastKnownLevel = lvl;
    this.hasLastKnown = true;
    this.memory.remember({
      kind: 'sound',
      x,
      z,
      y: LEVEL_BY_ID[lvl].y,
      level: lvl,
      room: '',
      confidence: Math.min(1, 0.45 + priority * 0.5),
      born: this.lastTime,
      entity: '',
    });
    // A loud, unambiguous sound makes the ghost stop and listen first.
    if (priority >= 0.9 && this.state === GhostState.PATROL) {
      this.heard={x,z,level:lvl,confidence:1};
      this.transition(GhostState.LISTEN, 'a loud noise');
      this.hold(1.6);
      return;
    }
    if (this.state === GhostState.SEARCH) return; // already looking
    this.transition(GhostState.INVESTIGATE, 'investigating a sound');
    this.goTo(x, z, lvl);
    this.stateDeadline = this.lastTime + 26;
  }

  // --------------------------------------------------------- brain handle API

  random(): number {
    return this.rng.next();
  }

  emit(ev: GhostEventV4): void {
    this.pending.push(ev);
  }

  transition(to: GhostState, reason: string): boolean {
    if (this.state === to) return false;
    const allowed = TRANSITIONS[this.state] ?? [];
    if (!allowed.includes(to)) return false;
    const from = this.state;
    this.state = to;
    this.stateTime = 0;
    this.stateEnteredAt = this.lastTime;
    this.intent = reason;
    if((to===GhostState.CHASE||to===GhostState.HUNT_WARNING||to===GhostState.HUNT)&&this.holdUntil-this.lastTime<=1.6)this.holdUntil=0;
    if(to===GhostState.INVESTIGATE)this.stateDeadline=this.lastTime+28;
    this.visible = to!==GhostState.RECOVERY && to!==GhostState.DORMANT;
    this.pending.push({ type: 'stateChange', from, to });
    // Enter hooks.
    switch (to) {
      case GhostState.PATROL:
        this.pickPatrolTarget();
        break;
      case GhostState.SEARCH:
        this.beginSearch();
        break;
      case GhostState.HUNT_WARNING: {
        const def = GHOST_TYPES[this.ghost];
        this.hasWarned = false;
        const victim=this.view.players.find(p=>p.id===this.targetId);
        // A blind-side collision triggers a fast turn. Distant sightings keep the full tell.
        const duration=from===GhostState.COOLDOWN?1.15:victim && this.contact(victim,2.45) &&
          (Math.hypot(victim.x-this.x,victim.z-this.z)<1.05 ||
           Math.cos(this.yaw-Math.atan2(victim.x-this.x,victim.z-this.z))<.55)
          ? (this.view.difficulty.id==='story'?1.35:.85) : this.tuning.warningDuration;
        this.attackArmedAt = this.lastTime + duration;
        this.pending.push({
          type: 'warning',
          warningId: def.warning.id,
          name: def.warning.name,
          cue: def.warning.cue,
          duration,
          targetId: this.targetId,
        });
        if (this.targetId) this.pending.push({ type: 'huntStart', targetId: this.targetId });
        this.strategy.strategy.onHuntStart?.({
          brain: this,
          view: this.view,
          dt: 0,
          time: this.lastTime,
          targetId: this.targetId,
        });
        break;
      }
      case GhostState.HUNT:
        // The warning has been served: the hunt is now dangerous.
        this.hasWarned = true;
        this.attackArmedAt = Math.max(this.attackArmedAt, this.lastTime + 0.35);
        this.huntEndsAt = this.lastTime + 30;
        break;
      case GhostState.RECOVERY:
        this.pending.push({ type: 'huntEnd' });
        break;
      case GhostState.COOLDOWN:
        this.hasWarned=false;
        break;
      default:
        break;
    }
    return true;
  }

  goTo(x: number, z: number, level?: LevelId): boolean {
    const target: NavPoint = { x, y: LEVEL_BY_ID[level ?? this.level].y, z, level: level ?? this.level };
    return this.nav.plan({ x: this.x, y: this.y, z: this.z, level: this.level }, target, { force: true });
  }

  hold(seconds: number): void {
    this.holdUntil = this.lastTime + seconds;
  }

  tryAbility(id: AiAbilityId): boolean {
    const def = AI_ABILITIES[id];
    if (!def || def.passive) return false;
    if ((this.cooldowns.get(id) ?? 0) > this.lastTime) return false;
    if (this.state === GhostState.DORMANT || this.state === GhostState.RECOVERY) return false;
    const cooldown = def.cooldown / Math.max(0.5, this.tuning.abilityRate);
    this.cooldowns.set(id, this.lastTime + cooldown);
    return true;
  }

  cooldownOf(id: AiAbilityId): number {
    return Math.max(0, (this.cooldowns.get(id) ?? 0) - this.lastTime);
  }

  nearestKnownPlayer(): GhostPlayerView | null {
    const seen = this.visiblePlayers();
    if (seen.length > 0) {
      return seen.slice().sort((a, b) => Math.hypot(a.x - this.x, a.z - this.z) - Math.hypot(b.x - this.x, b.z - this.z))[0];
    }
    const mem = this.memory.bestOf(['sight', 'sound', 'hide', 'door'], this.lastTime);
    if (!mem) return null;
    return this.view.players.find((p) => Math.hypot(p.x - mem.x, p.z - mem.z) < 3) ?? null;
  }

  visiblePlayers(): GhostPlayerView[] {
    const out: GhostPlayerView[] = [];
    for (const id of this.lastVisibleIds) {
      const p = this.view.players.find((pp) => pp.id === id);
      if (p) out.push(p);
    }
    return out;
  }

  lastHeard(): { x: number; z: number; level: LevelId; confidence: number } | null {
    return this.heard;
  }

  setIntent(text: string): void {
    this.intent = text;
  }

  ambientLight(): number {
    return ambientLightAt({
      powerOn: this.view?.powerOn ?? false,
      blackout: this.inBlackout(),
      time: this.lastTime,
    });
  }

  // ------------------------------------------------------------- main update

  private burstUntil=0;
  private nextBurst=0;
  private seenFor=0;
  private quietUntil=0;
  private nextQuiet=0;
  private ambushWaitUntil=0;
  private ambushUsed=false;
  private braceFocus="";
  get silentApproach(){return this.lastTime<this.quietUntil &&
    [GhostState.CHASE,GhostState.SEARCH,GhostState.INVESTIGATE,GhostState.STALK].includes(this.state);}
  private resetTactics(){
    this.burstUntil=this.nextBurst=this.seenFor=this.quietUntil=this.nextQuiet=0;
    this.holdUntil=0;this.loseSightTimer=0;this.ambushWaitUntil=0;this.ambushUsed=false;this.braceFocus="";
    this.witnesses.clear();
  }
  private witnesses = new Map<string,{spotId:string;x:number;z:number;level:LevelId;until:number;next:number;wait:number;feint:number;feintUntil:number;backX:number;backZ:number}>();

  forgetEntry(id:string){this.witnesses.delete(id);}

  watchEntry(id:string,p:{x:number;y:number;z:number;crouching:boolean},
    spot:{id:string;standX:number;standZ:number;level:LevelId},now:number){
    this.forgetEntry(id);
    if(this.state===GhostState.DORMANT || this.level!==spot.level || Math.abs(this.y-p.y)>1.3)return;
    const senses=GHOST_TYPES[this.ghost].senses;
    const pursuing=this.state===GhostState.CHASE || this.state===GhostState.HUNT || this.state===GhostState.HUNT_WARNING;
    const dx=p.x-this.x,dz=p.z-this.z,d=Math.hypot(dx,dz);
    if(d>(pursuing?senses.huntRange:senses.range) ||
       dx*Math.sin(this.yaw)+dz*Math.cos(this.yaw)<d*Math.cos((pursuing?senses.huntFov:senses.fov)/2))return;
    if(!hasLineOfSight3({x:this.x,y:this.y+1.43,z:this.z},
        {x:p.x,y:p.y+(p.crouching?.86:1.24),z:p.z},this.colliders))return;
    this.witnesses.set(id,{spotId:spot.id,x:spot.standX,z:spot.standZ,level:spot.level,until:now+22,next:0,wait:0,feint:this.view.doorEscapeTactics&&this.rng.next()<.38?0:2,feintUntil:0,
      backX:this.x,backZ:this.z});
  }

  private checkCupboard(dt:number,view:GhostWorldV4,events:GhostEventV4[]){
    for(const [id,w] of this.witnesses){
      const t=view.players.find(p=>p.id===id);
      if(!t?.connected || t.hidingSpotId!==w.spotId || view.time>w.until || t.level!==w.level){
        this.forgetEntry(id); continue;
      }
      if(this.state===GhostState.ATTACK || this.state===GhostState.COOLDOWN)return false;
      this.targetId=id;
      this.transition(GhostState.CHASE,'checking cupboard');
      this.visible=true;
      const d=Math.hypot(this.x-w.x,this.z-w.z);
      const clear=this.level===w.level && hasLineOfSight3({x:this.x,y:this.y+1.25,z:this.z},
          {x:w.x,y:t.y+1.25,z:w.z},this.colliders);
      if(w.feint===0 && clear && d<=2.7 && d>1.1){
        // Retreat for a moment before returning to the witnessed cupboard.
        w.feint=1;w.feintUntil=view.time+2.3;
        const dx=(this.x-w.x)/d,dz=(this.z-w.z)/d;
        w.backX=this.x+dx*1.8;w.backZ=this.z+dz*1.8;
        this.goTo(w.backX,w.backZ,w.level);
      }
      if(w.feint===1){
        if(view.time<w.feintUntil){
          this.intent='waiting nearby';
          this.moveAlongPath(this.speedForState('search')*.72,dt,events);
          return true;
        }
        w.feint=2;w.next=0;
      }
      if(!clear || d>1.45){
        w.wait=0;
        if(view.time>=w.next){this.goTo(w.x,w.z,w.level);w.next=view.time+.8;}
        if(clear && d<6)this.closeGap(w,dt,'hunt');
        else this.moveAlongPath(this.speedForState('hunt'),dt,events);
      }else{
        this.speed=0;
        this.yaw=Math.atan2(t.x-this.x,t.z-this.z);
        if(!w.wait)events.push({type:'cupboardWarning',targetId:id,spotId:w.spotId});
        w.wait+=dt;
        if(w.wait>=1.2 && t.protection<=0 && this.attackCooldown<=0){
          events.push({type:'caughtHiding',targetId:id,spotId:w.spotId});
          this.forgetEntry(id);
          this.attackCooldown=2;
          this.transition(GhostState.SEARCH,'checking the room');
        }
      }
      return true;
    }
    return false;
  }

  private contact(p:GhostPlayerView, radius:number):boolean {
    if(!p.connected || p.hidingSpotId || p.protection>0 || p.level!==this.level ||
      (p.state!==PlayerState.ALIVE && p.state!==PlayerState.INJURED) ||
      Math.abs(p.y-this.y)>1.25 || Math.hypot(p.x-this.x,p.z-this.z)>radius)return false;
    return hasLineOfSight3({x:this.x,y:this.y+1.43,z:this.z},
      {x:p.x,y:p.y+(p.crouching?.86:1.24),z:p.z},this.colliders);
  }

  private disturbance?:{x:number;z:number;until:number};
  private focusWeight=0;
  private focusUntil=0;
  private pauseAt=0;
  hearObjective(x:number,z:number){
    this.disturbance={x,z,until:this.lastTime+10};
  }
  private respondToObjective(view:GhostWorldV4){
    const sound=this.disturbance;
    if(!sound)return;
    if(view.time>sound.until){this.disturbance=undefined;return}
    if(![GhostState.DORMANT,GhostState.PATROL,GhostState.LISTEN,GhostState.INVESTIGATE,GhostState.SEARCH].includes(this.state))return;
    this.disturbance=undefined;
    const {x,z}=sound;
    const atGate=z>15;
    const dest=atGate?{x:0,z:19.5}:{x:x>30?30:25,z:1.5};
    if(this.state===GhostState.DORMANT){this.transition(GhostState.PATROL,'the bell wakes');this.pending.push({type:'wake'})}
    this.transition(GhostState.INVESTIGATE,'following the electrical echo');
    this.visible=true;this.focusUntil=view.time+4;this.focusWeight=1.65;
    this.lastKnownX=dest.x;this.lastKnownZ=dest.z;this.lastKnownLevel='ground';this.hasLastKnown=true;
    this.goTo(dest.x,dest.z,'ground');this.stateDeadline=view.time+24;
    this.hold(this.rng.range(.45,1.2));
  }
  private pending: GhostEventV4[] = [];
  private view: GhostWorldV4 = emptyView();
  stateTime = 0;

  update(dt: number, viewIn: GhostWorldV4): GhostEventV4[] {
    const events: GhostEventV4[] = [];
    this.pending = events;
    const view = normalizeView(viewIn, this.levels);
    this.view = view;
    this.lastTime = view.time;
    this.stateTime += dt;
    const diff: DifficultyConfig = view.difficulty;

    // Rebuild colliders when the door set changes (cheap, keyed).
    this.syncColliders(view);

    // --- modules -----------------------------------------------------------
    const t0 = now();
    const ambient = view.powerOn ? 0.7 : 0.3;
    const per = this.perception.update(
      dt,
      view.players.filter(p=>p.connected).map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        z: p.z,
        level: p.level,
        state: p.state,
        crouching: p.crouching,
        sprinting: p.sprinting,
        moving: p.moving,
        hidingSpotId: p.hidingSpotId,
        flashlightOn: p.flashlightOn,light:p.light,
      })),
      {
        x: this.x,
        y: this.y,
        z: this.z,
        level: this.level,
        yaw: this.yaw,
        hunting: this.state === GhostState.CHASE || this.state === GhostState.HUNT || this.state === GhostState.HUNT_WARNING,
        ghost: this.ghost,
        colliders: this.colliders,
        ambientLight: ambient,
        time: view.time,
      },
      view.noises,
    );
    this.perceptionMs = now() - t0;

    this.lastVisibleIds = per.identified.map(s=>s.id).filter(id=>{
      const p=view.players.find(q=>q.id===id);
      return p&&p.connected&&p.state!==PlayerState.DOWNED&&p.protection<=0;
    });
    this.ingestPerception(per, view);
    this.memory.update(view.time, dt);

    // Ability cooldown clock.
    for (const [id, until] of this.cooldowns) {
      if (until <= view.time) this.cooldowns.delete(id);
    }
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.abilityTimer += dt;

    // --- state machine -----------------------------------------------------
    if (view.frozen) {
      this.speed = 0;
      return events;
    }

    this.respondToObjective(view);
    if(this.braceFocus){
      const door=ALL_DOORS.find(d=>d.id===this.braceFocus);
      const ds=view.doors.get(this.braceFocus);
      if(door&&ds?.brace===1&&!ds.open&&door.level===this.level&&
        Math.hypot(door.x-this.x,door.z-this.z)<=1.8&&
        !view.players.some(p=>this.contact(p,1.8))){
        this.speed=0;this.yaw=Math.atan2(door.x-this.x,door.z-this.z);this.intent='forcing a barricade';
        events.push({type:'doorOpened',doorId:door.id});
        return events;
      }
      this.braceFocus='';
    }
    if(this.checkCupboard(dt,view,events))return events;
    // At arm's length a passing player makes contact even in darkness.
    let close:GhostPlayerView|undefined;
    if(this.state!==GhostState.DORMANT && this.state!==GhostState.ATTACK &&
       this.state!==GhostState.COOLDOWN && this.attackCooldown<=0){
      let nearest=2.45;
      for(const p of view.players)if(this.contact(p,nearest)){
        nearest=Math.hypot(p.x-this.x,p.z-this.z);close=p;
      }
      if(close){
        const current=view.players.find(p=>p.id===this.targetId);
        if(!current || !this.contact(current,2.45) || this.state!==GhostState.HUNT_WARNING)this.targetId=close.id;
        if(!this.lastVisibleIds.includes(close.id))this.lastVisibleIds.push(close.id);
        if(this.state!==GhostState.HUNT && this.state!==GhostState.HUNT_WARNING){
          this.transition(GhostState.HUNT_WARNING,'footsteps at my shoulder');
        }
      }
    }
    switch (this.state) {
      case GhostState.DORMANT:
        this.tickDormant(dt, view, events);
        break;
      case GhostState.PATROL:
        this.tickPatrol(dt, view, events);
        break;
      case GhostState.LISTEN:
        this.tickListen(dt, view, events);
        break;
      case GhostState.INVESTIGATE:
        this.tickInvestigate(dt, view, events);
        break;
      case GhostState.OBSERVE:
        this.tickObserve(dt, view, events);
        break;
      case GhostState.STALK:
        this.tickStalk(dt, view, events);
        break;
      case GhostState.SEARCH:
        this.tickSearch(dt, view, events);
        break;
      case GhostState.DECEIVE:
        this.tickDeceive(dt, view, events);
        break;
      case GhostState.MANIFEST:
        this.tickManifest(dt, view, events);
        break;
      case GhostState.HUNT_WARNING:
        this.tickHuntWarning(dt, view, events);
        break;
      case GhostState.HUNT:
        this.tickHunt(dt, view, events);
        break;
      case GhostState.CHASE:
        this.tickChase(dt, view, events);
        break;
      case GhostState.ATTACK:
        this.transition(GhostState.COOLDOWN, 'following through');
        break;
      case GhostState.COOLDOWN:
        this.speed = 0;
        // Recoil, then check whether the victim actually left. Never follow a protected
        // player through a wall or reveal a hiding spot.
        if(this.attackCooldown<=0){
          const nearby=view.players.find(p=>this.contact(p,3));
          if(nearby){
            this.targetId=nearby.id;
            this.transition(GhostState.HUNT_WARNING,'still within reach');
          }else this.transition(GhostState.RECOVERY,'search again');
        }
        break;
      case GhostState.RETREAT:
        this.tickRetreat(dt, view, events);
        break;
      case GhostState.RECOVERY:
        this.tickRecovery(dt, view, events);
        break;
      default:
        break;
    }

    // --- shared movement + senses -----------------------------------------
    // Each state owns exactly one movement step. Idle and listening states stand still.
    if (!CLOSED_STATES.includes(this.state) && this.state !== GhostState.DORMANT) {
      if(!close)this.reactToSight(per, view, events, diff);
    }

    // --- per-ghost strategy -------------------------------------------------
    const navT0 = now();
    this.strategy.strategy.tick?.({ brain: this, view, dt, time: view.time });
    this.navMs = now() - navT0;

    // Stuck detection + recovery ladder.
    if(this.lastTime<this.holdUntil||[GhostState.LISTEN,GhostState.OBSERVE,GhostState.DORMANT].includes(this.state))return events;
    if(events.some(e=>e.type==='doorOpened'&&view.doors.get(e.doorId)?.brace===1))return events;
    const stuck = this.nav.tick(dt, { x: this.x, y: this.y, z: this.z, level: this.level });
    if (stuck.recovery === 'sidestep') {
      const spot = this.nav.sidestep({ x: this.x, y: this.y, z: this.z, level: this.level }, () => this.rng.next());
      if (spot) this.goTo(spot.x, spot.z, spot.level);
    } else if (stuck.recovery === 'reposition') {
      this.recoverFromStuck();
    }

    // Anti-stall drift: if nothing has happened for a long time, drift toward
    // activity the ghost could plausibly know about.
    this.tickDrift(dt, view);

    return events;
  }

  // ------------------------------------------------------------------ states

  private tickDormant(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    this.speed = 0;
    this.dormantTimer -= dt;
    this.yaw = turnToward(this.yaw, this.yaw + dt * 0.4, dt * 0.4);
    if (this.dormantTimer <= 0) {
      this.transition(GhostState.PATROL, 'awake');
      events.push({ type: 'wake' });
    }
  }

  private tickPatrol(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void events;
    if (this.nav.hasPath) {
      this.moveAlongPath(this.speedForState('patrol'), dt);
      if (this.nav.remaining === 0) {
        if(view.time>=this.pauseAt){
          this.pauseAt=view.time+this.rng.range(10,19);
          this.hold(this.rng.range(.55,1.45));this.speed=0;
        }
        this.pickPatrolTarget();
      }
    } else {
      this.pickPatrolTarget();
    }
    // Curiosity: an unexamined disturbance nearby is worth a detour.
    if (this.memory.profile().searchAccuracy > 0 && this.stateTime > 3) {
      const mem = this.memory.bestOf(['door', 'sound'], view.time);
      if (mem && mem.confidence > 0.55 && Math.hypot(mem.x - this.x, mem.z - this.z) < 14 && this.rng.next() < 0.02) {
        this.transition(GhostState.INVESTIGATE, 'something was disturbed nearby');
        this.goTo(mem.x, mem.z, mem.level);
      }
    }
  }

  private tickListen(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void dt;
    void events;
    this.speed = 0;
    // Look toward the sound while holding still.
    if (this.heard) {
      const targetYaw = Math.atan2(this.heard.x - this.x, this.heard.z - this.z);
      this.yaw = turnToward(this.yaw, targetYaw, dt*3.5);
    }
    if (this.lastTime >= this.holdUntil) {
      if (this.heard) {
        this.transition(GhostState.INVESTIGATE, 'going to look');
        this.goTo(this.heard.x, this.heard.z, this.heard.level);
        this.stateDeadline = this.lastTime + 24;
      } else {
        this.transition(GhostState.PATROL, 'nothing there');
      }
    }
    if (this.lastVisibleIds.length > 0) {
      this.targetId = this.lastVisibleIds[0];
      this.transition(GhostState.CHASE, 'saw something move');
    }
    void view;
  }

  private tickInvestigate(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void events;
    if (this.lastVisibleIds.length > 0) {
      this.targetId = this.lastVisibleIds[0];
      this.transition(GhostState.CHASE, 'target in sight');
      return;
    }
    if(this.lastTime<this.holdUntil){
      this.speed=0;
      this.yaw=turnToward(this.yaw,Math.atan2(this.lastKnownX-this.x,this.lastKnownZ-this.z),dt*4);
      return;
    }
    if(this.stateTime>28&&view.time>this.stateDeadline){
      this.nav.clear();this.transition(GhostState.SEARCH,'echo faded');return;
    }
    if (this.nav.hasPath && this.nav.remaining > 0) {
      this.moveAlongPath(this.speedForState('search'), dt);
      return;
    }
    // Arrived: search the area, or look for evidence of a hiding survivor.
    this.transition(GhostState.SEARCH, 'arrived at the disturbance');
    void view;
  }

  private tickObserve(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void dt;
    const seen = this.currentlyVisible(view);
    if (seen.length === 0) {
      // The thing it was watching is gone. That is a decision point, not a chase.
      if (this.stateTime > 2.5) {
        if (this.hasLastKnown && this.rng.next() < 0.65) {
          this.transition(GhostState.INVESTIGATE, 'where did it go');
          this.goTo(this.lastKnownX, this.lastKnownZ, this.lastKnownLevel);
        } else {
          this.transition(GhostState.PATROL, 'lost interest');
        }
      }
      return;
    }
    this.speed = 0;
    const t = seen[0];
    const targetYaw = Math.atan2(t.x - this.x, t.z - this.z);
    this.yaw = turnToward(this.yaw, targetYaw, 0.08);
    this.targetId = t.id;
    // Watching raises intent. Aggressive/patient personalities differ in how
    // long they are willing to just stand there.
    const escalate = 3.5 + 4 * (1 - this.tuning.persistence);
    if (this.stateTime > escalate) {
      const raise = this.personality === 'aggressive' ? this.rng.next() < 0.85 : this.rng.next() < 0.55 * this.tuning.abilityRate;
      if (raise) {
        this.transition(GhostState.HUNT_WARNING, 'decided to make it known');
      } else {
        this.transition(GhostState.STALK, 'following quietly');
      }
    }
    void events;
  }

  private tickStalk(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void events;
    const seen = this.currentlyVisible(view);
    if (seen.length === 0) {
      if (this.stateTime > 3) this.transition(GhostState.INVESTIGATE, 'lost the trail');
      return;
    }
    const t = seen[0];
    this.targetId = t.id;
    // Keep a respectful distance until the moment comes.
    const dist = Math.hypot(t.x - this.x, t.z - this.z);
    const desired = 7.5;
    if (dist > desired + 1.5) this.moveAlongPath(this.speedForState('search'), dt);
    else this.speed = 0;
    if (this.nav.remaining === 0 && dist > 2) this.goTo(t.x, t.z, t.level);
    const patience = this.personality === 'patient' ? 10 : 6;
    if (this.stateTime > patience || dist < 3.2) {
      this.transition(GhostState.HUNT_WARNING, 'close enough');
    }
  }

  private tickSearch(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    const seen = this.currentlyVisible(view);
    if (seen.length > 0) {
      this.targetId = seen[0].id;
      this.transition(GhostState.CHASE, 'found them');
      return;
    }
    // Walk the search ring: hiding spots first (by learned suspicion), then
    // around the room. Mistakes are allowed on purpose.
    const spot = this.searchSpots[this.searchSpotIndex];
    if (spot && this.nav.remaining > 0) {
      this.moveAlongPath(this.speedForState('search'), dt);
    } else if (this.searchSpotIndex < this.searchSpots.length - 1) {
      this.searchSpotIndex++;
      const next = this.searchSpots[this.searchSpotIndex];
      this.goTo(next.x, next.z, next.level);
    } else {
      this.speed = 0;
      this.yaw += dt * 1.65*Math.cos(this.stateTime*1.4);
    }
    const maxSearch = 5 + this.tuning.persistence * 9 + this.tension()*3;
    if (this.stateTime > maxSearch) {
      this.memory.noteSearchResult(false);
      this.transition(GhostState.PATROL, 'giving up this trail');
      events.push({ type: 'debug', note: 'search timed out' });
    }
    void events;
  }

  private tickDeceive(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void dt;
    void events;
    this.speed = 0;
    if (this.stateTime > 1.4) {
      this.transition(this.lastVisibleIds.length > 0 ? GhostState.STALK : GhostState.INVESTIGATE, 'deception laid');
    }
    void view;
  }

  private tickManifest(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void dt;
    this.speed = 0;
    this.visible = true;
    if (this.stateTime > 2.6) {
      if (this.lastVisibleIds.length > 0 && this.rng.next() < 0.6) {
        this.targetId = this.lastVisibleIds[0];
        this.transition(GhostState.HUNT_WARNING, 'following up the display');
      } else {
        this.transition(GhostState.RETREAT, 'gone again');
      }
    }
    void view;
    void events;
  }

  private tickHuntWarning(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void dt;
    void events;
    // The warning is a real, survivable window: the ghost stalks toward the
    // target but cannot attack until it ends.
    const t = this.view.players.find((p) => p.id === this.targetId) ?? null;
    if (t) {
      const dist = Math.hypot(t.x - this.x, t.z - this.z);
      if(this.contact(t,6)){
        this.yaw=turnToward(this.yaw,Math.atan2(t.x-this.x,t.z-this.z),dt*13);
        this.speed=0;
        if(dist>1.45 && this.level==='ground')this.closeGap(t,dt,'search');
      }else if(this.lastVisibleIds.includes(t.id)){
        if(this.stateTime%.35<dt)this.goTo(t.x,t.z,t.level);
        this.moveAlongPath(this.speedForState('search'),dt);
      }else this.speed=0;
    }
    if (this.lastTime >= this.attackArmedAt) {
      this.transition(GhostState.HUNT, 'hunt begun');
    }
    void view;
  }

  private tickHunt(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    const t = this.view.players.find((p) => p.id === this.targetId) ?? null;
    if (!t || (t.state !== PlayerState.ALIVE && t.state !== PlayerState.INJURED && t.state !== PlayerState.DOWNED)) {
      this.targetId = '';
      this.transition(GhostState.RETREAT, 'nothing to hunt');
      return;
    }
    this.chaseTarget(t, dt, view, events);
    if (this.lastTime > this.huntEndsAt) {
      this.transition(GhostState.RETREAT, 'hunt spent');
    }
    void view;
  }

  private tickChase(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    const t = this.view.players.find((p) => p.id === this.targetId) ?? null;
    if (!t || (t.state !== PlayerState.ALIVE && t.state !== PlayerState.INJURED && t.state !== PlayerState.DOWNED)) {
      this.targetId = '';
      this.transition(GhostState.PATROL, 'target gone');
      return;
    }
    this.chaseTarget(t, dt, view, events);
    void view;
  }

  private tickRetreat(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void events;
    if (!this.nav.hasPath) {
      const away = this.pointAwayFromPlayers(8);
      this.goTo(away.x, away.z, away.level);
    }
    this.moveAlongPath(this.speedForState('patrol'), dt);
    if (this.stateTime > 3.5) this.transition(GhostState.RECOVERY, 'withdrawing');
    void view;
  }

  private tickRecovery(dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    void events;
    if (!this.nav.hasPath) this.pickPatrolTarget(true);
    this.moveAlongPath(this.speedForState('patrol') * 0.7, dt);
    if (this.stateTime > this.tuning.recovery) {
      this.transition(GhostState.PATROL, 'ready again');
    }
    void view;
  }

  // ------------------------------------------------------------- shared moves

  private closeGap(t:{x:number;z:number},dt:number,pace:'hunt'|'search'){
    const dx=t.x-this.x,dz=t.z-this.z,d=Math.hypot(dx,dz);
    this.yaw=turnToward(this.yaw,Math.atan2(dx,dz),dt*14);
    const step=Math.min(Math.max(0,d-1.04),dt*this.speedForState(pace));
    this.speed=0;
    if(step<=0 || this.lastTime<this.holdUntil)return;
    const next=moveCircle(this.x,this.z,dx*step/d,dz*step/d,.4,this.floorColliders());
    this.speed=Math.hypot(next.x-this.x,next.z-this.z)/Math.max(.001,dt);
    this.x=next.x;this.z=next.z;
    if(this.speed<.05 && d>1.7)this.moveAlongPath(this.speedForState(pace),dt);
  }

  private chaseTarget(t: GhostPlayerView, dt: number, view: GhostWorldV4, events: GhostEventV4[]): void {
    const visible = this.lastVisibleIds.includes(t.id) && t.level===this.level &&
      hasLineOfSight3({x:this.x,y:this.y+1.43,z:this.z},{x:t.x,y:t.y+(t.crouching?.86:1.24),z:t.z},this.colliders);
    if (visible && !t.hidingSpotId && t.connected) {
      if(view.doorEscapeTactics){
        this.seenFor+=dt;this.ambushWaitUntil=0;this.ambushUsed=false;
        if(this.seenFor>2 && t.sprinting && view.time>=this.nextBurst){
          this.burstUntil=view.time+BURST_SECONDS;
          this.nextBurst=view.time+BURST_COOLDOWN+this.rng.range(0,5);
        }
      }
      const elapsed=view.time-this.lastContactTime;
      if(this.trackId===t.id && elapsed>0 && elapsed<.3 && this.lastKnownLevel===t.level){
        const blend=Math.min(1,dt*8);
        this.leadX+=(Math.max(-6,Math.min(6,(t.x-this.lastKnownX)/elapsed))-this.leadX)*blend;
        this.leadZ+=(Math.max(-6,Math.min(6,(t.z-this.lastKnownZ)/elapsed))-this.leadZ)*blend;
      }else this.leadX=this.leadZ=0;
      this.trackId=t.id;
      this.lastKnownX = t.x;
      this.lastKnownZ = t.z;
      this.lastKnownLevel = t.level;
      this.hasLastKnown = true;
      this.lastContactTime = view.time;
      this.loseSightTimer = 0;
      this.memory.remember({
        kind: 'sight',
        x: t.x,
        z: t.z,
        y: t.y,
        level: t.level,
        room: t.room,
        confidence: 0.95,
        born: view.time,
        entity: t.id,
      });
      this.memory.noteRoom(t.room, 0.4);
      // Cut off a runner using only motion measured during sight.
      if(this.stateTime%.38<dt || this.stateTime<=dt){
        const ahead=t.sprinting?(view.doorEscapeTactics?1.05:.68):t.crouching?.08:.38;
        const px=t.x+this.leadX*ahead,pz=t.z+this.leadZ*ahead;
        const clear=hasLineOfSight3({x:t.x,y:t.y+1,z:t.z},{x:px,y:t.y+1,z:pz},this.colliders);
        const gap=Math.hypot(t.x-this.x,t.z-this.z);
        const cut=view.doorEscapeTactics&&t.sprinting&&gap>6&&gap<18?
          interceptPoint(t,this.leadX,this.leadZ,this,view.waypoints??[],(x,z)=>
            hasLineOfSight3({x:t.x,y:t.y+1,z:t.z},{x,y:t.y+1,z},this.colliders)):null;
        if(cut){
          if(!this.goTo(cut.x,cut.z,t.level))this.goTo(clear?px:t.x,clear?pz:t.z,t.level);
        }else this.goTo(clear?px:t.x,clear?pz:t.z,t.level);
      }
      if(this.level==='ground' && this.contact(t,5))this.closeGap(t,dt,'hunt');
      else this.moveAlongPath(this.speedForState('hunt'), dt);
      const dist = Math.hypot(t.x - this.x, t.z - this.z);
      const sameLevel = t.level === this.level || Math.abs(t.y - this.y) < 1.8;
      // In range but not yet announced: serve the warning. A ghost may never
      // strike straight out of a chase — the tell comes first (test 17 / 24).
      if (
        this.state === GhostState.CHASE &&
        sameLevel &&
        !this.armed &&
        dist <= GHOST.ATTACK_RANGE + 1.4 &&
        !t.hidingSpotId &&
        t.protection <= 0
      ) {
        this.transition(GhostState.HUNT_WARNING, 'sizing up the strike');
        return;
      }
      const armed = this.armed;
      if (armed && this.attackCooldown <= 0 && this.contact(t,GHOST.ATTACK_RANGE)) {
        events.push({ type: 'attack', targetId: t.id });
        this.attackCooldown = view.difficulty.id==='story'?8.15:4.5;
        this.memory.remember({
          kind: 'encounter',
          x: this.x,
          z: this.z,
          y: this.y,
          level: this.level,
          room: t.room,
          confidence: 1,
          born: view.time,
          entity: t.id,
        });
        this.transition(GhostState.ATTACK, 'striking');
      }
      return;
    }

    // Lost sight: predict a short search from observed movement, never the live
    // hidden position. Silence changes audio, not damage or visibility.
    this.seenFor=0;
    if(view.doorEscapeTactics&&this.hasLastKnown&&view.time>=this.nextQuiet){
      this.quietUntil=view.time+this.rng.range(3,5);this.nextQuiet=view.time+24;
    }
    if(view.doorEscapeTactics&&this.hasLastKnown&&this.level===this.lastKnownLevel&&
      Math.hypot(this.x-this.lastKnownX,this.z-this.lastKnownZ)<2.1&&this.loseSightTimer>.25){
      if(!this.ambushUsed&&view.time<this.quietUntil){
        this.ambushUsed=true;this.ambushWaitUntil=view.time+1.7;
      }
      if(view.time<this.ambushWaitUntil){this.intent='waiting at the last turn';this.speed=0;return;}
    }
    // Not visible: go to the last known position, then give up honestly.
    this.loseSightTimer += dt;
    if (this.nav.remaining > 0) {
      this.moveAlongPath(this.speedForState('hunt'), dt);
      return;
    }
    const giveUp = 2.2 + this.tuning.persistence * 4;
    if (this.loseSightTimer > giveUp) {
      this.strategy.strategy.onLostTarget?.({ brain: this, view, dt, time: view.time });
      if (this.hasLastKnown) {
        this.transition(GhostState.SEARCH, 'lost them here');
        this.beginSearch(this.lastKnownX, this.lastKnownZ, this.lastKnownLevel);
      } else {
        this.transition(GhostState.PATROL, 'lost them');
      }
    } else if (this.hasLastKnown) {
      this.goTo(this.lastKnownX, this.lastKnownZ, this.lastKnownLevel);
    }
    this.speed = 0;
  }

  private tension(){
    // Stage progress matters even on short rounds. Never exceed full pressure.
    return Math.min(1,Math.max(0,this.view.time/1800,this.view.progress*.86));
  }

  private speedForState(kind: 'patrol' | 'search' | 'hunt'): number {
    const def = GHOST_TYPES[this.ghost];
    const base = speedFor(this.ghost, kind, {
      personality: this.personality,
      speedMul: this.tuning.speedMul * (1 + this.nightPressure * (kind==='hunt' ? .11 : .26)),
      light: this.ambientLight(),
    });
    // The Observer's signature: observed = frozen, unobserved = fast.
    let speed = base;
    const seenByAnyone = this.view.players.some((p) => p.observing && p.state !== PlayerState.ELIMINATED && p.connected);
    if (this.ghost === 'observer' && kind !== 'hunt' && seenByAnyone) {
      speed = Math.min(speed, def.movement.observed ?? 0.2);
    }
    const strategySpeed = this.strategy.strategy.speed?.(this.state, speed, {
      brain: this,
      view: this.view,
      dt: 0,
      time: this.lastTime,
    });
    // Small, bounded pressure adjustment. Observation and attack locks still win.
    const pressure=Math.min(1,Math.max(-1,this.view.pressure??0));
    const pace=kind==='hunt'?1+Math.min(0,pressure)*.13+(this.view.progress>=.97?.06:0):1+pressure*.06;
    return Math.max(0, (strategySpeed ?? speed)*pace*(1+this.tension()*(kind==="hunt"?.035:.16))*burstPace(this.lastTime,this.burstUntil,kind,this.view.difficulty.id));
  }

  /** Walk toward the next nav node; vertical height comes from the surface. */
  private moveAlongPath(speed: number, dt: number, events: GhostEventV4[] = this.pending): void {
    if (this.lastTime < this.holdUntil) {
      this.speed = 0;
      return;
    }
    const node = this.nav.next;
    if (!node) {
      this.speed = 0;
      return;
    }
    const dx = node.x - this.x;
    const dz = node.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.55) {
      this.nav.advance({ x: this.x, y: this.y, z: this.z, level: this.level });
      return;
    }
    const targetYaw = Math.atan2(dx, dz);
    const turn = GHOST_TYPES[this.ghost].movement.turnRate;
    this.yaw = turnToward(this.yaw, targetYaw, dt * turn);
    // Brake into sharp turns, accelerate out. Never slide straight backwards.
    const alignment=Math.cos(targetYaw-this.yaw);
    const desired=speed*Math.max(0,Math.min(1,(alignment+.12)/.92));
    const step=Math.min(dist,Math.min(desired,this.speed+dt*(speed>3?14:8))*dt);
    const res = moveCircle(this.x, this.z, (dx / dist) * step, (dz / dist) * step, 0.4, this.floorColliders());
    this.speed=Math.hypot(res.x-this.x,res.z-this.z)/Math.max(.001,dt);
    this.x = res.x;
    this.z = res.z;

    // Vertical authority: the surface under the ghost (stairs are ramps).
    const hit = surfaceAt(this.x, this.z, this.y, { levels: this.levels, stepLimit: 1.6 });
    if (hit) {
      const maxRise = Math.max(dt * 4, 0.02);
      this.y += Math.max(-maxRise, Math.min(maxRise, hit.y - this.y));
      this.level = hit.level;
    }

    // Doors in the way are opened by the ghost — loudly, and remembered.
    for (const door of ALL_DOORS) {
      if(door.level!==this.level||door.isGate)continue;
      const d = this.view.doors.get(door.id);
      if (!d || d.open || d.locked) continue;
      if (Math.hypot(door.x - this.x, door.z - this.z) < 1.7) {
        events.push({ type: 'doorOpened', doorId: door.id });
        if(d.brace===1)this.braceFocus=door.id;
        this.memory.remember({
          kind: 'door',
          x: door.x,
          z: door.z,
          y: this.y,
          level: this.level,
          room: '',
          confidence: 0.8,
          born: this.lastTime,
          entity: door.id,
        });
        this.syncColliders(this.view);
      }
    }
  }

  // ------------------------------------------------------------- perception

  private ingestPerception(per: ReturnType<GhostPerception['update']>, view: GhostWorldV4): void {
    // Sight memory.
    for (const s of per.identified) {
      const p = view.players.find((pp) => pp.id === s.id);
      if (!p) continue;
      this.memory.remember({
        kind: 'sight',
        x: p.x,
        z: p.z,
        y: p.y,
        level: p.level,
        room: p.room,
        confidence: 1,
        born: view.time,
        entity: p.id,
      });
      this.memory.noteRoom(p.room, 0.25);
    }
    // Hearing memory: uncertain positions, weighted by loudness and priority.
    let best:typeof per.heard[number]|undefined,weight=0;
    for (const h of per.heard) {
      if(!h.noise.sourceId && h.noise.kind==='doorSlam')continue;
      const priority = NOISE_PRIORITY[h.noise.kind] ?? 0.5;
      this.memory.remember({
        kind: 'sound',
        x: h.x,
        z: h.z,
        y: LEVEL_BY_ID[h.level].y,
        level: h.level,
        room: '',
        confidence: Math.min(1, h.confidence * (0.5 + priority * 0.6)),
        born: view.time,
        entity: h.noise.sourceId,
      });
      if (h.noise.kind === 'sprint' || h.noise.kind === 'sprintStairs') this.memory.noteSprint();
      if (h.noise.kind === 'crouchStep') this.memory.noteCrouch();
      // Resolve simultaneous sounds once per tick, ignoring the ghost's own doors.
      const score=priority*h.confidence;
      if(score>weight){best=h;weight=score}
    }
    if(!best||view.frozen||per.identified.length||this.disturbance)return;
    if(![GhostState.PATROL,GhostState.SEARCH,GhostState.LISTEN,GhostState.INVESTIGATE].includes(this.state))return;
    if(view.time<this.focusUntil&&weight<this.focusWeight+.14)return;
    if(view.time-this.lastListenNoise<1.1&&weight<1.2)return;
    const kind=best.noise.kind;
    if(kind==='crouchStep'||kind==='flashlightClick'||weight<.34-.07*this.tension())return;
    if(kind==='walk'&&weight<.41)return;
    const repeated=this.heard&&this.heard.level===best.level&&Math.hypot(best.x-this.heard.x,best.z-this.heard.z)<2;
    if(repeated&&view.time-this.lastListenNoise<4)return;
    this.lastListenNoise=view.time;
    this.heard={x:best.x,z:best.z,level:best.level,confidence:best.confidence};
    this.focusWeight=weight;this.focusUntil=view.time+1.8+weight;
    if(this.state===GhostState.INVESTIGATE){
      if(this.goTo(best.x,best.z,best.level))this.stateDeadline=view.time+25;
      return;
    }
    if(this.state!==GhostState.LISTEN)this.transition(GhostState.LISTEN,'turning toward a sound');
    this.speed=0;
    this.hold(Math.max(.28,1.05-weight*.48-.18*this.tension()));
  }

  /** Sight → state escalation, shared by every personality. */
  private reactToSight(
    per: ReturnType<GhostPerception['update']>,
    view: GhostWorldV4,
    events: GhostEventV4[],
    _diff: DifficultyConfig,
  ): void {
    const identified = per.identified;
    if (identified.length === 0) {
      if (this.state === GhostState.CHASE && this.loseSightTimer > 1.5) {
        this.loseSightTimer = 0;
        if (this.hasLastKnown) {
          this.transition(GhostState.SEARCH, 'lost sight');
          this.beginSearch(this.lastKnownX, this.lastKnownZ, this.lastKnownLevel);
        }
      }
      return;
    }
    const chosen = this.pickTarget(identified.map((s) => s.id), view);
    if (!chosen) return;
    const dist = Math.hypot(chosen.x - this.x, chosen.z - this.z);

    if (this.state === GhostState.CHASE || this.state === GhostState.HUNT || this.state === GhostState.ATTACK || this.state === GhostState.COOLDOWN) {
      if (this.targetId !== chosen.id && this.state === GhostState.CHASE) this.targetId = chosen.id;
      return;
    }
    if (this.state === GhostState.HUNT_WARNING) {
      this.targetId = chosen.id;
      return;
    }
    this.targetId = chosen.id;
    this.memory.noteTarget(chosen.id);

    if(dist<4 && this.transition(GhostState.HUNT_WARNING,'caught in the open'))return;
    this.transition(GhostState.CHASE,'chasing');
    this.goTo(chosen.x,chosen.z,chosen.level);
    void events;
    void _diff;
  }

  /** Weighted target selection (§5.3). */
  private pickTarget(ids: readonly string[], view: GhostWorldV4): GhostPlayerView | null {
    let best: GhostPlayerView | null = null;
    let bestScore = -Infinity;
    for (const id of ids) {
      const p = view.players.find((pp) => pp.id === id);
      if (!p || p.hidingSpotId || p.state===PlayerState.DOWNED) continue;
      if (p.state === PlayerState.ELIMINATED || p.state === PlayerState.ESCAPED) continue;
      if (!p.connected) continue;
      if (p.protection > 0) continue;
      const dist = Math.hypot(p.x - this.x, p.z - this.z);
      let score = 1 - Math.min(1, dist / 30)+(this.targetId===id?.16:0); // closer is better
      score += p.crouching ? -0.15 : 0;
      score += p.sprinting ? 0.15 : 0;
      score += p.flashlightOn ? 0.1 : 0;
      score -= this.memory.targetCount(p.id) * 0.06; // avoid tunnelling on one player
      score += this.memory.roomActivity(p.room) * 0.02;
      // Personality weighting.
      if (this.personality === 'aggressive') score += 0.15;
      if (this.personality === 'patient') score -= 0.05;
      if (p.observing && this.ghost === 'observer') score -= 0.25; // it cannot approach while watched
      score = this.strategy.strategy.scoreTarget?.(p, score, {
        brain: this,
        view,
        dt: 0,
        time: view.time,
      }) ?? score;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  private currentlyVisible(view: GhostWorldV4): GhostPlayerView[] {
    return this.lastVisibleIds.map((id) => view.players.find((p) => p.id === id)).filter((p): p is GhostPlayerView => !!p);
  }

  // ------------------------------------------------------------- patrol/search

  /** Choose the next patrol node, weighted by memory, territory and chaos. */
  private pickPatrolTarget(quiet = false): void {
    const waypoints = this.view.waypoints && this.view.waypoints.length > 0 ? this.view.waypoints : null;
    if (!waypoints) {
      // Fallback: a random point on the current level.
      const a = this.rng.next() * Math.PI * 2;
      const r = 6 + this.rng.next() * 12;
      this.goTo(this.x + Math.cos(a) * r, this.z + Math.sin(a) * r, this.level);
      return;
    }
    const hot = new Map(this.memory.hotRooms(8).map((h) => [h.room, h.score]));
    const local = waypoints.filter((w) => this.levels.includes(w.level));
    const scored = local.map((w) => {
      const d = Math.hypot(w.x - this.x, w.z - this.z);
      let score = Math.min(1, d / 32) * (0.6 + this.rng.next() * 0.8); // roam, but not stupidly far
      const heat = hot.get(w.room) ?? 0;
      // Predict crossings using shared mechanical milestones, never hidden positions.
      if(w.level==='ground' && this.recentPatrol[0]!=='ground/'+w.room){
        const stage=this.view.progress;
        if(stage>=.95 && Math.hypot(w.x,w.z-12)<7)score+=.26;
        else if(stage>.25&&stage<.63&&w.x< -32)score+=.12;
        else if(stage>=.63&&stage<.8&&Math.hypot(w.x-16,w.z-2)<6)score+=.14;
      }
      const recent=this.recentPatrol.indexOf(w.level+'/'+w.room);
      if(recent>=0) score -= .65/(recent+1);
      score += heat * 0.25 * this.tuning.routeBias;
      if (w.level !== this.level) score -= 0.4; // crossing floors is a decision
      return { w, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const pickIdx = Math.min(scored.length - 1, Math.floor(Math.pow(this.rng.next(), 1 + (1 - this.tuning.routeBias) * 2) * Math.min(6, scored.length)));
    const chosen = scored[Math.max(0, pickIdx)];
    if (chosen) {
      this.recentPatrol.unshift(chosen.w.level+'/'+chosen.w.room);
      this.recentPatrol.length=Math.min(4,this.recentPatrol.length);
      this.goTo(chosen.w.x, chosen.w.z, chosen.w.level);
      if (!quiet) this.setIntent(`patrolling ${chosen.w.room || 'the building'}`);
    }
  }

  /** Build a search ring around the loss point, hiding spots first. */
  private beginSearch(x = this.x, z = this.z, level: LevelId = this.level): void {
    const spots: NavPoint[] = [];
    // Learned hiding spots near the trail are the first thing to check.
    for (const s of this.memory.suspiciousHidingSpots(this.lastTime, 0.2)) {
      const mem = this.memory.latest('hide', this.lastTime, s.spotId);
      if (!mem) continue;
      if (Math.hypot(mem.x - x, mem.z - z) > 16) continue;
      const bias = this.strategy.strategy.hidingBias?.(s.spotId) ?? 1;
      if (this.rng.next() < s.suspicion * bias) spots.push({ x: mem.x, y: mem.y, z: mem.z, level: mem.level });
    }
    if(this.trackId && this.lastTime-this.lastContactTime<8 && this.lastKnownLevel===level &&
      Math.hypot(this.leadX,this.leadZ)>1 && Math.hypot(x-this.lastKnownX,z-this.lastKnownZ)<3){
      const px=x+this.leadX*.9,pz=z+this.leadZ*.9;
      const hit=surfaceAt(px,pz,LEVEL_BY_ID[level].y+.6,{levels:this.levels,stepLimit:1.4});
      if(hit?.level===level)spots.unshift({x:px,z:pz,level,y:hit.y});
    }
    // Then a deterministic ring around the loss point, with deliberate mistakes.
    const count = 4 + Math.round(this.tuning.persistence * 4);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.rng.next() * 0.5;
      const r = 2 + this.rng.next() * 5;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      const hit = surfaceAt(px, pz, LEVEL_BY_ID[level].y + 0.6, { levels: this.levels, stepLimit: 1.4 });
      if (hit) spots.push({ x: px, y: hit.y, z: pz, level: hit.level });
    }
    // Plausible wrong turn: sometimes it checks the neighbours instead.
    if (this.rng.next() < this.tuning.mistakeRate && spots.length > 2) {
      spots.push(spots.shift()!);
    }
    this.searchSpots = spots;
    this.searchSpotIndex = 0;
    if (spots[0]) this.goTo(spots[0].x, spots[0].z, spots[0].level);
    this.setIntent('searching the area');
  }

  // --------------------------------------------------------------- abilities

  private canDeceive(): boolean {
    const list = GHOST_TYPES[this.ghost].abilities;
    return list.some((a) => a === 'falseMovement' || a === 'phantomDoor' || a === 'distraction' || a === 'duplicateTeammate');
  }

  /** Spawn a decoy that walks a real navigation path (Echo / Imitator). */
  decoy(kind: 'figure' | 'teammate' | 'light', from: NavPoint, look: AbilityPayload['look'], copyId = ''): GhostEventV4 {
    const path: { x: number; y: number; z: number; level: LevelId }[] = [];
    let cursor = from;
    for (let i = 0; i < 6; i++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = 3 + this.rng.next() * 4;
      const nx = cursor.x + Math.cos(a) * r;
      const nz = cursor.z + Math.sin(a) * r;
      const hit = surfaceAt(nx, nz, cursor.y + 0.5, { levels: this.levels, stepLimit: 1.4 });
      if (!hit) continue;
      cursor = { x: nx, y: hit.y, z: nz, level: hit.level };
      path.push({ x: cursor.x, y: cursor.y, z: cursor.z, level: cursor.level });
    }
    return {
      type: 'ability',
      ability: kind === 'teammate' ? 'duplicateTeammate' : 'falseMovement',
      payload: { x: from.x, y: from.y, z: from.z, level: from.level, path, look, copyId },
    };
  }

  private recoverFromStuck(): void {
    // Emergency reposition — refused while any survivor could see it.
    const watched = this.view.players.some(
      (p) => p.observing && p.connected && p.state !== PlayerState.ELIMINATED && Math.hypot(p.x - this.x, p.z - this.z) < 30,
    );
    this.nav.clear();
    if (watched) return;
    const spot = this.nav.sidestep({ x: this.x, y: this.y, z: this.z, level: this.level }, () => this.rng.next());
    if (spot && (!this.view.doorEscapeTactics ||
      hasLineOfSight3({x:this.x,y:this.y+1,z:this.z},{x:spot.x,y:spot.y+1,z:spot.z},this.colliders))) {
      this.goTo(spot.x,spot.z,spot.level);
      this.emit({ type: 'debug', note: 'rerouting around a stuck spot' });
    }
  }

  private pointAwayFromPlayers(dist: number): NavPoint {
    let ax = 0;
    let az = 0;
    for (const p of this.view.players) {
      ax += this.x - p.x;
      az += this.z - p.z;
    }
    const len = Math.hypot(ax, az) || 1;
    return { x: this.x + (ax / len) * dist, y: this.y, z: this.z + (az / len) * dist, level: this.level };
  }

  private tickDrift(dt: number, view: GhostWorldV4): void {
    if (this.state !== GhostState.PATROL && this.state !== GhostState.SEARCH && this.state !== GhostState.RECOVERY) return;
    this.driftTimer -= dt;
    if (this.driftTimer > 0) return;
    this.driftTimer = 15;
    if (view.time - this.lastContactTime < 30) return;
    const alive = view.players.filter((p) => p.state === PlayerState.ALIVE || p.state === PlayerState.INJURED);
    if (alive.length === 0) return;
    // Follow only recent evidence. An unseen survivor's exact position
    // is never a destination for patrol drift.
    const leads=this.memory.near(this.x,this.z,75,view.time,['door','route','objective','sound','sight'])
      .filter(e=>e.id!==this.lastLead && this.levels.includes(e.level) && e.confidence>.15);
    const weight=(e:typeof leads[number])=>e.confidence/(1+(view.time-e.born)/25);
    const lead=leads.sort((a,b)=>weight(b)-weight(a))[0];
    if(!lead){
      if(this.state===GhostState.PATROL) this.pickPatrolTarget();
      return;
    }
    this.lastLead=lead.id;
    const uncertainty=1.5+4*(1-lead.confidence);
    this.transition(GhostState.INVESTIGATE,'checking a remembered disturbance');
    this.goTo(lead.x+this.rng.range(-uncertainty,uncertainty),
      lead.z+this.rng.range(-uncertainty,uncertainty),lead.level);
  }

  // ---------------------------------------------------------------- colliders

  private floorColliderCache=new Map<LevelId,readonly AABB[]>();
  private floorColliders():readonly AABB[]{
    if(this.level==='ground')return this.colliders2;
    if(Math.abs(this.y-LEVEL_BY_ID[this.level].y)>.2)return this.colliders.filter(c=>c.minY<this.y+1.4&&c.maxY>this.y+.1);
    let cached=this.floorColliderCache.get(this.level);
    if(!cached){cached=this.colliders.filter(c=>c.minY<this.y+1.4&&c.maxY>this.y+.1);this.floorColliderCache.set(this.level,cached);}
    return cached;
  }
  private syncColliders(view: GhostWorldV4): void {
    let key = '';
    const open: Record<string, boolean> = {};
    for (const [id, d] of view.doors) {
      open[id] = d.open;
      key += d.open ? '1' : '0';
    }
    key += `|${this.levels.join(',')}`;
    if (key === this.colliderKey) return;
    this.colliderKey = key;
    this.floorColliderCache.clear();
    this.colliders2 = buildColliders(new Map(Object.entries(open)));
    this.colliders = buildColliders3(this.levels, open);
  }

  private inBlackout(): boolean {
    // The ghost knows whether the lights are out; it can see the dark.
    return !this.view.powerOn;
  }

  // ------------------------------------------------------------------- debug

  /** Everything the developer overlay needs (server-side only, env-gated). */
  debugState(): {
    ghost: GhostId;
    personality: GhostPersonality;
    state: string;
    target: string;
    lastKnown: { x: number; z: number; level: LevelId } | null;
    intent: string;
    room: string;
    memory: { entries: number; top: { kind: string; confidence: number }[] };
    nav: { remaining: number; oscillating: boolean };
    cooldowns: Record<string, number>;
    perception: { id: string; detection: number }[];
    huntCooldown: number;
    timings: { perceptionMs: number; navMs: number };
    notes: string[];
  } {
    const mem = this.memory.live(this.lastTime).slice(0, 5);
    return {
      ghost: this.ghost,
      personality: this.personality,
      state: GhostState[this.state] ?? String(this.state),
      target: this.targetId,
      lastKnown: this.hasLastKnown ? { x: this.lastKnownX, z: this.lastKnownZ, level: this.lastKnownLevel } : null,
      intent: this.intent,
      room: this.view.players.find((p) => p.id === this.targetId)?.room ?? '',
      memory: { entries: this.memory.live(this.lastTime).length, top: mem.map((m) => ({ kind: m.kind, confidence: Math.round(m.confidence * 100) / 100 })) },
      nav: this.nav.debug(),
      cooldowns: Object.fromEntries([...this.cooldowns.entries()].map(([k, v]) => [k, Math.max(0, v - this.lastTime)])),
      perception: this.perception.debug(),
      huntCooldown: this.attackCooldown,
      timings: { perceptionMs: round2(this.perceptionMs), navMs: round2(this.navMs) },
      notes: this.debugNotes.slice(-6),
    };
  }

  /** Compact line for the server log at debug level. */
  describe(): string {
    return `${GHOST_TYPES[this.ghost].name} [${this.personality}] ${GhostState[this.state]} — ${this.intent}`;
  }

  /**
   * True while the ghost is willing to attack: a warning must have COMPLETED
   * (test 24). A cold start, a forced CHASE or an AI takeover mid-hunt all arm
   * it explicitly instead of relying on the clock.
   */
  get armed(): boolean {
    return this.hasWarned && this.lastTime >= this.attackArmedAt;
  }

  /** Used by AI takeover: a hunt that was already running keeps its teeth. */
  armForHunt(): void {
    this.hasWarned = true;
    this.attackArmedAt = this.lastTime;
  }

  /** Test/debug: force the brain into a state (bypasses the transition table). */
  forceState(state: GhostState, reason = 'forced'): void {
    const from = this.state;
    this.state = state;
    this.stateTime = 0;
    this.stateEnteredAt = this.lastTime;
    this.intent = reason;
    this.pending.push({ type: 'stateChange', from, to: state });
    if (state === GhostState.SEARCH) this.beginSearch();
  }

  get stateElapsed(): number {
    return this.stateTime;
  }

  get lastSeenTime(): number {
    return this.lastContactTime;
  }

  get stateSince(): number {
    return this.stateEnteredAt;
  }
}

// --------------------------------------------------------------------- helpers

function emptyView(): GhostWorldV4 {
  return {
    players: [],
    doors: new Map(),
    noises: [],
    difficulty: { id: 'normal', label: 'Normal', ghostSpeedMul: 1, sightRangeMul: 1, hearingMul: 1, dormantTime: 25, eventIntervalMul: 1, description: '' },
    time: 0,
    dt: 0,
    powerOn: true,
    generatorRunning: true,
    blackoutZones: new Set(),
    progress: 0,
    pressure: 0,
    rooms: [],
  };
}

/**
 * Accept partial views (tests, and the classic path where some fields are not
 * modelled yet) and fill the gaps with honest defaults.
 */
export function normalizeView(view: Partial<GhostWorldV4> & { players?: unknown[]; time?: number }, levels: readonly LevelId[]): GhostWorldV4 {
  const base = emptyView();
  const players: GhostPlayerView[] = ((view.players ?? []) as Partial<GhostPlayerView>[]).map((p, i) => ({
    id: p.id ?? `p${i}`,
    name: p.name ?? '',
    color: p.color ?? '#fff',
    x: p.x ?? 0,
    y: p.y ?? 0,
    z: p.z ?? 0,
    level: (p.level as LevelId) ?? 'ground',
    room: p.room ?? '',
    state: p.state ?? PlayerState.ALIVE,
    sprinting: p.sprinting ?? false,
    crouching: p.crouching ?? false,
    moving: p.moving ?? false,
    hidingSpotId: p.hidingSpotId ?? '',
    flashlightOn: p.flashlightOn ?? false,
    light: p.light ?? 0.5,
    observing: p.observing ?? false,
    protection: p.protection ?? 0,
    connected: p.connected ?? true,
  }));
  return {
    ...base,
    ...view,
    players,
    doors: view.doors ?? base.doors,
    noises: view.noises ?? [],
    blackoutZones: view.blackoutZones ?? base.blackoutZones,
    rooms: view.rooms ?? [],
  };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export { WALL_AABBS, doorAABB };
export type { NoiseEvent };
