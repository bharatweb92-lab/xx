/**
 * Colyseus client wrapper. Genuine WebSocket multiplayer only — no local
 * simulation stand-ins. Handles room creation, code-based joining,
 * reconnection with a grace period, ping measurement and traffic stats.
 */
import { Client, type Room } from '@colyseus/sdk';
import type { NetStats } from '../core/Perf.js';
import type {
  ChatMessage,
  GhostDeniedMessage,
  GhostPrivateState,
  PongMessage,
  QuickMessage,
  RoleMessage,
  ServerEvent,
  SurvivorVisibilityMessage,
} from '../../../shared/types.js';
import { ROOM_PRIVATE } from '../../../shared/types.js';

export type RoomStateLike = Record<string, unknown> & {
  players: MapLike<PlayerLike>;
  ghost: GhostLike;
  ghostHuman: GhostHumanLike;
  items: MapLike<ItemLike>;
  doors: MapLike<DoorLike>;
};

export interface MapLike<V> {
  size: number;
  get(key: string): V | undefined;
  keys(): IterableIterator<string> | string[];
  values(): IterableIterator<V> | V[];
  forEach(cb: (value: V, key: string) => void): void;
}

export interface PlayerLike {
  passageReadyAt?:number;
  kit?:number;
  name: string;
  color: string;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  x: number;
  z: number;
  /** V0.3 — elevation and level (optional: view-filtered and version-tolerant). */
  y?: number;
  level?: string;
  onStair?: boolean;
  yaw: number;
  pitch: number;
  speed: number;
  moving: boolean;
  sprinting: boolean;
  crouching: boolean;
  flashMode?:number;snaredUntil?:number;
  flashlightOn: boolean;
  /** V0.5.2 — emergency reserve (seconds) and emergency-beam flag. */
  reserve?: number;
  emergency?: boolean;
  state: number;
  exhausted?:boolean;
  stamina: number;
  battery: number;
  downedTimer: number;
  reviveProgress: number;
  hidingSpotId: string;
  interactAction: string;
  inventory: { length: number } & ArrayLike<string>;
  rescues: number;
  assistCount?:number;
  itemsCollected: number;
  objectivesDone: number;
  voteRematch: boolean;
  // V0.2.
  role: string;
  /** Door Escape personal assignment; empty for solo and other modes. */
  squadRole?: string;
  volunteerGhost: boolean;
  selfRevives: number;
  statHunts: number;
  statTraps: number;
  statAttacks: number;
  helpfulScore: number;
}

/** V0.2 — the human ghost entity (coords are view-filtered server-side). */
export interface GhostHumanLike {
  active: boolean;
  controlled: boolean;
  form: number;
  manifestProgress: number;
  imitating: boolean;
  imitateName: string;
  imitateColor: string;
  huntTimer: number;
  huntWarning: number;
  stunTimer: number;
  attackWindup: number;
  visible: boolean;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  speed: number;
}

export interface GhostLike {
  bendUntil?:number;reachUntil?:number;
  silent?:boolean;
  x: number;
  z: number;
  /** V0.3 — elevation; the ghost walks between floors too. */
  y?: number;
  yaw: number;
  speed: number;
  state: number;
  visible: boolean;
  targetId: string;
  /** V0.4 — resolved identity so the right figure is drawn. */
  ghostType?: string;
  personality?: string;
}

// ---------------------------------------------------------------------------
// V0.4 message shapes (kept structural so the client tolerates server growth)
// ---------------------------------------------------------------------------

export interface HallucinationMessage {
  id: string;
  index: number;
  name: string;
  category: string;
  render: string;
  scope: string;
  intensity: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  level: string;
  room: string;
  targetId: string;
  text: string;
  yaw: number;
  fear: number;
}

export interface FearMessage {
  fear: number;
  stage: string;
  phase: string;
  intensity: number;
}

