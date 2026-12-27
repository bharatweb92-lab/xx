/**
 * THE LAST BELL — V0.3 "THE FORGOTTEN SCHOOL" — vertical level layer.
 *
 * The V0.1/V0.2 map is the GROUND FLOOR of Saraswati Residential School. This
 * module adds the rest of the building as pure, shared data so the client
 * (rendering), the server (authority, validation) and the automated tests all
 * agree on one world:
 *
 *   BASEMENT  y = -4.0   generator room, pump room, storage, tunnel
 *   GROUND    y =  0.0   the existing V0.1 floor (shared/map.ts)
 *   FIRST     y =  4.2   labs, computer room, library, CCTV, music/art, balcony
 *   ROOF      y =  8.4   water tanks, utility room, antenna
 *   OUTDOOR   y =  0.0   playground, bus yard, security cabin, rear gate
 *
 * Coordinate system: metres. x east, z south, y up. One unit = one metre.
 *
 * Everything is axis-aligned so the existing AABB physics keeps working. A
 * floor is a set of walkable rectangles; a staircase is a ramp rectangle that
 * interpolates between two floor heights. The rule that makes it safe:
 * a move is only legal when a surface exists within STEP_LIMIT of the current
 * height — walking off the balcony void, down an open stairwell or through a
 * missing floor is therefore impossible, while stairs are walkable.
 */

export type LevelId = 'basement' | 'ground' | 'first' | 'roof' | 'outdoor';

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface LevelDef {
  id: LevelId;
  name: string;
  /** Walkable floor height of this level (metres). */
  y: number;
  /** Interior ceiling height above the floor. */
  height: number;
  /** Outside these bounds nothing exists at this height. */
  bounds: Rect;
  /** Sky-lit / outdoor level (used by rendering + audio reverb). */
  outdoor?: boolean;
}

export interface LevelRoomDef {
  id: string;
  name: string;
  level: LevelId;
  rect: Rect;
  /** Electrical zone id from ELECTRICAL_ZONES (shared/map.ts). */
  zone: string;
  /** Play-area section this room belongs to (compact/standard/full gating). */
  section: SectionId;
  /** Interior ceiling height override. */
  height?: number;
  /** Room is a corridor/balcony (affects audio + AI) rather than a room. */
  corridor?: boolean;
  /** Sky is visible from here (courtyard, balcony, roof, outdoor). */
  openSky?: boolean;
}

/** Coarse building sections used for dynamic map sizing. */
export type SectionId =
  | 'ground_core'
  | 'ground_wing_a'
  | 'ground_wing_b'
  | 'ground_outer'
  | 'first_core'
  | 'first_wing_a'
  | 'first_wing_b'
  | 'basement'
  | 'roof'
  | 'outdoor_yard'
  | 'outdoor_road';

export interface StairDef {
  id: string;
  name: string;
  /** Footprint of the ramp (walkable inside). */
  rect: Rect;
  /** Lower and upper floor heights. */
  fromY: number;
  toY: number;
  /** Which levels this stair connects. */
  from: LevelId;
  to: LevelId;
  /** Ramp runs along z (default) or x. */
  axis?: 'x' | 'z';
  /** Ascending from the low z/x edge (true) or the high edge (false). */
  ascending?: boolean;
  /** Landings extend the ramp at both ends so exits are never tight. */
  landing?: number;
  widthMeters?: number;
  /** Visual style used by the client builder. */
  style?: 'concrete' | 'metal' | 'service';
}

export interface LevelDoorDef {
  id: string;
  x: number;
  z: number;
  level: LevelId;
  axis: 'h' | 'v';
  width: number;
  /** Locked until the room's section is active (shutters/gates). */
  sectionGate?: SectionId;
  /** Needs power to operate (electrical/sliding gates). */
  needsPower?: boolean;
  /** V0.5.2 — a wide vehicle/machine gate rather than a walk-through door. */
  gate?: boolean;
  kind?: 'wooden' | 'metal' | 'sliding' | 'double' | 'cupboard' | 'cubicle' | 'hatch';
}

