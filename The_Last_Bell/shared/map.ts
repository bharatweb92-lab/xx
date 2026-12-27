/**
 * SARASWATI RESIDENTIAL SCHOOL — V0.1 ground-floor map definition.
 *
 * Coordinate system: metres. x grows east, z grows south, y grows up.
 * Map bounds: x ∈ [-46, 48], z ∈ [-22, 22]. Wall height 3.5 m.
 *
 * This module is pure data + grid pathfinding so the authoritative server,
 * the client renderer and the automated tests all share one world.
 */
import { AABB, makeAABB, pointInAABB } from './physics.js';
import { setFallbackGroundWalls, setGroundBlockers } from './navStore.js';

export const MAP_BOUNDS = { minX: -46, maxX: 48, minZ: -22, maxZ: 22 };
export const WALL_HEIGHT = 3.5;
export const WALL_THICKNESS = 0.3;

export interface DoorDef {
  id: string;
  x: number;
  z: number;
  /** 'h' = door leaf spans along x (in a horizontal wall), 'v' = along z. */
  axis: 'h' | 'v';
  width: number;
  /** The main gate is special: it needs the gate key + power to open. */
  isGate?: boolean;
}

export interface RoomDef {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SpawnPoint {
  id: string;
  x: number;
  z: number;
  room: string;
}

export interface HidingSpot {
  id: string;
  x: number;
  z: number;
  /** Facing direction (radians, 0 = -z/north). */
  yaw: number;
  room: string;
}

export interface FurnitureDef {
  kind: string;
  x: number;
  z: number;
  w: number;
  d: number;
  /** Rotation in radians around Y (0 = axis aligned). */
  rot?: number;
  room: string;
  /** Whether it blocks movement. */
  solid: boolean;
}

// ---------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------

const WALLS: AABB[] = [];
function wallH(x1: number, x2: number, z: number): void {
  WALLS.push(makeAABB((x1 + x2) / 2, z, x2 - x1, WALL_THICKNESS));
}
function wallV(z1: number, z2: number, x: number): void {
  WALLS.push(makeAABB(x, (z1 + z2) / 2, WALL_THICKNESS, z2 - z1));
}

// Perimeter (main gate gap at x ∈ [-2.5, 2.5] on the south wall).
wallH(-32.4, 32.4, -22); // north
wallH(-32.4, -2.5, 22); // south-west of gate
wallH(2.5, 32.4, 22); // south-east of gate
// Two open links from the old corridors to the service wing.
wallV(-22.4,-14.8,-32);wallV(-12.2,6.2,-32);wallV(8.8,22.4,-32);
wallH(-46.2,-32,-22);wallH(-46.2,-32,22);wallV(-22.2,22.2,-46);
for(const z of [-15,-12,-3,6,9]){
  wallH(-46,-44.5,z);wallH(-41.5,-36.5,z);wallH(-33.5,-32,z);
}
wallV(-22.4,-14.8,32);wallV(-12.2,6.2,32);wallV(8.8,22.4,32);
wallH(32,48.2,-22);wallH(32,48.2,22);wallV(-22.2,22.2,48);
for(const z of [-15,-12,-3,6,9]){
 wallH(32,33.5,z);wallH(36.5,43.5,z);wallH(46.5,48,z);
}

// Wall A (z=-15): classrooms | north corridor. Doors at x = -24, -8, 8, 24.
wallH(-32, -24.6, -15);
wallH(-23.4, -8.6, -15);
wallH(-7.4, 7.4, -15);
wallH(8.6, 23.4, -15);
wallH(24.6, 32, -15);

// Wall B (z=-12): north corridor | courtyard / middle rooms.
wallH(-32, -24.6, -12); // principal north (door at -24)
wallH(-23.4, -15, -12);
wallH(-15, -11.2, -12); // courtyard north edge, arches at -10, 0, 10
wallH(-8.8, -1.2, -12);
wallH(1.2, 8.8, -12);
wallH(11.2, 15, -12);
wallH(15, 23.4, -12); // washroom north (door at 24)
wallH(24.6, 32, -12);

// Wall C (z=-3): principal | storage, washroom | electrical.
wallH(-32, -24.6, -3);
wallH(-23.4, -15, -3);
wallH(15, 23.4, -3);
wallH(24.6, 32, -3);

// Wall D (z=6): middle rooms | south corridor.
wallH(-32, -24.6, 6); // storage south (door at -24)
wallH(-23.4, -15, 6);
wallH(-15, -11.2, 6); // courtyard south edge, arches at -10, 0, 10
wallH(-8.8, -1.2, 6);
wallH(1.2, 8.8, 6);
wallH(11.2, 15, 6);
wallH(15, 23.4, 6); // electrical south (door at 24)
wallH(24.6, 32, 6);

// Wall E (z=9): south corridor | south rooms. Entrance arch x ∈ [-4, 4].
wallH(-32, -24.6, 9); // reception door at -24
wallH(-23.4, -4, 9);
wallH(4, 23.4, 9);
wallH(24.6, 32, 9); // staff room door at 24

// Wall F (x=-15): west rooms | courtyard. Doors at z=-7, 1.
wallV(-12, -7.6, -15);
wallV(-6.4, 0.4, -15);
wallV(1.6, 6, -15);

// Wall G (x=15): courtyard | east rooms. Doors at z=-7, 1.
wallV(-12, -7.6, 15);
wallV(-6.4, 0.4, 15);
wallV(1.6, 6, 15);

// Wall H (x=-16): reception | entrance hall. Door at z=15.
wallV(9, 14.4, -16);
wallV(15.6, 22, -16);

// Wall I (x=16): entrance hall | staff room. Door at z=15.
wallV(9, 14.4, 16);
wallV(15.6, 22, 16);

// Classroom dividers (north row).
wallV(-22, -15, -16);
wallV(-22, -15, 0);
wallV(-22, -15, 16);

export const WALL_AABBS: readonly AABB[] = WALLS;

// The multi-floor navigation graph (shared/navigation.ts) needs the ground
// wall set to keep its nodes out of geometry. One source of truth, no copies.
setGroundBlockers(WALLS);
setFallbackGroundWalls(WALLS);

// ---------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------

export const DOORS: readonly DoorDef[] = [
  { id: 'classroom1', x: -24, z: -15, axis: 'h', width: 1.2 },
  { id: 'classroom2', x: -8, z: -15, axis: 'h', width: 1.2 },
  { id: 'classroom3', x: 8, z: -15, axis: 'h', width: 1.2 },
  { id: 'classroom4', x: 24, z: -15, axis: 'h', width: 1.2 },
  { id: 'principal_north', x: -24, z: -12, axis: 'h', width: 1.2 },
  { id: 'washroom_north', x: 24, z: -12, axis: 'h', width: 1.2 },
  { id: 'principal_south', x: -24, z: -3, axis: 'h', width: 1.2 },
  { id: 'electrical_north', x: 24, z: -3, axis: 'h', width: 1.2 },
  { id: 'storage_south', x: -24, z: 6, axis: 'h', width: 1.2 },
  { id: 'electrical_south', x: 24, z: 6, axis: 'h', width: 1.2 },
  { id: 'principal_courtyard', x: -15, z: -7, axis: 'v', width: 1.2 },
  { id: 'storage_courtyard', x: -15, z: 1, axis: 'v', width: 1.2 },
  { id: 'washroom_courtyard', x: 15, z: -7, axis: 'v', width: 1.2 },
  { id: 'electrical_courtyard', x: 15, z: 1, axis: 'v', width: 1.2 },
  { id: 'reception', x: -24, z: 9, axis: 'h', width: 1.2 },
  { id: 'staffroom', x: 24, z: 9, axis: 'h', width: 1.2 },
  { id: 'reception_hall', x: -16, z: 15, axis: 'v', width: 1.2 },
  { id: 'staffroom_hall', x: 16, z: 15, axis: 'v', width: 1.2 },
  { id: 'main_gate', x: 0, z: 22, axis: 'h', width: 5, isGate: true },
];

export const GATE_DOOR_ID = 'main_gate';

/** AABB a closed door occupies. */
export function doorAABB(door: DoorDef): AABB {
  return door.axis === 'h'
    ? makeAABB(door.x, door.z, door.width, 0.35)
    : makeAABB(door.x, door.z, 0.35, door.width);
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export const ROOMS: readonly RoomDef[] = [
  { id: 'art', name: 'Art studio', minX: 32, maxX: 48, minZ: -22, maxZ: -15 },
  { id: 'east_n', name: 'East gallery', minX: 32, maxX: 48, minZ: -15, maxZ: -12 },
  { id: 'science', name: 'Science lab', minX: 32, maxX: 48, minZ: -12, maxZ: -3 },
  { id: 'music', name: 'Music room', minX: 32, maxX: 48, minZ: -3, maxZ: 6 },
  { id: 'east_s', name: 'East passage', minX: 32, maxX: 48, minZ: 6, maxZ: 9 },
  { id: 'theatre', name: 'Auditorium', minX: 32, maxX: 48, minZ: 9, maxZ: 22 },
  { id: 'print', name: 'Print shop', minX: -46, maxX: -32, minZ: -22, maxZ: -15 },
  { id: 'north_link', name: 'North link', minX: -46, maxX: -32, minZ: -15, maxZ: -12 },
  { id: 'archive', name: 'Archive', minX: -46, maxX: -32, minZ: -12, maxZ: -3 },
  { id: 'workshop', name: 'Workshop', minX: -46, maxX: -32, minZ: -3, maxZ: 6 },
  { id: 'south_link', name: 'South link', minX: -46, maxX: -32, minZ: 6, maxZ: 9 },
  { id: 'boiler', name: 'Boiler hall', minX: -46, maxX: -32, minZ: 9, maxZ: 22 },
  { id: 'classroom1', name: 'Classroom 1', minX: -32, maxX: -16, minZ: -22, maxZ: -15 },
  { id: 'classroom2', name: 'Classroom 2', minX: -16, maxX: 0, minZ: -22, maxZ: -15 },
  { id: 'classroom3', name: 'Classroom 3', minX: 0, maxX: 16, minZ: -22, maxZ: -15 },
  { id: 'classroom4', name: 'Classroom 4', minX: 16, maxX: 32, minZ: -22, maxZ: -15 },
  { id: 'north_corridor', name: 'North Corridor', minX: -32, maxX: 32, minZ: -15, maxZ: -12 },
  { id: 'principal', name: "Principal's Office", minX: -32, maxX: -15, minZ: -12, maxZ: -3 },
  { id: 'storage', name: 'Storage Room', minX: -32, maxX: -15, minZ: -3, maxZ: 6 },
  { id: 'washroom', name: 'Washroom', minX: 15, maxX: 32, minZ: -12, maxZ: -3 },
  { id: 'electrical', name: 'Electrical Room', minX: 15, maxX: 32, minZ: -3, maxZ: 6 },
  { id: 'courtyard', name: 'Central Courtyard', minX: -15, maxX: 15, minZ: -12, maxZ: 6 },
  { id: 'south_corridor', name: 'South Corridor', minX: -32, maxX: 32, minZ: 6, maxZ: 9 },
  { id: 'reception', name: 'Reception', minX: -32, maxX: -16, minZ: 9, maxZ: 22 },
  { id: 'entrance_hall', name: 'Entrance Hall', minX: -16, maxX: 16, minZ: 9, maxZ: 22 },
  { id: 'staffroom', name: 'Staff Room', minX: 16, maxX: 32, minZ: 9, maxZ: 22 },
];

export function roomAt(x: number, z: number): RoomDef | null {
  for (const r of ROOMS) {
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return r;
  }
  return null;
}

export function roomNameAt(x: number, z: number): string {
  return roomAt(x, z)?.name ?? 'Unknown';
}

// ---------------------------------------------------------------------------
// Key locations
// ---------------------------------------------------------------------------

export const GENERATOR_POS = { x: 27, z: 1.5, room: 'electrical' };
export const GATE_POS = { x: 0, z: 21, room: 'entrance_hall' };
export const ESCAPE_ZONE = { minX: -2.5, maxX: 2.5, minZ: 21.4, maxZ: 24 };

export const PLAYER_SPAWNS: readonly SpawnPoint[] = [
  { id: 'spawn0', x: -10, z: 19, room: 'entrance_hall' },
  { id: 'spawn1', x: -5, z: 20, room: 'entrance_hall' },
  { id: 'spawn2', x: 0, z: 20, room: 'entrance_hall' },
  { id: 'spawn3', x: 5, z: 20, room: 'entrance_hall' },
  { id: 'spawn4', x: 10, z: 19, room: 'entrance_hall' },
  { id: 'spawn5', x: 0, z: 16.5, room: 'entrance_hall' },
];

export const GHOST_SPAWNS: readonly SpawnPoint[] = [
  { id: 'ghost0', x: -8, z: -18.5, room: 'classroom2' },
  { id: 'ghost1', x: 24, z: -18.5, room: 'classroom4' },
  { id: 'ghost2', x: -24, z: 1.5, room: 'storage' },
  { id: 'ghost3', x: 24, z: -7.5, room: 'washroom' },
];

export const ITEM_SPAWNS: readonly SpawnPoint[] = [
  { id: 'item_c1a', x: -30, z: -16.5, room: 'classroom1' },
  { id: 'item_c1b', x: -18, z: -18.2, room: 'classroom1' },
  { id: 'item_c2a', x: -14, z: -16.5, room: 'classroom2' },
  { id: 'item_c2b', x: -2, z: -18.2, room: 'classroom2' },
  { id: 'item_c3a', x: 2, z: -16.5, room: 'classroom3' },
  { id: 'item_c3b', x: 14, z: -18.2, room: 'classroom3' },
  { id: 'item_c4a', x: 18, z: -16.5, room: 'classroom4' },
  { id: 'item_c4b', x: 30, z: -18.2, room: 'classroom4' },
  { id: 'item_prina', x: -28, z: -8, room: 'principal' },
  { id: 'item_prinb', x: -19, z: -8, room: 'principal' },
  { id: 'item_stora', x: -28, z: 2, room: 'storage' },
  { id: 'item_storb', x: -19, z: 4, room: 'storage' },
  { id: 'item_washa', x: 20, z: -8, room: 'washroom' },
  { id: 'item_washb', x: 28, z: -8, room: 'washroom' },
  { id: 'item_elec', x: 20, z: 4, room: 'electrical' },
  { id: 'item_reca', x: -28, z: 18, room: 'reception' },
  { id: 'item_recb', x: -20, z: 12, room: 'reception' },
  { id: 'item_stafa', x: 20, z: 12, room: 'staffroom' },
  { id: 'item_stafb', x: 28, z: 18, room: 'staffroom' },
  { id: 'item_nca', x: -20, z: -13.5, room: 'north_corridor' },
  { id: 'item_ncb', x: 20, z: -13.5, room: 'north_corridor' },
  { id: 'item_sca', x: -20, z: 7.5, room: 'south_corridor' },
  { id: 'item_scb', x: 20, z: 7.5, room: 'south_corridor' },
  { id: 'item_cyda', x: -8, z: -6, room: 'courtyard' },
  { id: 'item_cydb', x: 8, z: 2, room: 'courtyard' },
  { id: 'item_halla', x: -12, z: 12, room: 'entrance_hall' },
  { id: 'item_hallb', x: 12, z: 12, room: 'entrance_hall' },
];

export const HIDING_SPOTS: readonly HidingSpot[] = [
  { id: 'hide_principal', x: -30.8, z: -5, yaw: Math.PI / 2, room: 'principal' },
  { id: 'hide_storage', x: -30.8, z: 4, yaw: Math.PI / 2, room: 'storage' },
  { id: 'hide_classroom1', x: -30.8, z: -17, yaw: Math.PI / 2, room: 'classroom1' },
  { id: 'hide_classroom3', x: 14.8, z: -17, yaw: -Math.PI / 2, room: 'classroom3' },
  { id: 'hide_staffroom', x: 30.8, z: 11, yaw: -Math.PI / 2, room: 'staffroom' },
  { id: 'hide_reception', x: -30.8, z: 11, yaw: Math.PI / 2, room: 'reception' },
  { id: 'hide_electrical', x: 30.8, z: -1, yaw: -Math.PI / 2, room: 'electrical' },
  { id: 'hide_washroom', x: 28, z: -11.15, yaw: Math.PI, room: 'washroom' },
];

// ---------------------------------------------------------------------------
// V0.2 — Shadow teleport anchors (validated clear of walls, furniture,
// hiding spots and the protected entrance-hall spawn area)
// ---------------------------------------------------------------------------

export interface ShadowAnchor {
  id: string;
  x: number;
  z: number;
  room: string;
}

export const TELEPORT_ANCHORS: readonly ShadowAnchor[] = [
  { id: 'anchor_classroom1', x: -30.5, z: -20.5, room: 'classroom1' },
  { id: 'anchor_classroom2', x: -12.8, z: -20.5, room: 'classroom2' },
  { id: 'anchor_classroom3', x: 2.5, z: -20.5, room: 'classroom3' },
  { id: 'anchor_classroom4', x: 17.5, z: -20.5, room: 'classroom4' },
  { id: 'anchor_corridor_nw', x: -30, z: -13.5, room: 'north_corridor' },
  { id: 'anchor_corridor_ne', x: 30, z: -13.5, room: 'north_corridor' },
  { id: 'anchor_corridor_sw', x: -30, z: 7.5, room: 'south_corridor' },
  { id: 'anchor_corridor_se', x: 30, z: 7.5, room: 'south_corridor' },
  { id: 'anchor_electrical', x: 29.5, z: 4.5, room: 'electrical' },
  { id: 'anchor_principal', x: -29, z: -10.5, room: 'principal' },
  { id: 'anchor_storage', x: -21, z: 4.8, room: 'storage' },
  { id: 'anchor_washroom', x: 28, z: -4.2, room: 'washroom' },
  { id: 'anchor_courtyard_nw', x: -13, z: -10, room: 'courtyard' },
  { id: 'anchor_courtyard_se', x: 13, z: 4, room: 'courtyard' },
  { id: 'anchor_reception', x: -29, z: 20, room: 'reception' },
  { id: 'anchor_staffroom', x: 29, z: 20, room: 'staffroom' },
];

/** True if (x,z) lies inside the protected survivor spawn area. */
export function inSpawnProtection(x: number, z: number): boolean {
  return z > 9 && Math.abs(x) < 16; // entrance hall — where survivors spawn
}

// ---------------------------------------------------------------------------
// V0.2 — Electrical zones for the blackout ability. Each school room maps
// to one zone; the client groups its tube lights and fans by the same ids.
// ---------------------------------------------------------------------------

export interface ElectricalZone {
  id: string;
  name: string;
  /** Room ids covered by this zone. */
  rooms: string[];
}

export const ELECTRICAL_ZONES: readonly ElectricalZone[] = [
  { id: 'zone_main_corridor', name: 'Corridors', rooms: ['north_corridor', 'south_corridor'] },
  { id: 'zone_classrooms', name: 'Classroom Section', rooms: ['classroom1', 'classroom2', 'classroom3', 'classroom4'] },
  { id: 'zone_reception', name: 'Reception', rooms: ['reception', 'entrance_hall'] },
  { id: 'zone_principal', name: "Principal's Office", rooms: ['principal'] },
  { id: 'zone_electrical', name: 'Electrical Room', rooms: ['electrical'] },
  { id: 'zone_courtyard', name: 'Courtyard', rooms: ['courtyard'] },
  { id: 'zone_storage', name: 'Storage & Washroom', rooms: ['storage', 'washroom', 'staffroom','print','archive','workshop','boiler','north_link','south_link','art','east_n','science','music','east_s','theatre'] },
];

const ROOM_TO_ZONE = new Map<string, string>();
for (const zone of ELECTRICAL_ZONES) {
  for (const room of zone.rooms) ROOM_TO_ZONE.set(room, zone.id);
}

/** Electrical zone id for a world position ('' = outdoors/unknown). */
export function zoneAt(x: number, z: number): string {
  const room = roomAt(x, z);
  if (!room) return '';
  return ROOM_TO_ZONE.get(room.id) ?? '';
}

export function zoneById(id: string): ElectricalZone | undefined {
  return ELECTRICAL_ZONES.find((zn) => zn.id === id);
}

// ---------------------------------------------------------------------------
// Furniture (visuals + collision)
// ---------------------------------------------------------------------------

const FURNITURE: FurnitureDef[] = [];
function addF(kind: string, x: number, z: number, w: number, d: number, room: string, solid = true, rot = 0): void {
  FURNITURE.push({ kind, x, z, w, d, room, solid, rot });
}

// Classrooms: teacher table + student desks.
for (const [cx, room] of [[-24, 'classroom1'], [-8, 'classroom2'], [8, 'classroom3'], [24, 'classroom4']] as const) {
  addF('teacher_table', cx, -20.5, 3, 1, room);
  // Desk rows sit on even z lines (-18, -16) so they fall between the
  // odd-numbered 2 m navigation grid rows — every classroom keeps a fully
  // connected interior and clear aisles around the desks.
  for (const dz of [-18, -16]) {
    addF('desk', cx - 3, dz, 1.4, 0.7, room);
    addF('desk', cx + 3, dz, 1.4, 0.7, room);
  }
  addF('blackboard', cx, -21.6, 6, 0.3, room, false);
  if(room==='classroom1'||room==='classroom3')addF('cupboard',room==='classroom1'?-30.8:14.8,-17,.6,1.1,room);
  else addF('cupboard', cx + 6.5, -20, 1.2, 0.6, room);
}

// Principal's office.
addF('principal_desk', -24, -7.5, 2.4, 1.1, 'principal');
addF('bookshelf', -31.2, -8, 0.6, 4.4, 'principal');
addF('cupboard', -30.8, -5, 0.6, 1.2, 'principal');
addF('chair', -24, -6.2, 0.6, 0.6, 'principal');

// Storage.
addF('shelf', -28, 0.5, 4, 0.8, 'storage');
addF('shelf', -28, 4.5, 4, 0.8, 'storage');
addF('boxes', -19, 1, 1.6, 1.6, 'storage');
addF('cupboard', -30.8, 4, 0.6, 1.2, 'storage');

// Washroom.
addF('sinks', 18, -10.5, 3, 0.7, 'washroom');
addF('stall', 26.6, -11.15, 1.2, 1.2, 'washroom');
addF('stall', 28, -11.15, 1.2, 1.2, 'washroom');
addF('cupboard', 30.8, -10, 0.6, 1.2, 'washroom');

// Electrical room: generator + switchboard.
addF('generator', GENERATOR_POS.x, GENERATOR_POS.z, 2.2, 1.3, 'electrical');
addF('switchboard', 31.4, 1.5, 0.4, 2.5, 'electrical', false);
addF('cupboard', 30.8, -1, 0.6, 1.2, 'electrical');

// Reception.
addF('reception_desk', -24, 15, 3.5, 0.9, 'reception');
addF('notice_board', -31.6, 15, 0.3, 4, 'reception', false);
addF('cupboard', -30.8, 11, 0.6, 1.2, 'reception');

// Staff room.
addF('table', 24, 14, 3, 1.2, 'staffroom');
addF('table', 24, 18, 3, 1.2, 'staffroom');
addF('cupboard', 30.8, 11, 0.6, 1.2, 'staffroom');

for(const [room,z] of [['print',-18],['archive',-7],['workshop',1],['boiler',15]] as const){
 addF('table',-39,z,3,1.4,room);
 addF('cupboard',-45.5,z,0.6,2,room);
}
for(const [room,z] of [['art',-18],['science',-7],['music',1],['theatre',15]] as const){
 if(room==='music')addF('piano',40,z,2.05,2.32,room);else addF('table',40,z,4,1.4,room);
 addF('cupboard',47.5,z,.6,2,room);
}
for(const z of [12,18,20])addF('bench',40,z,5,.55,'theatre');
// Entrance hall.
addF('bench', -8, 13, 2.5, 0.6, 'entrance_hall');
addF('bench', 8, 13, 2.5, 0.6, 'entrance_hall');
addF('notice_board', -15.6, 13, 0.3, 4, 'entrance_hall', false);
addF('notice_board', 15.6, 13, 0.3, 4, 'entrance_hall', false);

// Courtyard.
addF('tree', -6, -4, 0.9, 0.9, 'courtyard');
addF('tree', 6, 3, 0.9, 0.9, 'courtyard');
addF('flagpole', 0, -3, 0.3, 0.3, 'courtyard');
addF('bench', -10, 3, 2.5, 0.6, 'courtyard');
addF('bench', 10, -8, 2.5, 0.6, 'courtyard');

// Corridor dressing (non-solid).
addF('dustbin', -28, -13.5, 0.5, 0.5, 'north_corridor', false);
addF('dustbin', 28, -13.5, 0.5, 0.5, 'north_corridor', false);
addF('dustbin', -28, 7.5, 0.5, 0.5, 'south_corridor', false);
addF('dustbin', 28, 7.5, 0.5, 0.5, 'south_corridor', false);

export const FURNITURE_DEFS: readonly FurnitureDef[] = FURNITURE;

/** Static colliders that never change (walls + solid furniture). */
/**
 * V0.5.1 — a doorway is a hole in the world, and nothing may fill it in.
 *
 * A solid prop whose footprint reaches into a door opening used to seal the
 * doorway completely (a toilet stall sat right in front of the north washroom
 * door). Props are therefore dropped from the collision set when they intrude
 * into the clear width of a door, while their meshes stay exactly where the
 * level designer put them.
 */
export const DOORWAY_CLEARANCE = 0.75;

function propSealsDoorway(f: FurnitureDef): boolean {
  for (const door of DOORS) {
    const halfW = door.axis === 'h' ? door.width / 2 : 0.45;
    const halfD = door.axis === 'h' ? 0.45 : door.width / 2;
    const overlapsX = Math.abs(f.x - door.x) < halfW + f.w / 2 + DOORWAY_CLEARANCE;
    const overlapsZ = Math.abs(f.z - door.z) < halfD + f.d / 2 + DOORWAY_CLEARANCE;
    if (overlapsX && overlapsZ) return true;
  }
  return false;
}

export const STATIC_COLLIDERS: readonly AABB[] = [
  ...WALLS,
  ...FURNITURE.filter((f) => f.solid && !propSealsDoorway(f)).map((f) => makeAABB(f.x, f.z, f.w, f.d)),
];

/**
 * Full collider list for a given door state map (doorId -> open).
 * Closed doors block; open doors do not.
 */
export function buildColliders(doorOpen: ReadonlyMap<string, boolean>): AABB[] {
  const list: AABB[] = [...STATIC_COLLIDERS];
  for (const door of DOORS) {
    if (!doorOpen.get(door.id)) list.push(doorAABB(door));
  }
  return list;
}

// ---------------------------------------------------------------------------
// Waypoint grid (ghost navigation)
// ---------------------------------------------------------------------------

export const WAYPOINT_STEP = 2;
const GRID_MIN_X = -45;
const GRID_MAX_X = 47;
const GRID_MIN_Z = -21;
const GRID_MAX_Z = 21;
const COLS = Math.floor((GRID_MAX_X - GRID_MIN_X) / WAYPOINT_STEP) + 1;
const ROWS = Math.floor((GRID_MAX_Z - GRID_MIN_Z) / WAYPOINT_STEP) + 1;

export interface Waypoint {
  x: number;
  z: number;
  /** Neighbour waypoint indices. */
  neighbors: number[];
}

const WAYPOINTS: Waypoint[] = [];
const GRID_INDEX = new Int32Array(COLS * ROWS).fill(-1);

function gridToWorld(col: number, row: number): { x: number; z: number } {
  return { x: GRID_MIN_X + col * WAYPOINT_STEP, z: GRID_MIN_Z + row * WAYPOINT_STEP };
}

function buildWaypoints(): void {
  // A grid cell is walkable if its centre is not inside any wall/furniture.
  // Door gaps are already open in the wall list, so doorways are walkable.
  //
  // Two doorway aids keep the 2 m grid connected through narrow gaps:
  //  - courtyard cross paths (the central arches at x=-10,0,10 and the
  //    corridor crossings z=-13.5/7.5) use a slimmer padding;
  //  - any wall-gap midpoints (doors/arches, collected automatically from
  //    the wall list) get their nearest waypoints force-enabled so every
  //    doorway stays on the navigation graph.
  const crossPath = (x: number, z: number): boolean =>
    ((Math.abs(x + 10) < 1.4 || Math.abs(x) < 1.4 || Math.abs(x - 10) < 1.4) && z > -15.5 && z < 9.5) ||
    ((Math.abs(z + 13.5) < 0.8 || Math.abs(z - 7.5) < 0.8) && Math.abs(x) < 15.5);

  const blocked = new Uint8Array(COLS * ROWS);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const { x, z } = gridToWorld(col, row);
      const pad = crossPath(x, z) ? 0.12 : 0.45;
      let isBlocked = false;
      for (const b of STATIC_COLLIDERS) {
        if (pointInAABB(x, z, b, pad)) {
          isBlocked = true;
          break;
        }
      }
      blocked[row * COLS + col] = isBlocked ? 1 : 0;
    }
  }