export interface JournalMessage {
  entries: {
    evidence: string;
    ghost: string;
    name: string;
    clue: string;
    tool: string;
    strength: 'weak' | 'confirmed';
    room: string;
    level: string;
    byId: string;
    byName: string;
    time: number;
  }[];
  analysis: {
    candidates: { ghost: string; score: number; confirmed: number; weak: number }[];
    identified: string | null;
    suspected: string | null;
  };
  sensors: { id: string; room: string; level: string; battery: number; triggers: number }[];
  tools: { tool: string; name: string; charge: number; max: number }[];
  photos: { id: string; room: string; level: string; time: number; subject: string; evidence?: string; hash: string }[];
  known: number;
}

export interface ToolResultMessage {
  ok: boolean;
  tool?: string;
  value?: number;
  unit?: string;
  text?: string;
  evidence?: string;
  charge?: number;
  reason?: string;
}

export interface ItemLike {
  type: number;
  x: number;
  z: number;
  /** V0.5.2 — floor + surface height (optional: older servers omit them). */
  y?: number;
  level?: string;
  holderId: string;
  active: boolean;
}

export interface DoorLike {
  brace?:number; braceDamage?:number;
  open: boolean;
  locked: boolean;
  cursed: boolean;
  cursedTimer: number;
  chalked: boolean;
}

export interface SearchableLike {
  room: string;
  level: string;
  kind: string;
  x: number;
  y: number;
  z: number;
  opened: boolean;
  progress: number;
  searchedBy: string;
  loot: string;
}

export interface EscapeRouteLike {
  id: string;
  name: string;
  level: string;
  open: boolean;
  requires: string;
  progress: number;
}

export interface GameStateLike extends RoomStateLike {
  matchState: number;
  matchTime: number;
  countdown: number;
  seed: number;
  difficulty: string;
  practice: boolean;
  code: string;
  maxPlayers: number;
  fusesInserted: number;
  generatorProgress: number;
  powerOn: boolean;
  /** V0.5.2 — the Door Escape subtree (optional: older servers omit it). */
  escape?: {
    snares?:string;ward?:string;coach?:boolean;route?:string;
    dawn?:boolean;
    /** door | helicopter | combined (legacy compatibility). */
    mode?: 'door' | 'helicopter' | 'combined' | 'dawn' | 'bus' | string;
    fusesInstalled?: number;
    crowbarFound?: boolean;
    chainRemoved?: boolean;
    gateProgress?: number;
    service?:string;
    generatorPhase?: string;
    repairProgress?: number;
    repairers?: number;
  };
  // V0.5.3 — physical furniture and hiding occupancy (optional on older servers).
  drawers?: Map<string, { pull: number; target: number; open: boolean; loot: string; looted: boolean; by: string }>;
  hideSpots?: Map<string, { fill: number; occupant: string; busy: boolean }>;
  gateOpen: boolean;
  escapedCount: number;
  aliveCount: number;
  winner: string;
  // V0.2.
  winDetail: string;
  mode: string;
  ghostSelection: string;
  hostGhostId: string;
  huntPreset: string;
  matchDuration: number;
  revivalEnabled: boolean;
  roleReveal: number;
  soloBalance: boolean;
  fusesRequired: number;
  blackoutZones: MapLike<number>;
  ghostHuman: GhostHumanLike;
  // V0.3 — multi-floor world (all optional: the client tolerates older states).
  playArea?: string;
  activeLevels?: string;
  weather?: { kind: string; windSpeed: number; rainIntensity: number; fogDensity: number; lightningTimer: number };
  generator?: { state: string; fuel: number; rpm: number; repairs: number; overload: number };
  searchables?: MapLike<SearchableLike>;
  escapeRoutes?: MapLike<EscapeRouteLike>;
  activeCctv?: string;
  cctvPower?: boolean;
  secretPassages?: { length: number; at?: (i: number) => string };
}