export interface LevelWallDef {
  level: LevelId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface HidingSpotDef {
  id: string;
  x: number;
  z: number;
  yaw: number;
  level: LevelId;
  room: string;
  /** How the player hides there. */
  kind:
    | 'cupboard'
    | 'desk'
    | 'cubicle'
    | 'curtain'
    | 'cabinet'
    | 'shelf'
    | 'bus'
    | 'tank'
    | 'shelter'
    | 'understair'
    // V0.5.3 — the bus-shelter bench, crouched underneath.
    | 'bench';
  /** Single-person containers cannot be shared. */
  capacity: number;
}

export interface SearchableDef {
  id: string;
  x: number;
  z: number;
  level: LevelId;
  room: string;
  kind: 'drawer' | 'locker' | 'cupboard' | 'cabinet' | 'box' | 'shelf' | 'desk' | 'bag' | 'compartment';
  /** Search duration in seconds (1–3). */
  seconds: number;
  /** Loot table id resolved by the server from the match seed. */
  loot: 'common' | 'tool' | 'key' | 'code' | 'battery' | 'medkit';
}

export interface CctvCameraDef {
  id: string;
  name: string;
  x: number;
  z: number;
  y: number;
  level: LevelId;
  /** Yaw the camera looks along (camera.rotation.y convention). */
  yaw: number;
  /** Which electrical zone powers it. */
  zone: string;
}

export interface SecretPassageDef {
  id: string;
  name: string;
  /** Physical entrance (interacted with, animated open). */
  entrance: { x: number; z: number; level: LevelId; room: string };
  /** Physical exit. */
  exit: { x: number; z: number; level: LevelId; room: string };
  /** Hint the client renders so the passage is discoverable. */
  clue: string;
  /** How many of the eight passages an average match unlocks. */
  weight: number;
}

export interface EscapeRouteDef {
  id: 'main_gate' | 'rear_gate' | 'school_bus' | 'tunnel';
  name: string;
  level: LevelId;
  /** Requirements the server validates before the route opens. */
  requires: ('gate_key' | 'power' | 'access_card' | 'keypad_code' | 'bus_key' | 'bus_battery' | 'maintenance_power' | 'tunnel_gate')[];
  /** Only available at this minimum player count (0 = always). */
  minPlayers: number;
  section: SectionId;
}

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

export const BASEMENT_Y = -4.0;
export const GROUND_Y = 0;
export const FIRST_Y = 4.2;
export const ROOF_Y = 8.4;

export const STEP_LIMIT = 0.9;
/** Height at which a player's eyes sit above the floor. */
export const EYE_HEIGHT = 1.62;

export const LEVELS: readonly LevelDef[] = [
  {
    id: 'basement',
    name: 'Basement',
    y: BASEMENT_Y,
    height: 2.9,
    bounds: { minX: -26, maxX: 26, minZ: -18, maxZ: 34 },
  },
  {
    id: 'ground',
    name: 'Ground Floor',
    y: GROUND_Y,
    height: 3.4,
    bounds: { minX: -46.4, maxX: 48.4, minZ: -22.4, maxZ: 26 },
  },
  {
    id: 'first',
    name: 'First Floor',
    y: FIRST_Y,
    height: 3.4,
    bounds: { minX: -32.4, maxX: 32.4, minZ: -22.4, maxZ: 22.4 },
  },
  {
    id: 'roof',
    name: 'Rooftop',
    y: ROOF_Y,
    height: 3.0,
    bounds: { minX: -32.4, maxX: 32.4, minZ: -22.4, maxZ: 22.4 },
    outdoor: true,
  },
  {
    id: 'outdoor',
    name: 'School Campus',
    y: GROUND_Y,
    height: 6,
    bounds: { minX: -50, maxX: 50, minZ: -40, maxZ: 40 },
    outdoor: true,
  },
];

export const LEVEL_BY_ID: Record<LevelId, LevelDef> = Object.fromEntries(
  LEVELS.map((l) => [l.id, l]),
) as Record<LevelId, LevelDef>;

/**
 * Walkable rects for the GROUND level are owned by shared/map.ts (the V0.1
 * rooms). Everything else is defined here. The courtyard void on the first
 * floor is simply absent from the list, which is what makes the balcony
 * railing solid.
 */
export const LEVEL_ROOMS: readonly LevelRoomDef[] = [
  // ----- FIRST FLOOR: north wing (labs) -----
  { id: 'f_physics_hall', name: 'Physics Laboratory', level: 'first', section: 'first_wing_a', zone: 'zone_classrooms', rect: { minX: -32, maxX: -16, minZ: -22, maxZ: -15 } },
  { id: 'f_computer_lab', name: 'Computer Laboratory', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: -16, maxX: 0, minZ: -22, maxZ: -15 } },
  { id: 'f_chem_lab', name: 'Chemistry Laboratory', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: 0, maxX: 16, minZ: -22, maxZ: -15 } },
  { id: 'f_bio_lab', name: 'Biology Laboratory', level: 'first', section: 'first_wing_b', zone: 'zone_classrooms', rect: { minX: 16, maxX: 32, minZ: -22, maxZ: -15 } },
  { id: 'f_north_gallery', name: 'First Floor North Gallery', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: -32, maxX: 32, minZ: -15, maxZ: -12 }, corridor: true },

  // ----- FIRST FLOOR: west / east wings around the courtyard void -----
  { id: 'f_library', name: 'Library', level: 'first', section: 'first_wing_a', zone: 'zone_classrooms', rect: { minX: -32, maxX: -15, minZ: -12, maxZ: -3 } },
  { id: 'f_records', name: 'Records Room', level: 'first', section: 'first_wing_a', zone: 'zone_first_floor', rect: { minX: -32, maxX: -15, minZ: -3, maxZ: 6 } },
  { id: 'f_cctv', name: 'CCTV Control Room', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: 15, maxX: 32, minZ: -12, maxZ: -3 } },
  { id: 'f_music', name: 'Music Room', level: 'first', section: 'first_wing_b', zone: 'zone_first_floor', rect: { minX: 15, maxX: 32, minZ: -3, maxZ: 6 } },
  { id: 'f_balcony_west', name: 'West Balcony', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: -15, maxX: -13, minZ: -12, maxZ: 6 }, corridor: true, openSky: true },
  { id: 'f_balcony_east', name: 'East Balcony', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: 13, maxX: 15, minZ: -12, maxZ: 6 }, corridor: true, openSky: true },
  { id: 'f_south_gallery', name: 'First Floor South Gallery', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: -32, maxX: 32, minZ: 6, maxZ: 9 }, corridor: true },

  // ----- FIRST FLOOR: south wing -----
  { id: 'f_art', name: 'Art Room', level: 'first', section: 'first_wing_a', zone: 'zone_classrooms', rect: { minX: -32, maxX: -16, minZ: 9, maxZ: 22 } },
  { id: 'f_landing', name: 'First Floor Landing', level: 'first', section: 'first_core', zone: 'zone_first_floor', rect: { minX: -16, maxX: 16, minZ: 9, maxZ: 22 }, corridor: true },
  { id: 'f_staff_lounge', name: 'Staff Lounge', level: 'first', section: 'first_wing_b', zone: 'zone_first_floor', rect: { minX: 16, maxX: 32, minZ: 9, maxZ: 22 } },

  // ----- BASEMENT -----
  { id: 'b_corridor', name: 'Basement Corridor', level: 'basement', section: 'basement', zone: 'zone_basement', rect: { minX: -24, maxX: 24, minZ: -4, maxZ: 2 }, corridor: true },
  { id: 'b_generator', name: 'Generator Room', level: 'basement', section: 'basement', zone: 'zone_basement', rect: { minX: -24, maxX: -4, minZ: -16, maxZ: -4 } },
  { id: 'b_storage', name: 'Underground Storage', level: 'basement', section: 'basement', zone: 'zone_basement', rect: { minX: 4, maxX: 24, minZ: -16, maxZ: -4 } },
  { id: 'b_pump', name: 'Water Pump Room', level: 'basement', section: 'basement', zone: 'zone_basement', rect: { minX: -24, maxX: -4, minZ: 2, maxZ: 12 } },
  { id: 'b_tunnel_entry', name: 'Tunnel Entry', level: 'basement', section: 'basement', zone: 'zone_basement', rect: { minX: 4, maxX: 24, minZ: 2, maxZ: 12 } },
  { id: 'b_tunnel', name: 'Service Tunnel', level: 'basement', section: 'basement', zone: 'zone_basement', rect: { minX: 8, maxX: 14, minZ: 12, maxZ: 34 }, corridor: true },

  // ----- ROOF (wings only: the courtyard void stays open to the sky) -----
  { id: 'r_north', name: 'Rooftop North', level: 'roof', section: 'roof', zone: 'zone_rooftop', rect: { minX: -32, maxX: 32, minZ: -22, maxZ: -12 }, openSky: true },
  { id: 'r_west', name: 'Rooftop West', level: 'roof', section: 'roof', zone: 'zone_rooftop', rect: { minX: -32, maxX: -15, minZ: -12, maxZ: 6 }, openSky: true },
  { id: 'r_east', name: 'Rooftop East', level: 'roof', section: 'roof', zone: 'zone_rooftop', rect: { minX: 15, maxX: 32, minZ: -12, maxZ: 6 }, openSky: true },
  { id: 'r_south', name: 'Rooftop South', level: 'roof', section: 'roof', zone: 'zone_rooftop', rect: { minX: -32, maxX: 32, minZ: 6, maxZ: 22 }, openSky: true },
  { id: 'r_utility', name: 'Rooftop Utility Room', level: 'roof', section: 'roof', zone: 'zone_rooftop', rect: { minX: 20, maxX: 28, minZ: 16, maxZ: 22 }, height: 2.6 },

  // ----- OUTDOOR CAMPUS -----
  // V0.5.1 — the threshold outside the main gate. Without it the gate opened
  // onto empty space in compact/standard play areas and the escape zone at
  // z 22-24 had no floor, so "walk through the gate" was impossible.
  { id: 'gate_apron', name: 'Main Gate', level: 'ground', section: 'ground_core', zone: 'zone_courtyard', rect: { minX: -6, maxX: 6, minZ: 21, maxZ: 27 }, openSky: true },
  { id: 'o_playground', name: 'Playground', level: 'outdoor', section: 'outdoor_yard', zone: 'zone_outdoor', rect: { minX: -44, maxX: 44, minZ: -36, maxZ: -24 }, openSky: true },
  { id: 'o_east_yard', name: 'East Yard', level: 'outdoor', section: 'outdoor_yard', zone: 'zone_outdoor', rect: { minX: 32, maxX: 44, minZ: -24, maxZ: 24 }, openSky: true },
  { id: 'o_west_yard', name: 'West Yard', level: 'outdoor', section: 'outdoor_yard', zone: 'zone_outdoor', rect: { minX: -44, maxX: -32, minZ: -24, maxZ: 24 }, openSky: true },
  { id: 'o_approach', name: 'Entrance Approach', level: 'outdoor', section: 'outdoor_road', zone: 'zone_outdoor', rect: { minX: -20, maxX: 20, minZ: 22, maxZ: 40 }, openSky: true },
  { id: 'o_service_yard', name: 'Service Yard', level: 'outdoor', section: 'outdoor_road', zone: 'zone_outdoor', rect: { minX: -46, maxX: -22, minZ: 24, maxZ: 40 }, openSky: true },
  { id: 'o_bus_yard', name: 'Bus Yard', level: 'outdoor', section: 'outdoor_road', zone: 'zone_outdoor', rect: { minX: 18, maxX: 44, minZ: 24, maxZ: 40 }, openSky: true },
  { id: 'o_security', name: 'Security Cabin', level: 'outdoor', section: 'outdoor_road', zone: 'zone_outdoor', rect: { minX: -20, maxX: -12, minZ: 30, maxZ: 38 }, height: 2.7 },
  { id: 'o_maintenance_building', name: 'Maintenance Building', level: 'outdoor', section: 'outdoor_road', zone: 'zone_outdoor', rect: { minX: -44, maxX: -34, minZ: 26, maxZ: 36 }, height: 2.9 },
];

