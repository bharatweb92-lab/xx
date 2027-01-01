// Real-time multiplayer client — WebSocket to the authoritative AOW server.
// States are sent at ~15 Hz, server snapshots arrive at 20 Hz; remotes are
// interpolated on the client. Falls back gracefully when offline.
export interface RemotePlayer {
  id: string; name: string;
  px: number; py: number; pz: number; heading: number;
  tx: number; ty: number; tz: number; theading: number; // interpolation targets
  state: string; vehicle: string | null; vehId: string | null;
  seat: number; health: number; anim: string; emote: string; action: string;
  color: string; skin: string; shirt: string; pants: string; hair: string; hairStyle: string;
  glasses: boolean; jacket: boolean; helmet: boolean;
  speedKmh: number;
  vehPx: number; vehPy: number; vehPz: number; vehHeading: number; vehSpeed: number;
  lastSeen: number;
}
export interface RoomInfo {
  code: string; name: string; hostId: string; mode: string; players: { id: string; name: string; host: boolean }[];
  count: number; max: number;
}
export interface NetEvents {
  onSnapshot?: (players: RemotePlayer[], server: { timeOfDay: number; weather: string; chaos: string; mode: string }) => void;
  onChat?: (from: string, text: string, id: string) => void;
  onRoom?: (room: RoomInfo) => void;
  onError?: (msg: string) => void;
  onAdmin?: (cmd: string, arg: string) => void;
  onEvent?: (kind: string, payload: unknown) => void;
  onStatus?: (status: string) => void;
}

export class NetClient {
  ws: WebSocket | null = null;
  events: NetEvents = {};
  connected = false;
  myId = '';
  room: RoomInfo | null = null;
  latencyMs = 0;
  private pingT = 0;
  private pingSentAt = 0;
  private reconnectTimer: number | null = null;
  private wantReconnect = false;
  private lastCreate: { name: string; pass: string; mode: string } | null = null;
  private lastCode = '';
  private lastJoin: { code: string; pass: string } | null = null;
  url = '';
  name = 'Player';

  resolveUrl(): string {
    const q = new URLSearchParams(location.search);
    const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL;
    if (envUrl) return envUrl;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Same-origin /multiplayer works behind the Vite dev proxy and in production
    // setups that reverse-proxy to the game server. If that fails, direct :2567 is tried.
    return `${proto}//${location.hostname}:${location.port || (location.protocol === 'https:' ? 443 : 80)}/multiplayer`;
  }
  directUrl(): string {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.hostname}:2567/multiplayer`;
  }

  connect(onDone?: (ok: boolean) => void) {
    this.wantReconnect = true;
    this.name = this.name || 'Player';
    const tryUrl = (url: string, isFallback: boolean) => {
      this.url = url;
      try { this.ws?.close(); } catch { /* noop */ }
      let ws: WebSocket;
      try { ws = new WebSocket(url); } catch { onDone?.(false); return; }
      this.ws = ws;
      const to = window.setTimeout(() => { if (ws.readyState !== WebSocket.OPEN) { try { ws.close(); } catch { /* noop */ } } }, 6000);
      ws.onopen = () => {
        window.clearTimeout(to);
        this.connected = true;
        this.events.onStatus?.('connected');
        this.send({ t: 'hello', name: this.name });
        // restore room membership after (re)connect
        if (this.lastCreate) this.send({ t: 'create', name: this.name, roomName: this.lastCreate.name, pass: this.lastCreate.pass, mode: this.lastCreate.mode, reuse: this.lastCode || undefined });
        else if (this.lastJoin) this.send({ t: 'join', name: this.name, code: this.lastJoin.code, pass: this.lastJoin.pass });
        onDone?.(true);
      };
      ws.onerror = () => { window.clearTimeout(to); if (!isFallback && this.directUrl() !== url) tryUrl(this.directUrl(), true); };
      ws.onclose = () => {
        const wasConnected = this.connected;
        this.connected = false;
        if (wasConnected) this.events.onStatus?.('disconnected');
        if (!isFallback && this.directUrl() !== url) { tryUrl(this.directUrl(), true); return; }
        onDone?.(false);
        if (this.wantReconnect && (this.lastCreate || this.lastJoin)) this.scheduleReconnect();
      };
      ws.onmessage = (ev) => this.handle(JSON.parse(ev.data as string) as Record<string, unknown>);
    };
    tryUrl(this.resolveUrl(), false);
  }
  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => { this.reconnectTimer = null; if (this.wantReconnect) this.connect(); }, 2500);
  }
  disconnect() {
    this.wantReconnect = false;
    this.lastCreate = null; this.lastJoin = null;
    try { this.ws?.close(); } catch { /* noop */ }
    this.connected = false; this.room = null;
  }
  send(obj: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) { try { this.ws.send(JSON.stringify(obj)); } catch { /* dropped */ } }
  }
  createRoom(roomName: string, pass: string, mode: string) {
    this.lastCreate = { name: roomName, pass, mode }; this.lastJoin = null;
    this.send({ t: 'create', name: this.name, roomName, pass, mode });
  }
  joinRoom(code: string, pass: string) {
    this.lastJoin = { code: code.toUpperCase(), pass }; this.lastCreate = null;
    this.send({ t: 'join', name: this.name, code: code.toUpperCase(), pass });
  }
  sendState(s: Record<string, unknown>) { this.send({ t: 'state', ...s }); }
  sendChat(text: string) { this.send({ t: 'chat', text }); }
  sendEvent(kind: string, payload: unknown) { this.send({ t: 'event', kind, payload }); }
  sendAdmin(cmd: string, arg: string) { this.send({ t: 'admin', cmd, arg }); }
  ping(dtMs: number) {
    this.pingT += dtMs;
    if (this.pingT > 2000 && this.connected) {
      this.pingT = 0; this.pingSentAt = performance.now();
      this.send({ t: 'ping', at: this.pingSentAt });
    }
  }
  private handle(msg: Record<string, unknown>) {
    const t = msg.t as string;
    if (t === 'welcome') {
      this.myId = msg.id as string;
      if (typeof msg.latency === 'number') this.latencyMs = msg.latency;
    } else if (t === 'room') {
      this.room = msg.room as RoomInfo;
      this.lastCode = this.room.code;
      this.events.onRoom?.(this.room);
    } else if (t === 'snap') {
      const players = (msg.players as RemotePlayer[]).filter(p => p.id !== this.myId);
      this.events.onSnapshot?.(players, msg.server as { timeOfDay: number; weather: string; chaos: string; mode: string });
      if (typeof msg.latency === 'number') this.latencyMs = msg.latency;
    } else if (t === 'chat') {
      this.events.onChat?.(msg.from as string, msg.text as string, msg.id as string);
    } else if (t === 'admin') {
      this.events.onAdmin?.(msg.cmd as string, (msg.arg as string) || '');
    } else if (t === 'event') {
      this.events.onEvent?.(msg.kind as string, msg.payload);
    } else if (t === 'error') {
      this.events.onError?.(msg.message as string);
    } else if (t === 'pong') {
      if (this.pingSentAt) this.latencyMs = performance.now() - this.pingSentAt;
    }
  }
}