export interface NetEvents {
  onEvent: (ev: ServerEvent) => void;
  onChat: (msg: ChatMessage) => void;
  onQuick: (msg: QuickMessage) => void;
  onKicked: () => void;
  onStateChange: (state: GameStateLike) => void;
  onLeave: (code: number) => void;
  onError: (message: string) => void;
  onReconnected: () => void;
  // V0.2 targeted messages.
  onRole: (msg: RoleMessage) => void;
  onGhostPrivate: (msg: GhostPrivateState) => void;
  onGhostDenied: (msg: GhostDeniedMessage) => void;
  onNoisePing: (msg: { x: number; z: number; kind: string }) => void;
  onSurvivorVisibility: (msg: SurvivorVisibilityMessage) => void;
  // V0.4 — The Intelligence of Fear. All optional: a client built against an
  // older server simply never receives them.
  onHallucination?: (ev: HallucinationMessage) => void;
  onFear?: (state: FearMessage) => void;
  onJournal?: (state: JournalMessage) => void;
  onToolResult?: (res: ToolResultMessage) => void;
  onAiDebugState?: (state: unknown) => void;
  // ---- V0.5 missions ----
  onMissions?: (snapshot: import('../../../shared/missions/MissionTypes.js').MissionSnapshotMessage) => void;
  onMissionDetail?: (detail: import('../../../shared/missions/MissionTypes.js').MissionDetail) => void;
  onMissionEvent?: (ev: { text: string; kind: string }) => void;
  onMissionDenied?: (ev: { uid: string; stepId: string; reason: string }) => void;
  onMissionPoints?: (ev: { points: unknown[] }) => void;
  onPuzzleView?: (view: import('../../../shared/puzzles/PuzzleTypes.js').PuzzleView) => void;
  onPuzzleResult?: (res: { puzzleId: string; ok: boolean; message: string; solved: boolean }) => void;
  onCrateResult?: (res: { ok: boolean; crateId: string }) => void;
}

