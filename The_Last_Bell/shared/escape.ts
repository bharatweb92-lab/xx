/**
 * V0.5.1 — "THE WAY OUT". One canonical description of every escape route.
 *
 * Before this module the gate state lived in four places at once: the unlock
 * interaction wrote `gateUnlocked` and opened the door, detection read
 * `gateOpen` (which nothing ever set), `escapeStatus` reused the gate key for
 * four different requirements, and the bus was a single boolean. The result was
 * a game where the gate could be unlocked but never opened, and where a player
 * standing in the right place still could not leave.
 *
 * Everything now derives from `EscapeFlags` — a plain, serialisable description
 * of what the world currently allows. The server writes the flags, the client
 * reads the derived `RouteStatus`, and `canPlayerEscape()` is the only place
 * that decides whether a player leaving actually counts.
 */
import { ESCAPE_ROUTES, type EscapeRouteDef } from './levels.js';
import type { LevelId } from './levels.js';

/** Route definitions keyed by id (small helper for the server + tests). */
export const ESCAPE_ROUTES_BY_ID: Record<string, EscapeRouteDef> = Object.fromEntries(
  ESCAPE_ROUTES.map((r) => [r.id, r]),
) as Record<string, EscapeRouteDef>;

export type EscapeRouteId = 'main_gate' | 'rear_gate' | 'school_bus' | 'tunnel';

/**
 * V0.5.2 — Door Escape has exactly ONE exit. The rear gate is welded, the tunnel
 * has caved in and the bus is a place to hide; their definitions are kept only so
 * the geometry and the old save states still resolve, and nothing may publish them
 * as a way out.
 */
export const ACTIVE_ESCAPE_ROUTES: readonly EscapeRouteId[] = ['main_gate'];

export function isActiveRoute(id: string): boolean {
  return (ACTIVE_ESCAPE_ROUTES as readonly string[]).includes(id);
}

/** The bus is a machine with stages, not a magic exit zone. */
export type BusStage = 'LOCKED' | 'REPAIR_REQUIRED' | 'READY' | 'BOARDING' | 'DEPARTING' | 'ESCAPED';

/** What the mechanism currently knows. Written by the server, read by everyone. */
export interface EscapeFlags {
  /** Building power (the fuse spine). */
  powerOn: boolean;
  // Main gate
  gateKeyTurned: boolean;
  gateMechanismOpen: boolean;
  // Rear security gate
  accessCardUsed: boolean;
  keypadCodeEntered: boolean;
  rearGateMechanismOpen: boolean;
  // School bus
  busKeyInstalled: boolean;
  busBatteryInstalled: boolean;
  busRepaired: boolean;
  busBoarding: boolean;
  /** 0..1 countdown progress towards departure (1 = departed). */
  busDepartProgress: number;
  // Service tunnel
  maintenancePowerOn: boolean;
  tunnelGateOpen: boolean;
}

export function defaultEscapeFlags(): EscapeFlags {
  return {
    powerOn: false,
    gateKeyTurned: false,
    gateMechanismOpen: false,
    accessCardUsed: false,
    keypadCodeEntered: false,
    rearGateMechanismOpen: false,
    busKeyInstalled: false,
    busBatteryInstalled: false,
    busRepaired: false,
    busBoarding: false,
    busDepartProgress: 0,
    maintenancePowerOn: false,
    tunnelGateOpen: false,
  };
}

export interface RouteStatus {
  id: EscapeRouteId;
  name: string;
  level: LevelId;
  /** The route exists in this play area and has enough players. */
  available: boolean;
  /** Every requirement is satisfied — the player may leave through it. */
  open: boolean;
  /** Human-readable reasons still blocking the route ("Power", "Bus key"). */
  missing: string[];
  /** Machine stage, reused for prompts and HUD text. */
  stage: 'LOCKED' | 'OPEN' | BusStage;
  /** The single context prompt the HUD should show near this route. */
  prompt: string;
}

const REQUIREMENT_LABEL: Record<string, string> = {
  gate_key: 'Gate key',
  power: 'Power',
  access_card: 'Access card',
  keypad_code: 'Keypad code',
  bus_key: 'Bus key',
  bus_battery: 'Bus battery',
  bus_repair: 'Bus repair',
  maintenance_power: 'Maintenance power',
  tunnel_gate: 'Tunnel gate',
};

export const BUS_DEPART_SECONDS = 8;

/** Per-route requirement satisfaction. Deliberately explicit: no key sharing. */
export function requirementMet(requirement: string, flags: EscapeFlags): boolean {
  switch (requirement) {
    case 'gate_key':
      return flags.gateKeyTurned && flags.gateMechanismOpen;
    case 'power':
      return flags.powerOn;
    case 'access_card':
      return flags.accessCardUsed;
    case 'keypad_code':
      return flags.keypadCodeEntered;
    case 'rear_gate_open':
      return flags.rearGateMechanismOpen;
    case 'bus_key':
      return flags.busKeyInstalled;
    case 'bus_battery':
      return flags.busBatteryInstalled;
    case 'bus_repair':
      return flags.busRepaired;
    case 'maintenance_power':
      return flags.maintenancePowerOn;
    case 'tunnel_gate':
      return flags.tunnelGateOpen;
    default:
      return false;
  }
}

