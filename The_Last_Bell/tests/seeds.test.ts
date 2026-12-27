import { describe, it, expect } from 'vitest';
import { batteryBudget, DEFAULT_MATCH_MINUTES, generateMatchSetup } from '../server/src/systems/MatchSetup.js';
import { ItemType, OBJECTIVES } from '../shared/constants.js';
import {
  ESCAPE_ZONE,
  GATE_POS,
  GENERATOR_POS,
  WAYPOINT_LIST,
  nearestWaypoint,
  roomAt,
} from '../shared/map.js';
import { RNG } from '../shared/rng.js';
import { isWalkableAt } from '../shared/navigation.js';
import { LEVEL_ROOM_BY_ID, type LevelId } from '../shared/levels.js';

/** Reachable waypoint set from a position (doors can all be opened by players). */
function reachableFrom(x: number, z: number): Set<number> {
  const start = nearestWaypoint(x, z);
  const seen = new Set<number>([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of WAYPOINT_LIST[cur].neighbors) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

/** 250 fixed seeds — far beyond the required 100 — validated against the
 *  exact generation code the authoritative server runs. */
const SEEDS: number[] = (() => {
  const rng = new RNG(0xbeef);
  return Array.from({ length: 250 }, () => Math.floor(rng.next() * 0xffffffff) >>> 0);
})();

describe('seeded match generation (250 seeds)', () => {
  it.each(SEEDS.map((s) => [s]))('seed %i produces a completable match', (seed) => {
    for (const playerCount of [1, 2, 3, 4, 5, 6]) {
      const setup = generateMatchSetup(seed, playerCount);

      // --- Item rules ---
      const fuses = setup.items.filter((i) => i.type === ItemType.FUSE);
      const batteries = setup.items.filter((i) => i.type === ItemType.BATTERY);
      const medkits = setup.items.filter((i) => i.type === ItemType.MEDKIT);
      expect(fuses.length).toBe(OBJECTIVES.FUSES_REQUIRED);
      // V0.5.1 — batteries scale with the lobby; the floor is the old flat count.
      expect(batteries.length).toBeGreaterThanOrEqual(OBJECTIVES.BATTERY_PICKUPS);
      expect(batteries.length).toBe(batteryBudget({ survivors: playerCount, durationMin: DEFAULT_MATCH_MINUTES }));
      // V0.5.2 — Door Escape has exactly one crowbar and NO route items: the
      // access card, the bus key and the gate key no longer exist in the game.
      const crowbars = setup.items.filter((i) => i.type === ItemType.CROWBAR);
      expect(crowbars.length).toBe(1);
      expect(setup.items.some((i) => i.type === ItemType.ACCESS_CARD)).toBe(false);
      expect(setup.items.some((i) => i.type === ItemType.BUS_KEY)).toBe(false);
      expect(setup.items.some((i) => i.type === ItemType.GATE_KEY)).toBe(false);
      // The three fuses always sit in three different rooms.
      const fuseRooms = new Set(fuses.map((f) => f.room));
      expect(fuseRooms.size).toBe(OBJECTIVES.FUSES_REQUIRED);
      expect(fuseRooms.has(crowbars[0].room)).toBe(false);
      expect(medkits.length).toBe(OBJECTIVES.MEDKIT_PICKUPS);

      // No two items share a spawn point. (Keyed by floor as well: a first-floor
      // table and a ground-floor desk can legitimately share an (x, z) column.)
      const keys = new Set(setup.items.map((i) => `${i.x},${i.z},${i.level}`));
      expect(keys.size).toBe(setup.items.length);

      // Every item lies inside a room — on its own floor.
      for (const item of setup.items) {
        if ((item.level ?? 'ground') === 'ground') expect(roomAt(item.x, item.z)).not.toBeNull();
        else expect(LEVEL_ROOM_BY_ID[item.room]).toBeTruthy();
      }

      // --- Spawn rules ---
      expect(setup.playerSpawns.length).toBe(playerCount);
      // No overlapping player spawns.
      const spawnKeys = new Set(setup.playerSpawns.map((s) => `${s.x},${s.z}`));
      expect(spawnKeys.size).toBe(playerCount);
      // Ghost spawn never overlaps any player spawn (min 8 m).
      for (const s of setup.playerSpawns) {
        expect(Math.hypot(setup.ghostSpawn.x - s.x, setup.ghostSpawn.z - s.z)).toBeGreaterThan(8);
      }

      // --- Reachability (two-player completability, no traps) ---
      const reach = reachableFrom(setup.playerSpawns[0].x, setup.playerSpawns[0].z);
      // Every GROUND-FLOOR item is reachable from the spawn through open doors.
      // (V0.5.2 items on other floors are validated against their own level's nav
      // grid by shared/spawns.ts, which is a stricter test than this one.)
      for (const item of setup.items.filter((i) => (i.level ?? 'ground') === 'ground')) {
        expect(reach.has(nearestWaypoint(item.x, item.z))).toBe(true);
      }
      // Every essential item is a validated, walkable spawn surface.
      for (const item of [...fuses, ...crowbars]) {
        // The surface sits against a wall, so the body stands just in front of it.
        const lvl = item.level as LevelId;
        const reachableSpot = [
          [0, 0], [0, 0.9], [0, -0.9], [0.9, 0], [-0.9, 0], [0, 1.2], [0, -1.2],
        ].some(([dx, dz]) => isWalkableAt(lvl, item.x + dx, item.z + dz));
        expect(reachableSpot).toBe(true);
      }
      // The generator is reachable.
      expect(reach.has(nearestWaypoint(GENERATOR_POS.x, GENERATOR_POS.z))).toBe(true);
      // The escape route is achievable: gate reachable + escape zone valid.
      expect(reach.has(nearestWaypoint(GATE_POS.x, GATE_POS.z))).toBe(true);
      expect(ESCAPE_ZONE.maxZ).toBeGreaterThan(GATE_POS.z);
    }
  });

  it('the same seed reproduces the identical setup', () => {
    for (const seed of SEEDS.slice(0, 25)) {
      const a = generateMatchSetup(seed, 4);
      const b = generateMatchSetup(seed, 4);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('different seeds produce varied setups (replayability)', () => {
    const signatures = new Set(
      SEEDS.slice(0, 40).map((seed) => {
        const s = generateMatchSetup(seed, 4);
        return s.items.map((i) => i.spawnId).join('|') + `@${s.ghostSpawn.id}`;
      }),
    );
    // 40 seeds should give well over 30 distinct configurations.
    expect(signatures.size).toBeGreaterThan(30);
  });
});