export const LEVEL_ROOM_BY_ID: Record<string, LevelRoomDef> = Object.fromEntries(
  LEVEL_ROOMS.map((r) => [r.id, r]),
);

// ---------------------------------------------------------------------------
// Staircases — real ramps, three vertical connections per floor minimum.
// ---------------------------------------------------------------------------

export const STAIRS: readonly StairDef[] = [
  {
    id: 'stair_main', name: 'Main Staircase', from: 'ground', to: 'first',
    rect: { minX: -12, maxX: -9.4, minZ: 12, maxZ: 18 },
    fromY: GROUND_Y, toY: FIRST_Y, axis: 'z', ascending: false, style: 'concrete', widthMeters: 2.6,
  },
  {
    id: 'stair_rear', name: 'Rear Staircase', from: 'ground', to: 'first',
    rect: { minX: 26, maxX: 28.6, minZ: 12, maxZ: 18 },
    fromY: GROUND_Y, toY: FIRST_Y, axis: 'z', ascending: false, style: 'metal', widthMeters: 2.6,
  },
  {
    id: 'stair_service', name: 'Maintenance Staircase', from: 'ground', to: 'first',
    rect: { minX: -30.6, maxX: -28, minZ: 12, maxZ: 18 },
    fromY: GROUND_Y, toY: FIRST_Y, axis: 'z', ascending: false, style: 'service', widthMeters: 2.6,
  },
  {
    id: 'stair_basement', name: 'Basement Staircase', from: 'basement', to: 'ground',
    rect: { minX: 10, maxX: 12.4, minZ: 12, maxZ: 18 },
    fromY: BASEMENT_Y, toY: GROUND_Y, axis: 'z', ascending: false, style: 'concrete', widthMeters: 2.4,
  },
  {
    id: 'stair_roof', name: 'Rooftop Staircase', from: 'first', to: 'roof',
    rect: { minX: -13, maxX: -10.4, minZ: 12, maxZ: 18 },
    fromY: FIRST_Y, toY: ROOF_Y, axis: 'z', ascending: false, style: 'service', widthMeters: 2.6,
  },
  {
    id: 'stair_loading', name: 'Loading Steps', from: 'ground', to: 'outdoor',
    rect: { minX: 20, maxX: 26, minZ: 22, maxZ: 26 },
    fromY: GROUND_Y, toY: GROUND_Y, axis: 'z', ascending: true, style: 'concrete', widthMeters: 6,
  },
];

export const STAIR_BY_ID: Record<string, StairDef> = Object.fromEntries(STAIRS.map((s) => [s.id, s]));

// ---------------------------------------------------------------------------
// Doors & walls for the new floors
// ---------------------------------------------------------------------------

export const LEVEL_DOORS: readonly LevelDoorDef[] = [
  // First floor — labs (north gallery side).
  { id: 'f_physics_door', x: -24, z: -15, level: 'first', axis: 'h', width: 1.2, sectionGate: 'first_wing_a' },
  { id: 'f_computer_door', x: -8, z: -15, level: 'first', axis: 'h', width: 1.2 },
  { id: 'f_chem_door', x: 8, z: -15, level: 'first', axis: 'h', width: 1.2 },
  { id: 'f_bio_door', x: 24, z: -15, level: 'first', axis: 'h', width: 1.2, sectionGate: 'first_wing_b' },
  // First floor — library / records / cctv / music.
  { id: 'f_library_door', x: -15, z: -7, level: 'first', axis: 'v', width: 1.2, sectionGate: 'first_wing_a' },
  { id: 'f_cctv_door', x: 15, z: -7, level: 'first', axis: 'v', width: 1.2 },
  { id: 'f_records_door', x: -15, z: 1, level: 'first', axis: 'v', width: 1.2, sectionGate: 'first_wing_a' },
  { id: 'f_music_door', x: 15, z: 1, level: 'first', axis: 'v', width: 1.2, sectionGate: 'first_wing_b' },
  // First floor — south wing.
  { id: 'f_art_door', x: -24, z: 9, level: 'first', axis: 'h', width: 1.2, sectionGate: 'first_wing_a' },
  { id: 'f_staff_lounge_door', x: 24, z: 9, level: 'first', axis: 'h', width: 1.2, sectionGate: 'first_wing_b' },
  { id: 'f_library_inner', x: -20, z: -3, level: 'first', axis: 'h', width: 1.4, kind: 'double' },
  { id: 'f_library_gallery', x: -24, z: -12, level: 'first', axis: 'h', width: 1.6 },
  { id: 'f_cctv_gallery', x: 24, z: -12, level: 'first', axis: 'h', width: 1.6 },
  { id: 'f_music_cctv', x: 24, z: -3, level: 'first', axis: 'h', width: 1.6 },
  { id: 'f_landing_arch', x: 0, z: 9, level: 'first', axis: 'h', width: 3.2, kind: 'double' },
  // Basement.
  { id: 'b_generator_door', x: -14, z: -4, level: 'basement', axis: 'h', width: 1.4, kind: 'metal' },
  { id: 'b_storage_door', x: 14, z: -4, level: 'basement', axis: 'h', width: 1.4, kind: 'metal' },
  { id: 'b_pump_door', x: -14, z: 2, level: 'basement', axis: 'h', width: 1.2, kind: 'metal' },
  { id: 'b_tunnel_door', x: 14, z: 2, level: 'basement', axis: 'h', width: 1.2, kind: 'metal' },
  { id: 'b_tunnel_gate', x: 11, z: 24, level: 'basement', axis: 'h', width: 1.6, kind: 'metal' },
  // Roof.
  { id: 'r_utility_door', x: 24, z: 16, level: 'roof', axis: 'h', width: 2.2, kind: 'metal' },
  // Outdoor.
  { id: 'o_security_door', x: -16, z: 30, level: 'outdoor', axis: 'h', width: 2.2 },
  { id: 'o_maintenance_door', x: -34, z: 30, level: 'outdoor', axis: 'v', width: 2.2, kind: 'metal' },
    // V0.5.2 — the rear gate is no longer an escape route. It stays a wide
  // powered vehicle gate that is permanently barred (see shared/progression.ts).
  { id: 'o_rear_gate', x: 40, z: 24, level: 'outdoor', axis: 'v', width: 4, kind: 'sliding', needsPower: true, gate: true },
  { id: 'o_bus_door', x: 30, z: 30, level: 'outdoor', axis: 'v', width: 1, kind: 'double' },
];