  // Force-enable waypoints at doorway gaps. Wall segments are listed with
  // gaps at each door/arch; we scan the wall list for the gap midpoints.
  const gapPoints: { x: number; z: number }[] = [];
  const hByZ = new Map<number, [number, number][]>();
  const vByX = new Map<number, [number, number][]>();
  for (const w of WALL_AABBS) {
    const wW = w.maxX - w.minX;
    const wD = w.maxZ - w.minZ;
    if (wD < wW) {
      const z = Math.round((w.minZ + w.maxZ) / 2);
      const arr = hByZ.get(z) ?? [];
      arr.push([w.minX, w.maxX]);
      hByZ.set(z, arr);
    } else {
      const x = Math.round((w.minX + w.maxX) / 2);
      const arr = vByX.get(x) ?? [];
      arr.push([w.minZ, w.maxZ]);
      vByX.set(x, arr);
    }
  }
  for (const [z, spans] of hByZ) {
    spans.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < spans.length; i++) {
      const gap = spans[i + 1][0] - spans[i][1];
      if (gap > 0.8 && gap < 6.5) {
        gapPoints.push({ x: (spans[i][1] + spans[i + 1][0]) / 2, z });
      }
    }
  }
  for (const [x, spans] of vByX) {
    spans.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < spans.length; i++) {
      const gap = spans[i + 1][0] - spans[i][1];
      if (gap > 0.8 && gap < 6.5) {
        gapPoints.push({ x, z: (spans[i][1] + spans[i + 1][0]) / 2 });
      }
    }
  }
  for (const gp of gapPoints) {
    const col = Math.round((gp.x - GRID_MIN_X) / WAYPOINT_STEP);
    const row = Math.round((gp.z - GRID_MIN_Z) / WAYPOINT_STEP);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const c = col + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= COLS || r >= ROWS) continue;
        const { x, z } = gridToWorld(c, r);
        if (Math.hypot(x - gp.x, z - gp.z) <= 1.8) blocked[r * COLS + c] = 0;
      }
    }
  }
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (blocked[row * COLS + col]) continue;
      GRID_INDEX[row * COLS + col] = WAYPOINTS.length;
      WAYPOINTS.push({ x: gridToWorld(col, row).x, z: gridToWorld(col, row).z, neighbors: [] });
    }
  }
  // Connect 4-neighbours; diagonals only when both orthogonal neighbours exist.
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const idx = GRID_INDEX[row * COLS + col];
      if (idx < 0) continue;
      const wp = WAYPOINTS[idx];
      const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dc, dr] of dirs) {
        const nc = col + dc;
        const nr = row + dr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
        const nIdx = GRID_INDEX[nr * COLS + nc];
        if (nIdx >= 0) wp.neighbors.push(nIdx);
      }
    }
  }
}