/** The bus stage machine, in one place. */
export function busStage(flags: EscapeFlags): BusStage {
  if (flags.busDepartProgress >= 1) return 'ESCAPED';
  if (flags.busDepartProgress > 0) return 'DEPARTING';
  if (flags.busBoarding) return 'BOARDING';
  const ready = flags.busKeyInstalled && flags.busBatteryInstalled && flags.busRepaired;
  if (ready) return 'READY';
  if (flags.busKeyInstalled || flags.busBatteryInstalled || flags.busRepaired) return 'REPAIR_REQUIRED';
  return 'LOCKED';
}

const BUS_PROMPT: Record<BusStage, string> = {
  LOCKED: 'School bus — locked. Find the bus key.',
  REPAIR_REQUIRED: 'School bus — needs the battery and a repair.',
  READY: 'Board the school bus',
  BOARDING: 'Waiting for survivors to board…',
  DEPARTING: 'The bus is leaving!',
  ESCAPED: 'The bus is gone.',
};

/**
 * Derive the status of every route from the flags. This is the only function
 * that decides whether a route is open; the server publishes the result.
 */
export function routeStatus(
  route: EscapeRouteDef,
  flags: EscapeFlags,
  available = true,
): RouteStatus {
  const id = route.id as EscapeRouteId;
  let open: boolean;
  let stage: RouteStatus['stage'];
  let prompt: string;
  const missing: string[] = [];

  switch (id) {
    case 'main_gate':
      open = flags.powerOn && flags.gateKeyTurned && flags.gateMechanismOpen;
      stage = open ? 'OPEN' : 'LOCKED';
      prompt = !flags.powerOn
        ? 'Main gate — no power. Repair the generator first.'
        : !flags.gateKeyTurned
          ? 'Main gate — locked. Find the gate key.'
          : flags.gateMechanismOpen
            ? 'The gate is open — walk through to escape'
            : 'Unlock the main gate';
      if (!flags.powerOn) missing.push('power');
      if (!flags.gateKeyTurned) missing.push('gate_key');
      if (!flags.gateMechanismOpen) missing.push('gate_key');
      break;
    case 'rear_gate':
      open =
        flags.powerOn &&
        flags.accessCardUsed &&
        flags.keypadCodeEntered &&
        flags.rearGateMechanismOpen;
      stage = open ? 'OPEN' : 'LOCKED';
      prompt = !flags.powerOn
        ? 'Rear gate — no power.'
        : !flags.accessCardUsed
          ? 'Rear gate — needs a staff access card.'
          : !flags.keypadCodeEntered
            ? 'Rear gate — enter the keypad code.'
            : flags.rearGateMechanismOpen
              ? 'The rear gate is open — go!'
              : 'Open the rear gate';
      if (!flags.powerOn) missing.push('power');
      if (!flags.accessCardUsed) missing.push('access_card');
      if (!flags.keypadCodeEntered) missing.push('keypad_code');
      break;
    case 'school_bus': {
      const stageBus = busStage(flags);
      stage = stageBus;
      open = stageBus === 'READY' || stageBus === 'BOARDING';
      prompt = BUS_PROMPT[stageBus];
      if (!flags.busKeyInstalled) missing.push('bus_key');
      if (!flags.busBatteryInstalled) missing.push('bus_battery');
      if (!flags.busRepaired) missing.push('bus_repair');
      break;
    }
    case 'tunnel':
      open = flags.maintenancePowerOn && flags.tunnelGateOpen;
      stage = open ? 'OPEN' : 'LOCKED';
      prompt = !flags.tunnelGateOpen
        ? 'Service tunnel — the gate is barred. Pry it open.'
        : !flags.maintenancePowerOn
          ? 'Service tunnel — maintenance power is off.'
          : 'The tunnel is open — crawl out!';
      if (!flags.tunnelGateOpen) missing.push('tunnel_gate');
      if (!flags.maintenancePowerOn) missing.push('maintenance_power');
      break;
    default:
      open = false;
      stage = 'LOCKED';
      prompt = 'Locked';
  }

  return {
    id,
    name: route.name,
    level: route.level,
    available,
    open: open && available,
    missing: missing.map((m) => REQUIREMENT_LABEL[m] ?? m),
    stage,
    prompt,
  };
}

/**
 * The main gate is the canonical way out: it is the route a solo player can
 * always use, so it must not disappear when the play area is trimmed to the
 * compact wing (it used to, which left single-player matches with no exit).
 */
export const ALWAYS_AVAILABLE_ROUTES: ReadonlySet<string> = new Set(['main_gate']);