/** Wall thickness for the generated floors (same as the ground floor). */
export const LEVEL_WALL_THICKNESS = 0.3;

/**
 * Walls for the new levels are derived from the room rectangles plus the
 * courtyard void and the balcony railings, so they can never drift out of
 * sync with the walkable data. Pure function → same result on client, server
 * and tests.
 */
export function buildLevelWalls(): LevelWallDef[] {
  const t = LEVEL_WALL_THICKNESS;
  const raw: LevelWallDef[] = [];

  /** Horizontal (x-running) wall segment of thickness t centred on z. */
  const h = (level: LevelId, x1: number, x2: number, z: number): void => {
    raw.push({ level, minX: Math.min(x1, x2) - t / 2, maxX: Math.max(x1, x2) + t / 2, minZ: z - t / 2, maxZ: z + t / 2 });
  };
  /** Vertical (z-running) wall segment of thickness t centred on x. */
  const v = (level: LevelId, z1: number, z2: number, x: number): void => {
    raw.push({ level, minX: x - t / 2, maxX: x + t / 2, minZ: Math.min(z1, z2) - t / 2, maxZ: Math.max(z1, z2) + t / 2 });
  };

  const roomIdsOn = (level: LevelId): string[] => LEVEL_ROOMS.filter((r) => r.level === level).map((r) => r.id);
  const boundsOf = (level: LevelId) => {
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (const r of LEVEL_ROOMS) {
      if (r.level !== level) continue;
      minX = Math.min(minX, r.rect.minX); maxX = Math.max(maxX, r.rect.maxX);
      minZ = Math.min(minZ, r.rect.minZ); maxZ = Math.max(maxZ, r.rect.maxZ);
    }
    return { minX, maxX, minZ, maxZ };
  };

  const shell = (level: LevelId): void => {
    const b = boundsOf(level);
    h(level, b.minX - t, b.maxX + t, b.minZ);
    h(level, b.minX - t, b.maxX + t, b.maxZ);
    v(level, b.minZ, b.maxZ, b.minX);
    v(level, b.minZ, b.maxZ, b.maxX);
  };

  // ---------------- FIRST FLOOR ----------------
  shell('first');
  // Courtyard void (x -13..13, z -12..6) is open to the balcony railings.
  h('first', -13, 13, -12);
  h('first', -13, 13, 6);
  v('first', -12, 6, -13);
  v('first', -12, 6, 13);
  // North wing partitions (physics | computer | chemistry | biology).
  v('first', -22, -15, -16);
  v('first', -22, -15, 0);
  v('first', -22, -15, 16);
  // West wing: library and records, with the balcony as their corridor.
  h('first', -32, -15, -12);
  v('first', -12, 6, -15);
  h('first', -32, -15, -3);
  // East wing: CCTV room and music room, with the east balcony.
  h('first', 15, 32, -12);
  v('first', -12, 6, 15);
  h('first', 15, 32, -3);
  // South wing: art room | landing | staff lounge.
  h('first', -32, -16, 9);
  h('first', -16, 16, 9);
  h('first', 16, 32, 9);
  v('first', 9, 22, -16);
  v('first', 9, 22, 16);

  // ---------------- BASEMENT ----------------
  shell('basement');
  h('basement', -24, -4, -4);   // generator | corridor
  h('basement', 4, 24, -4);     // storage | corridor
  h('basement', -24, -4, 2);    // pump | corridor
  h('basement', 4, 24, 2);      // tunnel entry | corridor
  // Tunnel walls (the mouth at z = 12 is an opening, see openingsFor()).
  v('basement', 12, 34, 8);
  v('basement', 12, 34, 14);
  h('basement', 8, 14, 34);

  // ---------------- ROOF ----------------
  shell('roof');
  // Parapet edges around the open courtyard void.
  h('roof', -15, 15, -12);
  v('roof', -12, 6, -15);
  v('roof', -12, 6, 15);
  h('roof', -15, 15, 6);
  // Utility room.
  v('roof', 16, 22, 20);
  v('roof', 16, 22, 28);
  h('roof', 20, 28, 16);

  // ---------------- OUTDOOR ----------------
  // Boundary wall (3 m) with gate gaps; campus bounds are wider than the building.
  h('outdoor', -50, -20, 40);
  h('outdoor', 20, 50, 40);
  h('outdoor', -50, 50, -40);
  v('outdoor', -40, 40, -50);
  v('outdoor', -40, 24, 44);
  v('outdoor', 28, 40, 44);
  // Security cabin and maintenance building shells.
  for (const id of ['o_security', 'o_maintenance_building']) {
    const room = LEVEL_ROOM_BY_ID[id];
    if (!room) continue;
    const r = room.rect;
    h('outdoor', r.minX, r.maxX, r.minZ);
    h('outdoor', r.minX, r.maxX, r.maxZ);
    v('outdoor', r.minZ, r.maxZ, r.minX);
    v('outdoor', r.minZ, r.maxZ, r.maxX);
  }
  void roomIdsOn;

  // -------- cut every opening (doors, stair mouths, gates, archways) --------
  const perLevel = new Map<LevelId, OpeningDef[]>();
  for (const lvl of ['basement', 'ground', 'first', 'roof', 'outdoor'] as LevelId[]) {
    perLevel.set(lvl, openingsFor(lvl));
  }

  const subtract = (wall: LevelWallDef, opening: OpeningDef): LevelWallDef[] => {
    const horizontalWall = wall.maxX - wall.minX >= wall.maxZ - wall.minZ;
    const fits = (lo: number, hi: number, at: number, w: number): boolean => at + w / 2 > lo && at - w / 2 < hi;
    if (horizontalWall && opening.axis === 'h') {
      const wz = (wall.minZ + wall.maxZ) / 2;
      if (Math.abs(opening.cross - wz) > 0.6) return [wall];
      if (!fits(wall.minX, wall.maxX, opening.at, opening.width)) return [wall];
      const cutLo = opening.at - opening.width / 2;
      const cutHi = opening.at + opening.width / 2;
      const parts: LevelWallDef[] = [];
      if (cutLo > wall.minX + 0.01) parts.push({ ...wall, maxX: Math.min(wall.maxX, cutLo) });
      if (cutHi < wall.maxX - 0.01) parts.push({ ...wall, minX: Math.max(wall.minX, cutHi) });
      return parts;
    }
    if (!horizontalWall && opening.axis === 'v') {
      const wx = (wall.minX + wall.maxX) / 2;
      if (Math.abs(opening.cross - wx) > 0.6) return [wall];
      if (!fits(wall.minZ, wall.maxZ, opening.at, opening.width)) return [wall];
      const cutLo = opening.at - opening.width / 2;
      const cutHi = opening.at + opening.width / 2;
      const parts: LevelWallDef[] = [];
      if (cutLo > wall.minZ + 0.01) parts.push({ ...wall, maxZ: Math.min(wall.maxZ, cutLo) });
      if (cutHi < wall.maxZ - 0.01) parts.push({ ...wall, minZ: Math.max(wall.minZ, cutHi) });
      return parts;
    }
    return [wall];
  };

  let walls = raw;
  for (const lvl of ['basement', 'ground', 'first', 'roof', 'outdoor'] as LevelId[]) {
    const openings = perLevel.get(lvl) ?? [];
    const next: LevelWallDef[] = [];
    for (let wall of walls) {
      if (wall.level !== lvl) {
        next.push(wall);
        continue;
      }
      let parts: LevelWallDef[] = [wall];
      for (const op of openings) {
        const outParts: LevelWallDef[] = [];
        for (const part of parts) outParts.push(...subtract(part, op));
        parts = outParts;
      }
      next.push(...parts);
    }
    walls = next;
  }
  return walls;
}

