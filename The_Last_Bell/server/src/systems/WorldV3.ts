/**
 * V0.3 "THE FORGOTTEN SCHOOL" — server-side world authority.
 *
 * Owns everything that makes the five-level building real on the server:
 *  - play-area resolution (compact / standard / full / host override) and the
 *    one list of active levels every client receives;
 *  - level-scoped survivor spawns and resurrection anchors;
 *  - deterministic searchable furniture (seeded, never duplicated);
 *  - seeded weather and secret passages;
 *  - the basement generator state machine;
 *  - escape routes (main gate, rear gate, school bus, service tunnel);
 *  - the cached height-aware collider set used for movement and sight.
 */
import {
  CCTV_CAMERAS,
  ESCAPE_ROUTES,
  LEVEL_BY_ID,
  LEVEL_ROOMS,
  LEVEL_SEARCHABLES,
  LEVEL_STATS,
  SECRET_PASSAGES,
  autoMapSize,
  resolvePlayArea,
  type LevelId,
  type MapSizeMode,
} from '../../../shared/levels.js';
import { buildColliders3, type Box3 } from '../../../shared/physics3.js';
import { ELECTRICAL_ZONES, ROOMS } from '../../../shared/map.js';
import { navGraph } from '../../../shared/navigation.js';
import { mulberry32 } from '../../../shared/rng.js';

export type GeneratorPhase = 'dead' | 'priming' | 'running' | 'failing';

export interface SearchableSpawn {
  id: string;
  room: string;
  level: LevelId;
  kind: string;
  x: number;
  y: number;
  z: number;
  seconds: number;
  loot: string;
}

export interface WeatherSnapshot {
  kind: 'clear' | 'overcast' | 'rain' | 'storm' | 'fog';
  windSpeed: number;
  rainIntensity: number;
  fogDensity: number;
  lightningTimer: number;
}

/** Level-appropriate survivor entry points (used for spawns and revives). */
export const LEVEL_SPAWNS: Record<LevelId, { id: string; x: number; z: number }[]> = {
  ground: [
    { id: 'g_hall_w', x: -10, z: 19 },
    { id: 'g_hall_c', x: 0, z: 20 },
    { id: 'g_hall_e', x: 10, z: 19 },
    { id: 'g_court', x: -6, z: -6 },
    { id: 'g_library', x: -20, z: -8 },
  ],
  first: [
    { id: 'f_landing', x: 0, z: 16 },
    { id: 'f_library', x: -24, z: -8 },
    { id: 'f_lab', x: -24, z: -19 },
    { id: 'f_art', x: -24, z: 16 },
  ],
  basement: [
    { id: 'b_entry', x: 14, z: 8 },
    { id: 'b_corridor', x: 0, z: -1 },
  ],
  roof: [
    { id: 'r_stair', x: -11, z: 16 },
    { id: 'r_north', x: 0, z: 12 },
  ],
  outdoor: [
    { id: 'o_approach', x: 0, z: 32 },
    { id: 'o_bus', x: 24, z: 30 },
  ],
};

export interface PlayAreaResolution {
  mode: Exclude<MapSizeMode, 'auto'>;
  levels: LevelId[];
  /** Active world sections — escape routes are gated by these (V0.5.1). */
  sections: string[];
  label: string;
  rooms: number;
}

export class WorldV3 {
  readonly seed: number;
  playArea!: PlayAreaResolution;
  weather!: WeatherSnapshot;
  secretPassages: string[] = [];
  searchables: SearchableSpawn[] = [];
  generator: { phase: GeneratorPhase; fuel: number; rpm: number; repairs: number; overload: number } = {
    phase: 'dead',
    fuel: 0.6,
    rpm: 0,
    repairs: 0,
    overload: 0,
  };
  private colliderCache = new Map<string, Box3[]>();

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  // -------------------------------------------------------------------------
  // V0.4 — read-only views of the world for the ghost brain and the director.
  // Everything here is derived from the play area, so a compact match never
  // offers the AI a room (or a shadow anchor) it cannot reach.
  // -------------------------------------------------------------------------

  /** Rooms the AI may reason about, with centres, levels and brightness keys. */
  roomsForAI(): { id: string; name: string; x: number; y: number; z: number; level: LevelId; indoor: boolean; light: number }[] {
    const levels = new Set(this.playArea?.levels ?? ['ground']);
    const out: { id: string; name: string; x: number; y: number; z: number; level: LevelId; indoor: boolean; light: number }[] = [];
    for (const room of ROOMS) {
      if (!levels.has('ground')) continue;
      out.push({
        id: room.id,
        name: room.name,
        x: (room.minX + room.maxX) / 2,
        y: LEVEL_BY_ID.ground.y,
        z: (room.minZ + room.maxZ) / 2,
        level: 'ground',
        indoor: !room.id.includes('courtyard') && !room.id.includes('yard'),
        light: room.id.includes('corridor') ? 0.5 : 0.6,
      });
    }
    for (const room of LEVEL_ROOMS) {
      if (!levels.has(room.level)) continue;
      out.push({
        id: room.id,
        name: room.name,
        x: (room.rect.minX + room.rect.maxX) / 2,
        y: LEVEL_BY_ID[room.level].y,
        z: (room.rect.minZ + room.rect.maxZ) / 2,
        level: room.level,
        indoor: room.openSky !== true,
        light: room.level === 'basement' ? 0.3 : room.openSky ? 0.65 : 0.5,
      });
    }
    return out;
  }