/** Endpoint resolution: same origin in production, dev server port in dev. */
export function serverEndpoint(): { http: string; ws: string } {
  const loc = window.location;
  if (import.meta.env.DEV) {
    const host = loc.hostname;
    return { http: `http://${host}:2567`, ws: `ws://${host}:2567` };
  }
  const http = `${loc.protocol}//${loc.host}`;
  const ws = `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return { http, ws };
}

const RECONNECT_KEY = 'tlb.reconnection';

export class NetClient {
  radio?: (m:{frame:string;from:string;volume:number;report?:string})=>void;
  room: Room | null = null;
  private client: Client;
  private pingMs = -1;
  private serverSimMs = 0;
  private pingTimer: number | null = null;
  private bytesIn = 0;
  private bytesOut = 0;
  private bytesInRate = 0;
  private bytesOutRate = 0;
  private rateTimer: number | null = null;
  private pingSentAt = 0;
  events: NetEvents | null = null;
  /** Set while a reconnection attempt is in progress (suppresses onLeave). */
  private reconnecting = false;
  private generation = 0;

  constructor() {
    this.client = new Client(serverEndpoint().ws);
  }

  get sessionId(): string {
    return this.room?.sessionId ?? '';
  }

  get state(): GameStateLike | null {
    return (this.room?.state as unknown as GameStateLike) ?? null;
  }

  get connected(): boolean {
    return this.room !== null;
  }

  // ------------------------------------------------------------------
  // Room lifecycle
  // ------------------------------------------------------------------

  async createRoom(opts: { name: string; color: string; maxPlayers: number; difficulty: string; practice?: boolean; mode?: string; escapeMode?: string }): Promise<GameStateLike> {
    const room = await this.client.create(ROOM_PRIVATE, {
      name: opts.name,
      color: opts.color,
      maxPlayers: opts.practice ? 1 : opts.maxPlayers,
      difficulty: opts.difficulty,
      practice: opts.practice === true,
      mode: opts.practice ? 'classic' : opts.mode ?? 'classic',
      escapeMode: opts.practice ? 'door' : opts.escapeMode ?? 'door',
    });
    this.bindRoom(room);
    return room.state as unknown as GameStateLike;
  }

  async joinByCode(code: string, opts: { name: string; color: string }): Promise<GameStateLike> {
    const clean = code.trim();
    if (!/^\d{6}$/.test(clean)) {
      throw new Error('Room codes are 6 digits.');
    }
    // Resolve the code through the HTTP API (validated + rate limited).
    const res = await fetch(`${serverEndpoint().http}/api/rooms/${clean}`);
    const body = (await res.json().catch(() => ({}))) as { roomId?: string; error?: string };
    if (!res.ok || !body.roomId) {
      throw new Error(body.error ?? 'Could not find that room.');
    }
    let room: Room;
    try {
      room = await this.client.joinById(body.roomId, { name: opts.name, color: opts.color });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (/lock/i.test(raw)) throw new Error('That room is full, or the match has already started.');
      if (/not found|expired|dispose/i.test(raw)) throw new Error('That room has closed.');
      if (/already started/i.test(raw)) throw new Error('That match has already started. Try again when it ends.');
      throw new Error(`Could not join that room (${raw}).`);
    }
    this.bindRoom(room);
    return room.state as unknown as GameStateLike;
  }

  /** Attempt to resume a dropped session from the stored token. */
  async tryReconnect(): Promise<boolean> {
    const token = sessionStorage.getItem(RECONNECT_KEY);
    if (!token || this.reconnecting || this.connected) return false;
    const epoch=this.generation;
    this.reconnecting=true;
    try {
      const room=await this.client.reconnect(token);
      if(epoch!==this.generation || this.connected){void room.leave(true); return false;}
      this.bindRoom(room);
      // Reconnect resolves before the first complete schema patch arrives.
      const deadline=Date.now()+4500;
      while(this.room===room && (!this.hasFullState() || !room.state.players.get(room.sessionId))){
        if(Date.now()>=deadline)break;
        await new Promise(resolve=>window.setTimeout(resolve,40));
      }
      if(this.room!==room)return false;
      if(!this.hasFullState() || !room.state.players.get(room.sessionId)){
        this.stopStats();
        this.room=null;
        void room.leave(false);
        return false;
      }
      this.events?.onReconnected();
      return true;
    } catch {
      // A temporary loss of connectivity must not consume the token.
      return false;
    } finally {this.reconnecting=false;}
  }

  /** Probe server reachability for the menu status dot. */
  async probeServer(): Promise<boolean> {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(`${serverEndpoint().http}/health`, { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      return res.ok;
    } catch {
      return false;
    }
  }

  leave(): void {
    this.generation++;
    this.stopStats();
    sessionStorage.removeItem(RECONNECT_KEY);
    if (this.room) {
      try {
        void this.room.leave(true);
      } catch {
        /* already gone */
      }
      this.room = null;
    }
  }

  // ------------------------------------------------------------------
  // Messaging
  // ------------------------------------------------------------------

  send(type: string, payload?: unknown): void {
    if (!this.room) return;
    this.countOut(type, payload);
    this.room.send(type, payload);
  }

  private countOut(type: string, payload: unknown): void {
    try {
      this.bytesOut += JSON.stringify([type, payload]).length;
    } catch {
      this.bytesOut += 16;
    }
  }

  // ------------------------------------------------------------------
  // Internal wiring
  // ------------------------------------------------------------------

  private bindRoom(room: Room): void {
    // One retry owner. Avoid sending queued pre-disconnect moves or holds.
    room.reconnection.enabled=false;
    this.room = room;
    sessionStorage.setItem(RECONNECT_KEY, room.reconnectionToken);

    room.onStateChange((state) => {
      if(this.room!==room || this.reconnecting)return;
      this.bytesIn += 64; // approximate patch size; exact wire size is internal
      this.events?.onStateChange(state as unknown as GameStateLike);
    });
    room.onMessage('radio',m=>{if(this.room===room)this.radio?.(m)});
    room.onMessage('event', (payload: ServerEvent) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onEvent(payload);
    });
    room.onMessage('chat', (payload: ChatMessage) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onChat(payload);
    });
    room.onMessage('quick', (payload: QuickMessage) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onQuick(payload);
    });
    room.onMessage('kicked', () => {
      this.events?.onKicked();
    });
    room.onMessage('pong', (payload: PongMessage) => {
      this.pingMs = performance.now() - this.pingSentAt;
      this.serverSimMs = payload.simMs ?? 0;
    });
    room.onMessage('role', (payload: RoleMessage) => {
      this.events?.onRole(payload);
    });
    room.onMessage('ghostPrivate', (payload: GhostPrivateState) => {
      this.events?.onGhostPrivate(payload);
    });
    room.onMessage('ghostDenied', (payload: GhostDeniedMessage) => {
      this.events?.onGhostDenied(payload);
    });
    room.onMessage('noisePing', (payload: { x: number; z: number; kind: string }) => {
      this.events?.onNoisePing(payload);
    });
    room.onMessage('survivorVisibility', (payload: SurvivorVisibilityMessage) => {
      this.events?.onSurvivorVisibility(payload);
    });
    // ---- V0.4 ---------------------------------------------------------
    room.onMessage('hallucination', (payload: HallucinationMessage) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onHallucination?.(payload);
    });
    room.onMessage('fear', (payload: FearMessage) => {
      this.events?.onFear?.(payload);
    });
    room.onMessage('journalState', (payload: JournalMessage) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onJournal?.(payload);
    });
    room.onMessage('toolResult', (payload: ToolResultMessage) => {
      this.events?.onToolResult?.(payload);
    });
    room.onMessage('aiDebugState', (payload: unknown) => {
      this.events?.onAiDebugState?.(payload);
    });
    // ---- V0.5 missions -----------------------------------------------
    room.onMessage('missions', (payload: unknown) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onMissions?.(payload as never);
    });
    room.onMessage('missionDetail', (payload: unknown) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onMissionDetail?.(payload as never);
    });
    room.onMessage('missionEvent', (payload: { text: string; kind: string }) => {
      this.events?.onMissionEvent?.(payload);
    });
    room.onMessage('missionDenied', (payload: { uid: string; stepId: string; reason: string }) => {
      this.events?.onMissionDenied?.(payload);
    });
    room.onMessage('missionPoints', (payload: { points: unknown[] }) => {
      this.events?.onMissionPoints?.(payload);
    });
    room.onMessage('puzzleView', (payload: unknown) => {
      this.bytesIn += JSON.stringify(payload).length;
      this.events?.onPuzzleView?.(payload as never);
    });
    room.onMessage('puzzleResult', (payload: { puzzleId: string; ok: boolean; message: string; solved: boolean }) => {
      this.events?.onPuzzleResult?.(payload);
    });
    room.onMessage('crateResult', (payload: { ok: boolean; crateId: string }) => {
      this.events?.onCrateResult?.(payload);
    });
    room.onError((_code, message) => {
      this.events?.onError(message ?? 'Network error.');
    });
    room.onLeave((code) => {
      if(this.room!==room)return;
      this.stopStats();
      this.room=null;
      if (this.reconnecting) return;
      // 4000+ = consented/server-forced leave; 1006 etc = connection loss.
      this.events?.onLeave(code);
    });

    this.startStats();
    // The initial full state may have arrived before our handlers were
    // registered — surface it immediately so UIs never render empty data.
    if (room.state) this.events?.onStateChange(room.state as unknown as GameStateLike);
  }

  private startStats(): void {
    this.stopStats();
    this.pingTimer = window.setInterval(() => {
      if (!this.room) return;
      this.pingSentAt = performance.now();
      this.send('ping', { t: this.pingSentAt });
    }, 2000);
    this.rateTimer = window.setInterval(() => {
      this.bytesInRate = this.bytesIn;
      this.bytesOutRate = this.bytesOut;
      this.bytesIn = 0;
      this.bytesOut = 0;
    }, 1000);
  }

  private stopStats(): void {
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    if (this.rateTimer !== null) window.clearInterval(this.rateTimer);
    this.pingTimer = null;
    this.rateTimer = null;
  }

  /** True once the schema reflection handshake has produced a usable state. */
  hasFullState(): boolean {
    const s = this.state;
    if (!s || !s.players || !s.doors || !s.ghost) return false;
    // V0.5.3 fix — a PRACTICE room deliberately has no join code, so requiring a
    // non-empty code left the solo lobby frozen (READY UP never flipped and the
    // match could not be started). Practice counts as a full state.
    if (s.practice === true) return true;
    return typeof s.code === 'string' && s.code !== '';
  }

  get latencyMs(){return this.pingMs;}
  netStats(): NetStats {
    return {
      pingMs: this.pingMs,
      players: this.state?.players?.size ?? 0,
      bytesInPerSec: this.bytesInRate,
      bytesOutPerSec: this.bytesOutRate,
      serverSimMs: this.serverSimMs,
    };
  }
}