export function allRouteStatuses(
  flags: EscapeFlags,
  opts: { playerCount: number; levels: readonly LevelId[]; sections: readonly string[]; extraOpen?: ReadonlySet<string> },
): RouteStatus[] {
  const levels = new Set(opts.levels);
  const sections = new Set(opts.sections);
  return ESCAPE_ROUTES.filter(
    (r) =>
      isActiveRoute(r.id) &&
      levels.has(r.level) &&
      (sections.has(r.section) || ALWAYS_AVAILABLE_ROUTES.has(r.id)),
  ).map((r) => {
    const available = opts.playerCount >= r.minPlayers;
    const status = routeStatus(r, flags, available);
    if (opts.extraOpen?.has(r.id)) {
      // A completed mission may open a route the flags have not reached yet.
      return { ...status, open: available, stage: 'OPEN' as const };
    }
    return status;
  });
}

// ---------------------------------------------------------------------------
// Extraction regions and the single escape decision
// ---------------------------------------------------------------------------

export interface Region {
  level: LevelId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Where a player must physically stand to leave. These are the *insides* of the
 * routes — behind the gate, on the bus, at the end of the tunnel — not the
 * doorway itself, so unlocking never teleports anybody.
 */
export const EXTRACTION_REGIONS: Record<EscapeRouteId, Region> = {
  // V0.5.2 — the extraction line is the ROAD BEYOND the gate (the gate leaf sits
  // at z = 21), not the approach to it. Standing at the chain used to count as an
  // escape the instant the leaves became traversable, which ended the match with
  // the gate half open.
  main_gate: { level: 'ground', minX: -2.5, maxX: 2.5, minZ: 23.2, maxZ: 27.5 },
  rear_gate: { level: 'outdoor', minX: 37, maxX: 44, minZ: 20, maxZ: 27 },
  school_bus: { level: 'outdoor', minX: 19, maxX: 43, minZ: 25, maxZ: 39 },
  tunnel: { level: 'outdoor', minX: 8, maxX: 14, minZ: 30, maxZ: 40 },
};

export function insideRegion(region: Region, x: number, z: number, level: string): boolean {
  return (
    level === region.level &&
    x >= region.minX &&
    x <= region.maxX &&
    z >= region.minZ &&
    z <= region.maxZ
  );
}

export type PlayerStateName = 'ALIVE' | 'INJURED' | 'DOWNED' | 'ELIMINATED' | 'ESCAPED' | string;

export interface EscapeCandidate {
  state: PlayerStateName;
  role: string;
  x: number;
  z: number;
  level: string;
  /** Only boarded passengers leave on the bus. */
  onBus?: boolean;
}

export interface EscapeDecision {
  allowed: boolean;
  reason:
    | 'ok'
    | 'match-not-playing'
    | 'not-survivor'
    | 'dead'
    | 'already-escaped'
    | 'route-closed'
    | 'route-unavailable'
    | 'not-in-region'
    | 'not-boarded'
    | 'requirements-incomplete';
}

/**
 * THE decision. `canPlayerEscape` answers one question: may this player leave
 * through this route right now? Mission requirements are checked here, so no
 * classic shortcut can bypass a mandatory mission, and optional missions never
 * block extraction.
 */
export function canPlayerEscape(
  player: EscapeCandidate,
  routeId: EscapeRouteId,
  matchState: string,
  flags: EscapeFlags,
  opts: {
    available?: boolean;
    /** UIDs of mandatory missions that are not finished yet. */
    incompleteMandatory?: readonly string[];
    /** Routes opened by a completed mission. */
    missionOpen?: boolean;
  } = {},
): EscapeDecision {
  if (matchState !== 'playing') return { allowed: false, reason: 'match-not-playing' };
  if (player.role === 'ghost') return { allowed: false, reason: 'not-survivor' };
  if (player.state === 'ESCAPED') return { allowed: false, reason: 'already-escaped' };
  if (player.state === 'ELIMINATED' || player.state === 'DOWNED') return { allowed: false, reason: 'dead' };
  if (opts.available === false) return { allowed: false, reason: 'route-unavailable' };
  const def = ESCAPE_ROUTES.find((r) => r.id === routeId);
  if (!def) return { allowed: false, reason: 'route-unavailable' };
  const status = routeStatus(def, flags);
  const open = status.open || opts.missionOpen === true;
  if (!open) {
    return {
      allowed: false,
      reason: status.missing.length > 0 ? 'requirements-incomplete' : 'route-closed',
    };
  }
  if ((opts.incompleteMandatory?.length ?? 0) > 0) {
    return { allowed: false, reason: 'requirements-incomplete' };
  }
  const region = EXTRACTION_REGIONS[routeId];
  if (!insideRegion(region, player.x, player.z, player.level)) {
    return { allowed: false, reason: 'not-in-region' };
  }
  if (routeId === 'school_bus' && player.onBus !== true) {
    return { allowed: false, reason: 'not-boarded' };
  }
  return { allowed: true, reason: 'ok' };
}

/** Which route (if any) a player standing here would leave through. */
export function routeAt(x: number, z: number, level: string): EscapeRouteId | null {
  for (const id of ACTIVE_ESCAPE_ROUTES) {
    if (insideRegion(EXTRACTION_REGIONS[id], x, z, level)) return id;
  }
  return null;
}
