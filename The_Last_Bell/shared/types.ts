/**
 * THE LAST BELL — shared network protocol types.
 * Every client ↔ server message name and payload is defined here so both
 * sides stay in sync. Colyseus Schema state lives in the server schema
 * module; this file covers the transient message layer.
 */

/** Client → server: movement intention (sent ~20/s). */
export interface InputMessage {
  /** Strafe, -1..1 (right positive). */
  mx: number;
  /** Forward, -1..1 (forward positive). */
  mz: number;
  /** Body yaw in radians. */
  yaw: number;
  /** Head pitch in radians (clamped ±1.4). */
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  /** Desired flashlight state (edge-triggered by the client). */
  flashlight: boolean;
  /** V0.5.1 beam mode: 0 = LOW, 1 = NORMAL (default), 2 = BOOST. */
  flashMode?: number;
}

/** Client → server: instant interaction requests. */
export type InteractAction =
  | 'door'
  | 'pickup'
  | 'drop'
  | 'hide'
  | 'battery'
  | 'medkit'
  | 'flash' // V0.2: emergency flash — stun a manifested ghost in front of you
  | 'chalk' // V0.2: place protective chalk at the nearest doorway
  | 'distractor' // V0.2: throw a noise maker in front of you
  | 'selfRevive'; // V0.2 (2-player): start/stop holding self-recovery

export interface InteractMessage {
  action: InteractAction;
  targetId?: string;
}

/** Client → server: timed (hold-E) interaction start/stop. */
export type HoldAction = 'fuse' | 'repair' | 'revive' | 'gate';

export interface HoldMessage {
  action: HoldAction;
  targetId: string;
  holding: boolean;
}

/** Client → server: lobby settings (host only, server validates). */
export interface SettingsMessage {
  difficulty?: string;
  maxPlayers?: number;
  // V0.2: mode + hunt configuration (host only, validated server-side).
  mode?: string;
  escapeMode?: 'door' | 'helicopter' | 'combined' | 'dawn' | 'bus';
  dawn?: boolean;
  coach?: boolean;
  huntPreset?: string;
  huntSettings?: Record<string, unknown>;
}

/** Client → server: ghost movement intention (~20/s, ghost player only). */
export interface GhostInputMessage {
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  /** Spirit acceleration (Shift). */
  sprint: boolean;
}

/** Client → server: ability activation request (server validates everything). */
export interface GhostAbilityMessage {
  ability: string;
  /** Targeted abilities: world position the ghost selected. */
  x?: number;
  z?: number;
  /** Teleport: anchor id. Curse: door id. Blackout: zone id. Imitate: survivor id. */
  targetId?: string;
}

/** Client → server: ghost attack request (server validates range/angle/LOS). */
export interface GhostAttackMessage {
  yaw: number;
}

/** Server → client (private, on match start): your role in this match. */
export interface RoleMessage {
  role: 'ghost' | 'survivor';
  /** Server time (ms epoch) when the role reveal ends and movement unlocks. */
  revealEndsAt: number;
  /** Solo (1-survivor) balance active. */
  solo: boolean;
}

/** Server → client (ghost only, ~10/s): private supernatural state. */
export interface GhostPrivateState {
  energy: number;
  energyRegen: number;
  /** ability id → seconds of cooldown remaining. */
  cooldowns: Record<string, number>;
  /** Why an ability is currently unavailable ('' = ready). */
  form: number; // GhostForm enum
  manifestTimer: number;
  huntTimer: number;
  stunTimer: number;
  attackReadyIn: number;
  campPenalty: boolean;
  solo: boolean;
  /** Active traps (positions are ghost-private information). */
  traps: { id: string; x: number; z: number; ttl: number }[];
  /** Recent noise the ghost perceived (approximate, never exact tracking). */
  noises: { x: number; z: number; kind: string; age: number }[];
  /** Recent trap triggers / reveals. */
  notifications: { text: string; age: number }[];
}

/** Server → client (ghost only): ability request was rejected, and why. */
export interface GhostDeniedMessage {
  ability: string;
  reason: string;
}

/** Server → client (ghost only): survivor entered/left your detectable sight. */
export interface SurvivorVisibilityMessage {
  id: string;
  visible: boolean;
}

/** Server → client: transient event feed. */