  /**
   * Candidate shadow anchors for the Hollow: room centres on active levels.
   * `light` is the ambient brightness the brain uses to prefer dark ones; the
   * room still validates a landing against survivors before teleporting.
   */
  darkAnchors(): { x: number; y: number; z: number; level: LevelId; light: number }[] {
    const out: { x: number; y: number; z: number; level: LevelId; light: number }[] = [];
    for (const room of this.roomsForAI()) {
      // Corridors, basements and store rooms are the dark ones; the yard is not.
      const dark = !room.indoor ? 0.65 : room.id.includes('basement') || room.id.includes('store') || room.id.includes('corridor') ? 0.25 : 0.45;
      out.push({ x: room.x, y: room.y, z: room.z, level: room.level, light: dark });
    }
    return out;
  }

  /** World-space navigation waypoints for patrol variety and decoy paths. */
  navWaypoints(): { x: number; y: number; z: number; level: LevelId; room: string }[] {
    const graph = navGraph();
    const levels = new Set(this.playArea?.levels ?? ['ground']);
    const out: { x: number; y: number; z: number; level: LevelId; room: string }[] = [];
    // Sample the lattice so patrol picks vary without walking the whole graph.
    for (const node of graph.nodes) {
      if (!levels.has(node.level) || node.blocked) continue;
      if (node.id % 3 !== 0) continue;
      out.push({ x: node.x, y: node.y, z: node.z, level: node.level, room: node.room });
      if (out.length >= 600) break;
    }
    return out;
  }

  /** Electrical zone a room belongs to ('' when the room has no lighting). */
  zoneForRoom(roomId: string): string {
    if (!roomId) return '';
    const zone = ELECTRICAL_ZONES.find((z) => (z as { rooms?: readonly string[] }).rooms?.includes(roomId));
    return zone ? zone.id : '';
  }

  /** Resolve the play area from the lobby size, honouring a host override. */
  resolve(players: number, override?: string,schoolOnly=false): PlayAreaResolution {
    const groundIds = ROOMS.map((r) => r.id);
    const forced = override && override !== 'auto' ? override : autoMapSize(players);
    const area = resolvePlayArea(forced as MapSizeMode, players, groundIds);
    const levels = area.levels.filter(l=>!schoolOnly||l!=='outdoor');
    this.playArea = {
      mode: area.mode,
      levels,
      sections: [...area.sections],
      label:
        area.mode === 'compact'
          ? 'Compact wing (2 players)'
          : area.mode === 'standard'
            ? 'Standard school (3–4 players)'
            : 'Full campus (5–6 players)',
      rooms: area.rooms.length,
    };
    this.colliderCache.clear();
    this.seedSearchables();
    this.seedWeather();
    this.seedPassages();
    return this.playArea;
  }

  private rng(salt: number): () => number {
    return mulberry32((this.seed ^ (salt * 2654435761)) >>> 0);
  }

  /** Deterministic searchable furniture — one object per entry, never duplicated. */
  seedSearchables(): SearchableSpawn[] {
    const rnd = this.rng(11);
    const levels = new Set(this.playArea.levels);
    this.searchables = LEVEL_SEARCHABLES.filter((s) => levels.has(s.level)).map((s) => {
      const roll = rnd();
      // 45 % of the furniture hides something useful; the rest is atmosphere.
      const loot = roll < 0.35 ? 'battery' : '';
      return {
        id: s.id,
        room: s.room,
        level: s.level,
        kind: s.kind,
        x: s.x,
        y: LEVEL_BY_ID[s.level].y,
        z: s.z,
        seconds: s.seconds,
        loot,
      };
    });
    return this.searchables;
  }

  seedWeather(): WeatherSnapshot {
    const rnd = this.rng(23);
    const roll = rnd();
    const kind: WeatherSnapshot['kind'] =
      roll < 0.18 ? 'clear' : roll < 0.46 ? 'overcast' : roll < 0.74 ? 'rain' : roll < 0.9 ? 'storm' : 'fog';
    this.weather = {
      kind,
      windSpeed: Math.round((kind === 'storm' ? 9 + rnd() * 7 : kind === 'rain' ? 4 + rnd() * 4 : 1 + rnd() * 3) * 10) / 10,
      rainIntensity: kind === 'storm' ? 1 : kind === 'rain' ? 0.55 + rnd() * 0.3 : 0,
      fogDensity: kind === 'fog' ? 0.7 + rnd() * 0.2 : kind === 'storm' ? 0.35 : 0.12 + rnd() * 0.12,
      lightningTimer: kind === 'storm' ? 6 + rnd() * 8 : 0,
    };
    return this.weather;
  }