export const LEVEL_WALLS: readonly LevelWallDef[] = buildLevelWalls();

// ---------------------------------------------------------------------------
// Play-area sizing (dynamic map zones)
// ---------------------------------------------------------------------------

export type MapSizeMode = 'auto' | 'compact' | 'standard' | 'full';

export interface PlayAreaPreset {
  id: MapSizeMode;
  name: string;
  levels: LevelId[];
  sections: SectionId[];
  /** Rooms the client should treat as sealed off (shutters/barriers). */
  description: string;
}

export const PLAY_AREA_PRESETS: Record<MapSizeMode, PlayAreaPreset> = {
  compact: {
    id: 'compact', name: 'Compact',
    levels: ['ground'],
    sections: ['ground_core', 'ground_wing_a', 'ground_wing_b'],
    description: 'Ground floor core only — entrance, courtyard, north wing. Best for 2 players.',
  },
  standard: {
    id: 'standard', name: 'Standard',
    levels: ['ground', 'first', 'basement', 'outdoor'],
    sections: ['ground_core', 'ground_wing_a', 'ground_wing_b', 'ground_outer', 'first_core', 'first_wing_a', 'first_wing_b', 'basement', 'outdoor_yard'],
    description: 'Whole ground floor, first floor wings, basement and the yards.',
  },
  full: {
    id: 'full', name: 'Full Campus',
    levels: ['ground', 'first', 'basement', 'roof', 'outdoor'],
    sections: [
      'ground_core', 'ground_wing_a', 'ground_wing_b', 'ground_outer',
      'first_core', 'first_wing_a', 'first_wing_b', 'basement', 'roof', 'outdoor_yard', 'outdoor_road',
    ],
    description: 'Everything: rooftop, tunnel and the road out. Best for 5–6 players.',
  },
  auto: {
    id: 'auto', name: 'Automatic',
    levels: ['ground'],
    sections: ['ground_core'],
    description: 'Chosen by the server from the connected player count.',
  },
};

/** Automatic sizing: 2 players → compact, 3–4 → standard, 5–6 → full. */
export function autoMapSize(playerCount: number): Exclude<MapSizeMode, 'auto'> {
  if (playerCount <= 2) return 'compact';
  if (playerCount <= 4) return 'standard';
  return 'full';
}

export interface ActivePlayArea {
  mode: Exclude<MapSizeMode, 'auto'>;
  levels: LevelId[];
  sections: SectionId[];
  rooms: LevelRoomDef[];
  /** Ground-floor rooms come from shared/map.ts and are gated by room id. */
  groundRoomIds: string[];
}

/**
 * Resolve the playable area for a match. `groundRoomIds` lets the caller pass
 * the V0.1 ground-floor room ids so compact mode can keep only the core.
 */
export function resolvePlayArea(
  mode: MapSizeMode,
  playerCount: number,
  groundRoomIds: readonly string[] = [],
): ActivePlayArea {
  const resolved = mode === 'auto' ? autoMapSize(playerCount) : mode;
  const preset = PLAY_AREA_PRESETS[resolved];
  const sections = new Set(preset.sections);
  const rooms = LEVEL_ROOMS.filter((r) => sections.has(r.section));
  // Compact games keep the ground-floor core rooms only.
  const compactGround = ['entrance_hall', 'reception', 'courtyard', 'north_corridor', 'south_corridor',
    'classroom2', 'classroom3', 'principal', 'electrical', 'staffroom'];
  const gatedGround: string[] = resolved === 'compact'
    ? groundRoomIds.filter((id) => compactGround.includes(id))
    : [...groundRoomIds];
  return {
    mode: resolved,
    levels: [...preset.levels],
    sections: [...preset.sections],
    rooms,
    groundRoomIds: gatedGround,
  };
}

export function isLevelActive(area: ActivePlayArea, level: LevelId): boolean {
  return area.levels.includes(level);
}

export function isRoomActive(area: ActivePlayArea, roomId: string): boolean {
  const room = LEVEL_ROOM_BY_ID[roomId];
  if (room) return isLevelActive(area, room.level) && area.sections.includes(room.section);
  if (area.groundRoomIds.length === 0) return isLevelActive(area, 'ground');
  return area.groundRoomIds.includes(roomId);
}

// ---------------------------------------------------------------------------
// Elevation model
// ---------------------------------------------------------------------------

/** Progress (0..1) along a stair ramp for a world position, or -1 if outside. */
export function stairProgress(stair: StairDef, x: number, z: number): number {
  const r = stair.rect;
  if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) return -1;
  const axis = stair.axis ?? 'z';
  const lo = axis === 'x' ? r.minX : r.minZ;
  const hi = axis === 'x' ? r.maxX : r.maxZ;
  const v = axis === 'x' ? x : z;
  const t = (v - lo) / Math.max(0.001, hi - lo);
  return stair.ascending === false ? 1 - t : t;
}

export function stairHeightAt(stair: StairDef, x: number, z: number): number | null {
  const t = stairProgress(stair, x, z);
  if (t < 0) return null;
  return stair.fromY + (stair.toY - stair.fromY) * t;
}