buildWaypoints();

export const WAYPOINT_LIST: readonly Waypoint[] = WAYPOINTS;

/** Nearest waypoint index to a world position (linear scan is fine at this size). */
export function nearestWaypoint(x: number, z: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < WAYPOINTS.length; i++) {
    const dx = WAYPOINTS[i].x - x;
    const dz = WAYPOINTS[i].z - z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Breadth-first path between two waypoint indices. Returns waypoint indices (excluding start). */
export function findPath(from: number, to: number): number[] {
  if (from === to) return [];
  const prev = new Int32Array(WAYPOINTS.length).fill(-2);
  const queue: number[] = [from];
  prev[from] = -1;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === to) break;
    for (const n of WAYPOINTS[cur].neighbors) {
      if (prev[n] === -2) {
        prev[n] = cur;
        queue.push(n);
      }
    }
  }
  if (prev[to] === -2) return [];
  const path: number[] = [];
  let cur = to;
  while (cur !== -1 && cur !== from) {
    path.push(cur);
    cur = prev[cur];
  }
  path.reverse();
  return path;
}

/** True if a world position is inside a wall/furniture collider (with padding). */
export function isBlocked(x: number, z: number, pad = 0.4): boolean {
  for (const b of STATIC_COLLIDERS) {
    if (pointInAABB(x, z, b, pad)) return true;
  }
  return false;
}