  /** 2 / 3 / 4 secret passages depending on the play area. */
  seedPassages(): string[] {
    const rnd = this.rng(37);
    const count = this.playArea.mode === 'compact' ? 2 : this.playArea.mode === 'standard' ? 3 : 4;
    const levels = new Set(this.playArea.levels);
    const pool = SECRET_PASSAGES.filter((p) => levels.has(p.entrance.level) || levels.has(p.exit.level));
    const picked: string[] = [];
    const available = [...pool];
    while (picked.length < count && available.length > 0) {
      const i = Math.floor(rnd() * available.length) % available.length;
      picked.push(available.splice(i, 1)[0].id);
    }
    this.secretPassages = picked;
    return picked;
  }

  /** Height-aware colliders for the active levels, cached until doors change. */
  colliders(open: Record<string, boolean>): Box3[] {
    const key = Object.entries(open)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .sort()
      .join(',');
    const cached = this.colliderCache.get(key);
    if (cached) return cached;
    const built = buildColliders3(this.playArea.levels, open);
    if (this.colliderCache.size >= 16) {
      const oldest=this.colliderCache.keys().next().value;
      if(oldest!==undefined)this.colliderCache.delete(oldest);
    }
    this.colliderCache.set(key, built);
    return built;
  }

  spawnFor(index: number): { x: number; z: number; y: number; level: LevelId } {
    const levels = this.playArea.levels;
    // Two-player matches start everyone in the compact ground wing.
    const level = index === 0 ? levels[0] : levels[(index % 3 === 0 ? 0 : index) % levels.length];
    const list = LEVEL_SPAWNS[level] ?? LEVEL_SPAWNS.ground;
    const spot = list[index % list.length];
    return { x: spot.x, z: spot.z, y: LEVEL_BY_ID[level].y, level };
  }

  // ------------------------------------------------------------------
  // Generator state machine
  // ------------------------------------------------------------------

  /** Called on a successful "repair/restart" interaction in the basement. */
  restartGenerator(): { ok: boolean; reason?: string } {
    const g = this.generator;
    if (g.phase === 'running') return { ok: false, reason: 'already running' };
    if (g.fuel <= 0.05) return { ok: false, reason: 'no fuel' };
    g.phase = 'priming';
    g.repairs += 1;
    return { ok: true };
  }

  updateGenerator(dt: number): void {
    const g = this.generator;
    switch (g.phase) {
      case 'priming': {
        g.rpm = Math.min(1, g.rpm + dt * 0.8);
        g.fuel = Math.max(0, g.fuel - dt * 0.004);
        if (g.rpm >= 0.85) g.phase = 'running';
        break;
      }
      case 'running': {
        g.rpm = Math.min(1, g.rpm + dt * 0.2);
        g.fuel = Math.max(0, g.fuel - dt * 0.006);
        if (g.fuel <= 0) g.phase = 'failing';
        break;
      }
      case 'failing': {
        g.rpm = Math.max(0, g.rpm - dt * 0.5);
        if (g.rpm <= 0.02) {
          g.phase = 'dead';
          g.rpm = 0;
        }
        break;
      }
      case 'dead':
      default: {
        g.rpm = Math.max(0, g.rpm - dt * 0.9);
        break;
      }
    }
  }

  get generatorRuns(): boolean {
    return this.generator.phase === 'running' || this.generator.phase === 'priming';
  }

  // ------------------------------------------------------------------
  // Escape routes
  // ------------------------------------------------------------------

  escapeStatus(ctx: { powerOn: boolean; hasKey: boolean; hasCrowbar: boolean; gateOpen: boolean }): {
    id: string;
    name: string;
    level: string;
    open: boolean;
    requires: string;
  }[] {
    const levels = new Set(this.playArea.levels);
    return ESCAPE_ROUTES.filter((r) => levels.has(r.level)).map((r) => {
      const needs = new Set(r.requires);
      const has = (k: string): boolean =>
        k === 'power'
          ? ctx.powerOn
          : k === 'gate_key'
            ? ctx.hasKey
            : k === 'access_card' || k === 'keypad_code'
              ? ctx.hasKey
              : k === 'bus_key'
                ? ctx.hasKey
                : k === 'tunnel_gate' || k === 'maintenance_power'
                  ? ctx.gateOpen && ctx.powerOn
                  : k === 'bus_battery'
                    ? ctx.hasCrowbar || ctx.powerOn
                    : false;
      // A route opens when every one of its requirements is satisfied.
      const open = [...needs].every(has);
      return { id: r.id, name: r.name, level: r.level, open, requires: r.requires.join('+') };
    });
  }

  // ------------------------------------------------------------------
  // CCTV
  // ------------------------------------------------------------------

  camerasOnLevels(): { id: string; name: string; level: string; x: number; z: number; y: number }[] {
    const levels = new Set(this.playArea.levels);
    return CCTV_CAMERAS.filter((c) => levels.has(c.level)).map((c) => ({
      id: c.id,
      name: c.name,
      level: c.level,
      x: c.x,
      y: c.y,
      z: c.z,
    }));
  }

  static stats() {
    return LEVEL_STATS;
  }
}