/**
 * A staircase punches a hole through the floor above it. These rectangles are
 * therefore NOT walkable on the upper level — that is what makes a stairwell
 * railing solid instead of letting players walk over the void.
 */
export function stairwellOpenings(level: LevelId): Rect[] {
  const out: Rect[] = [];
  for (const stair of STAIRS) {
    if (stair.to !== level) continue;
    // A slightly inset hole so the last step always meets solid floor.
    out.push({
      minX: stair.rect.minX + 0.15,
      maxX: stair.rect.maxX - 0.15,
      minZ: stair.rect.minZ + 0.15,
      maxZ: stair.rect.maxZ - 0.15,
    });
  }
  return out;
}

/** Walkable test for the data-defined levels (ground uses shared/map.ts). */
export function isWalkableLevel(level: LevelId, x: number, z: number): boolean {
  for (const room of LEVEL_ROOMS) {
    if (room.level !== level) continue;
    const r = room.rect;
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return true;
  }
  return false;
}

export interface OpeningDef {
  /** 'h' openings cut a horizontal (x-running) wall, 'v' cut a vertical one. */
  axis: 'h' | 'v';
  /** Coordinate along the wall run. */
  at: number;
  /** Perpendicular coordinate of the wall. */
  cross: number;
  width: number;
  reason: string;
}

/** Every hole that must exist in a level's generated walls. */
export function openingsFor(level: LevelId): OpeningDef[] {
  const out: OpeningDef[] = [];
  for (const d of LEVEL_DOORS) {
    if (d.level !== level) continue;
    // `at` always runs ALONG the wall, `cross` is the perpendicular offset.
    out.push(
      d.axis === 'h'
        ? { axis: 'h', at: d.x, cross: d.z, width: d.width, reason: `door:${d.id}` }
        : { axis: 'v', at: d.z, cross: d.x, width: d.width, reason: `door:${d.id}` },
    );
  }
  // Stair mouths: a stair leaves its own level through the perimeter wall.
  for (const stair of STAIRS) {
    const horizontal = (stair.axis ?? 'x') === 'x';
    const r = stair.rect;
    if (stair.from === level) {
      out.push({
        axis: horizontal ? 'v' : 'h',
        at: horizontal ? r.minX : r.minZ,
        cross: horizontal ? (r.minZ + r.maxZ) / 2 : (r.minX + r.maxX) / 2,
        width: horizontal ? r.maxZ - r.minZ : r.maxX - r.minX,
        reason: `stair:${stair.id}`,
      });
    }
    if (stair.to === level) {
      out.push({
        axis: horizontal ? 'v' : 'h',
        at: horizontal ? r.maxX : r.maxZ,
        cross: horizontal ? (r.minZ + r.maxZ) / 2 : (r.minX + r.maxX) / 2,
        width: horizontal ? r.maxZ - r.minZ : r.maxX - r.minX,
        reason: `stair:${stair.id}`,
      });
    }
  }
  // Service tunnel mouth, loading arch and the courtyard arcades.
  if (level === 'basement') out.push({ axis: 'h', at: 11, cross: 12, width: 5, reason: 'tunnel-mouth' });
  if (level === 'ground') {
    out.push({ axis: 'h', at: 0, cross: 22, width: 5, reason: 'main-gate' });
    out.push({ axis: 'h', at: 0, cross: 9, width: 8, reason: 'entrance-arch' });
    for (const x of [-10, 0, 10]) out.push({ axis: 'h', at: x, cross: 6, width: 2.4, reason: 'courtyard-arcade' });
  }
  if (level === 'outdoor') {
    out.push({ axis: 'h', at: 0, cross: 40, width: 10, reason: 'main-gate-outside' });
    out.push({ axis: 'v', at: 26, cross: 44, width: 6, reason: 'rear-gate-outside' });
  }
  if (level === 'roof') out.push({ axis: 'h', at: 24, cross: 16, width: 2.2, reason: 'roof-utility-door' });
  return out;
}

export interface SurfaceHit {
  y: number;
  level: LevelId;
  stairId?: string;
}

/**
 * The walkable surface nearest the player's current height.
 *
 * Returns null when there is no floor within STEP_LIMIT — that is the rule
 * that makes balcony railings, the open stairwell and missing floors solid
 * without invisible walls appearing in the middle of a corridor.
 */
export function surfaceAt(
  x: number,
  z: number,
  currentY: number,
  opts: { levels?: readonly LevelId[]; areas?: readonly { level: LevelId; rect: Rect }[]; stepLimit?: number } = {},
): SurfaceHit | null {
  const step = opts.stepLimit ?? STEP_LIMIT;
  const activeLevels = opts.levels;
  let best: SurfaceHit | null = null;
  let bestD = Infinity;
  const consider = (y: number, level: LevelId, stairId?: string): void => {
    const d = Math.abs(y - currentY);
    if (d > step) return;
    if (d < bestD) {
      bestD = d;
      best = { y, level, stairId };
    }
  };

  // Stairs win over plain floors: their height varies smoothly, and a ramp
  // must never lose to the flat slab it happens to hover above.
  let stairHit: SurfaceHit | null = null;
  let stairD = Infinity;
  for (const stair of STAIRS) {
    if (activeLevels && (!activeLevels.includes(stair.from) || !activeLevels.includes(stair.to))) continue;
    const h = stairHeightAt(stair, x, z);
    if (h === null) continue;
    const d = Math.abs(currentY - h);
    if (d > step) continue;
    if (d < stairD) {
      stairD = d;
      stairHit = {
        y: h,
        level: Math.abs(h - stair.toY) < Math.abs(h - stair.fromY) ? stair.to : stair.from,
        stairId: stair.id,
      };
    }
  }
  if (stairHit) return stairHit;

  // Plain floors (explicit area list, otherwise every level footprint).
  if (opts.areas) {
    for (const a of opts.areas) {
      if (activeLevels && !activeLevels.includes(a.level)) continue;
      if (x < a.rect.minX || x > a.rect.maxX || z < a.rect.minZ || z > a.rect.maxZ) continue;
      consider(LEVEL_BY_ID[a.level].y, a.level);
    }
  } else {
    for (const room of LEVEL_ROOMS) {
      if (activeLevels && !activeLevels.includes(room.level)) continue;
      const r = room.rect;
      if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
      // The stairwell hole means the floor is simply missing there.
      const inHole = stairwellOpenings(room.level).some(
        (h) => x > h.minX && x < h.maxX && z > h.minZ && z < h.maxZ,
      );
      if (inHole) continue;
      consider(LEVEL_BY_ID[room.level].y, room.level);
    }
  }
  return best;
}

/** Level id for a height (used for camera/audio/AI bookkeeping). */
export function levelAtHeight(y: number): LevelId {
  let best: LevelId = 'ground';
  let bestD = Infinity;
  for (const l of LEVELS) {
    const d = Math.abs(l.y - y);
    if (d < bestD) {
      bestD = d;
      best = l.id;
    }
  }
  return best;
}