/** Server → client: transient event feed. */
export type ServerEvent =
  | {event:'reckoning';x:number;z:number}
  | { event: 'generatorRunning' | 'powerRestored' | 'chainRemoved' | 'gateOpening' | 'gateOpen' }
  | { event: 'playerJoined'; name: string }
  | { event: 'playerLeft'; name: string }
  | { event: 'playerReconnected'; name: string }
  | { event: 'hostChanged'; name: string }
  | { event: 'error'; message: string }
  | { event: 'matchStarted'; message: string }
  | { event: 'matchEnded'; winner: 'survivors' | 'ghost'; message: string }
  | { event: 'ghostWake'; message: string }
  | { event: 'chaseStart'; targetId?: string }
  | { event: 'playerDowned'; name: string; targetId: string }
  | {event:'braceSound';doorId:string;action:'place'|'remove'|'hit'|'break'}
  | {event:'ventSound';x:number;z:number;targetId:string;exit:boolean}
  | {event:'hauntCue';cue:number;x:number;y:number;z:number;yaw:number}
  | { event: 'cupboardWarning'; targetId:string }
  | { event: 'playerEliminated'; name: string; targetId?:string }
  | { event: 'teamAssist';kind:'assistHeal'|'assistCharge'|'giveItem';from:string;to:string }
  | { event: 'playerRevived'; name: string; by: string }
  | { event: 'playerEscaped'; playerId: string; name: string; route?:string }
  | { event: 'itemPicked'; name: string; item: string }
  | { event: 'objective'; message: string }
  | { event: 'paranormal'; kind: ParanormalKind }
  // ---- V0.2: Hunt Your Friends ----
  | { event: 'huntWarning' }
  | { event: 'huntStarted' }
  | { event: 'huntEnded' }
  | { event: 'ghostManifested'; x: number; z: number }
  | { event: 'ghostUnmanifested' }
  | { event: 'teleportWarning'; anchorId: string; x: number; z: number }
  | { event: 'teleportArrive'; x: number; z: number }
  | { event: 'blackoutStart'; zone: string; name: string }
  | { event: 'blackoutEnd'; zone: string; name: string }
  | { event: 'doorCursed'; doorId: string }
  | { event: 'doorUncursed'; doorId: string }
  | { event: 'falseFootsteps'; points: { x: number; z: number }[]; pattern: string }
  | {event:'propSound';kind:'window'|'deskBell'|'piano'|'setTrap'|'free'|'door';x:number;y:number;z:number}
  | {event:'impactSound';x:number;y:number;z:number;source:string;kind:'clank'|'thud'|'snap'}
  | { event: 'trapTriggered'; x: number; z: number; effect: string }
  | { event: 'imitateStart'; name: string; color: string }
  | { event: 'imitateEnd'; x: number; z: number }
  | { event: 'ghostAttackWindup'; x: number; z: number }
  | { event: 'ghostStunned'; duration: number }
  | { event: 'survivorInjured'; name: string; targetId: string }
  | { event: 'selfReviveAvailable'; targetId: string }
  | { event: 'aiTakeover'; name: string }
  | { event: 'ghostControlRestored' }
  | { event: 'chalkPlaced'; doorId: string }
  | { event: 'chalkExpired'; doorId: string }
  | { event: 'flashUsed'; name: string }
  | { event: 'distractorThrown'; x: number; z: number }
  | { event: 'roleReveal'; role: 'ghost' | 'survivor' }
  | { event: 'antiCampWarning'; message: string };

/** V0.1 paranormal event kinds. */
export type ParanormalKind =
  | 'bell'
  | 'doorSlam'
  | 'flicker'
  | 'footsteps'
  | 'silhouette'
  | 'blackboard'
  | 'whisper'
  | 'powerFlicker';

/** Server → client: chat line (text is rendered with textContent only). */
export interface ChatMessage {
  from: string;
  text: string;
}

/** Server → client: quick phrase + location ping. */
export interface QuickMessage {
  from: string;
  fromId: string;
  index: number;
  x: number;
  z: number;
  level?:string;
  y?:number;
}

/** Client → server: latency probe; server echoes back with sim stats. */
export interface PingMessage {
  t: number;
}

export interface PongMessage {
  t: number;
  /** Server simulation step duration in milliseconds. */
  simMs: number;
}

/** Room names registered on the Colyseus server. */
export const ROOM_PRIVATE = 'the-last-bell-private';
export const ROOM_PUBLIC = 'the-last-bell-public';