export function roomAtLevel(x: number, z: number, level: LevelId): LevelRoomDef | null {
  for (const room of LEVEL_ROOMS) {
    if (room.level !== level) continue;
    const r = room.rect;
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return room;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hiding spots, searchables, CCTV, passages, escape routes
// ---------------------------------------------------------------------------

export const LEVEL_HIDING_SPOTS: readonly HidingSpotDef[] = [
  // First floor.
  { id: 'h_f_lib_shelf', x: -30, z: -6, yaw: Math.PI / 2, level: 'first', room: 'f_library', kind: 'shelf', capacity: 1 },
  { id: 'h_f_lib_desk', x: -20, z: -9, yaw: 0, level: 'first', room: 'f_library', kind: 'desk', capacity: 1 },
  { id: 'h_f_computer', x: -12, z: -20, yaw: 0, level: 'first', room: 'f_computer_lab', kind: 'desk', capacity: 1 },
  { id: 'h_f_cctv_cab', x: 30, z: -9, yaw: -Math.PI / 2, level: 'first', room: 'f_cctv', kind: 'cabinet', capacity: 1 },
  { id: 'h_f_music_curtain', x: 28, z: 4, yaw: -Math.PI / 2, level: 'first', room: 'f_music', kind: 'curtain', capacity: 2 },
  { id: 'h_f_art_shelf', x: -30, z: 20, yaw: Math.PI / 2, level: 'first', room: 'f_art', kind: 'shelf', capacity: 1 },
  { id: 'h_f_landing_cab', x: -14, z: 20, yaw: Math.PI / 2, level: 'first', room: 'f_landing', kind: 'cabinet', capacity: 1 },
  { id: 'h_f_records_shelf', x: -30, z: 4, yaw: Math.PI / 2, level: 'first', room: 'f_records', kind: 'shelf', capacity: 1 },
  // Basement.
  { id: 'h_b_gen_cab', x: -22, z: -14, yaw: Math.PI / 2, level: 'basement', room: 'b_generator', kind: 'cabinet', capacity: 1 },
  { id: 'h_b_store_box', x: 22, z: -14, yaw: -Math.PI / 2, level: 'basement', room: 'b_storage', kind: 'cabinet', capacity: 1 },
  { id: 'h_b_understair', x: 20, z: 10, yaw: Math.PI, level: 'basement', room: 'b_tunnel_entry', kind: 'understair', capacity: 1 },
  { id: 'h_b_pump_shelter', x: -22, z: 10, yaw: Math.PI / 2, level: 'basement', room: 'b_pump', kind: 'shelter', capacity: 2 },
  // Roof.
  { id: 'h_r_tank', x: 20, z: -18, yaw: 0, level: 'roof', room: 'r_north', kind: 'tank', capacity: 2 },
  { id: 'h_r_utility', x: 22, z: 20, yaw: Math.PI, level: 'roof', room: 'r_utility', kind: 'shelter', capacity: 2 },
  // Outdoor.
  { id: 'h_o_bus', x: 30, z: 32, yaw: -Math.PI / 2, level: 'outdoor', room: 'o_bus_yard', kind: 'bus', capacity: 2 },
  // V0.5.3 — the bus-shelter bench: the tenth hiding type, crouched under the seat.
  { id: 'h_o_bench', x: 27, z: 36, yaw: Math.PI, level: 'outdoor', room: 'o_bus_yard', kind: 'bench', capacity: 1 },
  { id: 'h_o_security', x: -18, z: 36, yaw: Math.PI, level: 'outdoor', room: 'o_security', kind: 'desk', capacity: 1 },
];

export const LEVEL_SEARCHABLES: readonly SearchableDef[] = [
  // Reception / office style containers on the first floor.
  { id: 's_f_records_1', x: -30, z: 0, level: 'first', room: 'f_records', kind: 'cabinet', seconds: 2.2, loot: 'key' },
  { id: 's_f_records_2', x: -22, z: 2, level: 'first', room: 'f_records', kind: 'shelf', seconds: 1.8, loot: 'code' },
  { id: 's_f_library_counter', x: -18, z: -10, level: 'first', room: 'f_library', kind: 'desk', seconds: 1.6, loot: 'common' },
  { id: 's_f_library_shelf', x: -28, z: -10, level: 'first', room: 'f_library', kind: 'shelf', seconds: 2.0, loot: 'code' },
  { id: 's_f_computer_drawer', x: -4, z: -20, level: 'first', room: 'f_computer_lab', kind: 'drawer', seconds: 1.4, loot: 'tool' },
  { id: 's_f_chem_cabinet', x: 12, z: -20, level: 'first', room: 'f_chem_lab', kind: 'cabinet', seconds: 2.4, loot: 'tool' },
  { id: 's_f_bio_cabinet', x: 28, z: -20, level: 'first', room: 'f_bio_lab', kind: 'cabinet', seconds: 2.0, loot: 'battery' },
  { id: 's_f_physics_locker', x: -28, z: -20, level: 'first', room: 'f_physics_hall', kind: 'locker', seconds: 2.2, loot: 'tool' },
  { id: 's_f_staff_locker', x: 28, z: 20, level: 'first', room: 'f_staff_lounge', kind: 'locker', seconds: 1.8, loot: 'medkit' },
  { id: 's_f_music_case', x: 20, z: 2, level: 'first', room: 'f_music', kind: 'box', seconds: 1.5, loot: 'common' },
  { id: 's_f_art_shelf', x: -28, z: 12, level: 'first', room: 'f_art', kind: 'shelf', seconds: 1.6, loot: 'common' },
  { id: 's_f_cctv_drawer', x: 18, z: -10, level: 'first', room: 'f_cctv', kind: 'drawer', seconds: 1.5, loot: 'code' },
  // Basement.
  { id: 's_b_gen_toolbox', x: -20, z: -12, level: 'basement', room: 'b_generator', kind: 'box', seconds: 2.0, loot: 'tool' },
  { id: 's_b_store_crate', x: 20, z: -12, level: 'basement', room: 'b_storage', kind: 'box', seconds: 1.8, loot: 'tool' },
  { id: 's_b_pump_cabinet', x: -20, z: 8, level: 'basement', room: 'b_pump', kind: 'cabinet', seconds: 2.0, loot: 'battery' },
  // Roof.
  { id: 's_r_utility_box', x: 22, z: 18, level: 'roof', room: 'r_utility', kind: 'box', seconds: 1.6, loot: 'tool' },
  // Outdoor.
  { id: 's_o_security_desk', x: -16, z: 34, level: 'outdoor', room: 'o_security', kind: 'desk', seconds: 1.4, loot: 'key' },
  { id: 's_o_maint_locker', x: -42, z: 32, level: 'outdoor', room: 'o_maintenance_building', kind: 'locker', seconds: 2.0, loot: 'tool' },
  { id: 's_o_bus_compartment', x: 32, z: 30, level: 'outdoor', room: 'o_bus_yard', kind: 'compartment', seconds: 1.8, loot: 'key' },
];

export const CCTV_CAMERAS: readonly CctvCameraDef[] = [
  { id: 'cam_main_gate', name: 'Main Entrance', x: 0, z: 26, y: 2.6, level: 'outdoor', yaw: Math.PI, zone: 'zone_reception' },
  { id: 'cam_reception', name: 'Reception', x: -24, z: 12, y: 2.8, level: 'ground', yaw: 0, zone: 'zone_reception' },
  { id: 'cam_ground_corridor', name: 'Ground Corridor', x: 0, z: -13.5, y: 2.8, level: 'ground', yaw: Math.PI / 2, zone: 'zone_main_corridor' },
  { id: 'cam_courtyard', name: 'Courtyard', x: 0, z: -3, y: 3.0, level: 'ground', yaw: Math.PI, zone: 'zone_courtyard' },
  { id: 'cam_first_corridor', name: 'First Floor Gallery', x: 0, z: 7.5, y: FIRST_Y + 2.8, level: 'first', yaw: Math.PI / 2, zone: 'zone_first_floor' },
  { id: 'cam_library', name: 'Library Entrance', x: -15, z: -7, y: FIRST_Y + 2.8, level: 'first', yaw: -Math.PI / 2, zone: 'zone_classrooms' },
  { id: 'cam_generator', name: 'Generator Entrance', x: -14, z: -4, y: BASEMENT_Y + 2.4, level: 'basement', yaw: 0, zone: 'zone_basement' },
  { id: 'cam_playground', name: 'Playground', x: 0, z: -30, y: 3.2, level: 'outdoor', yaw: Math.PI, zone: 'zone_outdoor' },
  { id: 'cam_rear_gate', name: 'Rear Gate', x: 40, z: 26, y: 2.8, level: 'outdoor', yaw: -Math.PI / 2, zone: 'zone_outdoor' },
  { id: 'cam_basement_corridor', name: 'Basement Corridor', x: 0, z: -1, y: BASEMENT_Y + 2.4, level: 'basement', yaw: 0, zone: 'zone_basement' },
  { id: 'cam_staircase', name: 'Main Staircase', x: -10.7, z: 15, y: 2.6, level: 'ground', yaw: Math.PI, zone: 'zone_main_corridor' },
  { id: 'cam_bus_area', name: 'School Bus Area', x: 30, z: 34, y: 3.0, level: 'outdoor', yaw: Math.PI, zone: 'zone_outdoor' },
];

export const CCTV_RESOLUTION = { width: 256, height: 144, fps: 6 } as const;

export const SECRET_PASSAGES: readonly SecretPassageDef[] = [
  {
    id: 'secret_principal_basement', name: "Principal's Bookshelf",
    entrance: { x: -30, z: -8, level: 'ground', room: 'principal' },
    exit: { x: -20, z: -12, level: 'basement', room: 'b_generator' },
    clue: 'One bookshelf in the office stands a hand-width away from the wall.', weight: 3,
  },
  {
    id: 'secret_library_records', name: 'Library Sliding Shelf',
    entrance: { x: -30, z: -4, level: 'first', room: 'f_library' },
    exit: { x: -28, z: 2, level: 'first', room: 'f_records' },
    clue: 'Sawdust on the library floor traces a shelf that has been moved.', weight: 3,
  },
  {
    id: 'secret_storage_courtyard', name: 'Storage Hatch',
    entrance: { x: -28, z: 4, level: 'ground', room: 'storage' },
    exit: { x: -12, z: 2, level: 'ground', room: 'courtyard' },
    clue: 'A rusted hatch ring is bolted into the storage floor.', weight: 2,
  },
  {
    id: 'secret_staff_maintenance', name: 'Staff Room Service Door',
    entrance: { x: 28, z: 12, level: 'ground', room: 'staffroom' },
    exit: { x: 28, z: 16, level: 'first', room: 'f_staff_lounge' },
    clue: 'A painted-over door in the staff room still has its handle.', weight: 2,
  },
  {
    id: 'secret_computer_service', name: 'Computer Lab Service Corridor',
    entrance: { x: -4, z: -17, level: 'first', room: 'f_computer_lab' },
    exit: { x: -2, z: 1, level: 'basement', room: 'b_corridor' },
    clue: 'Cable trays vanish into a hatch behind the demo computer.', weight: 2,
  },
  {
    id: 'secret_basement_maintenance', name: 'Basement to Maintenance Shed',
    entrance: { x: 11, z: 32, level: 'basement', room: 'b_tunnel' },
    exit: { x: -36, z: 30, level: 'outdoor', room: 'o_maintenance_building' },
    clue: 'The tunnel ends at a breeze you can feel from outside.', weight: 3,
  },
  {
    id: 'secret_classroom_cupboard', name: 'Classroom Cupboard Passage',
    entrance: { x: 26, z: -18, level: 'ground', room: 'classroom4' },
    exit: { x: 24, z: -13, level: 'ground', room: 'north_corridor' },
    clue: 'The back of a classroom cupboard is newer wood than the rest.', weight: 2,
  },
  {
    id: 'secret_roof_service', name: 'Rooftop Service Stair',
    entrance: { x: 24, z: 18, level: 'roof', room: 'r_utility' },
    exit: { x: 26, z: 20, level: 'first', room: 'f_staff_lounge' },
    clue: 'A maintenance ladder is bolted beside the rooftop utility room.', weight: 1,
  },
];

/** How many secret passages a match unlocks (2–4 as specified). */
export function secretPassageCount(playerCount: number): number {
  if (playerCount <= 2) return 2;
  if (playerCount <= 4) return 3;
  return 4;
}

export const ESCAPE_ROUTES: readonly EscapeRouteDef[] = [
  // The main gate is a ground-floor route (the campus beyond it is scenery).
  { id: 'main_gate', name: 'Main Gate', level: 'ground', requires: ['gate_key', 'power'], minPlayers: 0, section: 'ground_core' },
  { id: 'rear_gate', name: 'Rear Security Gate', level: 'outdoor', requires: ['access_card', 'keypad_code', 'power'], minPlayers: 3, section: 'outdoor_road' },
  { id: 'school_bus', name: 'School Bus', level: 'outdoor', requires: ['bus_key', 'bus_battery'], minPlayers: 3, section: 'outdoor_road' },
  { id: 'tunnel', name: 'Service Tunnel', level: 'basement', requires: ['maintenance_power', 'tunnel_gate'], minPlayers: 5, section: 'basement' },
];

/** Which escape routes exist for a given play area + player count. */
export function availableEscapeRoutes(playerCount: number, area: ActivePlayArea): EscapeRouteDef[] {
  return ESCAPE_ROUTES.filter(
    (r) => playerCount >= r.minPlayers && area.sections.includes(r.section),
  );
}

// ---------------------------------------------------------------------------
// Aggregated statistics (reported by the delivery notes and used by tests)
// ---------------------------------------------------------------------------

export const LEVEL_STATS = {
  rooms: LEVEL_ROOMS.length,
  stairs: STAIRS.length,
  doors: LEVEL_DOORS.length,
  walls: LEVEL_WALLS.length,
  hidingSpots: LEVEL_HIDING_SPOTS.length,
  searchables: LEVEL_SEARCHABLES.length,
  cameras: CCTV_CAMERAS.length,
  secretPassages: SECRET_PASSAGES.length,
  escapeRoutes: ESCAPE_ROUTES.length,
  levels: LEVELS.length,
} as const;
